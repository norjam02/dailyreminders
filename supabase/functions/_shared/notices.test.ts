// deno test --node-modules-dir=none supabase/functions/_shared/notices.test.ts
import assertNode from "node:assert/strict";

const assert: (v: unknown) => asserts v = (v) => assertNode.ok(v);
const assertEquals = (a: unknown, b: unknown) => assertNode.deepEqual(a, b);
const assertStringIncludes = (s: string, part: string) => assertNode.ok(s.includes(part), `missing: ${part}\n${s}`);

import {
  annualNotice,
  annualNoticeDue,
  planFrom,
  planFromProduct,
  priceChangeNotice,
  storeStateFrom,
  subscriberEmail,
  subscriberKind,
  SUPPORT_EMAIL,
} from "./notices.ts";

const DAY = 86_400_000;
const now = Date.parse("2027-06-01T15:00:00Z");
const renewing = (expiresInDays: number, boughtDaysAgo = 400) => ({
  willRenew: true,
  expiresAt: now + expiresInDays * DAY,
  firstPurchasedAt: now - boughtDaysAgo * DAY,
  price: null,
});

Deno.test("yearly plans hear 7 to 30 days before renewal", () => {
  assertEquals(annualNoticeDue("yearly", renewing(31), now), false);
  assertEquals(annualNoticeDue("yearly", renewing(30), now), true);
  assertEquals(annualNoticeDue("yearly", renewing(7), now), true);
  assertEquals(annualNoticeDue("yearly", renewing(6), now), false);
});

Deno.test("monthly plans hear after about a year of paying", () => {
  assertEquals(annualNoticeDue("monthly", renewing(20, 300), now), false);
  assertEquals(annualNoticeDue("monthly", renewing(20, 340), now), true);
});

Deno.test("nobody hears if their subscription won't renew", () => {
  assertEquals(annualNoticeDue("yearly", { ...renewing(14), willRenew: false }, now), false);
  assertEquals(annualNoticeDue("monthly", { ...renewing(-1), willRenew: true }, now), false);
});

Deno.test("plan comes from the circle size and billing", () => {
  assertEquals(planFrom(10, "yearly"), { size: "plus", billing: "yearly" });
  assertEquals(planFrom(4, null), { size: "standard", billing: "monthly" });
});

Deno.test("the yearly email says what they pay, how often, and how to cancel", () => {
  const email = annualNotice({ circleName: "Mom", plan: planFrom(4, "yearly"), store: "apple", state: renewing(14) });
  assertStringIncludes(email.text, "$49 a year");
  assertStringIncludes(email.text, "every year, through the App Store");
  assertStringIncludes(email.text, "https://apps.apple.com/account/subscriptions");
  assertStringIncludes(email.text, "at least 24 hours");
  assertStringIncludes(email.text, "June 15, 2027");
  assert(email.html.includes('<a href="https://apps.apple.com/account/subscriptions">'));
});

Deno.test("the store's own price is used when RevenueCat reports it", () => {
  const found = storeStateFrom(
    {
      entitlements: { circle: { product_identifier: "dailypulse_plus_monthly", expires_date: "2027-06-20T00:00:00Z" } },
      subscriptions: {
        dailypulse_plus_monthly: {
          expires_date: "2027-06-20T00:00:00Z",
          original_purchase_date: "2026-06-20T00:00:00Z",
          price: { amount: 9.99, currency: "USD" },
          unsubscribe_detected_at: null,
        },
      },
    },
    "circle",
  );
  assert(found);
  assertEquals(found.state.price, "$9.99");
  assertEquals(found.state.willRenew, true);
  const email = annualNotice({ circleName: "Dad", plan: planFrom(10, "monthly"), store: "google", state: found.state });
  assertStringIncludes(email.text, "$9.99 a month");
  assertStringIncludes(email.text, "Google Play");
});

Deno.test("a cancelled subscription doesn't renew", () => {
  const found = storeStateFrom(
    {
      entitlements: { circle: { product_identifier: "dailypulse_yearly" } },
      subscriptions: { dailypulse_yearly: { unsubscribe_detected_at: "2027-05-01T00:00:00Z" } },
    },
    "circle",
  );
  assertEquals(found?.state.willRenew, false);
});

Deno.test("the price change email gives both prices and the date", () => {
  const email = priceChangeNotice({
    circleName: "Mom",
    plan: planFrom(4, "yearly"),
    store: "google",
    oldPrice: "$49",
    newPrice: "$59",
    effective: "March 1, 2027",
  });
  assertStringIncludes(email.text, "Now: $49 a year");
  assertStringIncludes(email.text, "March 1, 2027: $59 a year");
  assertStringIncludes(email.text, "Google may also ask you");
});

// Emails sent from the RevenueCat webhook.

