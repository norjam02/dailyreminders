import {
  AtkinsonHyperlegible_400Regular,
  AtkinsonHyperlegible_700Bold,
  useFonts,
} from "@expo-google-fonts/atkinson-hyperlegible";
import { PlayfairDisplay_700Bold } from "@expo-google-fonts/playfair-display";
import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert } from "react-native";

import { LaunchWelcome } from "@/components/welcome";
import { pushPermissionState, registerForPush } from "@/lib/push";
import { SessionProvider, useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";

SplashScreen.preventAutoHideAsync();

function Navigator() {
  const { loading, session, current, isOrganizer, isActive } = useSession();
  const [fontsLoaded] = useFonts({
    AtkinsonHyperlegible_400Regular,
    AtkinsonHyperlegible_700Bold,
    PlayfairDisplay_700Bold,
  });
  const ready = fontsLoaded && !loading;

  // The launch screen stays up until the circle's welcome is ready, so the
  // welcome appears straight after it. Never more than a few seconds.
  const [welcomeDecided, setWelcomeDecided] = useState(false);
  const decideWelcome = useCallback(() => setWelcomeDecided(true), []);
  // Set once the welcome has closed, or there was none to show.
  const [welcomeDone, setWelcomeDone] = useState(false);
  const finishWelcome = useCallback(() => setWelcomeDone(true), []);
  useEffect(() => {
    if (!ready) return;
    if (welcomeDecided) {
      SplashScreen.hideAsync();
      return;
    }
    const fallback = setTimeout(() => SplashScreen.hideAsync(), 2500);
    return () => clearTimeout(fallback);
  }, [ready, welcomeDecided]);

  // Register this device once the person is in a circle and past the welcome. The first time,
  // say why before the phone asks, because a "Don't Allow" here is hard to undo.
  // Someone waiting for approval is registered too, so they hear "You're in" and get alerts
  // from then on without reopening the app. An organizer is asked once their circle is
  // subscribed, not in the middle of setting it up.
  const userId = session?.user.id;
  const status = current?.status;
  const checksIn = current?.role === "parent";
  const pushReady = status === "pending" || (status === "active" && (!isOrganizer || isActive));
  useEffect(() => {
    if (!userId || !pushReady || !welcomeDone) return;
    (async () => {
      if ((await pushPermissionState()) === "undetermined") {
        await new Promise<void>((resolve) =>
          Alert.alert(
            checksIn ? "Turn on your daily reminder" : "Know if a check-in is missed",
            checksIn
              ? "Next, your phone asks whether DailyPulse can send notifications. Tap Allow so you get a reminder at your check-in time."
              : status === "pending"
                ? "Next, your phone asks whether DailyPulse can send notifications. Tap Allow so you hear the moment you're approved, and when a check-in is missed."
                : "Next, your phone asks whether DailyPulse can send notifications. Tap Allow so you hear when someone checks in or misses a check-in.",
            [{ text: "OK", onPress: () => resolve() }],
            { cancelable: false },
          ),
        );
      }
      await registerForPush(userId);
    })().catch(() => {});
  }, [userId, pushReady, status, checksIn, welcomeDone]);

  // Tapping a notification opens the app's main screen for this person: the
  // check-in for the person who checks in, the circle's home for everyone
  // else. Also covers a tap that launched the app, once it's ready.
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledId = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !lastResponse) return;
    const id = lastResponse.notification.request.identifier;
    if (handledId.current === id) return;
    handledId.current = id;
    router.replace("/");
    // Someone asking to join goes straight to where the organizer approves them.
    const kind = lastResponse.notification.request.content.data?.type;
    if (kind === "join_request") router.push("/members");
  }, [ready, lastResponse]);

  if (!ready) return null;

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          // SDK 58 makes iOS 26 headers see-through by default; keep them solid.
          headerTransparent: false,
          headerTintColor: colors.primary,
          headerTitleStyle: { fontFamily: fonts.bold, color: colors.ink },
          headerBackTitle: "Back",
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="home" options={{ headerShown: false }} />
        <Stack.Screen name="checkin" options={{ headerShown: false }} />
        <Stack.Screen name="waiting" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ title: "Sign in" }} />
        <Stack.Screen name="join" options={{ title: "Join with a code" }} />
        <Stack.Screen name="setup" options={{ title: "Set up a circle" }} />
        <Stack.Screen name="plan" options={{ title: "Check-in settings" }} />
        <Stack.Screen name="invite" options={{ title: "Invite someone" }} />
        <Stack.Screen name="members" options={{ title: "My Circle" }} />
        <Stack.Screen name="subscribe" options={{ title: "Subscribe" }} />
        <Stack.Screen name="welcome-edit" options={{ title: "Welcome screen" }} />
        <Stack.Screen name="feedback" options={{ title: "Feedback and help" }} />
        <Stack.Screen name="account" options={{ title: "Your sign-in" }} />
      </Stack>
      <LaunchWelcome onDecided={decideWelcome} onClosed={finishWelcome} />
    </>
  );
}

export default function RootLayout() {
  return (
    <SessionProvider>
      <Navigator />
    </SessionProvider>
  );
}
