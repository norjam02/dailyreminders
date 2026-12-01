// The parent's screen: one big thing to do. Check in with a tap, a photo, or a
// selfie, add a friendly reply if they like, or put it off once with Later.

import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, AppState, Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Card, Chip, Chips, ErrorText, Gap, Screen, T } from "@/components/ui";
import { WeekRow } from "@/components/week";
import { errorMessage, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { colors, fonts, radius, space } from "@/lib/theme";
import { clockTime, dayInSentence, fullDate } from "@/lib/time";
import type { Checkin, CheckinMode, CheckinPlan } from "@/lib/types";

const HOUR = 3_600_000;

function promptText(plan: CheckinPlan): string {
  if (plan.personal_note?.trim()) return plan.personal_note.trim();
  if (plan.mode === "selfie" || (plan.mode === "photo" && plan.photo_prompt === "a selfie")) return "Send a quick selfie.";
  if (plan.mode === "photo") return `Send a photo: ${plan.photo_prompt ?? "anything you like"}.`;
  return "Tap the button to say hello.";
}

export default function CheckinScreen() {
  const { session, current, isOrganizer, isActive, signOut } = useSession();
  const circleId = current?.circle.id;
  const organizerId = current?.circle.organizer_id;

  const [plan, setPlan] = useState<CheckinPlan | null>(null);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [week, setWeek] = useState<Checkin[]>([]);
  const [myName, setMyName] = useState<string | null>(null);
  const [organizerName, setOrganizerName] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState<"checkin" | "later" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    if (!circleId || !session) return;
    // A week back for "This week"; the screen itself only looks at the last 18 hours.
    const from = new Date(Date.now() - 8 * 24 * HOUR).toISOString();
    const to = new Date(Date.now() + 36 * HOUR).toISOString();
    const [planResult, checkinResult, profileResult] = await Promise.all([
      supabase.from("checkin_plans").select("*").eq("circle_id", circleId).maybeSingle(),
      supabase
        .from("checkins")
        .select("*")
        .eq("circle_id", circleId)
        .gte("scheduled_for", from)
        .lte("scheduled_for", to)
        .order("scheduled_for", { ascending: true }),
      supabase.from("profiles").select("id, display_name").in("id", [session.user.id, organizerId ?? session.user.id]),
    ]);
    setPlan((planResult.data as CheckinPlan | null) ?? null);
    const rows = (checkinResult.data as Checkin[] | null) ?? [];
    const recent = Date.now() - 18 * HOUR;
    setWeek(rows);
    setCheckins(rows.filter((c) => Date.parse(c.scheduled_for) >= recent));
    const profiles = (profileResult.data ?? []) as { id: string; display_name: string }[];
    setMyName(profiles.find((p) => p.id === session.user.id)?.display_name ?? null);
    setOrganizerName(profiles.find((p) => p.id === organizerId)?.display_name ?? null);
    setNow(Date.now());
  }, [circleId, organizerId, session]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  // Stay current: every minute, and whenever the app comes back to the front.
  useEffect(() => {
    const timer = setInterval(() => load().catch(() => {}), 60_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") load().catch(() => {});
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [load]);

  const zone = plan?.timezone ?? "America/Chicago";
  const lastDone = [...checkins].reverse().find((c) => c.status === "done");
  const open = checkins
    .filter(
      (c) =>
        (c.status === "pending" && Date.parse(c.scheduled_for) <= now) ||
        // A missed check-in can still be answered late, for six hours.
        (c.status === "missed" && now - Date.parse(c.scheduled_for) < 6 * HOUR),
    )
    .filter((c) => !lastDone || Date.parse(c.scheduled_for) > Date.parse(lastDone.scheduled_for))
    .at(-1);
  const next = checkins.find((c) => c.status === "pending" && Date.parse(c.scheduled_for) > now);
  const wantsSelfie = plan?.mode === "selfie" || plan?.photo_prompt === "a selfie";
  const who = isOrganizer ? "Your circle" : (organizerName ?? "Your circle");

  async function respond(mode: CheckinMode, photoPath: string | null = null) {
    if (!open) return;
    const { error: rpcError } = await supabase.rpc("respond_checkin", {
      p_checkin: open.id,
      p_mode: mode,
      p_quick_reply: reply,
      p_photo_path: photoPath,
    });
    if (rpcError) throw rpcError;
    setReply(null);
    AccessibilityInfo.announceForAccessibility("You checked in. Thank you.");
    await load();
  }

  async function checkIn(mode: CheckinMode) {
    if (!open || !circleId) return;
    setBusy("checkin");
    setError(null);
    try {
      if (mode === "button") {
        await respond("button");
        return;
      }
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError('The camera is off for DailyPulse. You can still check in: tap "Just check in" below.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.5,
        cameraType: wantsSelfie ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const contentType = asset.mimeType ?? "image/jpeg";
      const extension = contentType === "image/png" ? "png" : contentType === "image/heic" ? "heic" : "jpg";
      const path = `${circleId}/${open.id}-${Date.now()}.${extension}`;
      const bytes = await new File(asset.uri).bytes();
      const { error: uploadError } = await supabase.storage.from("checkin-photos").upload(path, bytes, { contentType });
      if (uploadError) throw uploadError;
      await respond(mode, path);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function later() {
    if (!open) return;
    setBusy("later");
    setError(null);
    const { error: rpcError } = await supabase.rpc("snooze_checkin", { p_checkin: open.id });
    setBusy(null);
    if (rpcError) return setError(errorMessage(rpcError));
    await load();
  }

  const nextLine = next
    ? `Your next check-in is ${dayInSentence(next.scheduled_for, zone)} at ${clockTime(next.scheduled_for, zone)}.`
    : null;

  return (
    <Screen topInset onRefresh={() => load()} refreshing={false}>
      <View style={styles.greeting}>
        <T variant="display" center>
          {myName ? `Hi, ${myName}` : "Hi there"}
        </T>
        <T tone="muted" center>
          {fullDate(zone)}
        </T>
      </View>

      {isOrganizer && !isActive ? (
        <Card tone="attention">
          <T variant="heading">Your circle isn&apos;t active yet</T>
          <T>Subscribe to start your daily check-ins and invite the people who look out for you.</T>
          <Button label="See plans" onPress={() => router.push("/subscribe")} />
        </Card>
      ) : null}

      {open && plan ? (
        <>
          <T variant="title" center>
            Time to say hello
          </T>
          <T center>{promptText(plan)}</T>

          {plan.quick_replies.length > 0 ? (
            <View style={styles.replies}>
              <T variant="small" tone="muted" center>
                Add a message, if you like
              </T>
              <Chips center>
                {plan.quick_replies.map((r) => (
                  <Chip key={r} label={r} single selected={reply === r} onPress={() => setReply(reply === r ? null : r)} />
                ))}
              </Chips>
              {reply ? (
                <T variant="small" tone="muted" center>
                  &ldquo;{reply}&rdquo; will be sent when you check in.
                </T>
              ) : null}
            </View>
          ) : null}

          <BigButton
            label={plan.mode === "button" ? "Check in" : wantsSelfie ? "Take a selfie" : "Take a photo"}
            busy={busy === "checkin"}
            onPress={() => checkIn(plan.mode)}
          />
          <ErrorText message={error} />

          {plan.mode !== "button" ? (
            <Button
              label="Can't take a picture today? Just check in"
              variant="quiet"
              onPress={async () => {
                setBusy("checkin");
                setError(null);
                try {
                  await respond("button");
                } catch (e) {
                  setError(errorMessage(e));
                } finally {
                  setBusy(null);
                }
              }}
              disabled={!!busy}
            />
          ) : null}

          {open.status === "pending" && !open.snoozed_until ? (
            <Button label="Remind me in 30 minutes" variant="secondary" onPress={later} busy={busy === "later"} disabled={!!busy} />
          ) : open.snoozed_until && Date.parse(open.snoozed_until) > now ? (
            <T tone="muted" center>
              Reminders are paused until {clockTime(open.snoozed_until, zone)}.
            </T>
          ) : null}
        </>
      ) : lastDone && Date.now() - Date.parse(lastDone.scheduled_for) < 12 * HOUR ? (
        <>
          <View style={styles.sun}>
            <View style={[styles.ringOuter, { backgroundColor: colors.doneRing }]}>
              <View style={styles.doneDisc} accessible accessibilityLabel="You checked in">
                <Text style={styles.doneCheck}>✓</Text>
              </View>
            </View>
          </View>
          <T variant="title" center>
            You checked in
          </T>
          <T tone="muted" center>
            {clockTime(lastDone.responded_at ?? lastDone.scheduled_for, zone)}. {who} can see it. Thank you.
          </T>
          {nextLine ? (
            <Card>
              <T variant="heading">Nothing to do right now</T>
              <T tone="muted">{nextLine}</T>
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <Gap />
          <Card>
            <T variant="heading">Nothing to do right now</T>
            <T tone="muted">
              {nextLine ??
                (isOrganizer ? "Choose your check-in times in Check-in settings." : `${who} hasn't set up check-in times yet.`)}
            </T>
          </Card>
        </>
      )}

      {plan ? <WeekRow checkins={week} zone={zone} /> : null}

      {isOrganizer ? (
        <>
          <Gap size="lg" />
          <Button label="Check-in settings" variant="secondary" onPress={() => router.push("/plan")} />
          <Button label="My Circle" variant="secondary" onPress={() => router.push("/members")} />
          <Button label="Sign out" variant="quiet" onPress={signOut} />
        </>
      ) : null}

      <Gap size="lg" />
      <T tone="muted" center>
        This isn&apos;t an emergency service. In an emergency, call 911.
      </T>
    </Screen>
  );
}

// The sunrise: a big orange circle with two soft rings. Condor orange is only
// used here, because white on it is readable at this size and no smaller.
function BigButton({ label, onPress, busy }: { label: string; onPress: () => void; busy: boolean }) {
  return (
    <View style={styles.sun}>
      <View style={[styles.ringOuter, { backgroundColor: colors.checkinRingOuter }]}>
        <View style={[styles.ringInner, { backgroundColor: colors.checkinRing }]}>
          <Pressable
            onPress={onPress}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ busy }}
            style={({ pressed }) => [styles.big, { backgroundColor: pressed ? colors.checkinPressed : colors.checkin }]}
          >
            <Text style={styles.bigLabel} maxFontSizeMultiplier={1.2}>
              {busy ? "One moment…" : label}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const BIG = 232;
const RING = 18;

const styles = StyleSheet.create({
  greeting: { gap: space.xs, marginBottom: space.sm },
  replies: { gap: space.xs, alignItems: "center" },
  sun: { alignItems: "center", marginVertical: space.lg },
  ringOuter: { padding: RING, borderRadius: BIG },
  ringInner: { padding: RING, borderRadius: BIG },
  big: {
    width: BIG,
    height: BIG,
    borderRadius: BIG / 2,
    alignItems: "center",
    justifyContent: "center",
    padding: space.lg,
  },
  bigLabel: { fontFamily: fonts.bold, fontSize: 40, lineHeight: 46, color: colors.onPrimary, textAlign: "center" },
  doneDisc: {
    width: 196,
    height: 196,
    borderRadius: 98,
    backgroundColor: colors.done,
    alignItems: "center",
    justifyContent: "center",
  },
  doneCheck: { fontFamily: fonts.bold, fontSize: 88, lineHeight: 100, color: colors.onPrimary },
});
