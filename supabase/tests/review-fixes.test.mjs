// Tests for the Dec 17 review fixes: a new phone for the person who checks
// in, the join preview, Later, check-ins stopping, and who sees the welcome.
// Run with: npm run test:db

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";

import { createDatabase, signedIn } from "./helpers.mjs";

const users = {
  organizer: "00000000-0000-4000-8000-000000000201",
  oldPhone: "00000000-0000-4000-8000-000000000202",
  newPhone: "00000000-0000-4000-8000-000000000203",
  helper: "00000000-0000-4000-8000-000000000204",
  stranger: "00000000-0000-4000-8000-000000000205",
  selfParent: "00000000-0000-4000-8000-000000000206",
  leaver: "00000000-0000-4000-8000-000000000207",
  leaverOrganizer: "00000000-0000-4000-8000-000000000208",
};

let db;
let as;
let circle;
let firstCode;

async function value(uid, sql, params, options) {
  const result = await as(uid, sql, params, options);
  const row = result.rows[0];
  return row ? Object.values(row)[0] : undefined;
}

async function lastNotice(uid) {
  const result = await db.query(
    "select title, body from public.notification_outbox where user_id = $1 order by id desc limit 1",
    [uid],
  );
  return result.rows[0];
}

before(async () => {
  db = await createDatabase(Object.values(users));
  as = signedIn(db);
  circle = await value(users.organizer, "select public.create_circle('Mom', 'Sam')");
  await db.query("insert into public.circle_access (circle_id, source) values ($1, 'manual')", [circle]);
  await as(users.organizer, "insert into public.checkin_plans (circle_id, timezone) values ($1, 'America/Chicago')", [circle]);
});

after(async () => {
  await db?.close();
});

test("every migration has its own version number", async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
  const versions = (await readdir(dir)).filter((f) => f.endsWith(".sql")).map((f) => f.split("_")[0]);
  assert.equal(new Set(versions).size, versions.length);
});

describe("joining as the person who checks in", () => {
  test("before anyone joins, a second code doesn't break the first one", async () => {
    firstCode = await value(users.organizer, "select public.create_invite($1, 'parent')", [circle]);
    await value(users.organizer, "select public.create_invite($1, 'family')", [circle]);
  });

  test("the preview says who the code is from, and a wrong code counts as a guess", async () => {
    const code = await value(users.organizer, "select public.create_invite($1, 'parent')", [circle]);
    const early = await value(users.oldPhone, "select public.invite_preview($1)", [firstCode], { anonymous: true });
    assert.equal(early?.role, "parent");
    const preview = await value(users.oldPhone, "select public.invite_preview($1)", [code], { anonymous: true });
    assert.deepEqual(preview, { role: "parent", circle_name: "Mom", organizer_name: "Sam", replaces: false });
    assert.equal(await value(users.stranger, "select public.invite_preview('ZZZZZZ')"), null);
    const n = (await db.query("select count(*)::int as n from public.invite_attempts where user_id = $1", [users.stranger])).rows[0].n;
    assert.equal(n, 1);
    await as(users.oldPhone, "select public.redeem_invite($1, 'Margaret')", [code], { anonymous: true });
  });

  test("once someone joins, the other unused code stops working", async () => {
    await as(users.stranger, "select public.redeem_invite($1, 'Imposter')", [firstCode], { anonymous: true }).catch(() => {});
    const joined = await db.query("select 1 from public.circle_members where user_id = $1 and circle_id = $2", [users.stranger, circle]);
    assert.equal(joined.rows.length, 0);
  });

  test("the name they confirm becomes the circle's name", async () => {
    assert.equal(await value(users.organizer, "select name from public.circles where id = $1", [circle]), "Margaret");
    assert.deepEqual(await lastNotice(users.organizer), {
      title: "Margaret joined",
      body: "Daily check-ins start at the next time you picked. You'll hear if one is missed.",
    });
  });
});

