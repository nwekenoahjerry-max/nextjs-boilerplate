# ClerkMe session recordings: host-owned Google Drive master and private ClerkMe playback

## Recording and retention model

ClerkMe uses a private Cloudflare R2 bucket named `clerkme-recordings` as a temporary playback buffer for Lecture Hall and Study Rooms.

**Recording timing:** RealtimeKit does not expose partial MP4 bytes from one active composite recording. ClerkMe therefore rotates Study Room capture into short, independently finalised segments. The host's connected client checkpoints approximately every four minutes; RealtimeKit's ten-minute segment limit provides a server-side rollover if the host browser disconnects. When one segment is stopped, RealtimeKit uploads that part while the next segment can continue recording. Each completed part is transferred into private R2 storage, so earlier parts are saved before the meeting ends. The final active part is uploaded after the host stops recording or the provider meeting ends. RealtimeKit's separate track-recording feature currently supports audio tracks only, not video.

1. The Study Room host starts recording after informing attendees and obtaining the required consent. Google Drive is not required to start recording.
2. RealtimeKit captures the room as a composite video segment.
3. ClerkMe checkpoints the active segment approximately every four minutes and starts the next segment before stopping the previous one. If the host's browser disconnects, RealtimeKit's ten-minute maximum-duration event triggers a server-side rollover while the meeting remains live.
4. When a segment is finalised, the signed `recording.statusUpdate` webhook records its metadata and queues a durable D1 delivery job.
5. The scheduled `clerkme-lecture-recordings` Worker transfers each completed segment into the private `RECORDINGS` R2 binding under `recordings/`. The one-minute cron remains the retry and recovery path.
6. Joined students can watch completed parts in ClerkMe while the meeting is still running. The player advances through the saved parts in order; the final part appears after it has been finalised and transferred.
7. If the host has connected Google Drive, the Worker automatically queues a permanent copy of each segment into the host's `ClerkME Lecture Recordings` Drive folder.
8. If the host connects Drive later, the host can use **Save all parts now** while the seven-day R2 copies remain available.
9. The host's Drive files are the permanent master archive. Hosts and authorised attendees continue to watch or download through ClerkMe.
10. After the R2 buffer expires, ClerkMe's authenticated recording endpoint streams a completed host-owned Drive file to the authorised host or attendee. The Drive file ID and OAuth credentials remain server-side; participants do not need to connect their own Google Drive to watch.
11. The Worker removes expired R2 objects. A bucket lifecycle rule also deletes objects under `recordings/` after 604800 seconds as a backstop.

**The seven-day limit applies to each temporary R2 segment.** It does not delete a successfully saved master copy in the host's Google Drive. A participant may also request a separate personal Drive copy, but that is optional and is not needed for playback.

If the host has not connected Drive, each private R2 segment remains available for seven days. The host must connect Drive and save all parts before those temporary copies expire if permanent host-owned storage is required.

## Access and privacy

- The R2 bucket is private. Do not enable public access or create long-lived public download links.
- Recording-file endpoints verify the ClerkMe session, session membership and actual attendance before serving either the R2 object or the host's Drive file.
- A non-attendee cannot retrieve a recording by guessing its URL.
- The host's Google Drive URL is only shown to the host. Attendees receive an authenticated ClerkMe playback URL.
- Google OAuth refresh tokens are encrypted at rest in D1 and used only by server-side functions and the scheduled Worker.
- Video playback supports HTTP byte-range requests so browser seeking works without downloading the entire MP4 first.
- Download requests use attachment disposition; watch requests use inline disposition.
- When the host's permanent Drive copy is saved, ClerkMe no longer displays the seven-day expiry for that recording.
- Only educational or de-identified session content may be recorded. Never record patient-identifiable information without the required lawful basis and informed consent.

## Host Google Drive connection

The host can connect Google Drive from the recording storage panel inside a live Lecture Hall or Study Room.

1. The host selects **Connect Google Drive**. If already connected, the panel displays the connected Google account and offers a status refresh.
2. ClerkMe opens Google's authorisation-code popup on the current page. The host stays in the Lecture Hall or Study Rooms; the app does not navigate away.
3. The popup returns a short-lived authorisation code to ClerkMe's browser callback. The browser posts the code to the authenticated same-origin Pages Function with Google's recommended `X-Requested-With` header.
4. The Pages Function exchanges the code using the OAuth client secret, verifies the Google account, encrypts and stores the refresh token in D1, and returns the connected account email. Access and refresh tokens are never sent to the browser.
5. For future Study Room recordings, the Worker automatically queues a permanent copy of each completed segment. For existing parts still within the seven-day R2 window, the host selects **Save all parts now**.
6. The host panel shows queued/processing status and changes to **Permanent copy saved** only after Google Drive confirms the upload. The host can then open the Drive copy.

The initial Drive connection still requires explicit Google consent for the narrow `drive.file` scope. Once a refresh token has been stored, later copies use it without asking the host to sign into Google again, unless the host revokes access or Google invalidates the grant.

