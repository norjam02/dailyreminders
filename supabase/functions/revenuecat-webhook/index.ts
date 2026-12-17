// RevenueCat calls this whenever a subscription changes: a purchase, renewal,
// cancellation, refund, billing problem, or expiry. We check the shared
// secret, then re-read each affected person's subscription from RevenueCat.
//
// It also emails the organizer (whoever pays) when a subscription starts,
// changes plan, is cancelled, can't be charged, or ends. Apple and Google send
// their own receipt for every charge, so there's no DailyPulse receipt. Each
// email is recorded under RevenueCat's event id, so a retried event can't
// send it twice. Emails are skipped until SMTP_USER and SMTP_PASS are set.
//
// Deploy with JWT checks off (RevenueCat doesn't send a Supabase token):
//   npx supabase functions deploy revenuecat-webhook --no-verify-jwt
// Secrets: REVENUECAT_SECRET_KEY, REVENUECAT_WEBHOOK_AUTH, and for the emails
//          SMTP_USER, SMTP_PASS, MAIL_FROM (optional)

import { admin } from "../_shared/admin.ts";
import { mailConfigured, mailer, send } from "../_shared/mail.ts";
import { type StoreEvent, subscriberEmail } from "../_shared/notices.ts";
import { isOurUserId, syncUser } from "../_shared/revenuecat.ts";

// Compares secrets in constant time, so timing can't reveal them.
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// Emails the organizer about this event, if it calls for an email. Throws if
// sending fails, so RevenueCat retries the event later.
async function emailOrganizer(event: StoreEvent & { app_user_id?: unknown; original_app_user_id?: unknown }) {
  if (!event.id) return;
  const userId = [event.app_user_id, event.original_app_user_id].find(isOurUserId);
  if (!userId) return;

  // One subscription covers the first circle the person set up.
  const { data: circle } = await admin
    .from("circles")
    .select("id, name")
    .eq("organizer_id", userId)
    .order("created_at")
    .order("id")
    .limit(1)
    .maybeSingle();
  if (!circle) return;

  const found = subscriberEmail(event, circle.name ?? null);
  if (!found) return;
  if (!mailConfigured()) {
    console.log(`Email skipped (${found.kind}): SMTP_USER and SMTP_PASS aren't set.`);
    return;
  }

  const { data: user } = await admin.auth.admin.getUserById(userId);
  const to = user?.user?.email;
  if (!to) return;

  // Record first, so a crash mid-send can't lead to a second copy later. A
  // duplicate key means this event's email already went out.
  const { error: insertError } = await admin.from("subscription_notices").insert({
    circle_id: circle.id,
    user_id: userId,
    kind: found.kind,
    notice_key: event.id,
  });
  if (insertError) {
    if (insertError.code === "23505") return;
    throw insertError;
  }
  try {
    await send(mailer(), to, found.email);
  } catch (e) {
    // Let RevenueCat's retry try again.
    await admin
      .from("subscription_notices")
      .delete()
      .eq("circle_id", circle.id)
      .eq("kind", found.kind)
      .eq("notice_key", event.id);
    throw e;
  }
}

Deno.serve(async (req) => {
  const expected = Deno.env.get("REVENUECAT_WEBHOOK_AUTH");
  if (!expected || !sameSecret(req.headers.get("Authorization") ?? "", `Bearer ${expected}`)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { event } = await req.json().catch(() => ({ event: null }));
  if (!event || event.type === "TEST") return new Response("ok");

  const ids = new Set(
    [
      event.app_user_id,
      event.original_app_user_id,
      ...(event.aliases ?? []),
      ...(event.transferred_from ?? []),
      ...(event.transferred_to ?? []),
    ].filter(isOurUserId),
  );

  try {
    for (const id of ids) await syncUser(id);
  } catch (e) {
    // A non-200 makes RevenueCat retry later (5, 10, 20, 40, 80 minutes).
    console.error(e);
    return new Response("Sync failed", { status: 500 });
  }

  // After access is in sync, so the email matches what the app shows.
  try {
    await emailOrganizer(event);
  } catch (e) {
    console.error(e);
    return new Response("Email failed", { status: 500 });
  }
  return new Response("ok");
});
