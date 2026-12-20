// Anyone joins a circle with a code. People without an account are signed in
// anonymously, with no email or password. The invite message carries a link
// (dailypulse://join?code=ABC123) that opens this screen with the code filled in.
//
// The code comes first. Once it checks out, the screen says who sent it and
// what joining means, so someone who didn't choose the app knows what it is.
// The person who checks in sees the name the organizer gave them, filled in.

import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";

import { Button, DeleteAccountButton, ErrorText, Field, LegalLine, Screen, T } from "@/components/ui";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

type Preview = {
  role: "parent" | "child" | "caregiver" | "family";
  circle_name: string;
  organizer_name: string;
  replaces: boolean;
};

const BAD_CODE = "That code didn't work. Check each letter, or ask for a new code. Codes work once and last a week.";

export default function Join() {
  const { session, memberships, refresh, signOut } = useSession();
  const signedInAtStart = useRef(!!session);
  const params = useLocalSearchParams<{ code?: string }>();
  const fromLink = cleanCode(params.code ?? "");
  const [code, setCode] = useState(fromLink.length === 6 ? fromLink : "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    if (code.trim().length !== 6) return setError("Join codes are six letters and numbers.");
    setBusy(true);
    setError(null);
    try {
      if (!session) {
        const { error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError) throw signInError;
      }
      const { data, error: rpcError } = await supabase.rpc("invite_preview", { p_code: code.trim() });
      if (rpcError) throw rpcError;
      if (!data) return setError(BAD_CODE);
      const found = data as Preview;
      setPreview(found);
      setName(found.role === "parent" ? found.circle_name : "");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    if (!name.trim()) return setError("Add your name so your circle knows it's you.");
    setBusy(true);
    setError(null);
    const { data: circleId, error: rpcError } = await supabase.rpc("redeem_invite", {
      p_code: code.trim(),
      p_display_name: name.trim(),
    });
    if (rpcError) {
      setBusy(false);
      return setError(errorMessage(rpcError));
    }
    if (!circleId) {
      setBusy(false);
      setPreview(null);
      return setError(BAD_CODE);
    }
    await refresh();
    setBusy(false);
    // Next: an email, so they can always get back in.
    router.replace("/account?after=join");
  }

  if (!preview) {
    return (
      <Screen>
        <T tone="muted">
          {code.length === 6 && code === fromLink
            ? "Your join code is filled in. Tap Next."
            : "Someone sent you a code to join their DailyPulse circle. Enter it here."}
        </T>
        <Field
          label="Join code"
          hint="6 letters and numbers, from your invite message."
          value={code}
          onChangeText={(v) => setCode(cleanCode(v))}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={6}
          returnKeyType="next"
          onSubmitEditing={check}
        />
        <ErrorText message={error} />
        <Button label="Next" onPress={check} busy={busy} />
        {/* Someone who came here by mistake, or whose code didn't work, can still set it up
            themselves. Only offered while they have no circle, so nobody signs out of one. */}
        {!session || (session.user.is_anonymous && memberships.length === 0) ? (
          <Button
            label="I'm setting it up myself"
            variant="quiet"
            onPress={() => (session ? signOut().then(() => router.push("/sign-in")) : router.replace("/sign-in"))}
            disabled={busy}
          />
        ) : null}
        {signedInAtStart.current ? <DeleteAccountButton onError={setError} /> : null}
      </Screen>
    );
  }

  const checksIn = preview.role === "parent";
  const from = preview.organizer_name;
  // The subscriber checks in themselves, so the circle carries their own name.
  const ownCircle = !checksIn && preview.circle_name.trim().toLowerCase() === from.trim().toLowerCase();

  return (
    <Screen>
      <T variant="title">
        {checksIn
          ? `${from} set up DailyPulse for you`
          : ownCircle
            ? `${from} invited you to their circle`
            : `${from} invited you to look out for ${preview.circle_name}`}
      </T>
      <T tone="muted">
        {checksIn
          ? preview.replaces
            ? `Welcome back. This phone will get your daily check-ins from now on. One tap each day lets ${from} know you're OK.`
            : `Each day you'll get a reminder. One tap, or any photo, lets ${from} know you're OK. It's free for you, with no email or password.`
          : ownCircle
            ? `You'll see ${from}'s daily check-ins and hear if one is missed. ${from} approves you once you join.`
            : `You'll see ${preview.circle_name}'s check-ins and hear if one is missed. ${from} approves you once you join.`}
      </T>
      {checksIn ? (
        <T tone="muted">
          Everyone in your circle sees your check-ins, photos and messages, and is told if you miss one. You can see who
          is in it under My Circle.
        </T>
      ) : null}
      <Field
        label="Your name"
        hint={
          checksIn
            ? "This is how your circle will see you. Change it if you like."
            : "What your circle calls you, like Pat or Grandma."
        }
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        maxLength={60}
        returnKeyType="done"
        onSubmitEditing={join}
      />
      <ErrorText message={error} />
      <LegalLine action="joining" />
      <Button label="Join" onPress={join} busy={busy} />
      <Button
        label="Use a different code"
        variant="quiet"
        onPress={() => {
          setPreview(null);
          setError(null);
        }}
        disabled={busy}
      />
    </Screen>
  );
}

function cleanCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}
