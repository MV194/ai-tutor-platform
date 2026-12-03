import React, { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AuthFlowError,
  createAuthActions,
  MIN_NEW_PASSWORD_LENGTH,
} from "./auth";

export type AuthMode =
  | "sign-in"
  | "sign-up"
  | "reset-password"
  | "confirm-email"
  | "update-password";
export function AuthPanel({
  client,
  recovery,
  initialError,
  onRecoveryComplete,
  initialMode = "sign-in",
}: {
  client: SupabaseClient;
  recovery: boolean;
  initialError?: string | null;
  onRecoveryComplete: () => void;
  initialMode?: Exclude<AuthMode, "update-password">;
}) {
  const [selectedMode, setSelectedMode] = useState(initialMode);
  const mode: AuthMode = recovery ? "update-password" : selectedMode;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(initialError || "");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const pending = useRef(false);
  const changingPassword = mode === "sign-up" || mode === "update-password";
  const needsPassword = changingPassword || mode === "sign-in";
  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(
      () => setCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  function navigate(next: Exclude<AuthMode, "update-password">) {
    setSelectedMode(next);
    setPassword("");
    setConfirmation("");
    setNotice("");
    setError("");
  }
  async function submit() {
    if (pending.current) return;
    if (changingPassword && password !== confirmation) {
      setError("The passwords don’t match.");
      return;
    }
    if (
      cooldown > 0 &&
      ["sign-up", "reset-password", "confirm-email"].includes(mode)
    )
      return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const actions = createAuthActions(client, window.location.origin);
      if (mode === "sign-in") {
        await actions.signIn(email, password);
        setPassword("");
      } else if (mode === "sign-up") {
        const result = await actions.signUp(email, password);
        setNotice(result.message);
        setPassword("");
        setConfirmation("");
        if (!result.session) {
          setSelectedMode("confirm-email");
          setCooldown(60);
        }
      } else if (mode === "reset-password") {
        setNotice(await actions.resetPassword(email));
        setCooldown(60);
      } else if (mode === "confirm-email") {
        setNotice(await actions.resendConfirmation(email));
        setCooldown(60);
      } else {
        await actions.updatePassword(password);
        setPassword("");
        setConfirmation("");
        onRecoveryComplete();
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Authentication failed. Please try again.",
      );
      if (
        cause instanceof AuthFlowError &&
        cause.code === "email_not_confirmed"
      ) {
        setSelectedMode("confirm-email");
        setPassword("");
        setConfirmation("");
      }
      if (
        cause instanceof AuthFlowError &&
        ["over_email_send_rate_limit", "over_request_rate_limit"].includes(
          cause.code,
        )
      )
        setCooldown(60);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const title = {
    "sign-in": "Sign in",
    "sign-up": "Create account",
    "reset-password": "Reset password",
    "confirm-email": "Email confirmation",
    "update-password": "Choose a new password",
  }[mode];
  const emailAction = ["sign-up", "reset-password", "confirm-email"].includes(
    mode,
  );
  return (
    <main className="auth">
      <span className="eyebrow">AI TUTOR / YOUR NEXT STEP</span>
      <h1>
        Understand the mistake.
        <br />
        Build the skill.
      </h1>
      <h2>{title}</h2>
      {mode === "sign-in" && (
        <p>
          Use the password you originally registered with. Creating an account
          again doesn’t reset it.
        </p>
      )}
      {mode === "confirm-email" && (
        <p>
          For a new account, follow the confirmation link in your inbox. Already
          registered? Try signing in or resetting your password.
        </p>
      )}
      {mode === "reset-password" && (
        <p>Enter your email to request a password reset link.</p>
      )}
      {error && (
        <div role="alert" className="alert error">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="alert">
          {notice}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        aria-busy={busy}
      >
        {mode !== "update-password" && (
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={busy}
              required
            />
          </label>
        )}
        {needsPassword && (
          <label>
            {changingPassword ? "New password" : "Password"}
            <input
              name="password"
              type="password"
              autoComplete={
                changingPassword ? "new-password" : "current-password"
              }
              minLength={changingPassword ? MIN_NEW_PASSWORD_LENGTH : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
              required
            />
          </label>
        )}
        {changingPassword && (
          <label>
            Confirm password
            <input
              name="confirmation"
              type="password"
              autoComplete="new-password"
              minLength={MIN_NEW_PASSWORD_LENGTH}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={busy}
              required
            />
          </label>
        )}
        <button disabled={busy || (emailAction && cooldown > 0)}>
          {busy
            ? "Working…"
            : mode === "confirm-email"
              ? "Resend confirmation"
              : mode === "reset-password"
                ? "Send reset link"
                : mode === "update-password"
                  ? "Save new password"
                  : title}
        </button>
        {emailAction && cooldown > 0 && (
          <small role="status">
            You can request another email in {cooldown} seconds.
          </small>
        )}
        {!recovery && (
          <div className="auth-navigation">
            {mode !== "sign-in" && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => navigate("sign-in")}
              >
                Back to sign in
              </button>
            )}
            {mode === "sign-in" && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => navigate("sign-up")}
              >
                Create account
              </button>
            )}
            {mode !== "reset-password" && (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => navigate("reset-password")}
              >
                Reset password
              </button>
            )}
            {mode === "sign-in" && (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => navigate("confirm-email")}
              >
                Resend confirmation email
              </button>
            )}
          </div>
        )}
      </form>
      <small>
        Your work stays in your account. AI findings can be wrong; review
        important conclusions.
      </small>
    </main>
  );
}