const renewsAt = Date.parse("2027-01-16T12:00:00Z");
const base = { id: "evt-1", store: "APP_STORE", product_id: "dailypulse_monthly", expiration_at_ms: renewsAt };

Deno.test("each subscription event maps to the right email", () => {
  assertEquals(subscriberKind({ type: "INITIAL_PURCHASE" }), "welcome");
  assertEquals(subscriberKind({ type: "PRODUCT_CHANGE", new_product_id: "dailypulse_plus_yearly" }), "plan_change");
  assertEquals(subscriberKind({ type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE" }), "cancellation");
  assertEquals(subscriberKind({ type: "BILLING_ISSUE" }), "billing_issue");
  assertEquals(subscriberKind({ type: "EXPIRATION" }), "expiration");
});

Deno.test("renewals, refunds and failed-charge cancellations send no email of their own", () => {
  assertEquals(subscriberKind({ type: "RENEWAL" }), null);
  assertEquals(subscriberKind({ type: "CANCELLATION", cancel_reason: "BILLING_ERROR" }), null);
  assertEquals(subscriberKind({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT" }), null);
  assertEquals(subscriberKind({ type: "PRODUCT_CHANGE" }), null);
});

Deno.test("only App Store and Google Play subscriptions get emails", () => {
  assertEquals(subscriberEmail({ ...base, type: "INITIAL_PURCHASE", store: "PROMOTIONAL" }, "Mom"), null);
});

Deno.test("plan comes from the product id", () => {
  assertEquals(planFromProduct("dailypulse_plus_yearly"), { size: "plus", billing: "yearly" });
  assertEquals(planFromProduct("dailypulse_monthly"), { size: "standard", billing: "monthly" });
});

Deno.test("the welcome email says the price, that it renews, and how to cancel", () => {
  const found = subscriberEmail({ ...base, type: "INITIAL_PURCHASE" }, "Mom");
  assert(found);
  assertEquals(found.kind, "welcome");
  const text = found.email.text;
  assertStringIncludes(text, "Mom's circle is on");
  assertStringIncludes(text, "$4.99 a month");
  assertStringIncludes(text, "Renews: automatically every month until you cancel");
  assertStringIncludes(text, "January 16, 2027");
  assertStringIncludes(text, "at least 24 hours");
  assertStringIncludes(text, "Deleting the app or your DailyPulse account doesn't cancel it.");
  assertStringIncludes(text, SUPPORT_EMAIL);
});

Deno.test("the welcome email for a free trial says when the trial ends", () => {
  const found = subscriberEmail({ ...base, type: "INITIAL_PURCHASE", period_type: "TRIAL" }, null);
  assert(found);
  assertStringIncludes(found.email.text, "Your circle is on");
  assertStringIncludes(found.email.text, "Free trial: until January 16, 2027");
  assertStringIncludes(found.email.text, "before the trial ends");
});

Deno.test("the plan change email names the new plan on Google Play", () => {
  const found = subscriberEmail(
    { ...base, type: "PRODUCT_CHANGE", store: "PLAY_STORE", new_product_id: "dailypulse_plus_yearly" },
    "Dad",
  );
  assert(found);
  assertStringIncludes(found.email.text, "DailyPulse Plus (up to 10 people)");
  assertStringIncludes(found.email.text, "$99 a year");
  assertStringIncludes(found.email.text, "Google Play account");
  assertStringIncludes(found.email.text, "up to 10 people");
});

Deno.test("the cancellation email says when the circle stops", () => {
  const found = subscriberEmail({ ...base, type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE" }, "Mom");
  assert(found);
  assertEquals(found.email.subject, "Your DailyPulse subscription won't renew");
  assertStringIncludes(found.email.text, "stays on until January 16, 2027");
});

Deno.test("the payment problem email names the store and the grace period", () => {
  const grace = Date.now() + 10 * DAY;
  const found = subscriberEmail({ ...base, type: "BILLING_ISSUE", grace_period_expiration_at_ms: grace }, "Mom");
  assert(found);
  assertStringIncludes(found.email.text, "Apple couldn't charge");
  assertStringIncludes(found.email.text, "stays on until");
  const noGrace = subscriberEmail({ ...base, type: "BILLING_ISSUE", grace_period_expiration_at_ms: null }, "Mom");
  assert(noGrace);
  assertStringIncludes(noGrace.email.text, "paused until the payment goes through");
});

Deno.test("the expiration email says the circle is paused and how to restart it", () => {
  const found = subscriberEmail({ ...base, type: "EXPIRATION" }, "Mom");
  assert(found);
  assertEquals(found.email.subject, "Your DailyPulse circle is paused");
  assertStringIncludes(found.email.text, "subscribe again from the Subscribe screen");
});
