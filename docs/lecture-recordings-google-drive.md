# ClerkME Lecture Recordings → Google Drive

## Architecture

ClerkME does not store the lecture MP4 in its own application database or R2 material library.

1. A host connects a Google Drive account once per ClerkME account, from either Study Rooms or Lecture Hall. The saved connection is shared by both workspaces, so connecting in one does not require connecting again in the other.
2. The lecturer starts/stops recording from the live Lecture Hall.
3. RealtimeKit records the meeting and temporarily stores the finished MP4 in its R2 bucket.
4. The signed \`recording.statusUpdate\` webhook adds a small durable job to ClerkME's D1 database.
5. The separate \`clerkme-lecture-recordings\` Worker transfers the MP4 to the lecturer's \`ClerkME Lecture Recordings\` Drive folder.
6. The Worker grants view access to students who actually joined the lecture. It processes access grants in small batches and retries individual failures.
7. ClerkME shows the Drive watch link only to the lecturer and attendees whose Drive permission was confirmed.

### Study Room recordings

The same pipeline also supports Study Rooms. The room host acts as the lecturer and owns the recording; co-hosts do not control recording. The host uses the same Google Drive connection shared with Lecture Hall, then starts or stops recording from the Study Room dock. Participants see a recording indicator while capture is active. When the room recording finishes, the signed RealtimeKit webhook queues a separate Study Room delivery job. The Worker uploads the MP4 to the host's existing ClerkME Drive folder and shares view-only access only with members whose `study_room_members.joined_at` is populated. The host's file remains the single original; each participant receives a Drive invitation and a ClerkME watch link only after the permission grant is confirmed.

Study Rooms use their own `study_room_recording_jobs` and `study_room_recording_access` tables and their own recording status columns on `study_rooms`. This keeps room attendance and sharing isolated from Lecture Hall attendance. The same per-host Google Drive connection, OAuth flow, RealtimeKit webhook and scheduled Worker are reused. A host who connected Drive from Study Rooms can record a Lecture Hall session without connecting again, and vice versa.

**How the student receives it:** the lecturer remains the owner of one MP4 in the lecturer's Google Drive. Each attendee receives an email invitation and view-only permission; the video appears in that attendee's Google Drive under **Shared with me**. This does not create a second physical copy inside every attendee's My Drive. An attendee can add a shortcut to My Drive. Automatically copying independent files into each student's personal Drive would require each student to connect their own Google Drive account and grant ClerkME permission.

RealtimeKit's temporary download URL is retained only while a transfer is pending; its recording guide states that these provider-side files are removed after seven days. The worker therefore needs to be deployed and its cron trigger enabled.

## Google Cloud setup

Use the existing Google OAuth **Web application** client already associated with ClerkME where possible. This avoids changing the Google client ID used by student sign-in.

1. In Google Cloud Console, select the project used for ClerkME and enable **Google Drive API**.
2. Open **APIs & Services → Credentials** and edit the existing OAuth 2.0 Web client.
3. Add these authorised JavaScript origins:
   - \`https://clerkme.com.ng\`
   - \`https://www.clerkme.com.ng\`
4. Add these authorised redirect URIs:
   - \`https://clerkme.com.ng/api/google-drive/callback\`
   - \`https://www.clerkme.com.ng/api/google-drive/callback\`
5. In the OAuth consent configuration, make sure the app requests \`openid\`, \`email\` and \`https://www.googleapis.com/auth/drive.file\`. ClerkME requests the narrow \`drive.file\` scope rather than access to a lecturer's entire Drive.
6. Copy the OAuth client **secret**. Do not put it in source code, a browser variable, a GitHub commit or a message.

For a short development test, the OAuth consent screen can remain in Testing and the lecturer Google account can be added as a test user. **Do not leave a production lecturer account on a Testing-only OAuth app:** Google's current OAuth rules limit refresh tokens issued to external apps in Testing to seven days when the app requests scopes beyond basic profile/email. Publish the app to Production before relying on long-lived Drive connections. The `drive.file` scope is the narrow, non-sensitive Drive scope and is recommended by Google; follow the basic OAuth app verification steps presented in Google Cloud Console. See [Google's refresh-token lifetime guidance](https://developers.google.com/identity/protocols/oauth2) and [Drive scope guidance](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

## Cloudflare Pages production secrets

In **Cloudflare → Workers & Pages → clerkmd → Settings → Variables and Secrets → Production**, add:

- \`GOOGLE_CLIENT_SECRET\`: the OAuth Web client secret copied from Google Cloud.
- \`GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY\`: a base64-encoded 32-byte random key.

The existing \`GOOGLE_CLIENT_ID\` value is reused. Do not replace it unless you are deliberately changing ClerkME's sign-in OAuth client.

Generate an encryption key locally; do not send it in chat or commit it to GitHub.

PowerShell:
\`\`\`powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
\`\`\`

OpenSSL:
\`\`\`bash
openssl rand -base64 32
\`\`\`

Keep a secure backup of the encryption key. Refresh tokens already stored in D1 cannot be decrypted if this key is lost or changed.

## Database migration

Apply \`migrations/0025_lecture_recordings_google_drive.sql\` to the **production** \`clerkme\` D1 database after the code is deployed and before using the new endpoints.

Use the D1 database's SQL console in Cloudflare and execute the migration file exactly once. Do not apply it to the preview database when you intend to connect the production ClerkME domain.

## Deploy the scheduled recording Worker

Deploy the separate worker from the repository root:

\`\`\`bash
npx wrangler deploy --config workers/lecture-recordings/wrangler.toml
\`\`\`

In **Cloudflare → Workers & Pages → clerkme-lecture-recordings → Settings → Variables and Secrets**, add the following secrets/variables to the Worker as well:

- \`GOOGLE_CLIENT_ID\`: the same Web OAuth client ID used by ClerkME.
- \`GOOGLE_CLIENT_SECRET\`: the same OAuth client secret.
- \`GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY\`: the exact same encryption key used by Pages.

The Worker already declares the production D1 binding to \`clerkme\` and runs a scheduled trigger every minute. Confirm the deployment is active and the cron trigger is visible.

## Register the RealtimeKit webhook

In Cloudflare RealtimeKit, open the ClerkME app's **Webhooks** settings and register:

- URL: \`https://clerkme.com.ng/api/webhooks/realtimekit\`
- Event: \`recording.statusUpdate\`
- Enabled: Yes

The endpoint verifies the \`rtk-signature\` against RealtimeKit's published RSA public key before it accepts any event. It returns a success response only after the event has been stored as a D1 job.

## Test plan

Use a short test lecture with consenting test participants and no patient-identifiable material.

1. Sign in as a lecturer and open the Virtual Lecture Hall.
2. Connect Google Drive and confirm the connected account shown in ClerkME.
3. Start a short test lecture with a second ClerkME account.
4. The lecturer starts recording. Confirm the recording notice is visible to all participants.
5. Stop the recording, or end the lecture. The room should remain usable while the upload runs in the background.
6. Wait for the recording state to reach **Recording ready**. Verify that the MP4 appears in the lecturer's Drive folder.
7. Confirm that the lecturer and the attendee can open the recording, and that a non-attendee cannot see its URL.
8. Confirm a new test lecture can be recorded after the first transfer has completed.

## Operational notes

- Each lecturer owns the Drive copy for their lectures. If that Google account is disconnected, deleted or loses access, its recordings may become unavailable.
- The MP4 is shared with the Google email on the attendee's ClerkME profile. The attendee should open Drive with that same Google account.
- A student's access grant can fail independently. ClerkME retries failed grants and only exposes the watch link after that attendee's permission has succeeded.
- RealtimeKit keeps its copy temporarily while ClerkME transfers it; the worker should be monitored for failed jobs.
- The worker sends at most eight attendee permission requests per scheduled execution to avoid a large burst of subrequests.
- This first version records the RealtimeKit meeting output. Do not discuss patient-identifiable cases or display identifiable patient information during a recorded lecture.
