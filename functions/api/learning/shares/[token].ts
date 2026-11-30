import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../../../_lib/auth";

type SharedMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  attachmentName?: string;
};

function validToken(value: string) {
  return /^[a-f0-9]{64}$/i.test(value);
}

export const onRequestGet = async (context: AppContext) => {
  const token = context.params.token || "";
  if (!validToken(token)) return json({ error: "This shared conversation link is invalid or unavailable." }, 404, {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer"
  });

  const tokenHash = await sha256(token.toLowerCase());
  const row = await context.env.DB.prepare(
    "SELECT title, messages_json, created_at, expires_at FROM ask_shared_conversations WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > unixepoch() LIMIT 1"
  ).bind(tokenHash).first<{
    title: string;
    messages_json: string;
    created_at: number;
    expires_at: number;
  }>();

  if (!row) return json({ error: "This shared conversation link has expired, been revoked or does not exist." }, 404, {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer"
  });

  let messages: SharedMessage[];
  try {
    const parsed = JSON.parse(row.messages_json);
    if (!Array.isArray(parsed)) throw new Error("Invalid stored conversation.");
    messages = parsed.filter((item: unknown) => item && typeof item === "object" &&
      ((item as SharedMessage).role === "user" || (item as SharedMessage).role === "assistant") &&
      typeof (item as SharedMessage).content === "string"
    ).slice(0, 24);
  } catch {
    return json({ error: "This shared conversation could not be opened." }, 500, {
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer"
    });
  }

  return json({
    share: {
      title: row.title,
      messages,
      createdAt: row.created_at * 1000,
      expiresAt: row.expires_at * 1000
    }
  }, 200, {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer"
  });
};

export const onRequestDelete = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const token = context.params.token || "";
  if (!validToken(token)) return json({ error: "This shared link could not be found." }, 404);
  const tokenHash = await sha256(token.toLowerCase());
  const result = await context.env.DB.prepare(
    "UPDATE ask_shared_conversations SET revoked_at = unixepoch() WHERE token_hash = ? AND owner_id = ? AND revoked_at IS NULL"
  ).bind(tokenHash, user.id).run() as { meta?: { changes?: number } };
  if (!result?.meta?.changes) return json({ error: "This link was not found or has already been revoked." }, 404);
  return json({ revoked: true });
};
