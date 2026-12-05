import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AuthError, getSession, login, register, logout, type AuthUser, type LoginInput, type RegisterInput } from "./authApi";

export const authEnabled = import.meta.env.VITE_AUTH_ENABLED === "true";
export const sessionKey = ["auth", "session"] as const;
type AuthState = {
  status: "disabled" | "checking" | "error" | "guest" | "authenticated";
  user: AuthUser | null;
  busy: boolean;
  changingAccount: boolean;
  refresh: () => Promise<void>;
  signIn: (input: LoginInput) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
};
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const active = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const [pending, setPending] = useState(false);
  const [changingAccount, setChangingAccount] = useState(false);
  const session = useQuery<AuthUser | null, Error>({
    queryKey: sessionKey,
    queryFn: getSession,
    enabled: authEnabled,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const status: AuthState["status"] = !authEnabled ? "disabled" : session.isPending ? "checking" : session.isError ? "error" : session.data ? "authenticated" : "guest";

  // One session operation at a time; no automatic retries of credential writes.
  async function run(operation: () => Promise<AuthUser | null>): Promise<void> {
    if (!authEnabled || active.current || client.isFetching({ queryKey: sessionKey, exact: true })) {
      throw new Error("An account request is already in progress.");
    }
    active.current = true;
    setChangingAccount(true);
    setPending(true);
    try {
      await client.cancelQueries({ queryKey: ["library"] });
      client.removeQueries({ queryKey: ["library"] });
      const user = await operation();
      client.setQueryData(sessionKey, user);
      try { channel.current?.postMessage("changed"); } catch { /* Visibility refresh is the fallback. */ }
    } catch (error) {
      if (!(error instanceof AuthError) || ![401, 422, 429].includes(error.status)) await session.refetch();
      throw error;
    } finally {
      active.current = false;
      setChangingAccount(false);
      setPending(false);
    }
  }

  async function refresh() {
    if (!authEnabled || active.current || client.isFetching({ queryKey: sessionKey, exact: true })) return;
    active.current = true;
    setPending(true);
    try {
      await client.cancelQueries({ queryKey: ["library"] });
      client.removeQueries({ queryKey: ["library"] });
      await session.refetch();
    }
    finally { active.current = false; setPending(false); }
  }

  useEffect(() => { refreshRef.current = refresh; });
  useEffect(() => {
    if (!authEnabled) return;
    function visible() { if (document.visibilityState === "visible") void refreshRef.current(); }
    document.addEventListener("visibilitychange", visible);
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel.current = new BroadcastChannel("rotation-account");
        channel.current.onmessage = event => { if (event.data === "changed") void refreshRef.current(); };
      }
    } catch { /* Visibility refresh is available without BroadcastChannel. */ }
    return () => { document.removeEventListener("visibilitychange", visible); channel.current?.close(); channel.current = null; };
  }, []);

  return <AuthContext.Provider value={{
    status,
    user: status === "authenticated" ? session.data ?? null : null,
    busy: pending || session.isFetching,
    changingAccount,
    refresh,
    signIn: (input) => run(() => login(input)),
    signUp: (input) => run(() => register(input)),
    signOut: () => run(async () => { await logout(); return null; }),
  }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("AuthProvider is missing.");
  return auth;
}
