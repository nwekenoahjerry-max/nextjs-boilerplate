import type { Env } from "./auth";

type DriveConnection = {
  user_id: string;
  google_email: string;
  refresh_token_encrypted: string;
  folder_id: string | null;
};
type DriveFile = { id?: string; name?: string; webViewLink?: string; size?: string };

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}
function encryptionKey(env: Env): string {
  const key = env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY?.trim();
  if (!key) throw new Error("Google Drive token encryption is not configured.");
  return key;
}
export async function encryptDriveRefreshToken(env: Env, token: string): Promise<string> {
  const raw = decodeBase64(encryptionKey(env));
  if (raw.byteLength !== 32) throw new Error("Google Drive encryption key must be a base64-encoded 32-byte key.");
  const key = await crypto.subtle.importKey("raw", toArrayBuffer(raw), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: toArrayBuffer(iv) }, key, toArrayBuffer(new TextEncoder().encode(token)));
  return encodeBase64(iv) + "." + encodeBase64(new Uint8Array(encrypted));
}
async function decryptDriveRefreshToken(env: Env, value: string): Promise<string> {
  const parts = value.split(".");
  const ivPart = parts[0];
  const cipherPart = parts[1];
  if (!ivPart || !cipherPart) throw new Error("The saved Google Drive connection is invalid. Reconnect Google Drive.");
  const raw = decodeBase64(encryptionKey(env));
  if (raw.byteLength !== 32) throw new Error("Google Drive encryption key must be a base64-encoded 32-byte key.");
  const key = await crypto.subtle.importKey("raw", toArrayBuffer(raw), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: toArrayBuffer(decodeBase64(ivPart)) }, key, toArrayBuffer(decodeBase64(cipherPart)));
  return new TextDecoder().decode(plain);
}
export async function getDriveConnection(env: Env, userId: string): Promise<DriveConnection | null> {
  return env.DB.prepare(
    "SELECT user_id, google_email, refresh_token_encrypted, folder_id FROM google_drive_connections WHERE user_id = ? LIMIT 1"
  ).bind(userId).first<DriveConnection>();
}
export async function googleDriveAccessToken(env: Env, encryptedRefreshToken: string): Promise<string> {
  if (!env.GOOGLE_CLIENT_SECRET) throw new Error("Google Drive OAuth client secret is not configured.");
  const refreshToken = await decryptDriveRefreshToken(env, encryptedRefreshToken);
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: "refresh_token"
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body
  });
  const payload = await response.json().catch(() => ({})) as { access_token?: string; error?: string; error_description?: string };
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description || payload.error || "Google Drive could not refresh its access token.");
  }
  return payload.access_token;
}
async function driveRequest<T>(accessToken: string, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", Authorization: "Bearer " + accessToken, ...(init.headers || {}) }
  });
  const payload = await response.json().catch(() => ({})) as T & { error?: { message?: string } };
  if (!response.ok) {
    const detail = payload && typeof payload === "object" && "error" in payload ? payload.error?.message : "";
    throw new Error(detail || "Google Drive request failed (HTTP " + response.status + ").");
  }
  return payload;
}
export async function createDriveFolder(env: Env, encryptedRefreshToken: string): Promise<string> {
  const token = await googleDriveAccessToken(env, encryptedRefreshToken);
  const folder = await driveRequest<{ id?: string }>(
    token,
    "https://www.googleapis.com/drive/v3/files?fields=id",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "ClerkME Lecture Recordings", mimeType: "application/vnd.google-apps.folder" })
    }
  );
  if (!folder.id) throw new Error("Google Drive did not return the recordings folder ID.");
  return folder.id;
}
export async function uploadRecordingToDrive(
  env: Env,
  connection: DriveConnection,
  input: { downloadUrl: string; fileName: string; fileSize: number; lectureId?: string; studyRoomId?: string }
): Promise<DriveFile> {
  if (!/^https:\/\//i.test(input.downloadUrl)) throw new Error("RealtimeKit returned an invalid recording download address.");
  if (!input.lectureId && !input.studyRoomId) throw new Error("A lecture or study room ID is required to identify this recording.");
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize <= 0 || input.fileSize > 2_000_000_000) {
    throw new Error("The recording file size is unavailable or exceeds the current 2 GB transfer limit.");
  }
  const token = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  let folderId = connection.folder_id;
  if (!folderId) {
    folderId = await createDriveFolder(env, connection.refresh_token_encrypted);
    await env.DB.prepare("UPDATE google_drive_connections SET folder_id = ?, updated_at = unixepoch() WHERE user_id = ? AND folder_id IS NULL")
      .bind(folderId, connection.user_id)
      .run();
  }
  const source = await fetch(input.downloadUrl, { headers: { Accept: "video/mp4" } });
  if (!source.ok || !source.body) throw new Error("The RealtimeKit recording could not be downloaded (HTTP " + source.status + ").");
  const metadata = {
    name: input.fileName,
    mimeType: "video/mp4",
    parents: [folderId],
    appProperties: input.studyRoomId
      ? { clerkmeStudyRoomId: input.studyRoomId }
      : { clerkmeLectureId: input.lectureId || "" }
  };
  const initResponse = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,size",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(input.fileSize)
      },
      body: JSON.stringify(metadata)
    }
  );
  if (!initResponse.ok) {
    await source.body.cancel().catch(() => undefined);
    throw new Error("Google Drive could not initialise the video upload (HTTP " + initResponse.status + ").");
  }
  const uploadUrl = initResponse.headers.get("Location");
  if (!uploadUrl) {
    await source.body.cancel().catch(() => undefined);
    throw new Error("Google Drive did not return a resumable upload address.");
  }
  const uploadResponse = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(input.fileSize),
      "Content-Range": "bytes 0-" + (input.fileSize - 1) + "/" + input.fileSize
    },
    body: source.body
  });
  const uploaded = await uploadResponse.json().catch(() => ({})) as DriveFile & { error?: { message?: string } };
  if (!uploadResponse.ok || !uploaded.id) {
    throw new Error(uploaded.error?.message || "Google Drive could not finish the video upload (HTTP " + uploadResponse.status + ").");
  }
  return uploaded;
}
export async function findDriveCopy(
  env: Env,
  connection: DriveConnection,
  recordingId: string,
  userId: string,
  recordingType: "lecture" | "study_room"
): Promise<DriveFile | null> {
  const token = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  const propertyKey = recordingType === "study_room" ? "clerkmeStudyRoomId" : "clerkmeLectureId";
  const escapeQuery = (value: string) => value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const query = "appProperties has { key='" + propertyKey + "' and value='" + escapeQuery(recordingId) + "' } and appProperties has { key='clerkmeSavedByUserId' and value='" + escapeQuery(userId) + "' } and trashed = false";
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", query);
  url.searchParams.set("pageSize", "5");
  url.searchParams.set("orderBy", "createdTime desc");
  url.searchParams.set("fields", "files(id,name,webViewLink,size)");
  const result = await driveRequest<{ files?: DriveFile[] }>(token, url.toString());
  return result.files?.[0] || null;
}

