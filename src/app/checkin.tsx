// The check-in screen: one big thing to do. Check in with a tap, or send any
// photo (take one now or pick one already on the phone), type a message for
// the circle if they like, or put it off once with Later. The choice is theirs each time.

import { File } from "expo-file-system";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";

import { Button, Card, ErrorText, Field, Gap, Icon, icons, NotificationsOffCard, Screen, T } from "@/components/ui";
import { WeekRow } from "@/components/week";
import { errorMessage, useSession } from "@/lib/session";
import { streakDays } from "@/lib/streak";
import { supabase } from "@/lib/supabase";
import { colors, fonts, radius, space } from "@/lib/theme";
import { clockTime, dayInSentence, fullDate, hourLabel } from "@/lib/time";
import type { Checkin, CheckinPlan } from "@/lib/types";

const HOUR = 3_600_000;
// Longest message the person checking in can add. Matches the database.
const MESSAGE_LENGTH = 200;

// Older plans may still carry a mode or photo subject; both are ignored now.
function promptText(plan: CheckinPlan): string {
  if (plan.personal_note?.trim()) return plan.personal_note.trim();
  return "Tap the button, or send any photo you like.";
}

const CONTENT_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/heic": "heic",
  "image/heif": "heic",
  "image/webp": "webp",
  "image/gif": "gif",
};