describe("a new phone for the person who checks in", () => {
  let oldCheckin;

  before(async () => {
    oldCheckin = (
      await db.query(
        "insert into public.checkins (circle_id, scheduled_for, status, responded_at, quick_reply) values ($1, now() - interval '1 day', 'done', now() - interval '1 day', 'All good') returning id",
        [circle],
      )
    ).rows[0].id;
  });

  test("the organizer can make a new code while someone checks in", async () => {
    const code = await value(users.organizer, "select public.create_invite($1, 'parent')", [circle]);
    const preview = await value(users.newPhone, "select public.invite_preview($1)", [code], { anonymous: true });
    assert.equal(preview.replaces, true);

    // A check-in whose time passed before the new phone joined.
    await db.query(
      "insert into public.checkins (circle_id, scheduled_for) values ($1, now() - interval '2 hours')",
      [circle],
    );

    assert.equal(await value(users.newPhone, "select public.redeem_invite($1, 'Margaret')", [code], { anonymous: true }), circle);
  });

  test("the new account checks in, the old one is removed, and the history stays", async () => {
    const rows = await db.query(
      "select user_id, status from public.circle_members where circle_id = $1 and role = 'parent' order by status",
      [circle],
    );
    assert.deepEqual(rows.rows, [
      { user_id: users.newPhone, status: "active" },
      { user_id: users.oldPhone, status: "removed" },
    ]);
    assert.equal(await value(users.newPhone, "select quick_reply from public.checkins where id = $1", [oldCheckin]), "All good");
    assert.deepEqual(await lastNotice(users.organizer), {
      title: "Margaret is set up on a new phone",
      body: "Check-ins go to this phone from now on.",
    });
  });

  test("a check-in that came due before the new phone joined is dropped, not missed", async () => {
    const n = (
      await db.query(
        "select count(*)::int as n from public.checkins where circle_id = $1 and status = 'pending' and scheduled_for <= now()",
        [circle],
      )
    ).rows[0].n;
    assert.equal(n, 0);
  });

  test("a code made before the newest one no longer works", async () => {
    const older = await value(users.organizer, "select public.create_invite($1, 'parent')", [circle]);
    await value(users.organizer, "select public.create_invite($1, 'parent')", [circle]);
    assert.equal(await value(users.stranger, "select public.redeem_invite($1, 'Not Margaret')", [older]), null);
    await db.query("update public.invites set expires_at = now() where circle_id = $1 and redeemed_at is null", [circle]);
  });

  test("someone who checks in for themselves can't be replaced with a code", async () => {
    const own = await value(users.selfParent, "select public.create_circle('Ruth', 'Ruth', 'parent')");
    await db.query("insert into public.circle_access (circle_id, source) values ($1, 'manual')", [own]);
    await assert.rejects(
      as(users.selfParent, "select public.create_invite($1, 'parent')", [own]),
      /check in yourself/,
    );
  });
});

describe("the welcome and the subscription, for active members only", () => {
  test("someone waiting for approval sees the circle's name but not the welcome or the plan", async () => {
    await as(users.organizer, "insert into public.circle_welcomes (circle_id, message) values ($1, 'Morning! Love you')", [circle]);
    const code = await value(users.organizer, "select public.create_invite($1, 'family')", [circle]);
    await as(users.helper, "select public.redeem_invite($1, 'Pat')", [code]);
    assert.equal(await value(users.helper, "select name from public.circles where id = $1", [circle]), "Margaret");
    assert.equal((await as(users.helper, "select * from public.circle_welcomes")).rows.length, 0);
    assert.equal((await as(users.helper, "select * from public.circle_access")).rows.length, 0);
  });

  test("once approved, they see the welcome", async () => {
    await as(users.organizer, "select public.approve_member($1, $2)", [circle, users.helper]);
    assert.equal(await value(users.helper, "select message from public.circle_welcomes where circle_id = $1", [circle]), "Morning! Love you");
  });

  test("a phone number may start with a bracket", async () => {
    await as(users.organizer, "update public.checkin_plans set call_phone = '(612) 555-0134' where circle_id = $1", [circle]);
    assert.equal(await value(users.helper, "select call_phone from public.checkin_plans where circle_id = $1", [circle]), "(612) 555-0134");
  });
});