export async function uploadRecordingStreamToDrive(
  env: Env,
  connection: DriveConnection,
  input: { body: ReadableStream; fileName: string; fileSize: number; userId: string; lectureId?: string; studyRoomId?: string }
): Promise<DriveFile> {
  if (!input.lectureId && !input.studyRoomId) throw new Error("A lecture or Study Room ID is required to identify this recording.");
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize <= 0 || input.fileSize > 2_000_000_000) {
    throw new Error("The recording file size is unavailable or exceeds the current 2 GB transfer limit.");
  }
  const token = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  let folderId = connection.folder_id;
  if (!folderId) {
    folderId = await createDriveFolder(env, connection.refresh_token_encrypted);
    await env.DB.prepare("UPDATE google_drive_connections SET folder_id = ?, updated_at = unixepoch() WHERE user_id = ? AND folder_id IS NULL")
      .bind(folderId, connection.user_id)
      .run();
  }
  const metadata = {
    name: input.fileName,
    mimeType: "video/mp4",
    parents: [folderId],
    appProperties: {
      ...(input.studyRoomId ? { clerkmeStudyRoomId: input.studyRoomId } : { clerkmeLectureId: input.lectureId || "" }),
      clerkmeSavedByUserId: input.userId
    }
  };
  const initResponse = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,size",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(input.fileSize)
      },
      body: JSON.stringify(metadata)
    }
  );
  if (!initResponse.ok) {
    await input.body.cancel().catch(() => undefined);
    throw new Error("Google Drive could not initialise the video upload (HTTP " + initResponse.status + ").");
  }
  const uploadUrl = initResponse.headers.get("Location");
  if (!uploadUrl) {
    await input.body.cancel().catch(() => undefined);
    throw new Error("Google Drive did not return a resumable upload address.");
  }
  const uploadResponse = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(input.fileSize),
      "Content-Range": "bytes 0-" + (input.fileSize - 1) + "/" + input.fileSize
    },
    body: input.body
  });
  const uploaded = await uploadResponse.json().catch(() => ({})) as DriveFile & { error?: { message?: string } };
  if (!uploadResponse.ok || !uploaded.id) {
    throw new Error(uploaded.error?.message || "Google Drive could not finish the video upload (HTTP " + uploadResponse.status + ").");
  }
  return uploaded;
}

export async function shareDriveRecording(
  accessToken: string,
  fileId: string,
  email: string,
  lectureTitle: string,
  recordingType: "lecture" | "study_room" = "lecture"
): Promise<void> {
  const token = accessToken;
  const url = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "/permissions");
  url.searchParams.set("sendNotificationEmail", "true");
  url.searchParams.set("emailMessage", "Your ClerkME " + (recordingType === "study_room" ? "Study Room" : "lecture") + " recording is ready: " + lectureTitle.slice(0, 120));
  await driveRequest<{ id?: string }>(token, url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "user", role: "reader", emailAddress: email })
  });
}

export async function findDriveRecording(
  env: Env,
  connection: DriveConnection,
  lectureId: string,
  recordingType: "lecture" | "study_room" = "lecture"
): Promise<DriveFile | null> {
  const token = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  const propertyKey = recordingType === "study_room" ? "clerkmeStudyRoomId" : "clerkmeLectureId";
  const query = "appProperties has { key='" + propertyKey + "' and value='" + lectureId.replace(/'/g, "\\'") + "' } and trashed = false";
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", query);
  url.searchParams.set("pageSize", "5");
  url.searchParams.set("orderBy", "createdTime desc");
  url.searchParams.set("fields", "files(id,name,webViewLink,size)");
  const result = await driveRequest<{ files?: DriveFile[] }>(token, url.toString());
  return result.files?.[0] || null;
}
