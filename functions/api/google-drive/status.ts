import { json, requireUser, isResponse, type AppContext } from "../../_lib/auth";
import { getDriveConnection, googleDriveAccessToken } from "../../_lib/google-drive";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  let connection = await getDriveConnection(context.env, user.id);

  // Validate the stored offline grant before advertising Drive as connected.
  // This avoids leaving a stale connection in the UI after Google expires or
  // revokes its refresh token (including the seven-day Testing-mode limit).
  if (connection) {
    try {
      await googleDriveAccessToken(context.env, connection.refresh_token_encrypted);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error || "");
      if (/invalid_grant|expired|revoked/i.test(detail)) {
        await context.env.DB.prepare("DELETE FROM google_drive_connections WHERE user_id = ?")
          .bind(user.id).run();
        connection = null;
        console.info("[Google Drive] Expired or revoked user grant cleared; a fresh popup authorisation is required.", user.id);
      } else {
        // Keep a potentially valid grant if Google is temporarily unreachable.
        console.warn("[Google Drive] Could not validate saved grant temporarily.", detail.slice(0, 180));
      }
    }
  }

  return json({
    connected: Boolean(connection),
    email: connection?.google_email || null,
    clientId: context.env.GOOGLE_CLIENT_ID || null,
    accountEmail: user.email
  });
};
