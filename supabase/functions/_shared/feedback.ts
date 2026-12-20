// Turns a message from the app's "Send feedback or get help" page into the
// email Condor's support inbox gets. Plain text only, so nothing a person
// types can change how the email looks or where it links.

export const FEEDBACK_LENGTH = 2000;

// Where feedback goes. Kept on the server so the address never ships in the
// app; FEEDBACK_TO overrides it without a code change.
export const DEFAULT_FEEDBACK_TO = "support@condorllc.org";

export type FeedbackDetails = {
  name: string | null;
  email: string | null;
  joinedWithCode: boolean;
  circle: string | null;
  role: "organizer" | "checks in" | "looks out" | "waiting to join" | null;
  appVersion: string | null;
  platform: string | null;
  device: string | null;
};

export type FeedbackEmail = { subject: string; text: string; replyTo: string | null };

// Short, single-line text from the app: no line breaks (which could add
// email headers), no control characters, and a length cap.
export function cleanLine(value: unknown, max = 80): string | null {
  if (typeof value !== "string") return null;
  // deno-lint-ignore no-control-regex
  const line = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return line ? line.slice(0, max) : null;
}

// Simple check that an address can safely go in Reply-To.
export function replyAddress(email: string | null): string | null {
  if (!email) return null;
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email) ? email : null;
}

export function feedbackEmail(message: string, d: FeedbackDetails, sentAt: Date, id: string): FeedbackEmail {
  const who = d.name ?? (d.email ? d.email : "Someone");
  const replyTo = replyAddress(d.email);
  const lines = [
    message,
    "",
    "----",
    `From: ${who}`,
    `Email: ${replyTo ?? (d.joinedWithCode ? "none (joined with a code)" : "none")}`,
    `Circle: ${d.circle ?? "not in a circle yet"}${d.role ? ` (${d.role})` : ""}`,
    `App: ${[d.appVersion && `DailyPulse ${d.appVersion}`, d.platform, d.device].filter(Boolean).join(", ") || "unknown"}`,
    `Sent: ${sentAt.toISOString()}`,
    `Reference: ${id}`,
    "",
    replyTo
      ? "Reply to this email to answer them."
      : "They have no email on their account, so a reply won't reach them unless their message says how to.",
  ];
  return {
    subject: `DailyPulse feedback from ${cleanLine(who, 60) ?? "someone"}`,
    text: lines.join("\n"),
    replyTo,
  };
}
