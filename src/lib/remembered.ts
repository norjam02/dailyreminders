// What this phone remembers about the last circle it was signed in to, so that someone who
// is signed out without meaning to (the app was closed mid-refresh, or the server ended the
// session) sees how to get back in, instead of a welcome screen for a brand-new person.
// Kept in the same local storage as the sign-in. Cleared when someone signs out on purpose.

const KEY = "dailypulse.lastCircle";

export type Remembered = {
  // The circle's name, which is the name of the person who checks in.
  circleName: string;
  // They added an email, so they can sign back in with a code sent to it.
  hasEmail: boolean;
  // They check in, rather than look out for someone.
  checksIn: boolean;
};

export function rememberCircle(value: Remembered): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Nothing to do: this only improves a message.
  }
}

export function lastCircle(): Remembered | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Remembered>;
    if (typeof parsed.circleName !== "string") return null;
    return { circleName: parsed.circleName, hasEmail: !!parsed.hasEmail, checksIn: !!parsed.checksIn };
  } catch {
    return null;
  }
}

export function forgetCircle(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Ignore.
  }
}