export default function CheckinScreen() {
  const { session, current, isOrganizer, isActive } = useSession();
  const circleId = current?.circle.id;
  const organizerId = current?.circle.organizer_id;

  const [plan, setPlan] = useState<CheckinPlan | null>(null);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [week, setWeek] = useState<Checkin[]>([]);
  const [myName, setMyName] = useState<string | null>(null);
  const [organizerName, setOrganizerName] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState<"checkin" | "camera" | "library" | "later" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [doneDays, setDoneDays] = useState<Pick<Checkin, "status" | "scheduled_for">[]>([]);
  // Set when they check in on this screen, so the thank-you can celebrate.
  const [justDone, setJustDone] = useState(false);
  // Set when the last refresh couldn't reach the server; the screen keeps what it had.
  const [offline, setOffline] = useState(false);
  // Everyone else in the circle, for a subscriber who checks in themselves: who is waiting
  // for their approval, and whether anyone would hear about a missed check-in yet.
  const [others, setOthers] = useState<{ name: string; status: string }[] | null>(null);

  const load = useCallback(async () => {
    if (!circleId || !session) return;
    // A week back for "This week"; the screen itself only looks at the last 18 hours.
    const from = new Date(Date.now() - 8 * 24 * HOUR).toISOString();
    const to = new Date(Date.now() + 36 * HOUR).toISOString();
    const [planResult, checkinResult, profileResult, streakResult, memberResult] = await Promise.all([
      supabase.from("checkin_plans").select("*").eq("circle_id", circleId).maybeSingle(),
      supabase
        .from("checkins")
        .select("*")
        .eq("circle_id", circleId)
        .gte("scheduled_for", from)
        .lte("scheduled_for", to)
        .order("scheduled_for", { ascending: true }),
      supabase.from("profiles").select("id, display_name").in("id", [session.user.id, organizerId ?? session.user.id]),
      // Done check-ins over the last 60 days, for the "days in a row" line.
      supabase
        .from("checkins")
        .select("status, scheduled_for")
        .eq("circle_id", circleId)
        .eq("status", "done")
        .gte("scheduled_for", new Date(Date.now() - 60 * 24 * HOUR).toISOString()),
      supabase
        .from("circle_members")
        .select("user_id, status, profile:profiles(display_name)")
        .eq("circle_id", circleId)
        .neq("status", "removed")
        .neq("user_id", session.user.id),
    ]);
    // Keep what's on screen if the phone is offline, rather than showing nothing to do.
    const failed = [planResult, checkinResult, profileResult, streakResult, memberResult].find((r) => r.error);
    if (failed) {
      setOffline(true);
      return;
    }
    setOffline(false);
    setDoneDays((streakResult.data as Pick<Checkin, "status" | "scheduled_for">[] | null) ?? []);
    setPlan((planResult.data as CheckinPlan | null) ?? null);
    const rows = (checkinResult.data as Checkin[] | null) ?? [];
    const recent = Date.now() - 18 * HOUR;
    setWeek(rows);
    setCheckins(rows.filter((c) => Date.parse(c.scheduled_for) >= recent));
    const profiles = (profileResult.data ?? []) as { id: string; display_name: string }[];
    setMyName(profiles.find((p) => p.id === session.user.id)?.display_name ?? null);
    setOrganizerName(profiles.find((p) => p.id === organizerId)?.display_name ?? null);
    const memberRows = (memberResult.data ?? []) as unknown as { status: string; profile: { display_name: string } | null }[];
    setOthers(memberRows.map((m) => ({ name: m.profile?.display_name ?? "Someone", status: m.status })));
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
  const who = isOrganizer ? "Your circle" : (organizerName ?? "Your circle");

  async function respond(mode: "button" | "photo", photoPath: string | null = null) {
    if (!open) return;
    const { error: rpcError } = await supabase.rpc("respond_checkin", {
      p_checkin: open.id,
      p_mode: mode,
      p_quick_reply: reply?.trim().replace(/\s+/g, " ") || null,
      p_photo_path: photoPath,
    });
    if (rpcError) throw rpcError;
    setReply(null);
    setJustDone(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    AccessibilityInfo.announceForAccessibility("You checked in. Thank you.");
    await load();
  }

  // "button" checks in with a tap; "camera" and "library" send a photo, any photo.
  async function checkIn(how: "button" | "camera" | "library") {
    if (!open || !circleId) return;
    setBusy(how === "button" ? "checkin" : how);
    setError(null);
    try {
      if (how === "button") {
        await respond("button");
        return;
      }
      let result: ImagePicker.ImagePickerResult;
      if (how === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setError('The camera is off for DailyPulse. You can pick a photo you already have, or tap "Check in".');
          return;
        }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.5 });
      } else {
        // The system photo picker needs no photo-library permission for images.
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.5 });
      }
      if (result.canceled) return;
      const asset = result.assets[0];
      const contentType = asset.mimeType ?? "image/jpeg";
      const extension = CONTENT_TYPES[contentType] ?? "jpg";
      const path = `${circleId}/${open.id}-${Date.now()}.${extension}`;
      const bytes = await new File(asset.uri).bytes();
      const { error: uploadError } = await supabase.storage.from("checkin-photos").upload(path, bytes, { contentType });
      if (uploadError) throw uploadError;
      await respond("photo", path);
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

  const streak = streakDays(doneDays, zone, now);
  const waitingToJoin = (others ?? []).filter((o) => o.status === "pending");

  const times = plan?.times ?? [];
  const nextLine = next
    ? `Your next check-in is ${dayInSentence(next.scheduled_for, zone)} at ${clockTime(next.scheduled_for, zone)}.`
    : times.length && isActive
      ? `Your check-in is at ${times.map(hourLabel).join(" and ")} each day. You'll get a reminder then.`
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

      {offline ? (
        <Card>
          <T variant="heading">Can&apos;t reach DailyPulse right now</T>
          <T tone="muted">Check that the phone has Wi-Fi or a signal, then pull down to try again.</T>
        </Card>
      ) : null}

      {isActive ? <NotificationsOffCard checksIn /> : null}

      {!isOrganizer && !isActive ? (
        <Card tone="attention">
          <T variant="heading">Check-ins are paused</T>
          <T>
            {`You won't get reminders for now, and nobody is told about a missed check-in. ${organizerName ?? "The person who set up your circle"} can start them again.`}
          </T>
        </Card>
      ) : null}

      {/* Someone who skipped adding an email is reminded until they do, because without it a
          lost sign-in can't be undone on this phone. */}
      {session?.user.is_anonymous && !session.user.email ? (
        <Card>
          <T variant="heading">Add your email</T>
          <T tone="muted">So you can always get back in if your phone signs you out or you get a new phone.</T>
          <Button label="Add my email" variant="secondary" onPress={() => router.push("/account")} />
        </Card>
      ) : null}

      {isOrganizer && waitingToJoin.length > 0 ? (
        <Card tone="attention">
          <T variant="heading">
            {waitingToJoin.length === 1
              ? `${waitingToJoin[0].name} is waiting to join`
              : `${waitingToJoin.length} people are waiting to join`}
          </T>
          <T tone="muted">Approve them so they see your check-ins and hear if you miss one.</T>
          <Button label="Review" onPress={() => router.push("/members")} />
        </Card>
      ) : null}

      {isOrganizer && isActive && others && !others.some((o) => o.status === "active") && waitingToJoin.length === 0 ? (
        <Card>
          <T variant="heading">Nobody hears about a missed check-in yet</T>
          <T tone="muted">Invite someone who looks out for you. Once they join, they&apos;ll hear if you miss one.</T>
          <Button label="Invite someone" onPress={() => router.push("/invite")} />
        </Card>
      ) : null}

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
          {open.status === "missed" ? (
            <Card tone="attention">
              <T>Your circle was told you hadn&apos;t checked in yet. Check in now to let them know you&apos;re OK.</T>
            </Card>
          ) : null}

          {/* Optional, typed by the person checking in. Sent with whichever way
              they check in, and shown to the circle. */}
          <Field
            label="Add a message, if you like"
            hint={`Optional, up to ${MESSAGE_LENGTH} characters. Your circle sees it with your check-in. Not for emergencies.`}
            value={reply ?? ""}
            onChangeText={(v) => setReply(v)}
            maxLength={MESSAGE_LENGTH}
            multiline
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
            editable={!busy}
          />

          <BigButton label="Check in" busy={busy === "checkin"} disabled={!!busy} onPress={() => checkIn("button")} />
          <T tone="muted" center>
            Or send a photo, any photo
          </T>
          <Button
            label="Take a photo"
            variant="secondary"
            onPress={() => checkIn("camera")}
            busy={busy === "camera"}
            disabled={!!busy}
          />
          <Button
            label="Choose a photo"
            a11yLabel="Choose a photo you already have"
            variant="secondary"
            onPress={() => checkIn("library")}
            busy={busy === "library"}
            disabled={!!busy}
          />
          <ErrorText message={error} />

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
              <Animated.View
                entering={justDone ? ZoomIn.springify().damping(14) : undefined}
                style={styles.doneDisc}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Text style={styles.doneCheck}>✓</Text>
              </Animated.View>
            </View>
          </View>
          <T variant="title" center>
            You checked in
          </T>
          <T tone="muted" center>
            {clockTime(lastDone.responded_at ?? lastDone.scheduled_for, zone)}. {who} can see it. Thank you.
          </T>
          {streak >= 2 ? (
            <View style={styles.streak} accessible accessibilityLabel={`${streak} days in a row`}>
              <Icon name={icons.streak} size={28} color={colors.checkin} />
              <T variant="heading">{streak} days in a row</T>
            </View>
          ) : null}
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

      <Gap size="lg" />
      {isOrganizer ? <Button label="Check-in settings" variant="secondary" onPress={() => router.push("/plan")} /> : null}
      <Button label="My Circle" variant="secondary" onPress={() => router.push("/members")} />

      <Gap size="lg" />
      <T tone="muted" center>
        This isn&apos;t an emergency service. In an emergency, call 911.
      </T>
    </Screen>
  );
}

