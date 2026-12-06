import { avatarPreset, type AvatarPreset } from "../profile/avatarPresets";

export type AuthUser = { id: number; name: string; email: string; username?: string; avatar_preset?: AvatarPreset | null };
export type LoginInput = { email: string; password: string };
export type RegisterInput = LoginInput & { name: string; password_confirmation: string; public_profile: boolean };

export class AuthError extends Error {
  constructor(public readonly status: number, message: string, public readonly fields: Record<string, string[]> = {}) {
    super(message);
    this.name = "AuthError";
  }
}

export function readCsrfCookie(cookies: string): string | null {
  const entry = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith("XSRF-TOKEN="));
  if (!entry) return null;
  try { return decodeURIComponent(entry.slice("XSRF-TOKEN=".length)) || null; }
  catch { return null; }
}

async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "same-origin", cache: "no-store", redirect: "error" });
  if (response.ok) return response;
  const payload: unknown = await response.json().catch(() => null);
  const fields: Record<string, string[]> = {};
  if (response.status === 422 && payload && typeof payload === "object" && "errors" in payload && payload.errors && typeof payload.errors === "object") {
    for (const key of ["name", "email", "password", "password_confirmation", "public_profile"]) {
      const value = (payload.errors as Record<string, unknown>)[key];
      if (Array.isArray(value)) fields[key] = value.filter((item): item is string => typeof item === "string");
    }
  }
  const messages: Record<number, string> = {
    401: "Invalid credentials or expired session.",
    409: "Your session has changed. Check your account and try again.",
    419: "Your session has expired. Please try again.",
    422: "Check the information below and try again.",
    429: "Too many attempts. Please wait before trying again.",
  };
  throw new AuthError(response.status, messages[response.status] ?? "Authentication is temporarily unavailable.", fields);
}

async function profile(response: Response): Promise<AuthUser> {
  const payload: unknown = await response.json().catch(() => null);
  if (payload && typeof payload === "object" && "data" in payload && payload.data && typeof payload.data === "object") {
    const user = payload.data as Partial<AuthUser>;
    if (typeof user.id === "number" && Number.isSafeInteger(user.id) && typeof user.name === "string" && typeof user.email === "string") {
      return { id: user.id, name: user.name, email: user.email, ...(typeof user.username === 'string' ? { username: user.username } : {}), ...("avatar_preset" in user ? { avatar_preset: avatarPreset(user.avatar_preset) } : {}) };
    }
  }
  throw new AuthError(502, "Invalid account response.");
}

export async function getSession(): Promise<AuthUser | null> {
  try { return await profile(await request("/api/v1/auth/me")); }
  catch (error) {
    if (error instanceof AuthError && error.status === 401) return null;
    throw error;
  }
}

async function write(action: "register" | "login" | "logout", body?: LoginInput | RegisterInput): Promise<Response> {
  const bootstrap = await request("/sanctum/csrf-cookie");
  if (bootstrap.status !== 204) throw new AuthError(502, "Invalid CSRF response.");
  const csrf = readCsrfCookie(document.cookie);
  if (!csrf) throw new AuthError(419, "CSRF cookie unavailable. Enable cookies and try again.");
  return request(`/api/v1/auth/${action}`, {
    method: "POST",
    headers: { "X-XSRF-TOKEN": csrf, "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

export async function login(input: LoginInput): Promise<AuthUser> {
  return profile(await write("login", input));
}
export async function register(input: RegisterInput): Promise<AuthUser> {
  return profile(await write("register", input));
}
export async function logout(): Promise<void> {
  try {
    const response = await write("logout");
    if (response.status !== 204) throw new AuthError(502, "Invalid logout response.");
  }
  catch (error) {
    if (!(error instanceof AuthError && error.status === 401)) throw error;
  }
}
