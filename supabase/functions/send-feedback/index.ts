// Takes a message from the app's "Send feedback or get help" page, saves it,
// and emails it to Condor's support inbox. The inbox address lives only here
// on the server, so it never ships in the app.
//
// The signed-in person's name, email (if they have one), circle and role are
// attached from the server, not taken from the app. Limits (in the
// save_support_message database function): 3 messages per person in 10
// minutes, 10 a day, and 200 an hour from everyone together.
//
// The message is saved before the email is sent, so it isn't lost if email
// fails or isn't set up yet: see public.support_messages, where emailed_at is
// empty and email_error says why.
//
// Deploy:  npx supabase functions deploy send-feedback --no-verify-jwt
// (the function checks the session itself)
// Secrets: SMTP_USER, SMTP_PASS (the same Google Workspace sender as the
//          subscription emails), MAIL_FROM (optional), FEEDBACK_TO (optional;
//          defaults to the support inbox in _shared/feedback.ts)

import nodemailer from "npm:nodemailer@6";

import { admin } from "../_shared/admin.ts";
import { cleanLine, DEFAULT_FEEDBACK_TO, FEEDBACK_LENGTH, feedbackEmail, type FeedbackDetails } from "../_shared/feedback.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function mailer() {
  const user = Deno.env.get("SMTP_USER");
  const pass = Deno.env.get("SMTP_PASS");
  if (!user || !pass) return null;
  // Port 465 (TLS from the start); Supabase blocks 25 and 587.
  return {
    from: Deno.env.get("MAIL_FROM") ?? `DailyPulse <${user}>`,
    transport: nodemailer.createTransport({
      host: Deno.env.get("SMTP_HOST") ?? "smtp.gmail.com",
      port: Number(Deno.env.get("SMTP_PORT") ?? 465),
      secure: true,
      auth: { user, pass },
    }),
  };
}

type Membership = {
  role: string;
  status: string;
  joined_at: string;
  circle: { name: string; organizer_id: string } | null;
};

function roleLabel(m: Membership, userId: string): FeedbackDetails["role"] {
  if (m.status === "pending") return "waiting to join";
  if (m.circle?.organizer_id === userId) return "organizer";
  return m.role === "parent" ? "checks in" : "looks out";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405, headers: cors });

  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
  const { data, error } = token ? await admin.auth.getUser(token) : { data: null, error: true };
  const user = data?.user;
  if (error || !user) return Response.json({ error: "Sign in first." }, { status: 401, headers: cors });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return Response.json({ error: "Write a message first." }, { status: 400, headers: cors });
  if (message.length > FEEDBACK_LENGTH) {
    return Response.json({ error: "Keep your message under 2,000 characters." }, { status: 400, headers: cors });
  }

  // Who sent it, looked up here rather than trusted from the app.
  const [{ data: profile }, { data: memberships }] = await Promise.all([
    admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    admin
      .from("circle_members")
      .select("role, status, joined_at, circle:circles(name, organizer_id)")
      .eq("user_id", user.id)
      .neq("status", "removed")
      .order("joined_at", { ascending: false }),
  ]);
  const list = (memberships as unknown as Membership[] | null) ?? [];
  const membership = list.find((m) => m.status === "active") ?? list[0] ?? null;

  const details: FeedbackDetails = {
    name: cleanLine(profile?.display_name, 60),
    email: user.email || null,
    joinedWithCode: !!user.is_anonymous,
    circle: cleanLine(membership?.circle?.name, 60),
    role: membership ? roleLabel(membership, user.id) : null,
    appVersion: cleanLine(body.appVersion, 30),
    platform: cleanLine(body.platform, 40),
    device: cleanLine(body.device, 60),
  };

  const { data: id, error: saveError } = await admin.rpc("save_support_message", {
    p_user: user.id,
    p_message: message,
    p_details: details,
  });
  if (saveError) {
    // The limits and length checks raise messages written for the person.
    const known = /^(Write a message|Keep your message|You've sent|We're getting)/.test(saveError.message);
    if (!known) console.error(saveError);
    return Response.json(
      { error: known ? saveError.message : "Couldn't send your message. Try again in a moment." },
      { status: known ? 429 : 500, headers: cors },
    );
  }

  // Saved. Now email it; if that fails, the message waits in the table.
  const mail = mailer();
  if (!mail) {
    await admin.from("support_messages").update({ email_error: "Email isn't set up (SMTP_USER, SMTP_PASS)." }).eq("id", id);
    console.error("send-feedback: SMTP_USER and SMTP_PASS aren't set; message saved only.");
    return Response.json({ sent: true }, { headers: cors });
  }
  const email = feedbackEmail(message, details, new Date(), String(id));
  try {
    await mail.transport.sendMail({
      from: mail.from,
      to: Deno.env.get("FEEDBACK_TO")?.trim() || DEFAULT_FEEDBACK_TO,
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
      subject: email.subject,
      text: email.text,
    });
    await admin.from("support_messages").update({ emailed_at: new Date().toISOString() }).eq("id", id);
  } catch (e) {
    console.error(e);
    await admin
      .from("support_messages")
      .update({ email_error: String((e as Error).message ?? e).slice(0, 500) })
      .eq("id", id);
  }
  // The person's part is done either way: the message is saved.
  return Response.json({ sent: true }, { headers: cors });
});
