import { useState, type FormEvent, type ReactNode } from "react";
import { safeReturnPath } from "./returnPath";
import { Link, Navigate, useLocation } from "react-router-dom";
import { RequestErrorState } from "../../components/content-states";
import { useAuth } from "./AuthProvider";
import { AuthError } from "./authApi";

function AuthStatus({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === "checking") return <main className="shell page-intro"><p role="status">Checking session…</p></main>;
  if (auth.status === "error") return <main className="shell page-intro"><RequestErrorState title="Account unavailable" message="Unable to check your session." onRetry={() => void auth.refresh()} /></main>;
  return <>{children}</>;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const location = useLocation();
  return <AuthStatus>{auth.status === "guest" ? <Navigate to="/login" state={{ returnTo: location.pathname + location.search }} replace /> : children}</AuthStatus>;
}

function AuthForm({ mode }: { mode: "login" | "register" }) {
  const auth = useAuth();
  const location = useLocation();
  const returnTo = safeReturnPath(location.state?.returnTo);
  const registering = mode === "register";
  const [error, setError] = useState<Error | null>(null);
  const fields = error instanceof AuthError ? error.fields : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (auth.busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email") ?? "");
    const password = String(values.get("password") ?? "");
    setError(null);
    try {
      if (registering) await auth.signUp({ name: String(values.get("name") ?? ""), email, password, password_confirmation: String(values.get("password_confirmation") ?? ""), public_profile: values.get("profile_visibility") !== "private" });
      else await auth.signIn({ email, password });
      form.reset();
    } catch (failure) {
      setError(failure instanceof AuthError ? failure : new Error("Account request failed. Please try again."));
    }
  }

  return <AuthStatus>{auth.status === "authenticated" ? <Navigate to={returnTo} replace /> : (
    <main className="shell auth-page">
      <p className="eyebrow">SETTINGS / ACCOUNT</p>
      <h1>{registering ? "Start your archive." : "Welcome back."}</h1>
      <p className="intro-copy">{registering ? "Create an account to build your personal record archive." : "Sign in to your spine. account."}</p>
      <form className="auth-form" onSubmit={submit}>
        <fieldset disabled={auth.busy}>
          {registering && <label>Display name<input name="name" autoComplete="name" required maxLength={255} aria-invalid={Boolean(fields.name)} /></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={255} aria-invalid={Boolean(fields.email)} /></label>
          <label>Password<input name="password" type="password" autoComplete={registering ? "new-password" : "current-password"} required minLength={registering ? 12 : undefined} aria-invalid={Boolean(fields.password)} /></label>
          {registering && <><p className="auth-note">At least 12 characters, at most 72 UTF-8 bytes.</p><label>Confirm password<input name="password_confirmation" type="password" autoComplete="new-password" required minLength={12} aria-invalid={Boolean(fields.password_confirmation)} /></label></>}
          {registering && <>
            <label>Profile visibility<select name="profile_visibility" defaultValue="public" aria-describedby="registration-visibility-note" aria-invalid={Boolean(fields.public_profile)}>
              <option value="public">Public (default)</option>
              <option value="private">Private</option>
            </select></label>
            <p id="registration-visibility-note" className="auth-note">A public profile shows your name, avatar and @username. Your listening history stays private.</p>
          </>}
          {error && <div role="alert" className="auth-error"><p>{error.message}</p>{Object.entries(fields).map(([field, messages]) => <p key={field}>{messages.join(" ")}</p>)}</div>}
          <button type="submit" className="auth-submit">{auth.busy ? "Please wait…" : registering ? "Create account" : "Sign in"}</button>
        </fieldset>
      </form>
      <p className="auth-switch">{registering ? "Already have an account?" : "New to spine?"} <Link to={registering ? "/login" : "/register"} state={{ returnTo }}>{registering ? "Sign in" : "Create an account"}</Link></p>
    </main>
  )}</AuthStatus>;
}

export function LoginPage() { return <AuthForm mode="login" />; }
export function RegisterPage() { return <AuthForm mode="register" />; }

export function AccountPage() {
  const auth = useAuth();
  const [error, setError] = useState(false);
  return <RequireAuth><main className="shell account-page">
    <p className="eyebrow">SETTINGS / ACCOUNT</p>
    <h1>Account</h1>
    <div className="account-content">
      <dl className="auth-profile"><dt>Display name</dt><dd>{auth.user?.name}</dd><dt>Email</dt><dd>{auth.user?.email}</dd></dl>
      {error && <p role="alert" className="auth-error">Unable to sign out. Check your session and try again.</p>}
      <div className="auth-actions">
        <Link to="/profile" className="auth-submit">View profile</Link>
        <Link to="/library" className="auth-secondary">Open library</Link>
        <button disabled={auth.busy} type="button" className="auth-secondary" onClick={() => { setError(false); void auth.refresh(); }}>Check session</button>
        <button disabled={auth.busy} type="button" className="auth-secondary" onClick={async () => { setError(false); try { await auth.signOut(); } catch { setError(true); } }}>Sign out</button>
      </div>
    </div>
  </main></RequireAuth>;
}
