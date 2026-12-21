// Tests for the Dec 20 pre-launch fixes: people approved to join are told,
// account deletion reaches notifications that carried typed messages, and
// sent notifications are deleted after a week.
// Run with: npm run test:db

import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { createDatabase, signedIn } from "./helpers.mjs";

const users = {
  selfOrganizer: "00000000-0000-4000-8000-000000000301",
  niece: "00000000-0000-4000-8000-000000000302",
  organizer: "00000000-0000-4000-8000-000000000303",
  checker: "00000000-0000-4000-8000-000000000304",
};

let db;
let as;

async function value(uid, sql, params, options) {
  const result = await as(uid, sql, params, options);
  const row = result.rows[0];
  return row ? Object.values(row)[0] : undefined;
}

before(async () => {
  db = await createDatabase(Object.values(users));
  as = signedIn(db);
});

after(async () => {
  await db?.close();
});

test("someone approved to join a circle is told they're in", async () => {
  const circle = await value(users.selfOrganizer, "select public.create_circle('Margaret', 'Margaret', 'parent')");
  await db.query("insert into public.circle_access (circle_id, source) values ($1, 'manual')", [circle]);
  const code = await value(users.selfOrganizer, "select public.create_invite($1, 'family')", [circle]);
  await as(users.niece, "select public.redeem_invite($1, 'Pat')", [code], { anonymous: true });
  await as(users.selfOrganizer, "select public.approve_member($1, $2)", [circle, users.niece]);
  const notice = await db.query(
    "select title, body, data->>'type' as type from public.notification_outbox where user_id = $1 order by id desc limit 1",
    [users.niece],
  );
  assert.deepEqual(notice.rows, [
    { title: "You're in Margaret's circle", body: "You'll see their check-ins and hear if one is missed.", type: "member_approved" },
  ]);
});

test("deleting the account of the person who checks in removes notifications that carried their messages", async () => {
  const circle = await value(users.organizer, "select public.create_circle('Dad', 'Kim')");
  await db.query("insert into public.circle_access (circle_id, source) values ($1, 'manual')", [circle]);
  await as(users.organizer, "insert into public.checkin_plans (circle_id, timezone) values ($1, 'America/Chicago')", [circle]);
  const code = await value(users.organizer, "select public.create_invite($1, 'parent')", [circle]);
  await as(users.checker, "select public.redeem_invite($1, 'Dad')", [code], { anonymous: true });
  const id = (
    await db.query(
      "insert into public.checkins (circle_id, scheduled_for, status) values ($1, now() - interval '1 hour', 'pending') returning id",
      [circle],
    )
  ).rows[0].id;
  await db.query(
    "update public.checkins set status = 'done', responded_at = now(), response_mode = 'button', quick_reply = 'Feeling dizzy' where id = $1",
    [id],
  );
  const count = async () =>
    (await db.query("select count(*)::int as n from public.notification_outbox where body = 'Feeling dizzy'")).rows[0].n;
  assert.equal(await count(), 1);

  await db.query("select public.delete_account_data($1)", [users.checker]);
  assert.equal(await count(), 0);
  const left = await db.query(
    "select title from public.notification_outbox where user_id = $1 order by id desc limit 1",
    [users.organizer],
  );
  assert.equal(left.rows[0].title, "Dad left the circle");
});

test("sent notifications are deleted after 7 days, and unsent ones are kept", async () => {
  await db.query(
    `insert into public.notification_outbox (user_id, title, body, sent_at) values
       ($1, 'Old', 'Old', now() - interval '8 days'),
       ($1, 'Recent', 'Recent', now() - interval '1 day'),
       ($1, 'Waiting', 'Waiting', null)`,
    [users.organizer],
  );
  const removed = (await db.query("select public.purge_sent_notifications() as n")).rows[0].n;
  assert.ok(removed >= 1);
  const titles = (
    await db.query("select title from public.notification_outbox where user_id = $1 and title in ('Old', 'Recent', 'Waiting') order by title", [
      users.organizer,
    ])
  ).rows.map((r) => r.title);
  assert.deepEqual(titles, ["Recent", "Waiting"]);
  await assert.rejects(as(users.organizer, "select public.purge_sent_notifications()"), /permission denied/);
});
