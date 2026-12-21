// The organizer makes a one-time join code and shares it. The message differs for the person who
// checks in, who didn't choose the app and may never have heard of it.

import * as Clipboard from "expo-clipboard";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { AccessibilityInfo, Share, StyleSheet, Text } from "react-native";

import { Button, Card, Choice, ErrorText, Screen, Section, T } from "@/components/ui";
import { DOWNLOAD_URL } from "@/lib/links";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { colors, fonts } from "@/lib/theme";
import type { MemberRole } from "@/lib/types";

export default function Invite() {
  const { current, isOrganizer, isActive, memberLimit } = useSession();
  const circleId = current?.circle.id;
  const parentName = current?.circle.name ?? "them";
  const isParent = current?.role === "parent";

  // Null until the member list loads, so the choices never show for the wrong situation.
  const [hasParent, setHasParent] = useState<boolean | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // The person who checks in, when it isn't the organizer: they may need a new code for a new phone.
  const [checker, setChecker] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [role, setRole] = useState<MemberRole | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!circleId) return;
      supabase
        .from("circle_members")
        .select("user_id, role, profile:profiles(display_name)")
        .eq("circle_id", circleId)
        .neq("status", "removed")
        .then(({ data, error: loadError }) => {
          if (loadError) {
            setLoadFailed(true);
            return;
          }
          setLoadFailed(false);
          const people = (data ?? []) as unknown as {
            user_id: string;
            role: MemberRole;
            profile: { display_name: string } | null;
          }[];
          setCount(people.length);
          const parent = people.find((p) => p.role === "parent");
          setHasParent(!!parent);
          setChecker(parent && current?.role !== "parent" ? parent.profile?.display_name ?? parentName : null);
          setRole((r) => r ?? (!parent ? "parent" : people.length < memberLimit ? "family" : parent.user_id !== current?.circle.organizer_id ? "parent" : null));
        });
    }, [circleId, current?.role, current?.circle.organizer_id, parentName, memberLimit]),
  );

  if (!isOrganizer || !circleId) {
    return (
      <Screen>
        <T>Only the person who set up this circle can invite people.</T>
      </Screen>
    );
  }

  if (!isActive) {
    return (
      <Screen>
        <T variant="heading">Subscribe to invite people</T>
        <T tone="muted">Your settings are saved. Inviting caregivers, support workers, family, and friends starts once your circle is active.</T>
        <Button label="See plans" onPress={() => router.replace("/subscribe")} />
      </Screen>
    );
  }

  if (count >= memberLimit && !code && !checker) {
    return (
      <Screen>
        <T variant="heading">Your circle is full</T>
        <T tone="muted">
          It has {count} of {memberLimit} people, counting anyone waiting to be approved.
        </T>
        {memberLimit < 10 ? (
          <Button label="Make room for up to 10" onPress={() => router.push("/subscribe?upgrade=1")} />
        ) : (
          <T>Circles hold up to 10 people. Remove someone in My Circle to make room.</T>
        )}
        <Button label="My Circle" variant="secondary" onPress={() => router.replace("/members")} />
      </Screen>
    );
  }

  if (loadFailed) {
    return (
      <Screen>
        <T variant="heading">Can&apos;t reach DailyPulse right now</T>
        <T tone="muted">Check that the phone has Wi-Fi or a signal, then go back and open Invite again.</T>
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }
  if (hasParent === null) return <Screen>{null}</Screen>;

  const full = count >= memberLimit;
  const options: { role: MemberRole; label: string; description: string }[] = [
    ...(!hasParent
      ? [{ role: "parent" as const, label: parentName, description: "The person who checks in each day." }]
      : checker
        ? [
            {
              role: "parent" as const,
              label: `A new code for ${checker}`,
              description: `For a new phone, or if ${checker} signed out. Their old phone stops getting check-ins once this code is used.`,
            },
          ]
        : []),
    ...(full
      ? []
      : [
          {
      role: "family" as const,
      label: isParent ? "Someone who looks out for you" : `Someone who looks out for ${parentName}`,
      description: "A caregiver, support worker, friend, or family member. They see check-ins and hear if one is missed.",
          },
        ]),
  ];

  async function makeCode() {
    if (!role || !circleId) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    const { data, error: rpcError } = await supabase.rpc("create_invite", { p_circle: circleId, p_role: role });
    setBusy(false);
    if (rpcError) return setError(errorMessage(rpcError));
    setCode(data as string);
    AccessibilityInfo.announceForAccessibility(`Your code is ${(data as string).split("").join(" ")}. Share it next.`);
  }

  const getApp = DOWNLOAD_URL
    ? `1. Get the free DailyPulse app: ${DOWNLOAD_URL}`
    : "1. Get the free DailyPulse app from the App Store or Google Play.";
  // The code sits on its own line, so it's easy to find when switching between apps.
  const toJoin = code ? `2. Open it, tap "I was sent a join code", and type this code:\n${code}` : "";
  const forChecker = role === "parent";
  const checkerName = checker ?? parentName;
  const message = !code
    ? ""
    : forChecker
      ? [
          checker
            ? `Hi ${checkerName}, here's a new DailyPulse code so your check-ins come to this phone.`
            : `Hi ${checkerName}, I set up DailyPulse so I know you're OK each day. It's free for you, with no account or password.`,
          "",
          getApp,
          toJoin,
          "",
          "You'll get a reminder at your check-in time. One tap tells us you're OK.",
          "",
          "The code works once and lasts a week.",
        ].join("\n")
      : [
          // When the subscriber checks in themselves, the message is in their own voice.
          isParent
            ? "I've started using DailyPulse to check in each day, and I'd like you in my circle. You'll see my check-ins and hear if I miss one."
            : `I've set up DailyPulse for ${parentName}, and I'd like you in the circle. You'll see their daily check-ins and hear if one is missed.`,
          "",
          getApp,
          toJoin,
          "",
          "I'll approve you once you join.",
          "",
          "The code works once and lasts a week.",
        ].join("\n");

  if (code) {
    return (
      <Screen>
        <T tone="muted">
          {forChecker
            ? `Send this to ${checkerName}. The message says how to get the app and enter the code. It works once and lasts a week.`
            : "Send this to the person joining. The message says how to get the app and enter the code. It works once and lasts a week."}
        </T>
        <Card>
          <Text
            style={styles.code}
            accessibilityLabel={`Code ${code.split("").join(" ")}`}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.6}
          >
            {code}
          </Text>
        </Card>
        <Button label="Share the code" onPress={() => Share.share({ message })} />
        <Button
          label={copied ? "Copied" : "Copy the message"}
          variant="secondary"
          onPress={async () => {
            await Clipboard.setStringAsync(message);
            setCopied(true);
            AccessibilityInfo.announceForAccessibility("Message copied");
          }}
        />
        <T tone="muted">
          {forChecker
            ? checker
              ? `Check-ins move to ${checkerName}'s new phone as soon as they use the code, and you'll get a notification.`
              : `${checkerName} is in as soon as they use the code, and you'll get a notification. Daily check-ins start at the next time you picked.`
            : "You'll get a notification when they join, and you approve them under My Circle."}
        </T>
        <Button label="Done" variant="secondary" onPress={() => router.back()} />
        <Button
          label="Make another code"
          variant="quiet"
          onPress={() => {
            setCode(null);
            setRole(full ? role : "family");
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <Section title="Who are you inviting?">
        {options.map((o) => (
          <Choice
            key={o.role}
            label={o.label}
            description={o.description}
            selected={role === o.role}
            onPress={() => setRole(o.role)}
          />
        ))}
      </Section>
      <ErrorText message={error} />
      <Button label="Make a join code" onPress={makeCode} busy={busy} disabled={!role} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  code: {
    fontFamily: fonts.bold,
    fontSize: 44,
    lineHeight: 56,
    letterSpacing: 6,
    color: colors.ink,
    textAlign: "center",
  },
});
