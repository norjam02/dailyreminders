// Your sign-in. Someone who joined with a code has no email or password, so if the phone
// ever forgets them they can't get back in on their own. Here they add an email: we send a
// code to it, and once they type it, that email signs them back in to the same account,
// with the same circle, history and alerts.
//
// Required for people who look out for someone (they're here to get alerts, and must be
// able to keep getting them); strongly suggested, and skippable, for the person who checks
// in, who may not have an email.

import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";

import { Button, Card, ErrorText, Field, Screen, T } from "@/components/ui";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Account() {
  const { session, current, refresh } = useSession();
  const params = useLocalSearchParams<{ after?: string }>();
  const afterJoin = params.after === "join";
  const checksIn = current?.role === "parent";
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existing = session?.user.email ?? null;

  function next() {
    router.replace("/");
  }

  async function sendCode(): Promise<void> {
    const address = email.trim().toLowerCase();
    if (!EMAIL.test(address)) return setError("Enter an email address, like name@example.com.");
    setBusy(true);
    setError(null);
    const { data, error: updateError } = await supabase.auth.updateUser({ email: address });
    setBusy(false);
    if (updateError) {
      // The adult child sometimes sets up a parent's phone and types their own email.
      if (/already (been )?registered|already exists|email_exists/i.test(updateError.message)) {
        return setError(
          "That email already has its own DailyPulse account. Use an email that's only yours, so each person can sign in on their own phone.",
        );
      }
      return setError(errorMessage(updateError));
    }
    // A project that doesn't ask new emails to be confirmed saves it straight away.
    if (data.user?.email?.toLowerCase() === address) {
      await refresh().catch(() => {});
      AccessibilityInfo.announceForAccessibility("Email added.");
      return next();
    }
    setSentTo(address);
    AccessibilityInfo.announceForAccessibility(`Code sent to ${address}. Check your email.`);
  }

  async function verify(): Promise<void> {
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: sentTo, token: code.trim(), type: "email_change" });
    if (verifyError) {
      setBusy(false);
      return setError("That code didn't work. Check the newest email, or send a new code.");
    }
    await refresh().catch(() => {});
    setBusy(false);
    AccessibilityInfo.announceForAccessibility("Email added.");
    next();
  }

  if (!session) return <Redirect href="/" />;

  if (existing) {
    return (
      <Screen>
        <Card tone="done">
          <T variant="heading">You sign in with {existing}</T>
          <T>If you&apos;re ever signed out, tap &quot;Sign in with my email&quot; on the first screen and we&apos;ll send a code there.</T>
        </Card>
        <Button label="Done" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : next())} />
      </Screen>
    );
  }

  if (sentTo) {
    return (
      <Screen>
        <T tone="muted">We sent a code to {sentTo}. It can take a minute to arrive. Check your junk or spam folder too.</T>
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
        <Button label="Save my email" onPress={verify} busy={busy} disabled={code.trim().length < 6} />
        <Button label="Send a new code" variant="quiet" onPress={sendCode} disabled={busy} />
        <Button
          label="Use a different email"
          variant="quiet"
          onPress={() => {
            setSentTo(null);
            setCode("");
            setError(null);
          }}
          disabled={busy}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <T variant="title">{afterJoin ? "One last step" : "Add your email"}</T>
      <T tone="muted">
        {checksIn
          ? "Add your email so you can always get back in. If your phone ever signs you out, or you get a new phone, we send a code to this email and your check-ins carry on."
          : "Add your email so you keep getting alerts. If your phone ever signs you out, or you get a new phone, we send a code to this email and you're straight back in."}
      </T>
      <T tone="muted" variant="small">
        We only use it to sign you in and to answer you if you write to us. Nobody in your circle sees it.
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
        onSubmitEditing={sendCode}
      />
      <ErrorText message={error} />
      <Button label="Email me a code" onPress={sendCode} busy={busy} />
      {checksIn ? (
        <Button label={afterJoin ? "Skip for now" : "Not now"} variant="quiet" onPress={next} disabled={busy} />
      ) : null}
    </Screen>
  );
}
