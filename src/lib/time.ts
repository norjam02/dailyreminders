// Times are stored in the time zone of the person who checks in. These helpers format them for
// display and list the choices the organizer picks from.

import { getCalendars } from "expo-localization";

export const US_TIME_ZONES = [
  { label: "Eastern", zone: "America/New_York" },
  { label: "Central", zone: "America/Chicago" },
  { label: "Mountain", zone: "America/Denver" },
  { label: "Arizona", zone: "America/Phoenix" },
  { label: "Pacific", zone: "America/Los_Angeles" },
  { label: "Alaska", zone: "America/Anchorage" },
  { label: "Hawaii", zone: "Pacific/Honolulu" },
];

export function deviceTimeZone(): string {
  return getCalendars()[0]?.timeZone ?? "America/Chicago";
}

export function timeZoneLabel(zone: string): string {
  return US_TIME_ZONES.find((z) => z.zone === zone)?.label ?? zone.replace(/_/g, " ");
}

// Check-in times offered: every half hour from 7 AM to 9 PM, as "HH:MM".
export const TIME_CHOICES = Array.from({ length: 29 }, (_, i) => {
  const minutes = 7 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${minutes % 60 === 0 ? "00" : "30"}`;
});

// The same times, grouped so the list is easy to scan.
export const TIME_GROUPS = [
  { label: "Morning", times: TIME_CHOICES.filter((t) => t < "12:00") },
  { label: "Afternoon", times: TIME_CHOICES.filter((t) => t >= "12:00" && t < "17:00") },
  { label: "Evening", times: TIME_CHOICES.filter((t) => t >= "17:00") },
];

// "10:00" or "10:00:00" -> "10 AM"
export function hourLabel(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const suffix = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hour12}:${String(m).padStart(2, "0")} ${suffix}` : `${hour12} ${suffix}`;
}

// A timestamp shown in the check-in time zone, e.g. "10:04 AM".
export function clockTime(iso: string, zone: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }).format(new Date(iso));
}

// "Today", "Yesterday", "Tomorrow", or "Mon, Nov 16", in the check-in time zone.
export function dayLabel(iso: string, zone: string): string {
  const fmt = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone });
  const day = fmt.format(new Date(iso));
  const today = fmt.format(new Date());
  const yesterday = fmt.format(new Date(Date.now() - 86_400_000));
  if (day === today) return "Today";
  if (day === yesterday) return "Yesterday";
  if (day === fmt.format(new Date(Date.now() + 86_400_000))) return "Tomorrow";
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: zone }).format(
    new Date(iso),
  );
}

// The same, for the middle of a sentence: "today" and "tomorrow" go
// lowercase, a date keeps its capitals ("Tue, Dec 1").
export function dayInSentence(iso: string, zone: string): string {
  const label = dayLabel(iso, zone);
  return ["Today", "Yesterday", "Tomorrow"].includes(label) ? label.toLowerCase() : label;
}

// The calendar day of a timestamp in the parent's time zone, "2026-12-01".
export function dayKey(iso: string | number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).format(
    new Date(iso),
  );
}

// Today's date written out, "Tuesday, December 1", in the parent's time zone.
export function fullDate(zone: string, when: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: zone }).format(
    new Date(when),
  );
}

// The last `count` calendar days in the parent's time zone, oldest first,
// ending today. Counted on the calendar, so daylight saving can't skip a day.
export function recentDays(zone: string, count = 7): { key: string; short: string; long: string }[] {
  const [y, m, d] = dayKey(Date.now(), zone).split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const noon = new Date(Date.UTC(y, m - 1, d - (count - 1 - i), 12));
    const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(noon);
    return {
      key: noon.toISOString().slice(0, 10),
      short: fmt({ weekday: "short" }),
      long: fmt({ weekday: "long", month: "long", day: "numeric" }),
    };
  });
}