describe("Later", () => {
  test("the reminder they asked for comes before the check-in counts as missed, even on Gentle", async () => {
    await as(users.organizer, "update public.checkin_plans set firmness = 'gentle', wait_minutes = 60 where circle_id = $1", [circle]);
    const id = (
      await db.query(
        "insert into public.checkins (circle_id, scheduled_for, prompted_at, last_notified_at, snoozed_until) values ($1, '2027-03-01T16:00:00Z', '2027-03-01T16:00:00Z', '2027-03-01T16:00:00Z', '2027-03-01T16:55:00Z') returning id",
        [circle],
      )
    ).rows[0].id;
    const before = (await db.query("select coalesce(max(id), 0) as n from public.notification_outbox")).rows[0].n;

    await db.query("select public.scheduler_tick('2027-03-01T16:55:00Z')");
    const reminded = await db.query(
      "select title from public.notification_outbox where id > $1 and user_id = $2",
      [before, users.newPhone],
    );
    assert.deepEqual(reminded.rows, [{ title: "Just a reminder" }]);

    await db.query("select public.scheduler_tick('2027-03-01T17:05:00Z')");
    assert.equal((await db.query("select status from public.checkins where id = $1", [id])).rows[0].status, "pending");

    await db.query("select public.scheduler_tick('2027-03-01T17:31:00Z')");
    assert.equal((await db.query("select status from public.checkins where id = $1", [id])).rows[0].status, "missed");
  });
});

describe("when check-ins stop", () => {
  let other;

  before(async () => {
    other = await value(users.leaverOrganizer, "select public.create_circle('Dad', 'Kim')");
    await db.query("insert into public.circle_access (circle_id, source) values ($1, 'manual')", [other]);
    await as(users.leaverOrganizer, "insert into public.checkin_plans (circle_id, timezone, call_phone) values ($1, 'America/Chicago', '612 555 0100')", [other]);
    const code = await value(users.leaverOrganizer, "select public.create_invite($1, 'parent')", [other]);
    await as(users.leaver, "select public.redeem_invite($1, 'Dad')", [code], { anonymous: true });
    await db.query(
      "insert into public.checkins (circle_id, scheduled_for, status, responded_at, quick_reply) values ($1, now() - interval '1 day', 'done', now(), 'Feeling dizzy')",
      [other],
    );
  });

  test("the organizer hears when the person who checks in leaves", async () => {
    await as(users.newPhone, "select public.remove_member($1, $2)", [circle, users.newPhone]);
    assert.deepEqual(await lastNotice(users.organizer), {
      title: "Margaret left the circle",
      body: "Daily check-ins have stopped. You can send them a new code from Invite.",
    });
  });

  test("deleting their account clears their messages and number, and the organizer hears", async () => {
    await db.query("select public.delete_account_data($1)", [users.leaver]);
    const left = await db.query("select quick_reply from public.checkins where circle_id = $1", [other]);
    assert.deepEqual(left.rows, [{ quick_reply: null }]);
    const plan = await db.query("select call_phone from public.checkin_plans where circle_id = $1", [other]);
    assert.equal(plan.rows[0].call_phone, null);
    assert.equal((await lastNotice(users.leaverOrganizer)).title, "Dad left the circle");
  });
});

test("the store build testers already have still reads circles the old way, with no welcome in it", async () => {
  const rows = await as(
    users.organizer,
    "select id, name, organizer_id, welcome_message, welcome_photo_path from public.circles where id = $1",
    [circle],
  );
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0].welcome_message, null);
  await assert.rejects(
    as(users.organizer, "update public.circles set welcome_message = 'Hi' where id = $1", [circle]),
    /permission denied/,
  );
});

test("the organizer can save the welcome again the way the app does (upsert)", async () => {
  await as(
    users.organizer,
    "insert into public.circle_welcomes (circle_id, message, photo_path) values ($1, 'Hi again', null) on conflict (circle_id) do update set circle_id = excluded.circle_id, message = excluded.message, photo_path = excluded.photo_path",
    [circle],
  );
  assert.equal(await value(users.organizer, "select message from public.circle_welcomes where circle_id = $1", [circle]), "Hi again");
});