### Google OAuth client configuration

The popup code flow uses the same Google OAuth web client ID as ClerkMe's existing Google sign-in. In Google Cloud Console, that OAuth client must list these **Authorised JavaScript origins**:

- `https://clerkme.com.ng`
- `https://www.clerkme.com.ng`

The popup flow does not use a full-page callback redirect URI. The backend exchanges the code using the exact origin of the ClerkMe page that opened the popup. If the OAuth consent screen is still in **Testing** mode with an External audience, only accounts listed as test users can approve Drive access; basic Google sign-in can still work for other users because it requests identity scopes only. For public ClerkMe use, publish the OAuth app to Production and complete any brand verification Google requires. The `drive.file` scope is the recommended, non-sensitive per-file scope.

Attendees can watch or download through ClerkMe without connecting Google Drive. A participant who wants a separate personal copy can still connect their own Drive and request one; that personal copy never replaces the host's master file.

## Cloudflare bindings and scheduled Worker

| Environment | Binding | Bucket |
|---|---|---|
| Pages production | `RECORDINGS` | `clerkme-recordings` |
| Pages preview | `RECORDINGS` | `clerkme-recordings` |
| `clerkme-lecture-recordings` Worker | `RECORDINGS` | `clerkme-recordings` |

The Worker also uses the existing production D1 database and these existing variables/secrets:

- `GOOGLE_CLIENT_ID` — existing ClerkMe Google OAuth client ID.
- `GOOGLE_CLIENT_SECRET` — the matching OAuth client secret.
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY` — the same base64-encoded 32-byte key used by Pages to encrypt Drive refresh tokens.

The scheduled trigger is every minute (`* * * * *`). It processes the Lecture Hall and Study Rooms delivery queues, processes one host or participant Drive-copy job, and deletes expired R2 objects. Keep the cron trigger active.

The R2 lifecycle rule is scoped only to the `recordings/` prefix with an age of 604800 seconds. It does not apply to ClerkMe source materials or status media.

## Database migration

The recording and per-user Drive-copy schema is introduced in:

- `migrations/0025_lecture_recordings_google_drive.sql`
- `migrations/0026_study_room_google_drive_recordings.sql`
- `migrations/0027_private_r2_recordings.sql`
- `migrations/0028_recording_drive_copy_versions.sql`
- `migrations/0029_study_room_recording_segments.sql`

Migration 0025 introduces Lecture Hall recording metadata and encrypted Google Drive connections. Migration 0026 extends the Drive recording pipeline to Study Rooms. Migration 0027 adds the seven-day private R2 fields and the Drive-copy job queue. Migration 0028 adds `session_id` so each Drive-copy job is associated with the exact RealtimeKit recording version. Migration 0029 adds the per-segment Study Room recording table, automatic rollover fields, and provider-source expiry metadata.

Migrations 0025–0029 are already reflected in the current production D1 schema. Do not reapply them during this deployment.

## RealtimeKit webhook

The registered webhook remains:

- URL: `https://clerkme.com.ng/api/webhooks/realtimekit`
- Event: `recording.statusUpdate`
- Enabled: Yes

The endpoint verifies the `rtk-signature` before processing a recording event. For Study Rooms, it records each segment, starts the next segment on the provider's maximum-duration rollover while the meeting is live, and queues the completed segment for the scheduled Worker. The Worker transfers each part independently of the host's browser connection.

## Operational checks

After a deployment, verify:

1. The `clerkme-recordings` bucket exists and remains private.
2. Pages production and preview both have the `RECORDINGS` R2 binding.
3. The `clerkme-lecture-recordings` Worker has its `DB`, Google credentials and `RECORDINGS` bindings and its one-minute cron trigger is active.
4. A short Lecture Hall recording and a Study Room recording can each be started without connecting Google Drive.
5. Keep a Study Room live for at least five minutes and confirm that the first completed segment reaches Ready while the next segment is still recording.
6. Disconnect the host browser after a segment has been saved; confirm the server-side ten-minute rollover continues while the room remains live.
7. End the room and confirm students who attended can play all saved parts in order, including the final part after it finishes uploading.
5. With Drive connected before recording, the host's permanent file is queued and eventually appears in the host's Drive folder.
6. With Drive not connected before recording, the host can connect afterward and save the existing recording while the temporary R2 copy remains.
7. The host panel shows **Permanent copy saved** only after Google Drive confirms the upload.
8. The host and an attendee who actually joined can watch and seek the recording inside ClerkMe without connecting the attendee's Google Drive.
9. After the R2 object expires, the host and an attendee who actually joined can still watch through the authenticated Drive stream.
10. A non-attendee cannot open the recording URL.
11. Participant personal Drive copies remain optional and do not replace the host's master file.

Use consenting test accounts and non-clinical or fully de-identified test content. The post-expiry Drive-stream scenario must be explicitly tested; a successful build alone does not prove that runtime path works.
