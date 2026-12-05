# ClerkMe Android application

This is a companion native application for ClerkMe. It lives in its own folder and is intentionally isolated from the existing Next.js website.

## Initial scope

- Expo SDK 58 / React Native 0.88.
- Existing ClerkMe email-and-password accounts.
- Mobile API sessions stored using Expo SecureStore.
- Existing Cloudflare Pages Functions for room lists and room joining.
- Cloudflare RealtimeKit React Native UI Kit.
- Android foreground meeting service with ClerkMe notification text.
- A WebView entry point for the existing ClerkMe learning website.

## Requirements

- Node.js 22.13 or newer.
- Android Studio with Android SDK 37 and a compatible JDK 17 toolchain.
- An Android device or emulator.
- Expo Application Services (EAS) account for cloud APK builds.

## Install and run

From this directory:

```bash
npm install
npx expo install --fix
npx expo-doctor
npx expo prebuild --platform android
npx expo run:android
```

RealtimeKit uses native modules. Expo Go is not supported for this app; use an Expo development build or a local native build.

For a signed private APK:

```bash
npx eas-cli build --platform android --profile preview
```

The public beta APK produced from the `main` branch is a standalone Android **release** build for 64-bit ARM devices (`arm64-v8a`) and is configured to use the production API at `https://clerkme.com.ng`. The app currently supports email-and-password sign-in; native Google sign-in is not yet available. This is a direct-install beta APK, not a Google Play production release. A Play Store release still requires a stable production signing key, store listing, and device testing.

## API authentication

The app signs in through `POST /api/mobile/login`. The backend verifies the same email/password credentials used by the website and creates a normal ClerkMe session. The returned random session token is stored using secure device storage and sent as an Authorization Bearer token.

The existing web authentication cookie remains unchanged. The shared `requireUser` helper will accept either the existing secure cookie or a bearer session, allowing the established Study Rooms and Lecture Hall join endpoints to be reused without exposing the Cloudflare administrative token.

## First-prototype limits

- Email/password sign-in comes first. Native Google sign-in needs its own OAuth client configuration and callback flow.
- The learning workspace opens the existing website in a WebView. A short-lived, same-origin session handoff sets the existing HttpOnly ClerkMe cookie in the app's WebView, so users do not need to sign in twice. The Android app's bearer token remains in SecureStore.
- The room list shows sessions already available to the signed-in user. Invitation-link deep links and room creation are follow-up tasks.
- The meeting UI begins with RealtimeKit's standard UI Kit. ClerkMe-specific room layouts will be adapted after device testing.
- Android background media must be tested on physical devices, including Android 13+ notification permission and manufacturer battery restrictions.
- Force-stopping the app is not a supported background-call scenario.

## RealtimeKit Android release checklist

Before a production APK/AAB, follow the current RealtimeKit React Native release instructions:

- Confirm the RealtimeKit and ClerkMe release config plugins are applied during prebuild. The ClerkMe plugin adds `android.useFullClasspathForDexingTransform=true`, a unique `blob_provider_authority` string resource, and the published WebRTC ProGuard keep rules to the generated release configuration.
- Build a release APK and test video, audio, screen sharing, notifications and background transitions on real devices.

See the [Cloudflare RealtimeKit React Native quickstart](https://developers.cloudflare.com/realtime/realtimekit/quickstart/) and [Expo SDK 58 requirements](https://docs.expo.dev/versions/v58.0.0/).
