// "This week": the last seven days of check-ins as a row of dots, on both the
// check-in screen and the circle's home. Tap a day to see what happened.
//
// Each state differs in shape, not just color: a filled navy dot with a
// check for checked in, a dashed outline for missed, a plain outline for
// not yet, and a small dot for nothing scheduled. Today has an orange ring.

import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { T } from "@/components/ui";
import { colors, fonts, space } from "@/lib/theme";
import { clockTime, dayKey, recentDays } from "@/lib/time";
import type { Checkin } from "@/lib/types";

type DayState = "done" | "missed" | "waiting" | "none";

const STATE_WORDS: Record<DayState, string> = {
  done: "checked in",
  missed: "missed",
  waiting: "not yet",
  none: "nothing scheduled",
};

function stateOf(rows: Checkin[]): DayState {
  if (rows.length === 0) return "none";
  // A miss matters most to the circle, even if another check-in that day came in.
  if (rows.some((c) => c.status === "missed")) return "missed";
  if (rows.every((c) => c.status === "done")) return "done";
  return "waiting";
}

export function WeekRow({
  checkins,
  zone,
  name,
}: {
  checkins: Checkin[];
  zone: string;
  // Who checks in, for the circle's view. Leave it out on that person's own
  // screen, where the lines say "you".
  name?: string;
}) {
  const days = recentDays(zone);
  const today = days[days.length - 1].key;
  const [picked, setPicked] = useState(today);

  const byDay = new Map<string, Checkin[]>();
  for (const c of checkins) {
    const key = dayKey(c.scheduled_for, zone);
    byDay.set(key, [...(byDay.get(key) ?? []), c]);
  }
  for (const rows of byDay.values()) rows.sort((a, b) => Date.parse(a.scheduled_for) - Date.parse(b.scheduled_for));

  const pickedDay = days.find((d) => d.key === picked) ?? days[days.length - 1];
  const pickedRows = byDay.get(pickedDay.key) ?? [];

  return (
    <View style={styles.wrap}>
      <T variant="heading">This week</T>
      <View style={styles.row}>
        {days.map((day) => {
          const state = stateOf(byDay.get(day.key) ?? []);
          const isToday = day.key === today;
          const selected = day.key === picked;
          return (
            <Pressable
              key={day.key}
              onPress={() => setPicked(day.key)}
              accessibilityRole="button"
              accessibilityLabel={`${isToday ? "Today, " : ""}${day.long}: ${STATE_WORDS[state]}`}
              accessibilityState={{ selected }}
              style={styles.day}
            >
              <View style={[styles.ring, isToday && styles.ringToday]}>
                <View
                  style={[
                    styles.dot,
                    state === "done" && styles.dotDone,
                    state === "missed" && styles.dotMissed,
                    state === "waiting" && styles.dotWaiting,
                    state === "none" && styles.dotNone,
                  ]}
                >
                  {state === "done" ? <Text style={styles.check}>✓</Text> : null}
                  {state === "none" ? <View style={styles.pip} /> : null}
                </View>
              </View>
              <Text style={[styles.dayLabel, selected && styles.dayLabelPicked]} maxFontSizeMultiplier={1.4}>
                {day.short}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View accessibilityLiveRegion="polite" style={styles.detail}>
        <T variant="heading">{picked === today ? "Today" : pickedDay.long}</T>
        {pickedRows.length === 0 ? (
          <T tone="muted">No check-in was scheduled.</T>
        ) : (
          pickedRows.map((c) => <T key={c.id} tone={c.status === "missed" ? "attention" : "ink"}>{line(c, zone, name)}</T>)
        )}
      </View>
    </View>
  );
}

function line(c: Checkin, zone: string, name?: string): string {
  const at = clockTime(c.scheduled_for, zone);
  if (c.status === "done") {
    const how = c.response_mode === "selfie" ? "sent a selfie" : c.response_mode === "photo" ? "sent a photo" : "checked in";
    const reply = c.quick_reply ? `: “${c.quick_reply}”` : "";
    return `${name ?? "You"} ${how} at ${clockTime(c.responded_at ?? c.scheduled_for, zone)}${reply}`;
  }
  if (c.status === "missed") return name ? `No check-in from ${name} at ${at}.` : `No check-in at ${at}.`;
  return Date.parse(c.scheduled_for) > Date.now() ? `Check-in at ${at} is still to come.` : `Waiting for the ${at} check-in.`;
}

const DOT = 36;

const styles = StyleSheet.create({
  wrap: { gap: space.sm, marginTop: space.sm },
  row: { flexDirection: "row", justifyContent: "space-between" },
  // At least 48 pt wide and tall, so each day is easy to tap.
  day: { flex: 1, minHeight: 64, alignItems: "center", gap: space.xs, paddingVertical: space.xs },
  ring: { padding: 2, borderRadius: DOT, borderWidth: 3, borderColor: "transparent" },
  ringToday: { borderColor: colors.checkin },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: "center", justifyContent: "center" },
  dotDone: { backgroundColor: colors.done },
  dotMissed: { borderWidth: 3, borderStyle: "dashed", borderColor: colors.attention },
  dotWaiting: { borderWidth: 2, borderColor: colors.border },
  // Nothing scheduled: just a small dot, so it can't be mistaken for a miss.
  dotNone: {},
  pip: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.muted },
  check: { color: colors.onPrimary, fontFamily: fonts.bold, fontSize: 18, lineHeight: 22 },
  dayLabel: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: colors.muted },
  dayLabelPicked: { fontFamily: fonts.bold, color: colors.ink, textDecorationLine: "underline" },
  detail: { backgroundColor: colors.surface, borderRadius: 18, padding: space.md, gap: space.xs },
});
