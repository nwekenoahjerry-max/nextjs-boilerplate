# ClerkMe session recordings: host-owned Google Drive master and private ClerkMe playback

## Recording and retention model

ClerkMe uses a private Cloudflare R2 bucket named `clerkme-recordings` as a temporary playback buffer for Lecture Hall and Study Rooms.

**Recording timing limitation:** RealtimeKit's standard composite video recording is captured during the live meeting, but its final file is uploaded only after recording stops. Its `UPLOADING` state begins after stop. RealtimeKit's separate track-recording feature currently supports audio tracks only, not video. Therefore, the immediate dispatch below removes ClerkMe's extra cron wait after the provider finishes, but it does not claim to stream a playable MP4 into ClerkMe's R2 bucket during the live call. A true live-segment recorder requires a separate custom recording pipeline.

1. The lecturer or Study Room host starts and stops the recording in the live session. Google Drive is not required to start recording.
2. RealtimeKit records the meeting and stages the completed MP4.
3. The signed `recording.statusUpdate` webhook queues a durable D1 delivery job when RealtimeKit reports `UPLOADED`.
4. The webhook dispatches the verified event to the `clerkme-lecture-recordings` Worker, which re-verifies the provider signature and starts the matching R2 transfer immediately. The one-minute scheduled trigger remains the durable retry and recovery path.
5. The Worker streams the MP4 into the private `RECORDINGS` R2 binding under `recordings/`.
6. After R2 confirms the upload, ClerkMe marks the recording ready and retains this temporary copy for seven days.
7. If the host has already connected Google Drive, the Worker automatically queues a second copy into the host's `ClerkME Lecture Recordings` Drive folder. ClerkMe marks the permanent copy saved only after Google Drive confirms the upload and the Drive file ID is stored.
8. If the host connects Drive after the meeting has been recorded, the host can use the visible **Save recording to host Drive** action while the temporary R2 copy is still available.
9. The host's Drive file is the permanent master copy. Hosts and authorised attendees continue to watch or download through ClerkMe.
10. Once the R2 buffer expires, ClerkMe's authenticated recording endpoint streams the host's private Drive file to the authorised host or attendee. The Drive file ID and OAuth credentials remain server-side; participants do not need to connect their own Google Drive to watch.
11. The Worker deletes expired R2 objects and clears their active R2 key. A bucket lifecycle rule also deletes objects under `recordings/` after 604800 seconds as a backstop.

**The seven-day limit applies only to ClerkMe's temporary R2 buffer.** It does not delete a successfully saved master copy in the host's Google Drive. A participant may also request a separate personal Drive copy, but that is optional and is not needed for playback.

If the host has not connected Drive, the temporary R2 copy remains available for seven days. The host must connect and save it before the temporary copy expires if permanent host-owned storage is required.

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
5. For future recordings, the scheduled Worker automatically queues the host's permanent copy. For an existing recording still within the seven-day R2 window, the host selects **Save recording to host Drive**.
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

Migration 0025 introduces Lecture Hall recording metadata and encrypted Google Drive connections. Migration 0026 extends the Drive recording pipeline to Study Rooms. Migration 0027 adds the seven-day private R2 fields and the Drive-copy job queue. Migration 0028 adds `session_id` so each Drive-copy job is associated with the exact RealtimeKit recording version.

These migrations are already part of ClerkMe's current production schema. Do not reapply them during this UI/backend deployment.

## RealtimeKit webhook

The registered webhook remains:

- URL: `https://clerkme.com.ng/api/webhooks/realtimekit`
- Event: `recording.statusUpdate`
- Enabled: Yes

The endpoint verifies the `rtk-signature` before queuing an upload. It stores the temporary download URL and file metadata in D1 so the scheduled Worker can transfer the video independently of the live meeting.

## Operational checks

After a deployment, verify:

1. The `clerkme-recordings` bucket exists and remains private.
2. Pages production and preview both have the `RECORDINGS` R2 binding.
3. The `clerkme-lecture-recordings` Worker has its `DB`, Google credentials and `RECORDINGS` bindings and its one-minute cron trigger is active.
4. A short test lecture and a short Study Room can each be recorded without connecting Google Drive.
5. With Drive connected before recording, the host's permanent file is queued and eventually appears in the host's Drive folder.
6. With Drive not connected before recording, the host can connect afterward and save the existing recording while the temporary R2 copy remains.
7. The host panel shows **Permanent copy saved** only after Google Drive confirms the upload.
8. The host and an attendee who actually joined can watch and seek the recording inside ClerkMe without connecting the attendee's Google Drive.
9. After the R2 object expires, the host and an attendee who actually joined can still watch through the authenticated Drive stream.
10. A non-attendee cannot open the recording URL.
11. Participant personal Drive copies remain optional and do not replace the host's master file.

Use consenting test accounts and non-clinical or fully de-identified test content. The post-expiry Drive-stream scenario must be explicitly tested; a successful build alone does not prove that runtime path works.
