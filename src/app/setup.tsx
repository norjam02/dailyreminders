// The organizer creates the circle, either for themselves or for someone they
// care for. The organizer is the subscriber.

import { router } from "expo-router";
import { useState } from "react";

import { Button, Choice, ErrorText, Field, Screen, Section, DeleteAccountButton, SignOutButton, T } from "@/components/ui";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import type { MemberRole } from "@/lib/types";

// Only two choices matter: checking in yourself, or looking out for someone
// else. Every non-parent role works the same, so "Someone I care for" is
// stored as family.
const ROLES: { role: MemberRole; label: string; description: string }[] = [
  { role: "family", label: "Someone else", description: "They check in each day on their own phone, and you get the alerts." },
  { role: "parent", label: "Me", description: "You check in each day, and the people you invite hear if you miss one." },
];

export default function Setup() {
  const { refresh } = useSession();
  const [role, setRole] = useState<MemberRole | null>(null);
  const [parentName, setParentName] = useState("");
  const [yourName, setYourName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const forMyself = role === "parent";

  async function create() {
    if (!role) {
      setError("Choose who the check-ins are for.");
      return;
    }
    if (!yourName.trim() || (!forMyself && !parentName.trim())) {
      setError(forMyself ? "Add your name to continue." : "Add both names to continue.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("create_circle", {
      p_name: forMyself ? yourName.trim() : parentName.trim(),
      p_display_name: yourName.trim(),
      p_role: role,
    });
    if (rpcError) {
      setBusy(false);
      return setError(errorMessage(rpcError));
    }
    await refresh();
    setBusy(false);
    router.replace("/plan");
  }

  return (
    <Screen>
      <T tone="muted">
        A circle is one person who checks in each day and the people who look out for them. You&apos;ll manage it and
        pay for it, and nobody else needs to.
      </T>
      <Button
        label="I was sent a join code instead"
        variant="quiet"
        onPress={() => router.push("/join")}
        disabled={busy}
      />
      <Section title="Who will check in each day?">
        {ROLES.map((r) => (
          <Choice
            key={r.role}
            label={r.label}
            description={r.description}
            selected={role === r.role}
            onPress={() => setRole(r.role)}
          />
        ))}
      </Section>
      {role && !forMyself ? (
        <Field
          label="Their name"
          hint="What their circle calls them, like Sam or Grandpa Joe."
          value={parentName}
          onChangeText={setParentName}
          autoCapitalize="words"
          maxLength={60}
        />
      ) : null}
      {role ? (
        <Field
          label="Your name"
          hint={forMyself ? "How you'll appear to your circle." : "How you'll appear to them and their circle."}
          value={yourName}
          onChangeText={setYourName}
          autoCapitalize="words"
          autoComplete="name"
          maxLength={60}
        />
      ) : null}
      {role && (forMyself ? yourName.trim() : parentName.trim()) ? (
        <T tone="muted">
          {forMyself
            ? "You'll check in each day. The people you invite hear if you miss one."
            : `${parentName.trim()} will check in each day. You'll get the alerts.`}
        </T>
      ) : null}
      <ErrorText message={error} />
      <Button label="Create the circle" onPress={create} busy={busy} />
      <Button label="Send feedback or get help" variant="quiet" onPress={() => router.push("/feedback")} disabled={busy} />
      {/* Kept out of the way on a first visit, where nobody needs them. */}
      {accountOpen ? (
        <>
          <SignOutButton disabled={busy} />
          <DeleteAccountButton onError={setError} />
        </>
      ) : (
        <Button label="Sign out or delete account" variant="quiet" onPress={() => setAccountOpen(true)} disabled={busy} />
      )}
    </Screen>
  );
}
