import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import {
  RealtimeKitProvider,
  useRealtimeKitClient,
} from "@cloudflare/realtimekit-react-native";
import {
  RtkMeeting,
  RtkUIProvider,
} from "@cloudflare/realtimekit-react-native-ui";

type Props = {
  authToken: string;
  title: string;
  roomType: "study_room" | "lecture_hall";
  onLeave: () => void;
};

function MeetingClient({ authToken, title }: Props) {
  const [meeting, initMeeting] = useRealtimeKitClient({
    keepAliveService: {
      enabled: true,
      title: "ClerkMe live session",
      text: "Your meeting is still active. Tap to return to ClerkMe.",
    },
  });
  const [initialisationError, setInitialisationError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve(
      initMeeting({
        authToken,
        defaults: { audio: true, video: true },
      }),
    ).catch((error: unknown) => {
      if (!active) return;
      setInitialisationError(
        error instanceof Error ? error.message : "The live meeting could not be initialised.",
      );
    });
    return () => { active = false; };
  }, [authToken, initMeeting]);

  useEffect(() => {
    if (!meeting) return;
    const activeMeeting = meeting;
    return () => { void activeMeeting.leave?.(); };
  }, [meeting]);

  if (initialisationError) {
    return (
      <View style={styles.statePanel}>
        <Text style={styles.errorTitle}>Unable to open this meeting</Text>
        <Text style={styles.errorCopy}>{initialisationError}</Text>
      </View>
    );
  }

  if (!meeting) {
    return (
      <View style={styles.statePanel}>
        <ActivityIndicator color="#173B70" size="large" />
        <Text style={styles.loadingCopy}>Preparing {title}…</Text>
      </View>
    );
  }

  return (
    <RealtimeKitProvider value={meeting}>
      <View style={styles.meetingFrame}>
        <RtkMeeting meeting={meeting} showSetupScreen={true} />
      </View>
    </RealtimeKitProvider>
  );
}

export default function LiveMeeting(props: Props) {
  return (
    <RtkUIProvider>
      <MeetingClient {...props} />
    </RtkUIProvider>
  );
}

const styles = StyleSheet.create({
  meetingFrame: { flex: 1, minHeight: 0, backgroundColor: "#07152F" },
  statePanel: {
    flex: 1, minHeight: 260, justifyContent: "center", alignItems: "center",
    padding: 24, backgroundColor: "#FFFFFF",
  },
  loadingCopy: { marginTop: 14, color: "#34435C", fontSize: 14, fontWeight: "600" },
  errorTitle: { color: "#991B1B", fontSize: 18, fontWeight: "800", textAlign: "center" },
  errorCopy: { color: "#475569", marginTop: 8, textAlign: "center", lineHeight: 22 },
});
