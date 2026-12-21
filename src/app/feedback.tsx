// Send feedback or get help: one box for a message, sent through our server
// to Condor's support inbox. The inbox address stays on the server, so it
// isn't shown here or shipped in the app. Reached from My Circle, and from
// the setup and waiting screens for people who aren't in a circle yet.

import Constants from "expo-constants";
import * as Device from "expo-device";
import { router } from "expo-router";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { useState } from "react";
import { Platform } from "react-native";

import { Button, Card, ErrorText, Field, Screen, T } from "@/components/ui";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

// Matches the limit the server checks.
const MESSAGE_LENGTH = 2000;

function appDetails() {
  return {
    appVersion: Constants.expoConfig?.version ?? null,
    platform: `${Platform.OS === "ios" ? "iOS" : Platform.OS === "android" ? "Android" : Platform.OS} ${Platform.Version}`,
    device: Device.modelName ?? null,
  };
}

// The server answers with a message written for the person, such as the
// limit on how many can be sent; show it when there is one.
async function sendError(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    if (body && typeof body.error === "string") return body.error;
    return "Couldn't send your message. Try again in a moment.";
  }
  return errorMessage(error);
}

export default function Feedback() {
  const { session } = useSession();
  const email = session?.user.email || null;

  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return (
      <Screen>
        <T>Sign in or join a circle first, then you can send us a message from here.</T>
      </Screen>
    );
  }

  async function send() {
    if (!message.trim()) return setError("Write a message first.");
    setBusy(true);
    setError(null);
    const { error: sendFailure } = await supabase.functions.invoke("send-feedback", {
      body: { message: message.trim(), ...appDetails() },
    });
    setBusy(false);
    if (sendFailure) return setError(await sendError(sendFailure));
    setSent(true);
  }

  if (sent) {
    return (
      <Screen>
        <Card tone="done">
          <T variant="heading">Thanks, we got your message</T>
          <T>
            {email
              ? "If you asked us something, we'll reply by email."
              : "If you asked us something and included a way to reach you, we'll be in touch."}
          </T>
        </Card>
        <Button label="Done" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <T tone="muted">
        Tell us what's working, what isn't, or what you need help with.
      </T>
      <Field
        label="Your message"
        // People who joined with a code have no sign-in email: ask them for a way to reply.
        hint={email ? undefined : "If you'd like an answer, include your email address or phone number in your message."}
        value={message}
        onChangeText={(text) => {
          setMessage(text);
          if (error) setError(null);
        }}
        maxLength={MESSAGE_LENGTH}
        multiline
        tall
      />
      <T variant="small" tone="muted">
        We add your name, your sign-in email if you have one, your circle and your part in it, and your app version,
        phone model and system version, so we can help faster. DailyPulse is not an
        emergency service. In an emergency, call 911.
      </T>
      <ErrorText message={error} />
      <Button label="Send" onPress={send} busy={busy} disabled={!message.trim()} />
    </Screen>
  );
}
