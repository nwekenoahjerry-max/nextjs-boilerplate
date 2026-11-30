import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../../_lib/auth";

const SHARE_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const MAX_MESSAGES = 24;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_TOTAL_LENGTH = 60000;
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

function makeShareToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

type ShareMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  attachmentName?: string;
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;

  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid share request." }, 400); }

  const title = clean(body.title, 120) || "Ask ClerkME conversation";
  if (!Array.isArray(body.messages) || body.messages.length < 2) {
    return json({ error: "A conversation needs at least one question and one ClerkME response before it can be shared." }, 400);
  }
  if (body.messages.length > MAX_MESSAGES) {
    return json({ error: "This conversation is too long to share in one link. Share a shorter exchange instead." }, 413);
  }

  const messages: ShareMessage[] = [];
  let totalLength = 0;
  for (const value of body.messages) {
    if (!value || typeof value !== "object") return json({ error: "The conversation contains an invalid message." }, 400);
    const item = value as Record<string, unknown>;
    if (item.role !== "user" && item.role !== "assistant") return json({ error: "The conversation contains an unsupported message type." }, 400);
    const content = clean(item.content, MAX_MESSAGE_LENGTH);
    if (!content) continue;
    totalLength += content.length;
    if (totalLength > MAX_TOTAL_LENGTH) return json({ error: "This conversation is too large to share. Share a shorter exchange instead." }, 413);
    const createdAt = typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
      ? Math.max(0, Math.min(item.createdAt, Date.now()))
      : Date.now();
    const attachmentName = clean(item.attachmentName, 180);
    messages.push({
      role: item.role,
      content,
      createdAt,
      ...(attachmentName ? { attachmentName } : {})
    });
  }

  if (!messages.some(message => message.role === "user") || messages[messages.length - 1]?.role !== "assistant") {
    return json({ error: "Share a completed ClerkME response, not a message still in progress." }, 400);
  }

  const existing = await context.env.DB.prepare(
    "SELECT COUNT(*) AS total FROM ask_shared_conversations WHERE owner_id = ? AND revoked_at IS NULL AND expires_at > unixepoch()"
  ).bind(user.id).first<{ total: number }>();
  if ((existing?.total || 0) >= 100) {
    return json({ error: "You have reached the limit of 100 active shared links. Revoke an older link before creating another." }, 429);
  }

  const token = makeShareToken();
  const id = crypto.randomUUID();
  const tokenHash = await sha256(token);
  const expiresAt = Math.floor(Date.now() / 1000) + SHARE_LIFETIME_SECONDS;

  await context.env.DB.prepare(
    "INSERT INTO ask_shared_conversations (id, owner_id, token_hash, title, messages_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?, unixepoch(), ?)"
  ).bind(id, user.id, tokenHash, title, JSON.stringify(messages), expiresAt).run();

  return json({ id, token, path: "/share/?t=" + token, expiresAt: expiresAt * 1000 }, 201, {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer"
  });
};
