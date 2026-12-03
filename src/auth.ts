import type {
  AuthChangeEvent,
  Session,
  SupabaseClient,
} from "@supabase/supabase-js";

type AuthClient = Pick<SupabaseClient, "auth">;
export const MIN_NEW_PASSWORD_LENGTH = 10;
export const SIGNUP_NOTICE =
  "If this is a new account, check your inbox and spam folder for a confirmation link. If you already registered, sign in or reset your password. Registering again does not change your existing password.";

export function authErrorMessage(error: unknown): string {
  const value = error as { code?: string; status?: number; message?: string };
  switch (value?.code) {
    case "invalid_credentials":
      return "The email or password is incorrect. Use your original password, or choose Reset password. Creating an account again does not reset it.";
    case "email_not_confirmed":
      return "Confirm your email before signing in. You can request another confirmation link below.";
    case "email_address_not_authorized":
      return "Email delivery is not enabled for this address. The app operator needs to configure its email provider.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many email requests. Wait before trying again. If this continues, contact the app operator.";
    case "otp_expired":
      return "This email link is invalid or has expired. Request a new confirmation or password reset link.";
    case "same_password":
      return "Choose a new password that is different from your current password.";
  }
  if (value?.status === 429)
    return "Too many attempts. Wait before trying again.";
  if (value?.status >= 500)
    return "Authentication is temporarily unavailable. Please try again shortly.";
  return value?.message || "Authentication failed. Please try again.";
}

export class AuthFlowError extends Error {
  code?: string;
  constructor(error: unknown) {
    super(authErrorMessage(error));
    this.name = "AuthFlowError";
    this.code = (error as { code?: string })?.code;
  }
}

export function authLinkError(url: string): string | null {
  const parsed = new URL(url);
  const fragment = new URLSearchParams(parsed.hash.slice(1));
  const params =
    fragment.has("error") || fragment.has("error_code")
      ? fragment
      : parsed.searchParams;
  if (!params.has("error") && !params.has("error_code")) return null;
  return params.get("error_code") === "otp_expired"
    ? authErrorMessage({ code: "otp_expired" })
    : "This sign-in link could not be used. Request a new link and try again.";
}

export function createAuthActions(client: AuthClient, origin: string) {
  // Discard callback tokens and query strings when forming outbound email redirects.
  const redirect = new URL(origin).origin;
  function email(value: string) {
    const result = value.trim();
    if (!result) throw new Error("Enter your email address.");
    return result;
  }
  function newPassword(value: string) {
    if (value.length < MIN_NEW_PASSWORD_LENGTH)
      throw new Error(
        `Use at least ${MIN_NEW_PASSWORD_LENGTH} characters for a new password.`,
      );
  }
  function check(error: unknown) {
    if (error) throw new AuthFlowError(error);
  }
  return {
    async signIn(address: string, password: string) {
      if (!password) throw new Error("Enter your password.");
      const { data, error } = await client.auth.signInWithPassword({
        email: email(address),
        password,
      });
      check(error);
      if (!data.session)
        throw new Error("Sign-in did not return a session. Please try again.");
      return data.session;
    },
    async signUp(address: string, password: string) {
      newPassword(password);
      const { data, error } = await client.auth.signUp({
        email: email(address),
        password,
        options: { emailRedirectTo: redirect },
      });
      check(error);
      // Supabase deliberately obfuscates some repeated registrations. Never infer account existence from identities.
      return {
        session: data.session,
        message: data.session ? "You’re signed in." : SIGNUP_NOTICE,
      };
    },
    async resetPassword(address: string) {
      const { error } = await client.auth.resetPasswordForEmail(
        email(address),
        { redirectTo: redirect },
      );
      check(error);
      return "Password reset requested. If the address is eligible, check your inbox and spam folder for a link.";
    },
    async resendConfirmation(address: string) {
      const { error } = await client.auth.resend({
        type: "signup",
        email: email(address),
        options: { emailRedirectTo: redirect },
      });
      check(error);
      return "Confirmation requested. If your account needs verification, check your inbox and spam folder. Requests are rate-limited.";
    },
    async updatePassword(password: string) {
      newPassword(password);
      const { error } = await client.auth.updateUser({ password });
      check(error);
    },
  };
}

export function observeAuth(
  client: AuthClient,
  handlers: {
    onSession: (session: Session | null) => void;
    onRecovery: () => void;
    onSignOut: () => void;
    onReady: () => void;
    onError: (message: string) => void;
  },
) {
  let active = true;
  let revision = 0;
  const { data } = client.auth.onAuthStateChange(
    (event: AuthChangeEvent, session) => {
      if (!active || (event === "INITIAL_SESSION" && revision > 0)) return;
      if (event !== "INITIAL_SESSION") revision++;
      handlers.onSession(session);
      if (event === "PASSWORD_RECOVERY") handlers.onRecovery();
      if (event === "SIGNED_OUT") handlers.onSignOut();
      handlers.onReady();
    },
  );
  void client.auth
    .getSession()
    .then(({ data: initial, error }) => {
      // A sign-in/sign-out/recovery event wins over a stale bootstrap response.
      if (!active || revision > 0) return;
      if (error)
        handlers.onError(
          "We couldn’t restore your session. Please sign in again.",
        );
      handlers.onSession(error ? null : initial.session);
      handlers.onReady();
    })
    .catch(() => {
      if (!active || revision > 0) return;
      handlers.onError(
        "We couldn’t restore your session. Please sign in again.",
      );
      handlers.onSession(null);
      handlers.onReady();
    });
  return () => {
    active = false;
    data.subscription.unsubscribe();
  };
}
