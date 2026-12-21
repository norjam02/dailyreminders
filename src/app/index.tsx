// Sends each person to the right place: welcome, setup, waiting for approval,
// the check-in screen for the person who checks in, or the circle's home.

import { Redirect, router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { Button, Icon, icons, Screen, T, type IconName } from "@/components/ui";
import { forgetCircle, lastCircle } from "@/lib/remembered";
import { useSession } from "@/lib/session";
import { colors, radius, space } from "@/lib/theme";

export default function Index() {
  const { session, current, loadError } = useSession();

  if (!session) return <SignedOutOrWelcome />;
  // A weak signal at launch mustn't look like "you have no circle", which would send the
  // person who checks in to Join and an organizer back to Setup.
  if (!current && loadError) return <CantReach />;
  if (!current) return <Redirect href={session.user.is_anonymous ? "/join" : "/setup"} />;
  // People who look out for someone add an email before anything else, so a lost sign-in
  // never silently stops their alerts. (Optional for the person who checks in.)
  if (session.user.is_anonymous && !session.user.email && current.role !== "parent") {
    return <Redirect href="/account?after=join" />;
  }
  if (current.status === "pending") return <Redirect href="/waiting" />;
  if (current.role === "parent") return <Redirect href="/checkin" />;
  return <Redirect href="/home" />;
}

// Three cards that say what DailyPulse does, then the two ways in.
const CARDS: { icon: IconName; tint: "warm" | "primary" | "done"; title: string; body: string }[] = [
  {
    icon: icons.wave,
    tint: "warm",
    title: "A daily hello",
    body: "One tap or a photo, with a message if you like. A check-in takes a few seconds.",
  },
  {
    icon: icons.bell,
    tint: "primary",
    title: "A quiet day never goes unnoticed",
    body: "If a check-in doesn't come, the people who care get a gentle heads-up.",
  },
  {
    icon: icons.people,
    tint: "done",
    title: "Everyone in the loop",
    body: "Family, friends and caregivers can all be part of one circle.",
  },
];

// Someone this phone knew, who is now signed out without having chosen to (the server
// ended their sign-in, or the phone lost it), gets told how to get back in.
function SignedOutOrWelcome() {
  const [known, setKnown] = useState(lastCircle);
  if (!known) return <Welcome />;
  return (
    <Screen topInset>
      <View style={styles.middle}>
        <T variant="display">You were signed out</T>
        <T tone="muted">
          {known.hasEmail
            ? `Sign back in with your email and you're back in ${known.circleName}'s circle, with everything as it was.`
            : known.checksIn
              ? `To get your check-ins back, ask the person who set up your circle for a new code. Then tap "I was sent a join code". Your past check-ins are kept.`
              : `Ask the person who set up ${known.circleName}'s circle for a new code, then tap "I was sent a join code".`}
        </T>
      </View>
      {known.hasEmail ? (
        <>
          <Button label="Sign in with my email" onPress={() => router.push("/sign-in?back=1")} />
          <Button label="I was sent a join code" variant="secondary" onPress={() => router.push("/join")} />
        </>
      ) : (
        <>
          <Button label="I was sent a join code" onPress={() => router.push("/join")} />
          <Button label="Sign in with my email" variant="secondary" onPress={() => router.push("/sign-in?back=1")} />
        </>
      )}
      <Button
        label="I'm new to DailyPulse"
        variant="quiet"
        onPress={() => {
          forgetCircle();
          setKnown(null);
        }}
      />
    </Screen>
  );
}

function CantReach() {
  const { refresh } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <Screen topInset>
      <View style={styles.middle}>
        <T variant="display">Can&apos;t reach DailyPulse</T>
        <T tone="muted">Check that the phone has Wi-Fi or a signal, then try again. Nothing has been lost.</T>
      </View>
      <Button
        label="Try again"
        busy={busy}
        onPress={async () => {
          setBusy(true);
          await refresh().catch(() => {});
          setBusy(false);
        }}
      />
    </Screen>
  );
}

// The two ways in. Someone who was sent a code is usually the person who checks in, and they
// shouldn't end up at email sign-in and a paywall.
function WaysIn() {
  return (
    <View style={styles.actions}>
      <Button label="I was sent a join code" onPress={() => router.push("/join")} />
      <Button label="Set it up for me or someone else" variant="secondary" onPress={() => router.push("/sign-in")} />
      <Button label="I already have an account" variant="quiet" onPress={() => router.push("/sign-in?back=1")} />
    </View>
  );
}

function Welcome() {
  const { width, fontScale } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const cardWidth = width - space.lg * 2;

  // At the largest text sizes the swiping cards don't fit: show the two ways in first, then
  // the same three cards as a plain list the person can scroll.
  if (fontScale > 1.3) {
    return (
      <Screen topInset>
        <View style={styles.brand}>
          <Icon name={icons.heart} size={30} color={colors.warm} />
          <T variant="title">DailyPulse</T>
        </View>
        <WaysIn />
        {CARDS.map((card) => (
          <View key={card.title} style={styles.stacked} accessible accessibilityLabel={`${card.title}. ${card.body}`}>
            <T variant="heading">{card.title}</T>
            <T tone="muted">{card.body}</T>
          </View>
        ))}
      </Screen>
    );
  }

  return (
    <Screen scroll={false} topInset>
      <View style={styles.brand}>
        <Icon name={icons.heart} size={30} color={colors.warm} />
        <T variant="title">DailyPulse</T>
      </View>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.pager}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / cardWidth))}
      >
        {CARDS.map((card) => (
          <View key={card.title} style={[styles.card, { width: cardWidth }]} accessible accessibilityLabel={`${card.title}. ${card.body}`}>
            <View style={[styles.art, { backgroundColor: softTint[card.tint] }]}>
              <Icon name={card.icon} size={88} color={tint[card.tint]} />
            </View>
            <T variant="display" center>
              {card.title}
            </T>
            <T tone="muted" center>
              {card.body}
            </T>
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {CARDS.map((card, i) => (
          <View key={card.title} style={[styles.dot, i === page && styles.dotOn]} />
        ))}
      </View>
      <WaysIn />
    </Screen>
  );
}

const tint = { warm: colors.warm, primary: colors.primary, done: colors.done };
const softTint = { warm: colors.warmSoft, primary: colors.primarySoft, done: colors.doneSoft };

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  pager: { flexGrow: 1, flexShrink: 1 },
  card: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, paddingHorizontal: space.sm },
  art: { width: 180, height: 180, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", marginBottom: space.sm },
  dots: { flexDirection: "row", justifyContent: "center", gap: space.sm, marginVertical: space.sm },
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.border, opacity: 0.4 },
  dotOn: { width: 24, backgroundColor: colors.primary, opacity: 1 },
  actions: { gap: space.md },
  stacked: { gap: space.xs },
  middle: { gap: space.sm, paddingVertical: space.xl },
});
