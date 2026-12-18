// Tests for feedback messages sent from the app: the limits, and that the
// app itself can't read, write or save them directly.
// Run with: npm run test:db

import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { createDatabase, signedIn } from "./helpers.mjs";

const users = {
  sender: "00000000-0000-4000-8000-000000000301",
  other: "00000000-0000-4000-8000-000000000302",
  late: "00000000-0000-4000-8000-000000000303",
};

let db;
let as;

// The server function calls this with the service role; the tests' own
// connection stands in for it.
async function save(uid, message, details = {}) {
  const result = await db.query("select public.save_support_message($1, $2, $3) as id", [uid, message, details]);
  return result.rows[0].id;
}

before(async () => {
  db = await createDatabase(Object.values(users));
  as = signedIn(db);
});

after(async () => {
  await db?.close();
});

test("a message is saved trimmed, with its details", async () => {
  const id = await save(users.sender, "  The reminder came late.  ", { name: "Sam" });
  const row = (await db.query("select message, details from public.support_messages where id = $1", [id])).rows[0];
  assert.equal(row.message, "The reminder came late.");
  assert.equal(row.details.name, "Sam");
});

test("empty and overlong messages are turned away", async () => {
  await assert.rejects(save(users.other, "   "), /Write a message first/);
  await assert.rejects(save(users.other, "x".repeat(2001)), /under 2,000 characters/);
});

test("three in ten minutes, then a pause for that person only", async () => {
  await save(users.sender, "second");
  await save(users.sender, "third");
  await assert.rejects(save(users.sender, "fourth"), /Wait a few minutes/);
  assert.ok(await save(users.other, "someone else is fine"));
});

test("ten a day per person", async () => {
  await db.query("update public.support_messages set created_at = now() - interval '2 hours' where user_id = $1", [
    users.sender,
  ]);
  await db.query(
    "insert into public.support_messages (user_id, message, created_at) select $1, 'earlier', now() - interval '3 hours' from generate_series(1, 7)",
    [users.sender],
  );
  await assert.rejects(save(users.sender, "eleventh"), /Try again tomorrow/);
});

test("a flood from everyone pauses sending", async () => {
  await db.query("insert into public.support_messages (user_id, message) select $1, 'flood' from generate_series(1, 200)", [
    users.other,
  ]);
  await assert.rejects(save(users.late, "during the flood"), /a lot of messages right now/);
  await db.query("delete from public.support_messages where message = 'flood'");
});

test("the app can't read, write or save messages itself", async () => {
  await assert.rejects(as(users.sender, "select * from public.support_messages"), /permission denied/);
  await assert.rejects(
    as(users.sender, "insert into public.support_messages (user_id, message) values ($1, 'x')", [users.sender]),
    /permission denied/,
  );
  await assert.rejects(
    as(users.sender, "select public.save_support_message($1, 'x', '{}')", [users.sender]),
    /permission denied/,
  );
});

test("messages go with the account", async () => {
  await db.query("delete from auth.users where id = $1", [users.sender]);
  const left = await db.query("select count(*)::int as n from public.support_messages where user_id = $1", [users.sender]);
  assert.equal(left.rows[0].n, 0);
});
