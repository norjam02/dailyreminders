// deno test --node-modules-dir=none supabase/functions/_shared/feedback.test.ts
import assertNode from "node:assert/strict";

const assertEquals = (a: unknown, b: unknown) => assertNode.deepEqual(a, b);
const assertStringIncludes = (s: string, part: string) => assertNode.ok(s.includes(part), `missing: ${part}\n${s}`);

import { cleanLine, feedbackEmail, type FeedbackDetails, replyAddress } from "./feedback.ts";

const details: FeedbackDetails = {
  name: "Sam",
  email: "sam@example.com",
  joinedWithCode: false,
  circle: "Mom",
  role: "organizer",
  appVersion: "1.0.0",
  platform: "iOS 26.2",
  device: "iPhone 16",
};
const at = new Date("2026-12-18T20:00:00Z");

Deno.test("the email carries the message, who sent it and their app", () => {
  const email = feedbackEmail("The reminder came late today.", details, at, "abc");
  assertEquals(email.subject, "DailyPulse feedback from Sam");
  assertEquals(email.replyTo, "sam@example.com");
  assertStringIncludes(email.text, "The reminder came late today.");
  assertStringIncludes(email.text, "Circle: Mom (organizer)");
  assertStringIncludes(email.text, "App: DailyPulse 1.0.0, iOS 26.2, iPhone 16");
  assertStringIncludes(email.text, "Reference: abc");
  assertStringIncludes(email.text, "Reply to this email to answer them.");
});

Deno.test("someone who joined with a code has no reply address", () => {
  const email = feedbackEmail("Hi", { ...details, email: null, joinedWithCode: true, role: "checks in" }, at, "x");
  assertEquals(email.replyTo, null);
  assertStringIncludes(email.text, "Email: none (joined with a code)");
  assertStringIncludes(email.text, "a reply won't reach them");
});

Deno.test("names can't add email headers", () => {
  const email = feedbackEmail("Hi", { ...details, name: "Sam\r\nBcc: x@example.com" }, at, "x");
  assertEquals(email.subject.includes("\n"), false);
  assertEquals(email.subject.includes("\r"), false);
});

Deno.test("only plain addresses go in Reply-To", () => {
  assertEquals(replyAddress("a@b.co"), "a@b.co");
  assertEquals(replyAddress("a@b.co, c@d.co"), null);
  assertEquals(replyAddress("Sam <a@b.co>"), null);
  assertEquals(replyAddress(null), null);
});

Deno.test("short fields are single lines with a length cap", () => {
  assertEquals(cleanLine("  iPhone\n16  "), "iPhone 16");
  assertEquals(cleanLine("x".repeat(200), 10), "xxxxxxxxxx");
  assertEquals(cleanLine(42), null);
  assertEquals(cleanLine("   "), null);
});
