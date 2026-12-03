import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createClient,
  type Session,
  type SupabaseClient,
  type AuthChangeEvent,
} from "@supabase/supabase-js";
import {
  authLinkError,
  createAuthActions,
  observeAuth,
  SIGNUP_NOTICE,
} from "../src/auth";
import { AuthPanel } from "../src/AuthPanel";

const user = {
  id: "5f37cbf7-d026-4226-84b8-109db32c769f",
  aud: "authenticated",
  role: "authenticated",
  email: "student@example.test",
  created_at: "2026-01-01T00:00:00Z",
  app_metadata: {},
  user_metadata: {},
  identities: [],
};
const session = {
  access_token: "test-access-token",
  refresh_token: "test-refresh-token",
  expires_in: 3600,
  token_type: "bearer",
  user,
} as Session;
function mockClient(body: unknown, status = 200) {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const client = createClient("https://auth.example.test", "test-public-key", {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: async (url, options) => {
        requests.push({
          url: String(url),
          body: JSON.parse(String(options?.body || "{}")),
        });
        return new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  });
  return {
    client,
    requests,
    actions: createAuthActions(
      client,
      "https://tutor.example.test/path?ignored=value#fragment",
    ),
  };
}

test("sign-in accepts an existing shorter password and preserves password whitespace", async () => {
  const { requests, actions } = mockClient(session);
  const result = await actions.signIn(" student@example.test ", " oldpw ");
  assert.equal(result.user.id, user.id);
  assert.match(requests[0].url, /\/token\?grant_type=password$/);
  assert.equal(requests[0].body.email, "student@example.test");
  assert.equal(requests[0].body.password, " oldpw ");
});

test("real SDK signup responses never claim delivery or expose repeated-account detection", async () => {
  for (const identities of [
    [],
    [{ id: user.id, provider: "email", identity_data: { email: user.email } }],
  ]) {
    const { actions, requests } = mockClient({ ...user, identities });
    const result = await actions.signUp(user.email, "new-password-123");
    assert.equal(result.session, null);
    assert.equal(result.message, SIGNUP_NOTICE);
    assert.doesNotMatch(
      result.message,
      /has been sent|already exists|already confirmed/i,
    );
    assert.match(result.message, /does not change your existing password/);
    assert.match(
      requests[0].url,
      /redirect_to=https%3A%2F%2Ftutor.example.test/,
    );
    assert.doesNotMatch(requests[0].url, /ignored|fragment/);
  }
});

test("signup with an immediate session returns a signed-in result", async () => {
  const { actions } = mockClient(session);
  const result = await actions.signUp(user.email, "new-password-123");
  assert.ok(result.session);
  assert.doesNotMatch(result.message, /inbox|confirmation/i);
});

test("new passwords are validated before a signup or update request is made", async () => {
  const { actions, requests } = mockClient(user);
  await assert.rejects(
    () => actions.signUp(user.email, "short"),
    /at least 10/,
  );
  await assert.rejects(() => actions.updatePassword("short"), /at least 10/);
  assert.equal(requests.length, 0);
});

test("SDK auth errors show actionable feedback instead of success", async () => {
  for (const [code, expected] of [
    ["invalid_credentials", /original password/],
    ["email_address_not_authorized", /email provider/],
    ["over_email_send_rate_limit", /Too many email requests/],
  ] as const) {
    const { actions } = mockClient(
      { code, error_code: code, msg: "Auth request failed" },
      400,
    );
    await assert.rejects(
      () => actions.signIn(user.email, "password"),
      expected,
    );
  }
});

test("confirmation resend calls the signup resend endpoint with a safe redirect", async () => {
  const { actions, requests } = mockClient({});
  const message = await actions.resendConfirmation(" student@example.test ");
  assert.match(requests[0].url, /\/resend/);
  assert.equal(requests[0].body.type, "signup");
  assert.equal(requests[0].body.email, user.email);
  assert.equal(
    new URL(requests[0].url).searchParams.get("redirect_to"),
    "https://tutor.example.test",
  );
  assert.doesNotMatch(message, /has been sent/i);
});

test("password recovery uses the SDK recovery endpoint without a password", async () => {
  const { actions, requests } = mockClient({});
  await actions.resetPassword(user.email);
  assert.match(requests[0].url, /\/recover\?redirect_to=/);
  assert.equal(requests[0].body.email, user.email);
  assert.equal(requests[0].body.password, undefined);
});

test("expired and rejected email links surface safe errors from query or fragment", () => {
  assert.match(
    authLinkError(
      "https://tutor.example.test/#error=access_denied&error_code=otp_expired",
    )!,
    /expired/,
  );
  assert.match(
    authLinkError(
      "https://tutor.example.test/?error=access_denied&error_description=untrusted",
    )!,
    /could not be used/,
  );
  assert.equal(
    authLinkError(
      "https://tutor.example.test/#access_token=secret&type=recovery",
    ),
    null,
  );
});

test("auth forms apply new-password policy only when creating or updating a password", () => {
  const { client } = mockClient({});
  const render = (
    initialMode: "sign-in" | "sign-up" | "reset-password",
    recovery = false,
  ) =>
    renderToStaticMarkup(
      React.createElement(AuthPanel, {
        client,
        recovery,
        initialMode,
        onRecoveryComplete() {},
      }),
    );
  const passwordInput = (html: string) =>
    html.match(/<input[^>]*name="password"[^>]*>/)?.[0] || "";
  assert.doesNotMatch(passwordInput(render("sign-in")), /minlength/i);
  assert.match(passwordInput(render("sign-up")), /minlength="10"/i);
  assert.match(passwordInput(render("sign-in", true)), /minlength="10"/i);
  assert.doesNotMatch(render("reset-password"), /name="password"/);
});

function authObserverFixture() {
  let resolve: (value: {
    data: { session: Session | null };
    error: unknown;
  }) => void;
  let reject: (error: unknown) => void;
  const initial = new Promise<{
    data: { session: Session | null };
    error: unknown;
  }>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  let listener: (event: AuthChangeEvent, session: Session | null) => void;
  let unsubscribed = false;
  const sessions: (Session | null)[] = [];
  const errors: string[] = [];
  let ready = 0,
    recovery = 0;
  const client = {
    auth: {
      getSession: () => initial,
      onAuthStateChange(callback) {
        listener = callback;
        return {
          data: {
            subscription: {
              unsubscribe() {
                unsubscribed = true;
              },
            },
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  const stop = observeAuth(client, {
    onSession: (value) => sessions.push(value),
    onError: (value) => errors.push(value),
    onRecovery: () => recovery++,
    onSignOut() {},
    onReady: () => ready++,
  });
  return {
    stop,
    sessions,
    errors,
    get ready() {
      return ready;
    },
    get recovery() {
      return recovery;
    },
    get unsubscribed() {
      return unsubscribed;
    },
    emit: (event: AuthChangeEvent, value: Session | null) =>
      listener(event, value),
    resolve: (value: Session | null) =>
      resolve({ data: { session: value }, error: null }),
    reject: (error: unknown) => reject(error),
  };
}
async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

test("a delayed session bootstrap cannot restore a session after sign-out", async () => {
  const fixture = authObserverFixture();
  fixture.emit("SIGNED_OUT", null);
  fixture.resolve(session);
  await settle();
  assert.deepEqual(fixture.sessions, [null]);
  fixture.stop();
});

test("recovery events win over delayed initial-session responses", async () => {
  const fixture = authObserverFixture();
  fixture.emit("PASSWORD_RECOVERY", session);
  fixture.emit("INITIAL_SESSION", null);
  fixture.resolve(null);
  await settle();
  assert.equal(fixture.recovery, 1);
  assert.deepEqual(fixture.sessions, [session]);
  fixture.stop();
});

test("session restoration failures finish loading and permit sign-in", async () => {
  const fixture = authObserverFixture();
  fixture.reject(new Error("Network unavailable"));
  await settle();
  assert.equal(fixture.ready, 1);
  assert.equal(fixture.errors.length, 1);
  assert.deepEqual(fixture.sessions, [null]);
  fixture.stop();
});

test("unmounted observers unsubscribe and ignore delayed work", async () => {
  const fixture = authObserverFixture();
  fixture.stop();
  fixture.resolve(session);
  await settle();
  assert.equal(fixture.unsubscribed, true);
  assert.deepEqual(fixture.sessions, []);
  assert.equal(fixture.ready, 0);
});
