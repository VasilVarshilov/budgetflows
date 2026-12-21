/**
 * Focused regression verification for account deletion session validation,
 * token refresh, network/CORS error classification, uncertain-outcome handling,
 * and safe deletion ordering.
 *
 * Run with: npx tsx script/verify-account-deletion-auth-network.ts
 */
import fs from "node:fs";
import path from "node:path";

// Lightweight browser/storage shims for Node test execution
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const mockLocalStorage = new MemoryStorage();
const mockSessionStorage = new MemoryStorage();
(globalThis as any).window = {
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  location: { origin: "http://localhost:3000", hostname: "localhost", pathname: "/" },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).sessionStorage = mockSessionStorage;
if (typeof (globalThis as any).CustomEvent === "undefined") {
  (globalThis as any).CustomEvent = class CustomEvent<T = any> {
    type: string;
    detail?: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.signature`;
}

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

async function runCheck(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err: any) {
    console.error(`FAIL: ${name} -> ${err?.message || err}`);
    failed += 1;
  }
}

async function main() {
  const authCtxMod = await import("../client/src/utils/supabaseAuthContext");
  const profileSvcMod = await import("../client/src/utils/supabaseProfileService");
  const { resolveValidDeleteAccountAccessToken } = authCtxMod;
  const { invokeDeleteAccountEdgeFunction } = profileSvcMod;

  const USER_A = "11111111-1111-4111-8111-111111111111";
  const USER_B = "22222222-2222-4222-8222-222222222222";
  const NOW_SEC = 1_760_000_000;
  const SUPABASE_URL = "https://example.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_test_key";

  const originalFetch = globalThis.fetch;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  function setOnline(online: boolean) {
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: online },
      configurable: true,
    });
  }

  function restoreGlobals() {
    globalThis.fetch = originalFetch;
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    }
  }

  try {
    await runCheck("TEST A: Valid session returns JWT without calling refreshSession and sends proper POST request", async () => {
      setOnline(true);
      const validJwt = makeFakeJwt({ sub: USER_A, exp: NOW_SEC + 3600 });
      let refreshCalls = 0;
      const client = {
        auth: {
          getSession: async () => ({
            data: { session: { access_token: validJwt, expires_at: NOW_SEC + 3600, user: { id: USER_A } } },
            error: null,
          }),
          refreshSession: async () => {
            refreshCalls += 1;
            return { data: { session: null }, error: null };
          },
        },
      } as any;

      const tokenRes = await resolveValidDeleteAccountAccessToken(client, USER_A, NOW_SEC);
      assert(tokenRes.ok === true, "Expected valid session");
      assert(tokenRes.refreshed === false, "Should not refresh a fresh session");
      assert(refreshCalls === 0, "refreshSession should not be called");

      let capturedUrl = "";
      let capturedInit: any = null;
      globalThis.fetch = (async (url: any, init: any) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response(JSON.stringify({ ok: true, code: "ACCOUNT_DELETED" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as any;

      const res = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: `${SUPABASE_URL}/`,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: tokenRes.accessToken,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
        reauthMethod: "password",
        currentPassword: "TestPassword!1",
      });
      assert(res.ok === true && res.code === "ACCOUNT_DELETED", "Expected ACCOUNT_DELETED");
      assert(capturedUrl === `${SUPABASE_URL}/functions/v1/delete-account`, `Unexpected endpoint: ${capturedUrl}`);
      assert(capturedInit.method === "POST", "Expected POST");
      assert(capturedInit.headers.Authorization === `Bearer ${validJwt}`, "Expected Bearer JWT");
      assert(capturedInit.headers.apikey === PUBLISHABLE_KEY, "Expected publishable apikey");
    });

    await runCheck("TEST B: Expired access token with valid refresh token refreshes cleanly", async () => {
      setOnline(true);
      const expiredJwt = makeFakeJwt({ sub: USER_A, exp: NOW_SEC - 120 });
      const freshJwt = makeFakeJwt({ sub: USER_A, exp: NOW_SEC + 3600 });
      let refreshCalls = 0;

      const client = {
        auth: {
          getSession: async () => ({
            data: { session: { access_token: expiredJwt, expires_at: NOW_SEC - 120, user: { id: USER_A } } },
            error: null,
          }),
          refreshSession: async () => {
            refreshCalls += 1;
            return {
              data: { session: { access_token: freshJwt, expires_at: NOW_SEC + 3600, user: { id: USER_A } } },
              error: null,
            };
          },
        },
      } as any;

      const tokenRes = await resolveValidDeleteAccountAccessToken(client, USER_A, NOW_SEC);
      assert(tokenRes.ok === true, "Expected refresh to succeed");
      assert(tokenRes.refreshed === true, "Expected refreshed=true");
      assert(tokenRes.accessToken === freshJwt, "Expected fresh JWT");
      assert(refreshCalls === 1, "Expected single refresh attempt");
    });

    await runCheck("TEST C: Invalid session or mismatched JWT sub returns SESSION_EXPIRED without calling delete-account", async () => {
      setOnline(true);
      const wrongUserJwt = makeFakeJwt({ sub: USER_B, exp: NOW_SEC + 3600 });
      const clientMismatch = {
        auth: {
          getSession: async () => ({
            data: { session: { access_token: wrongUserJwt, expires_at: NOW_SEC + 3600, user: { id: USER_B } } },
            error: null,
          }),
          refreshSession: async () => ({
            data: { session: null },
            error: { message: "Invalid Refresh Token" },
          }),
        },
      } as any;

      const tokenRes = await resolveValidDeleteAccountAccessToken(clientMismatch, USER_A, NOW_SEC);
      assert(tokenRes.ok === false && tokenRes.code === "SESSION_EXPIRED", "Expected SESSION_EXPIRED on mismatched/invalid session");

      let fetchCalled = false;
      globalThis.fetch = (async () => {
        fetchCalled = true;
        return new Response("{}", { status: 200 });
      }) as any;
      const badJwtRes = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: "not-a-jwt",
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(badJwtRes.ok === false && badJwtRes.code === "SESSION_EXPIRED", "Malformed JWT must fail locally");
      assert(!fetchCalled, "Must not send fetch with malformed JWT");
    });

    await runCheck("TEST D: Offline device fails pre-request with OFFLINE_NETWORK_ERROR and zero fetch calls", async () => {
      setOnline(false);
      let fetchCalled = false;
      globalThis.fetch = (async () => {
        fetchCalled = true;
        return new Response("{}", { status: 200 });
      }) as any;

      const validJwt = makeFakeJwt({ sub: USER_A, exp: NOW_SEC + 3600 });
      const res = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(res.ok === false && res.code === "OFFLINE_NETWORK_ERROR", `Expected OFFLINE_NETWORK_ERROR, got ${res.code}`);
      assert(res.uncertainOutcome === false, "Offline pre-request failure is definitely not uncertain");
      assert(!fetchCalled, "Must not invoke fetch when offline");
      setOnline(true);
    });

    await runCheck("TEST E: Lost response (Failed to fetch) and gateway 502/504 mark uncertainOutcome=true", async () => {
      setOnline(true);
      const validJwt = makeFakeJwt({ sub: USER_A, exp: NOW_SEC + 3600 });

      globalThis.fetch = (async () => {
        throw new TypeError("Failed to fetch");
      }) as any;
      const netRes = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(netRes.ok === false && netRes.code === "NETWORK_ERROR", "Expected NETWORK_ERROR");
      assert(netRes.uncertainOutcome === true, "Thrown fetch must be treated as uncertainOutcome=true");

      globalThis.fetch = (async () =>
        new Response("Bad Gateway", { status: 504 })) as any;
      const gwRes = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(gwRes.ok === false && gwRes.code === "DELETION_OUTCOME_UNCERTAIN", "Expected DELETION_OUTCOME_UNCERTAIN for 504");
      assert(gwRes.uncertainOutcome === true, "504 gateway timeout must be treated as uncertain");
    });

    await runCheck("Server 401 INVALID_SESSION, 403 CORS_ORIGIN_FORBIDDEN, and 500 SERVER_ERROR classify accurately", async () => {
      setOnline(true);
      const validJwt = makeFakeJwt({ sub: USER_A, exp: NOW_SEC + 3600 });

      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ ok: false, code: "INVALID_SESSION", error: "Invalid or expired user session." }), { status: 401 })) as any;
      const r401 = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(r401.code === "INVALID_SESSION" && r401.uncertainOutcome === false, "401 must classify as INVALID_SESSION");

      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ ok: false, code: "CORS_ORIGIN_FORBIDDEN", error: "Origin not allowed." }), { status: 403 })) as any;
      const r403 = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(r403.code === "CORS_ORIGIN_FORBIDDEN" && r403.uncertainOutcome === false, "403 CORS must classify as CORS_ORIGIN_FORBIDDEN");

      globalThis.fetch = (async () =>
        new Response("Internal Server Error", { status: 500 })) as any;
      const r500 = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: SUPABASE_URL,
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(r500.code === "SERVER_ERROR" && r500.uncertainOutcome === false, "500 non-JSON must classify as SERVER_ERROR");

      const rBadUrl = await invokeDeleteAccountEdgeFunction({
        supabaseUrl: "http://insecure.example.com",
        publishableKey: PUBLISHABLE_KEY,
        accessToken: validJwt,
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
      });
      assert(rBadUrl.code === "SERVER_NOT_CONFIGURED", "Insecure non-localhost endpoint must be rejected");
    });

    await runCheck("Source contracts: safe deletion order, in-flight auth guard, UI localization, no JWT logging, and 7-language keys", async () => {
      const root = process.cwd();
      const authSrc = fs.readFileSync(path.join(root, "client/src/utils/supabaseAuthContext.tsx"), "utf8");
      const cardSrc = fs.readFileSync(path.join(root, "client/src/components/subscription/AccountDeletionCard.tsx"), "utf8");

      assert(authSrc.includes("isDeletingAccountRef"), "Must guard auth state listener during active deletion");
      assert(authSrc.includes("resolveValidDeleteAccountAccessToken("), "deleteUserAccount must validate/refresh session before fetch");
      assert(authSrc.includes("DELETION_OUTCOME_UNCERTAIN"), "Must handle uncertain network outcomes");
      assert(authSrc.includes("removeUnifiedUidMapping(deletedEmail)"), "Local data isolation mapping cleanup must stay intact");
      assert(authSrc.includes("markStorageUidDeleted(uid)"), "Deleted UID tombstone protection must stay intact");
      assert(!/console\.(log|warn|error|info)\([^)]*accessToken/.test(authSrc), "Must never log accessToken");

      const fnStart = authSrc.indexOf("const deleteUserAccount = useCallback(");
      const fnEnd = authSrc.indexOf("const sendForgotPasswordEmail = useCallback(", fnStart);
      const body = authSrc.slice(fnStart, fnEnd);
      const validateIdx = body.indexOf("resolveValidDeleteAccountAccessToken(");
      const invokeIdx = body.indexOf("invokeDeleteAccountEdgeFunction(");
      const failIdx = body.indexOf("if (!result.ok)");
      const clearIdx = body.indexOf("clearUserStorage(uid)");
      const mapIdx = body.indexOf("removeUnifiedUidMapping(deletedEmail)");
      const signOutIdx = body.indexOf('signOut({ scope: "local" })');
      assert(validateIdx < invokeIdx && invokeIdx < failIdx && failIdx < clearIdx && clearIdx < mapIdx && mapIdx < signOutIdx, "Safe deletion order must remain strictly preserved");

      const delStart = cardSrc.indexOf("const handleConfirmDelete =");
      const delEnd = cardSrc.indexOf("return (", delStart);
      const delBody = cardSrc.slice(delStart, delEnd);
      assert(delBody.includes('t("accountDeletion.sessionExpiredError")'), "UI must show localized session expired message");
      assert(delBody.includes('t("accountDeletion.networkError")'), "UI must show localized network error message");
      assert(delBody.includes('t("accountDeletion.serverError")'), "UI must show localized server error message");
      assert(delBody.includes('t("accountDeletion.uncertainOutcomeError")'), "UI must show localized uncertain outcome message");
      assert(!delBody.includes('res.error || t("accountDeletion.genericDeleteError")'), "UI must not dump raw fetch/server strings");

      for (const lang of ["bg", "en", "de", "es", "fr", "it", "pt"]) {
        const resSrc = fs.readFileSync(path.join(root, `client/src/i18n/resources/${lang}.ts`), "utf8");
        for (const key of ["sessionExpiredError", "networkError", "serverError", "uncertainOutcomeError"]) {
          assert(resSrc.includes(`${key}:`), `Missing ${key} in ${lang}.ts`);
        }
      }
    });
  } finally {
    restoreGlobals();
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
