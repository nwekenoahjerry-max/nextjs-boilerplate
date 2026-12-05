export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || "https://clerkme.com.ng"
).replace(/\/$/, "");

export type ApiUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  university?: string;
  country?: string;
  level?: string;
  futureSpecialty?: string;
  state?: string;
  lga?: string;
};

export type ApiError = Error & { status?: number; code?: string };

export async function apiRequest<T>(
  path: string,
  accessToken?: string | null,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: "omit",
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(
      typeof payload.error === "string" ? payload.error : `ClerkMe request failed (${response.status}).`,
    ) as ApiError;
    error.status = response.status;
    if (typeof payload.code === "string") error.code = payload.code;
    throw error;
  }
  return payload as T;
}

export async function mobileLogin(email: string, password: string) {
  return apiRequest<{ accessToken: string; user: ApiUser }>("/api/mobile/login", null, {
    method: "POST",
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
}
