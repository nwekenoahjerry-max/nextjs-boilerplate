# ClerkME session recordings: private R2 delivery and optional Google Drive copies

## Recording and retention model

ClerkME uses a dedicated private Cloudflare R2 bucket named `clerkme-recordings` for completed Lecture Hall and Study Room videos.

1. The lecturer or Study Room host starts and stops recording inside the live session. Google Drive is **not required** to start a recording.
2. RealtimeKit records the meeting and temporarily stages the finished MP4 in its recording service.
3. The signed `recording.statusUpdate` webhook queues a durable D1 job.
4. The `clerkme-lecture-recordings` scheduled Worker streams the MP4 into the private `RECORDINGS` R2 binding under the `recordings/` prefix.
5. Once R2 confirms the upload, ClerkME marks the recording ready and sets `recording_expires_at` to seven days after upload.
6. Only the host and users who actually joined the session can watch or download it. The file is streamed through a ClerkMe-authenticated route with HTTP Range support; the R2 bucket is not public.
7. Users can watch or manually download the MP4 while it remains in ClerkME. They can also request a separate copy in their own Google Drive. That action is optional and is not needed for playback.
8. The Worker deletes expired R2 objects and clears their active R2 key. A bucket lifecycle rule also deletes objects under `recordings/` after 604800 seconds as a backstop.

**The seven-day limit applies to ClerkME's temporary R2 copy.** A Drive copy a user requested and successfully saved to their own Drive is a separate file in that user's account; the ClerkME expiry does not delete that personal Drive copy.

## Access and privacy

- The bucket is private. Do not enable public access or create long-lived public download links.
- The recording-file endpoints verify the ClerkME session, session membership and actual attendance on every request.
- A non-attendee cannot retrieve a recording by guessing its URL.
- Video playback supports byte-range requests so browser seeking can work without downloading the entire MP4 first.
- A download request is served with attachment disposition. A watch request is served inline.
- Expired recordings are denied by the API as soon as their database expiry time is reached. R2 lifecycle deletion is a storage backstop; lifecycle execution can take additional time after the nominal expiry.
- Only educational or de-identified session content may be recorded. Never record patient-identifiable information without the required lawful basis and consent.

## Optional personal Google Drive copies

Each user chooses whether to save a permanent copy of a recording they hosted or attended.

1. The user chooses **Save to my Google Drive** from the recording card or live recording panel.
2. If Drive is not linked, ClerkME opens Google's authorisation-code popup on the current page. The user stays in the Lecture Hall or Study Rooms; the app does not navigate away.
3. The popup returns a short-lived authorisation code to ClerkME's browser callback. The browser posts that code to the authenticated same-origin Pages Function with Google's recommended `X-Requested-With` header.
4. The Pages Function exchanges the code using the OAuth client secret, verifies the Google account, encrypts and stores the refresh token in D1, and returns the connected account email. Access and refresh tokens are never sent to the browser.
5. ClerkME queues a separate `recording_drive_copies` job for that user and session.
6. The scheduled Worker reads the temporary R2 MP4 and uploads a separate file to that user's `ClerkME Lecture Recordings` Drive folder.
7. Once Google Drive confirms the file, ClerkME displays the user's Drive copy link.

The initial Drive connection still requires explicit Google consent for the narrow `drive.file` scope. Once a refresh token has been stored, later saves use it without asking the user to sign into Google again, unless the user revokes access or Google invalidates the grant.

### Google OAuth client configuration

The popup code flow uses the same Google OAuth web client ID as ClerkME's existing Google sign-in. In Google Cloud Console, that OAuth client must list these **Authorised JavaScript origins**:

- `https://clerkme.com.ng`
- `https://www.clerkme.com.ng`

The popup flow does not use a full-page callback redirect URI. The backend exchanges the code using the exact origin of the ClerkME page that opened the popup. If the OAuth consent screen is still in **Testing** mode with an External audience, only accounts listed as test users can approve Drive access; the basic Google sign-in can still work for other users because it requests identity scopes only. For public ClerkME use, publish the OAuth app to Production and complete any brand verification Google requires. The `drive.file` scope is the recommended, non-sensitive per-file scope.

Each attendee who wants their own permanent copy must link their own Google Drive once. The host's Drive connection is not reused to write into attendees' personal accounts. An attendee can still watch and download through ClerkME without linking Google Drive.

## Cloudflare bindings and scheduled Worker

The dedicated bucket binding is:

| Environment | Binding | Bucket |
|---|---|---|
| Pages production | `RECORDINGS` | `clerkme-recordings` |
| Pages preview | `RECORDINGS` | `clerkme-recordings` |
| `clerkme-lecture-recordings` Worker | `RECORDINGS` | `clerkme-recordings` |

The Worker also uses the existing production D1 database and these existing variables/secrets:

- `GOOGLE_CLIENT_ID` — existing ClerkME Google OAuth client ID.
- `GOOGLE_CLIENT_SECRET` — the matching OAuth client secret.
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY` — the same base64-encoded 32-byte key used by Pages to encrypt Drive refresh tokens.

The scheduled trigger is every minute (`* * * * *`). It processes the lecture and Study Room delivery queues, processes one optional personal Drive-copy job, and deletes expired R2 objects. Keep the cron trigger active.

The R2 lifecycle rule is scoped only to the `recordings/` prefix with an age of 604800 seconds. It does not apply to ClerkME source materials or status media.

## Database migration

The R2 storage fields and per-user Drive-copy queue are introduced in:

`migrations/0027_private_r2_recordings.sql` and `migrations/0028_recording_drive_copy_versions.sql`.

Migration 0027 adds `recording_r2_key` and `recording_expires_at` to `lecture_sessions` and `study_rooms`, and creates `recording_drive_copies` with per-user idempotency and retry state.

Apply both migrations once to the production `clerkme` D1 database before deploying code that reads these fields. Migration 0027 creates the seven-day R2 fields and Drive-copy queue; migration 0028 adds `session_id` so every personal Drive copy is bound to the exact RealtimeKit recording version. Both migrations have been applied to the current production database.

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
4. A short test lecture can be recorded without connecting Google Drive.
5. The completed video appears in the ClerkME recording list for the host and a test participant who actually joined.
6. Watch, seek and download work while the recording is within its seven-day window.
7. A test user can request a Drive copy and sees a personal Drive link after the asynchronous upload is complete.
8. A non-attendee cannot open the recording URL.
9. Expired records are no longer served, and the Worker deletes their R2 objects.

Use consenting test accounts and non-clinical or fully de-identified test content.
