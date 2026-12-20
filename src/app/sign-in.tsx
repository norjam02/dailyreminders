// Organizers sign in with a code emailed to them. No password.
//
// One exception: App Store and Google Play reviewers can't read our emails,
// so the review account (EXPO_PUBLIC_REVIEW_EMAIL) signs in with a password
// set in the Supabase dashboard. Everyone else only ever sees the code.

import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";

import { Button, ErrorText, Field, LegalLine, Screen, T } from "@/components/ui";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

const SUPPORT_EMAIL = "support@condorllc.org";
const REVIEW_EMAIL = process.env.EXPO_PUBLIC_REVIEW_EMAIL?.trim().toLowerCase() || null;

export default function SignIn() {
  const { refresh } = useSession();
  // Coming back: sign in to an account that already exists, never make a new empty one.
  const back = useLocalSearchParams<{ back?: string }>().back === "1";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // True once a code is on its way.
  async function sendCode(): Promise<boolean> {
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Enter an email address, like name@example.com.");
      return false;
    }
    setError(null);
    if (REVIEW_EMAIL && address === REVIEW_EMAIL) {
      setSentTo(address);
      return true;
    }
    setBusy(true);
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: !back },
    });
    setBusy(false);
    if (sendError) {
      setError(
        back && /signups? not allowed|user not found|otp_disabled/i.test(sendError.message)
          ? "We couldn't find a DailyPulse account with that email. Check the spelling, or ask the person who set up your circle for a new code."
          : errorMessage(sendError),
      );
      return false;
    }
    setSentTo(address);
    AccessibilityInfo.announceForAccessibility(`Code sent to ${address}. Check your email.`);
    return true;
  }

  async function verify() {
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: sentTo, token: code.trim(), type: "email" });
    if (verifyError) {
      setBusy(false);
      return setError("That code didn't work. Check the latest email, or send a new code.");
    }
    await refresh();
    setBusy(false);
    router.replace("/");
  }

  async function signInForReview() {
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: sentTo, password });
    if (signInError) {
      setBusy(false);
      return setError("That password didn't work.");
    }
    await refresh();
    setBusy(false);
    router.replace("/");
  }

  if (!sentTo) {
    return (
      <Screen>
        <T tone="muted">
          {back
            ? "Enter the email you use with DailyPulse and we'll send you a code to sign back in. No password needed."
            : "Let's get started setting up your own DailyPulse. It only takes a few minutes, and you can set it up for yourself or for someone you care about. Enter your email and we'll send you a code to sign in. No password needed."}
        </T>
        <Field
          label="Your email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={() => sendCode()}
        />
        <ErrorText message={error} />
        <Button label="Email me a code" onPress={() => sendCode()} busy={busy} />
        <LegalLine action="continuing" />
        <Button label="I was sent a join code" variant="quiet" onPress={() => router.replace("/join")} disabled={busy} />
      </Screen>
    );
  }

  if (REVIEW_EMAIL && sentTo === REVIEW_EMAIL) {
    return (
      <Screen>
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={signInForReview}
        />
        <ErrorText message={error} />
        <Button label="Sign in" onPress={signInForReview} busy={busy} disabled={!password} />
        <Button label="Use a different email" variant="quiet" onPress={() => setSentTo(null)} disabled={busy} />
      </Screen>
    );
  }

  return (
    <Screen>
      <T tone="muted">We sent a code to {sentTo}. It can take a minute to arrive.</T>
      <Field
        label="Code from the email"
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, ""))}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={10}
        returnKeyType="done"
        onSubmitEditing={verify}
      />
      <ErrorText message={error} />
      <Button label="Sign in" onPress={verify} busy={busy} disabled={code.trim().length < 6} />
      {resent ? <T tone="muted">We sent a new code. Use the one in the newest email.</T> : null}
      <Button
        label="Send a new code"
        variant="quiet"
        onPress={async () => {
          setResent(false);
          setResent(await sendCode());
        }}
        disabled={busy}
      />
      <Button label="Use a different email" variant="quiet" onPress={() => setSentTo(null)} disabled={busy} />
      {/* Before sign-in the help form can't be reached, so the address is here. */}
      <T tone="muted" variant="small">
        No email after a few minutes? Check your junk or spam folder, or write to {SUPPORT_EMAIL} for help.
      </T>
    </Screen>
  );
}
