import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { WebView } from "react-native-webview";
import * as SecureStore from "expo-secure-store";
import LiveMeeting from "./src/LiveMeeting";
import { API_BASE_URL, apiRequest, mobileLogin, type ApiUser } from "./src/api";

type Screen = "home" | "study-rooms" | "lecture-hall" | "learning";
type MeetingSession = {
  authToken: string;
  meetingId: string;
  title: string;
  role: string;
  roomType: "study_room" | "lecture_hall";
};
type RoomItem = {
  id: string;
  title: string;
  topic?: string;
  description?: string;
  status?: string;
  starts_at?: number;
  ends_at?: number;
  lecturer_name?: string;
  host_name?: string;
  visibility?: string;
};

const NAVY = "#0B1F46";
const BLUE = "#173B70";
const MUTED = "#64748B";
const TOKEN_KEY = "clerkme.mobile.session.v1";

function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <View style={[styles.brandMark, small && styles.brandMarkSmall]}>
      <Text style={[styles.brandLetter, small && styles.brandLetterSmall]}>C</Text>
      <View style={styles.brandInner}><Text style={styles.brandInnerText}>M</Text></View>
    </View>
  );
}

function PrimaryButton({
  label,
  onPress,
  disabled,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.buttonSecondary,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{label}</Text>
    </Pressable>
  );
}