// The sunrise: a big orange circle with two soft rings. Condor orange is only
// used here, because white on it is readable at this size and no smaller.
function BigButton({
  label,
  onPress,
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  busy: boolean;
  disabled?: boolean;
}) {
  // It breathes gently to draw the eye, unless the phone asks for reduced motion.
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion || busy) {
      scale.value = withTiming(1);
      return;
    }
    scale.value = withRepeat(withSequence(withTiming(1.03, { duration: 1100 }), withTiming(1, { duration: 1100 })), -1);
  }, [reduceMotion, busy, scale]);
  const breathe = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={[styles.sun, breathe]}>
      <View style={[styles.ringOuter, { backgroundColor: colors.checkinRingOuter }]}>
        <View style={[styles.ringInner, { backgroundColor: colors.checkinRing }]}>
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onPress();
            }}
            disabled={busy || disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ busy, disabled: busy || disabled }}
            style={({ pressed }) => [styles.big, { backgroundColor: pressed ? colors.checkinPressed : colors.checkin }]}
          >
            <Text style={[styles.bigLabel, busy && styles.bigLabelBusy]} maxFontSizeMultiplier={1.2}>
              {busy ? "One moment…" : label}
            </Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const BIG = 232;
const RING = 18;

const styles = StyleSheet.create({
  greeting: { gap: space.xs, marginBottom: space.sm },
  streak: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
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
  bigLabelBusy: { fontSize: 28, lineHeight: 34 },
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
