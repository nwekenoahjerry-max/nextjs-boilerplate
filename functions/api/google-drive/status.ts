import { json, requireUser, isResponse, type AppContext } from "../../_lib/auth";
import { getDriveConnection } from "../../_lib/google-drive";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const connection = await getDriveConnection(context.env, user.id);
  return json({
    connected: Boolean(connection),
    email: connection?.google_email || null,
    clientId: context.env.GOOGLE_CLIENT_ID || null,
    accountEmail: user.email
  });
};
