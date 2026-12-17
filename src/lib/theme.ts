// Design tokens: "Sunrise" in Condor colors. Large, high-contrast, and calm:
// many people using this app are older, and a missed check-in should prompt
// a call, not alarm anyone.
//
// Contrast rules (WCAG AA):
// - Condor orange is for the big check-in button only. White on it is about
//   3.9:1, which passes for large bold text (the 40 pt label) and nothing
//   smaller, so never use it for regular text or small buttons.
// - Everything else is navy, muted navy, or burnt orange on ivory or white,
//   each 4.5:1 or better.

export const colors = {
  background: "#FAF7F0", // ivory
  surface: "#FFFFFF",
  ink: "#0D2244", // Condor navy
  muted: "#4F5872", // 6.6:1 on ivory
  line: "#E4DDCF",
  // Outlines of inputs and options. 3:1 or better against white and ivory.
  border: "#737A8A",
  primary: "#0D2244",
  primaryPressed: "#1A3A6B",
  primarySoft: "#E3E8F1",
  onPrimary: "#FFFFFF",
  // The check-in button, and today's ring in the week row.
  checkin: "#E8611A",
  checkinPressed: "#C9530F",
  checkinRing: "#F9D9C6",
  checkinRingOuter: "#FCEADF",
  // Checked in: navy, not green, to stay in the Condor palette.
  done: "#0D2244",
  doneSoft: "#E3E8F1",
  doneRing: "#DCE1EB",
  // Missed: a darker burnt orange, so it never looks like the button.
  attention: "#B24A12", // 5.4:1 on white
  attentionSoft: "#FCEFE4",
  error: "#9B2C2C",
  // The warm accent: streaks and celebrations. Decorative only, never text.
  warm: "#E8611A",
  warmSoft: "#FCEADF",
} as const;

export const fonts = {
  regular: "AtkinsonHyperlegible_400Regular",
  bold: "AtkinsonHyperlegible_700Bold",
  // Condor's heading face, for big titles only. Body text stays Atkinson.
  display: "PlayfairDisplay_700Bold",
} as const;

export const type = {
  display: { fontFamily: fonts.display, fontSize: 36, lineHeight: 44 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26 },
  body: { fontFamily: fonts.regular, fontSize: 18, lineHeight: 26 },
  small: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 36,
} as const;

export const radius = {
  control: 14,
  card: 18,
  pill: 999,
} as const;

// A soft lift under cards, tinted navy so it stays in the Condor palette.
export const shadow = {
  shadowColor: "#0D2244",
  shadowOpacity: 0.08,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;
