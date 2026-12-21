// After joining, people wait here until the organizer approves them.

import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Gap, Screen, DeleteAccountButton, SignOutButton, T } from "@/components/ui";
import { useSession } from "@/lib/session";
import { space } from "@/lib/theme";

export default function Waiting() {
  const { current, refresh } = useSession();
  const [checking, setChecking] = useState(false);

  // Check every 15 seconds while this screen is open.
  useEffect(() => {
    const timer = setInterval(() => refresh().catch(() => {}), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!current || current.status !== "pending") return <Redirect href="/" />;

  return (
    <Screen topInset>
      <View style={styles.middle}>
        <T variant="display">Almost there</T>
        <Gap size="sm" />
        <T tone="muted">
          You&apos;ve asked to join {current.circle.name}&apos;s circle. You&apos;ll be in as soon as you&apos;re approved,
          and you&apos;ll get a notification. A quick call or text to the person who sent your code can speed it up.
        </T>
      </View>
      <View style={styles.actions}>
        <Button
          label="Check now"
          variant="secondary"
          busy={checking}
          onPress={async () => {
            setChecking(true);
            await refresh().catch(() => {});
            setChecking(false);
          }}
        />
        <Button label="Send feedback or get help" variant="quiet" onPress={() => router.push("/feedback")} />
        <SignOutButton />
        <DeleteAccountButton />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { paddingVertical: space.xl },
  actions: { gap: space.sm },
});