function LoginScreen({ onLogin }: { onLogin: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!email.trim() || !password) {
      setError("Enter your email address and password.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onLogin(email, password);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.loginRoot}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.loginScroll} keyboardShouldPersistTaps="handled">
        <View style={styles.loginBrand}>
          <BrandMark />
          <Text style={styles.wordmark}>ClerkMe</Text>
          <Text style={styles.tagline}>Learn together. Grow together.</Text>
        </View>
        <View style={styles.loginCard}>
          <Text style={styles.eyebrow}>WELCOME BACK</Text>
          <Text style={styles.loginTitle}>Sign in to ClerkMe</Text>
          <Text style={styles.loginCopy}>Use the account you already use on clerkme.com.ng.</Text>
          <Text style={styles.fieldLabel}>Email address</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor="#94A3B8"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            style={styles.input}
            returnKeyType="next"
          />
          <Text style={styles.fieldLabel}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            style={styles.input}
            onSubmitEditing={submit}
            returnKeyType="go"
          />
          {error ? <Text accessibilityRole="alert" style={styles.formError}>{error}</Text> : null}
          <PrimaryButton label={busy ? "Signing in…" : "Sign in"} onPress={() => void submit()} disabled={busy} />
          <Text style={styles.loginFootnote}>
            Your ClerkMe website account remains the same. Google sign-in support will be added in a later mobile milestone.
          </Text>
        </View>
        <Text style={styles.footer}>CLERKME · MEDICAL LEARNING, CONNECTED</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function RoomCard({
  item,
  kind,
  onJoin,
  busy,
}: {
  item: RoomItem;
  kind: "study_room" | "lecture_hall";
  onJoin: () => void;
  busy: boolean;
}) {
  const live = item.status === "live";
  return (
    <View style={styles.roomCard}>
      <View style={styles.roomCardTop}>
        <View style={[styles.roomIcon, kind === "lecture_hall" && styles.lectureIcon]}>
          <Text style={styles.roomIconText}>{kind === "study_room" ? "◉" : "▤"}</Text>
        </View>
        <View style={[styles.statusPill, live ? styles.statusLive : styles.statusScheduled]}>
          <Text style={[styles.statusText, live && styles.statusLiveText]}>
            {live ? "LIVE NOW" : (item.status || "AVAILABLE").toUpperCase()}
          </Text>
        </View>
      </View>
      <Text style={styles.roomTitle}>{item.title || "Untitled session"}</Text>
      {!!(item.topic || item.description) && (
        <Text numberOfLines={2} style={styles.roomDescription}>{item.topic || item.description}</Text>
      )}
      <Text style={styles.roomHost}>
        {kind === "lecture_hall" ? (item.lecturer_name || "ClerkMe lecturer") : (item.host_name || "Study Room")}
      </Text>
      <PrimaryButton
        label={busy ? "Joining…" : live ? "Join live session" : "Enter room"}
        onPress={onJoin}
        disabled={busy || item.status === "ended" || item.status === "cancelled"}
      />
    </View>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<ApiUser | null>(null);
  const [screen, setScreen] = useState<Screen>("learning");
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [lectures, setLectures] = useState<RoomItem[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [listError, setListError] = useState("");
  const [joiningId, setJoiningId] = useState("");
  const [meetingSession, setMeetingSession] = useState<MeetingSession | null>(null);
  const [webViewReloadKey, setWebViewReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      try {
        const savedToken = await SecureStore.getItemAsync(TOKEN_KEY);
        if (!savedToken) return;
        const response = await apiRequest<{ user: ApiUser }>("/api/mobile/me", savedToken);
        if (active) {
          setAccessToken(savedToken);
          setUser(response.user);
        }
      } catch {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
      } finally {
        if (active) setBooting(false);
      }
    };
    void restore();
    return () => { active = false; };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await mobileLogin(email, password);
    await SecureStore.setItemAsync(TOKEN_KEY, result.accessToken);
    setAccessToken(result.accessToken);
    setUser(result.user);
    setScreen("learning");
  }, []);

  const signOut = useCallback(async () => {
    const token = accessToken;
    setMeetingSession(null);
    setAccessToken(null);
    setUser(null);
    setScreen("home");
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    if (token) {
      void apiRequest("/api/mobile/logout", token, { method: "POST" }).catch(() => undefined);
    }
  }, [accessToken]);

  const loadRooms = useCallback(async (kind: "study_room" | "lecture_hall") => {
    if (!accessToken) return;
    setLoadingRooms(true);
    setListError("");
    try {
      if (kind === "study_room") {
        const data = await apiRequest<{ rooms?: RoomItem[] }>("/api/study-rooms", accessToken);
        setRooms(Array.isArray(data.rooms) ? data.rooms : []);
      } else {
        const data = await apiRequest<{ sessions?: RoomItem[] }>("/api/lecture-hall", accessToken);
        setLectures(Array.isArray(data.sessions) ? data.sessions : []);
      }
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Sessions could not be loaded.");
    } finally {
      setLoadingRooms(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || (screen !== "study-rooms" && screen !== "lecture-hall")) return;
    void loadRooms(screen === "study-rooms" ? "study_room" : "lecture_hall");
  }, [accessToken, screen, loadRooms]);

  const joinRoom = useCallback(async (id: string, kind: "study_room" | "lecture_hall") => {
    if (!accessToken) return;
    setJoiningId(id);
    setListError("");
    try {
      const prefix = kind === "study_room" ? "/api/study-rooms/" : "/api/lecture-hall/";
      const result = await apiRequest<MeetingSession>(
        `${prefix}${encodeURIComponent(id)}/join`,
        accessToken,
        { method: "POST", body: JSON.stringify({}) },
      );
      setMeetingSession({ ...result, roomType: kind });
    } catch (error) {
      setListError(error instanceof Error ? error.message : "The room could not be joined.");
    } finally {
      setJoiningId("");
    }
  }, [accessToken]);

  if (booting) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.bootScreen}>
          <StatusBar style="light" />
          <BrandMark />
          <ActivityIndicator color="#FFFFFF" style={{ marginTop: 20 }} />
          <Text style={styles.bootCopy}>Opening ClerkMe…</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (!accessToken || !user) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <LoginScreen onLogin={signIn} />
      </SafeAreaProvider>
    );
  }

  if (screen === "learning") {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.learningScreen} edges={["top"]}>
          <StatusBar style="dark" />
          <View style={styles.subHeader}>
            <Pressable accessibilityRole="button" onPress={() => setScreen("home")} style={styles.webHeaderAction}>
              <Text style={styles.webMenuText}>‹  App menu</Text>
            </Pressable>
            <Text style={styles.subHeaderTitle}>ClerkMe</Text>
            <Pressable accessibilityRole="button" onPress={() => setWebViewReloadKey((value) => value + 1)} style={styles.webHeaderAction}>
              <Text style={styles.webRefreshText}>Refresh</Text>
            </Pressable>
          </View>
          <WebView
            key={webViewReloadKey}
            source={{ uri: `${API_BASE_URL}/api/mobile/web-session`, headers: { Authorization: `Bearer ${accessToken}` } }}
            originWhitelist={["https://*"]}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            cacheEnabled={false}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.webLoading}>
                <ActivityIndicator color={BLUE} />
                <Text style={styles.roomHost}>Opening the latest ClerkMe workspace…</Text>
              </View>
            )}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (meetingSession) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.meetingScreen} edges={["top", "bottom"]}>
          <StatusBar style="light" />
          <View style={styles.meetingTopbar}>
            <View style={{ flex: 1 }}>
              <Text style={styles.meetingEyebrow}>
                {meetingSession.roomType === "study_room" ? "STUDY ROOM" : "LECTURE HALL"}
              </Text>
              <Text numberOfLines={1} style={styles.meetingTitle}>{meetingSession.title}</Text>
            </View>
            <Pressable
              onPress={() => Alert.alert("Leave meeting?", "Your live session will end for you only.", [
                { text: "Stay", style: "cancel" },
                { text: "Leave", style: "destructive", onPress: () => setMeetingSession(null) },
              ])}
              style={styles.leaveButton}
            >
              <Text style={styles.leaveButtonText}>Leave</Text>
            </Pressable>
          </View>
          <LiveMeeting
            authToken={meetingSession.authToken}
            title={meetingSession.title}
            roomType={meetingSession.roomType}
            onLeave={() => setMeetingSession(null)}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const isRooms = screen === "study-rooms";
  const currentList = isRooms ? rooms : lectures;
  const heading = isRooms ? "Find your study room" : "Join a live lecture";
  const kind = isRooms ? "study_room" : "lecture_hall";

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeRoot} edges={["top"]}>
        <StatusBar style="light" />
        <View style={styles.appHeader}>
          <View style={styles.headerBrand}>
            <BrandMark small />
            <Text style={styles.headerWordmark}>ClerkMe</Text>
          </View>
          <Pressable onPress={() => void signOut()} style={styles.signOutButton}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {screen === "home" ? (
            <>
              <View style={styles.welcomePanel}>
                <Text style={styles.eyebrowLight}>YOUR MEDICAL LEARNING SPACE</Text>
                <Text style={styles.welcomeTitle}>
                  Welcome back,{"\n"}{user.name?.split(/\s+/)[0] || "Student"}.
                </Text>
                <Text style={styles.welcomeCopy}>Study, collaborate and learn with ClerkMe.</Text>
              </View>

              <Text style={styles.sectionLabel}>LIVE LEARNING</Text>
              <Pressable style={styles.featureCard} onPress={() => setScreen("study-rooms")}>
                <View style={[styles.featureIcon, { backgroundColor: "#E9F0FB" }]}>
                  <Text style={styles.featureIconText}>◉</Text>
                </View>
                <View style={styles.featureCopy}>
                  <Text style={styles.featureTitle}>Study Rooms</Text>
                  <Text style={styles.featureSub}>Revise with classmates in real time.</Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
              <Pressable style={styles.featureCard} onPress={() => setScreen("lecture-hall")}>
                <View style={[styles.featureIcon, { backgroundColor: "#E8F5F1" }]}>
                  <Text style={[styles.featureIconText, { color: "#08765B" }]}>▤</Text>
                </View>
                <View style={styles.featureCopy}>
                  <Text style={styles.featureTitle}>Lecture Hall</Text>
                  <Text style={styles.featureSub}>Attend or present live lectures.</Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>

              <Text style={styles.sectionLabel}>LEARNING TOOLS</Text>
              <Pressable style={styles.learningCard} onPress={() => setScreen("learning")}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.learningCardTitle}>Open the full ClerkMe workspace</Text>
                  <Text style={styles.learningCardCopy}>
                    Study materials, AI guides, flashcards, QBank and clinical practice.
                  </Text>
                </View>
                <Text style={styles.learningArrow}>↗</Text>
              </Pressable>
              <Text style={styles.homeFootnote}>
                The website and Android app share your ClerkMe account and live-room data.
              </Text>
            </>
          ) : (
            <>
              <View style={styles.listHeading}>
                <Pressable onPress={() => setScreen("home")}><Text style={styles.backText}>‹  Back</Text></Pressable>
                <Text style={styles.pageTitle}>{heading}</Text>
                <Text style={styles.pageSub}>
                  {isRooms
                    ? "Open a room you belong to and continue learning together."
                    : "Choose a scheduled or live lecture to enter."}
                </Text>
              </View>
              {listError ? <Text accessibilityRole="alert" style={styles.listError}>{listError}</Text> : null}
              {loadingRooms ? (
                <View style={styles.listLoading}>
                  <ActivityIndicator color={BLUE} />
                  <Text style={styles.roomHost}>Loading sessions…</Text>
                </View>
              ) : currentList.length ? (
                currentList.map((item) => (
                  <RoomCard
                    key={item.id}
                    item={item}
                    kind={kind}
                    busy={joiningId === item.id}
                    onJoin={() => void joinRoom(item.id, kind)}
                  />
                ))
              ) : (
                <View style={styles.emptyPanel}>
                  <Text style={styles.emptyIcon}>{isRooms ? "◉" : "▤"}</Text>
                  <Text style={styles.emptyTitle}>No sessions to show</Text>
                  <Text style={styles.emptyCopy}>
                    Sessions available to your account will appear here. You can still use the ClerkMe website to create and manage sessions.
                  </Text>
                </View>
              )}
              <PrimaryButton
                label="Refresh sessions"
                onPress={() => void loadRooms(kind)}
                secondary
                disabled={loadingRooms}
              />
            </>
          )}
          <Text style={styles.footer}>CLERKME · LEARN TOGETHER</Text>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeRoot: { flex: 1, backgroundColor: "#F4F7FB" },
  bootScreen: { flex: 1, backgroundColor: NAVY, alignItems: "center", justifyContent: "center" },
  bootCopy: { color: "#D6E1F1", marginTop: 14, fontSize: 13 },
  brandMark: { width: 76, height: 76, borderRadius: 23, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", position: "relative" },
  brandMarkSmall: { width: 34, height: 34, borderRadius: 11 },
  brandLetter: { fontSize: 57, lineHeight: 66, fontWeight: "900", color: NAVY, marginTop: -4 },
  brandLetterSmall: { fontSize: 27, lineHeight: 32, marginTop: -2 },
  brandInner: { position: "absolute", right: 12, top: 25, width: 27, height: 27, borderRadius: 8, backgroundColor: NAVY, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#FFFFFF" },
  brandInnerText: { color: "#FFFFFF", fontWeight: "900", fontSize: 14 },
  wordmark: { color: "#FFFFFF", fontSize: 30, fontWeight: "900", marginTop: 15, letterSpacing: -0.7 },
  tagline: { color: "#D1DDEF", fontSize: 13, marginTop: 5 },
  loginRoot: { flex: 1, backgroundColor: NAVY },
  loginScroll: { flexGrow: 1, justifyContent: "center", padding: 24, paddingTop: 36, paddingBottom: 32 },
  loginBrand: { alignItems: "center", marginBottom: 30 },
  loginCard: { backgroundColor: "#FFFFFF", borderRadius: 23, padding: 22, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 18, elevation: 4 },
  eyebrow: { color: "#5C6F8D", letterSpacing: 1.6, fontWeight: "800", fontSize: 10 },
  loginTitle: { color: NAVY, fontSize: 23, fontWeight: "900", marginTop: 9 },
  loginCopy: { color: MUTED, fontSize: 13, lineHeight: 19, marginTop: 7, marginBottom: 20 },
  fieldLabel: { color: "#253752", fontSize: 12, fontWeight: "800", marginTop: 12, marginBottom: 7 },
  input: { minHeight: 49, borderWidth: 1, borderColor: "#DBE4F0", borderRadius: 12, paddingHorizontal: 13, color: NAVY, fontSize: 15, backgroundColor: "#FBFCFE" },
  formError: { color: "#B42318", fontSize: 12, marginTop: 12, lineHeight: 18 },
  button: { minHeight: 47, borderRadius: 12, backgroundColor: BLUE, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, marginTop: 14 },
  buttonSecondary: { backgroundColor: "#EDF2FA", borderWidth: 1, borderColor: "#D5DFEC" },
  buttonDisabled: { opacity: 0.55 },
  buttonPressed: { opacity: 0.8 },
  buttonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  buttonTextSecondary: { color: BLUE },
  loginFootnote: { color: "#718096", fontSize: 11, lineHeight: 17, marginTop: 17, textAlign: "center" },
  footer: { width: "100%", textAlign: "center", color: "#98A8BD", fontSize: 9, letterSpacing: 1.4, fontWeight: "800", marginTop: 32, marginBottom: 16 },
  appHeader: { minHeight: 62, backgroundColor: NAVY, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerBrand: { flexDirection: "row", alignItems: "center", gap: 9 },
  headerWordmark: { color: "#FFFFFF", fontWeight: "900", fontSize: 18, letterSpacing: -0.4 },
  signOutButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: "#566A8B" },
  signOutText: { color: "#E4EBF5", fontSize: 11, fontWeight: "700" },
  content: { padding: 18, paddingBottom: 30 },
  welcomePanel: { backgroundColor: NAVY, borderRadius: 20, padding: 22, minHeight: 184, justifyContent: "center" },
  eyebrowLight: { color: "#9EB4D5", fontWeight: "800", fontSize: 9, letterSpacing: 1.6 },
  welcomeTitle: { color: "#FFFFFF", fontSize: 30, lineHeight: 36, fontWeight: "900", letterSpacing: -0.7, marginTop: 11 },
  welcomeCopy: { color: "#D0DCEE", fontSize: 13, marginTop: 8 },
  sectionLabel: { color: "#62728A", fontSize: 10, fontWeight: "900", letterSpacing: 1.4, marginTop: 26, marginBottom: 11 },
  featureCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 14, flexDirection: "row", alignItems: "center", marginBottom: 10, borderWidth: 1, borderColor: "#E7EDF5" },
  featureIcon: { width: 46, height: 46, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  featureIconText: { color: BLUE, fontSize: 25, fontWeight: "700" },
  featureCopy: { flex: 1, paddingHorizontal: 12 },
  featureTitle: { color: NAVY, fontSize: 15, fontWeight: "900" },
  featureSub: { color: MUTED, fontSize: 11, lineHeight: 16, marginTop: 3 },
  chevron: { color: "#8CA0BA", fontSize: 25 },
  learningCard: { backgroundColor: "#E8EEF8", borderRadius: 16, padding: 17, flexDirection: "row", alignItems: "center" },
  learningCardTitle: { color: NAVY, fontSize: 15, fontWeight: "900" },
  learningCardCopy: { color: "#566982", fontSize: 12, lineHeight: 18, marginTop: 6, maxWidth: 250 },
  learningArrow: { color: BLUE, fontSize: 24, paddingLeft: 10 },
  homeFootnote: { color: "#8694A7", fontSize: 10, lineHeight: 15, marginTop: 16, textAlign: "center" },
  listHeading: { marginBottom: 16 },
  backText: { color: BLUE, fontWeight: "800", fontSize: 13, marginBottom: 16 },
  pageTitle: { color: NAVY, fontSize: 25, fontWeight: "900", letterSpacing: -0.5 },
  pageSub: { color: MUTED, fontSize: 12, lineHeight: 18, marginTop: 6 },
  roomCard: { backgroundColor: "#FFFFFF", borderRadius: 17, borderWidth: 1, borderColor: "#E6ECF4", padding: 16, marginBottom: 12 },
  roomCardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  roomIcon: { width: 39, height: 39, borderRadius: 12, backgroundColor: "#E9F0FB", alignItems: "center", justifyContent: "center" },
  lectureIcon: { backgroundColor: "#E8F5F1" },
  roomIconText: { color: BLUE, fontSize: 20, fontWeight: "900" },
  statusPill: { backgroundColor: "#EEF2F7", paddingHorizontal: 9, paddingVertical: 5, borderRadius: 20 },
  statusLive: { backgroundColor: "#E5F5EC" },
  statusScheduled: { backgroundColor: "#EEF2F7" },
  statusText: { color: "#66768D", fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },
  statusLiveText: { color: "#117648" },
  roomTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  roomDescription: { color: "#64748B", fontSize: 12, lineHeight: 18, marginTop: 5 },
  roomHost: { color: "#8190A3", fontSize: 11, marginTop: 9 },
  listError: { color: "#B42318", fontSize: 12, lineHeight: 18, marginBottom: 12 },
  listLoading: { padding: 34, alignItems: "center", gap: 12 },
  emptyPanel: { padding: 23, borderRadius: 16, backgroundColor: "#FFFFFF", alignItems: "center", borderWidth: 1, borderColor: "#E6ECF4", marginTop: 4 },
  emptyIcon: { color: BLUE, fontSize: 32, marginBottom: 9 },
  emptyTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  emptyCopy: { color: MUTED, textAlign: "center", lineHeight: 19, fontSize: 12, marginTop: 7 },
  meetingScreen: { flex: 1, backgroundColor: "#07152F" },
  meetingTopbar: { minHeight: 62, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#203453" },
  meetingEyebrow: { color: "#9CB0CC", fontSize: 8, letterSpacing: 1.3, fontWeight: "900" },
  meetingTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "800", marginTop: 4 },
  leaveButton: { backgroundColor: "#A72929", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, marginLeft: 10 },
  leaveButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  learningScreen: { flex: 1, backgroundColor: "#FFFFFF" },
  subHeader: { height: 52, backgroundColor: "#FFFFFF", flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: "#E6ECF4" },
  subHeaderTitle: { color: NAVY, fontWeight: "900", fontSize: 14 },
  webHeaderAction: { minWidth: 76, paddingVertical: 10 },
  webMenuText: { color: BLUE, fontWeight: "800", fontSize: 12 },
  webRefreshText: { color: BLUE, fontWeight: "800", fontSize: 12, textAlign: "right" },
  webLoading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
});
