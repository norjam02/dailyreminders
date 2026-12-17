// Sends DailyPulse's emails through the Google Workspace account in
// SMTP_USER. Shared by subscription-notices and revenuecat-webhook.
// Secrets: SMTP_USER, SMTP_PASS, MAIL_FROM (optional; defaults to SMTP_USER),
//          SMTP_HOST and SMTP_PORT (optional; default smtp.gmail.com:465)

import nodemailer from "npm:nodemailer@6";

import { type Email, SUPPORT_EMAIL } from "./notices.ts";

export function mailConfigured(): boolean {
  return !!Deno.env.get("SMTP_USER") && !!Deno.env.get("SMTP_PASS");
}

export function mailer() {
  const user = Deno.env.get("SMTP_USER");
  const pass = Deno.env.get("SMTP_PASS");
  if (!user || !pass) throw new Error("SMTP_USER and SMTP_PASS must be set.");
  // Port 465 (TLS from the start); Supabase blocks 25 and 587.
  return nodemailer.createTransport({
    host: Deno.env.get("SMTP_HOST") ?? "smtp.gmail.com",
    port: Number(Deno.env.get("SMTP_PORT") ?? 465),
    secure: true,
    auth: { user, pass },
  });
}

export function mailFrom(): string {
  return Deno.env.get("MAIL_FROM") ?? `DailyPulse <${Deno.env.get("SMTP_USER")}>`;
}

export async function send(transport: ReturnType<typeof mailer>, to: string, email: Email): Promise<void> {
  await transport.sendMail({
    from: mailFrom(),
    replyTo: SUPPORT_EMAIL,
    to,
    subject: email.subject,
    text: email.text,
    html: email.html,
  });
}
