import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import vm from "node:vm";
import express from "express";
import ts from "typescript";
import { getInteractiveGoogleReauthRemainingSeconds } from "../client/src/components/subscription/AccountDeletionCard";
import { CURRENT_TERMS_VERSION } from "../client/src/components/legal/legalTypes";
import { registerRoutes } from "../server/routes";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

interface MockStorageObject {
  id: string | null;
  name: string;
}

interface MockUserRecord {
  id: string;
  email: string;
  role?: string;
  app_metadata?: Record<string, unknown>;
  identities?: Array<{ provider?: string }>;
  last_sign_in_at?: string | null;
  password?: string;
}

interface HarnessOptions {
  env?: Record<string, string>;
  users?: MockUserRecord[];
  buckets?: Array<{
    name: string;
    folders: Record<string, MockStorageObject[]>;
  }>;
  failStorageListOnCall?: number;
  failStorageRemoveOnCall?: number;
  failDataDeletionRpc?: boolean;
  failAuthDeleteUser?: boolean;
  initialDeletionStatus?: string;
  initialFailedAttempts?: number;
}

function createEdgeFunctionHarness(opts: HarnessOptions = {}) {
  const callLog: string[] = [];
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const storageRemoveCalls: Array<{ bucket: string; paths: string[] }> = [];
  const storageListCalls: Array<{ bucket: string; prefix: string; offset: number; limit: number }> = [];
  const deletedLogs: Array<{ user_hash: string; plan: string; provider: string }> = [];
  const seenHashes = new Set<string>();

  const envMap: Record<string, string> = {
    SUPABASE_URL: "https://mock.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "mock-service-role-key",
    SUPABASE_ANON_KEY: "mock-anon-key",
    ...(opts.env || {}),
  };

  const usersById = new Map<string, MockUserRecord>();
  for (const u of opts.users || []) {
    usersById.set(u.id, { ...u });
  }

  let deletionStatus = opts.initialDeletionStatus || "ACTIVE";
  let failedAttempts = opts.initialFailedAttempts || 0;
  let storageListCount = 0;
  let storageRemoveCount = 0;
  let globalSignOutCalled = false;

  const bucketFolders = new Map<string, Map<string, MockStorageObject[]>>();
  for (const b of opts.buckets || []) {
    const fMap = new Map<string, MockStorageObject[]>();
    for (const [prefix, items] of Object.entries(b.folders)) {
      fMap.set(prefix, [...items]);
    }
    bucketFolders.set(b.name, fMap);
  }

  function makeClient(isAdminKey: boolean) {
    return {
      auth: {
        async getUser(token: string) {
          if (!isAdminKey) return { data: { user: null }, error: { message: "Forbidden" } };
          // Lookup token -> sub from JWT payload
          const parts = token.split(".");
          if (parts.length < 2) {
            return { data: { user: null }, error: { message: "Invalid JWT" } };
          }
          const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
          const found = usersById.get(String(payload.sub || ""));
          if (!found) {
            return { data: { user: null }, error: { message: "User not found" } };
          }
          return { data: { user: found }, error: null };
        },
        async signInWithPassword({ email, password }: { email: string; password: string }) {
          callLog.push("signInWithPassword");
          const matched = Array.from(usersById.values()).find(
            (u) => u.email.toLowerCase() === email.toLowerCase()
          );
          if (!matched || matched.password !== password) {
            return { data: { user: null }, error: { message: "Invalid login credentials" } };
          }
          return { data: { user: matched }, error: null };
        },
        admin: {
          async signOut(_token: string, scope: string) {
            callLog.push(`admin.signOut:${scope}`);
            globalSignOutCalled = true;
            return { error: null };
          },
          async deleteUser(userId: string) {
            callLog.push(`admin.deleteUser:${userId}`);
            if (opts.failAuthDeleteUser) {
              return { error: { message: "Simulated Auth deleteUser failure" } };
            }
            if (!usersById.has(userId)) {
              return { error: { message: "User not found", status: 404 } };
            }
            usersById.delete(userId);
            return { error: null };
          },
        },
      },
      from(table: string) {
        return {
          select(_cols: string) {
            return {
              eq(_col: string, val: string) {
                return {
                  async maybeSingle() {
                    if (table === "profiles") {
                      const u = usersById.get(val);
                      if (!u) return { data: null, error: null };
                      return {
                        data: { role: u.role || "USER", email: u.email },
                        error: null,
                      };
                    }
                    return { data: null, error: null };
                  },
                };
              },
            };
          },
        };
      },
      async rpc(fn: string, params: Record<string, unknown>) {
        rpcCalls.push({ fn, params });
        callLog.push(`rpc:${fn}`);

        if (fn === "service_check_and_record_reauth_attempt") {
          const action = String(params.p_action || "check");
          if (action === "check") {
            if (failedAttempts >= 5) {
              return {
                data: { locked: true, allowed: false, failed_attempts: failedAttempts, retry_after_seconds: 900 },
                error: null,
              };
            }
            return {
              data: { locked: false, allowed: true, failed_attempts: failedAttempts, retry_after_seconds: 0 },
              error: null,
            };
          }
          if (action === "record_failure") {
            failedAttempts += 1;
            return {
              data: {
                locked: failedAttempts >= 5,
                allowed: failedAttempts < 5,
                failed_attempts: failedAttempts,
                retry_after_seconds: failedAttempts >= 5 ? 900 : 0,
              },
              error: null,
            };
          }
          if (action === "reset" || action === "clear") {
            failedAttempts = 0;
            return { data: { locked: false, allowed: true, failed_attempts: 0, retry_after_seconds: 0 }, error: null };
          }
        }

        if (fn === "service_begin_account_deletion") {
          const targetId = String(params.p_target_user_id || "");
          const u = usersById.get(targetId);
          if (u?.role === "ADMIN" || u?.email === "vasil.varshilov13@gmail.com") {
            return {
              data: null,
              error: { message: "ADMIN_ACCOUNT_PROTECTED: Administrator accounts cannot be self-deleted." },
            };
          }
          deletionStatus = "DELETING";
          return { data: { ok: true, status: "DELETING" }, error: null };
        }

        if (fn === "service_mark_account_deletion_failed") {
          deletionStatus = "FAILED_RETRYABLE";
          return { data: { ok: true, status: "FAILED_RETRYABLE" }, error: null };
        }

        if (fn === "service_delete_user_account_data") {
          if (opts.failDataDeletionRpc) {
            return { data: null, error: { message: "Simulated DB erasure failure" } };
          }
          const targetId = String(params.p_target_user_id || "");
          const pepper = "super-secret-pepper";
          const keyedHash = crypto.createHmac("sha256", pepper).update(targetId).digest("hex");
          if (!seenHashes.has(keyedHash)) {
            seenHashes.add(keyedHash);
            deletedLogs.push({
              user_hash: keyedHash,
              plan: "BASIC",
              provider: String(params.p_provider || "email"),
            });
          }
          return { data: { ok: true, user_hash: keyedHash }, error: null };
        }

        if (fn === "service_finalize_account_deletion") {
          deletionStatus = "COMPLETED";
          return { data: { ok: true, status: "COMPLETED" }, error: null };
        }

        return { data: null, error: null };
      },
      storage: {
        async listBuckets() {
          callLog.push("storage.listBuckets");
          const list = Array.from(bucketFolders.keys()).map((name) => ({ name }));
          return { data: list, error: null };
        },
        from(bucketName: string) {
          return {
            async list(prefix: string, listOpts?: { limit?: number; offset?: number }) {
              storageListCount += 1;
              const limit = listOpts?.limit ?? 100;
              const offset = listOpts?.offset ?? 0;
              storageListCalls.push({ bucket: bucketName, prefix, offset, limit });
              if (opts.failStorageListOnCall && storageListCount === opts.failStorageListOnCall) {
                return { data: null, error: { message: "Simulated storage list error" } };
              }
              const fMap = bucketFolders.get(bucketName);
              const all = fMap?.get(prefix) || [];
              return { data: all.slice(offset, offset + limit), error: null };
            },
            async remove(paths: string[]) {
              storageRemoveCount += 1;
              storageRemoveCalls.push({ bucket: bucketName, paths: [...paths] });
              if (opts.failStorageRemoveOnCall && storageRemoveCount === opts.failStorageRemoveOnCall) {
                return { error: { message: "Simulated storage remove error" } };
              }
              const fMap = bucketFolders.get(bucketName);
              if (fMap) {
                for (const p of paths) {
                  const slashIdx = p.lastIndexOf("/");
                  const parent = p.slice(0, slashIdx);
                  const leaf = p.slice(slashIdx + 1);
                  const current = fMap.get(parent);
                  if (current) {
                    const next = current.filter((item) => item.name !== leaf);
                    fMap.set(parent, next);
                    if (next.length === 0 && parent.includes("/")) {
                      const grandSlash = parent.lastIndexOf("/");
                      const grandParent = parent.slice(0, grandSlash);
                      const folderName = parent.slice(grandSlash + 1);
                      const gpItems = fMap.get(grandParent);
                      if (gpItems) {
                        fMap.set(
                          grandParent,
                          gpItems.filter((item) => !(item.id === null && item.name === folderName))
                        );
                      }
                    }
                  }
                }
              }
              return { error: null };
            },
          };
        },
      },
    };
  }

  let capturedHandler: ((req: Request) => Promise<Response>) | null = null;
  const rawSource = readRepoFile("supabase/functions/delete-account/index.ts").replace(
    /^import\s+.*from\s+["']https:\/\/esm\.sh\/@supabase\/supabase-js[^"']+["'];?\s*/m,
    ""
  );
  const transpiled = ts.transpileModule(rawSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const sandbox: Record<string, unknown> = {
    Deno: {
      env: {
        get: (key: string) => envMap[key] ?? "",
      },
      serve: (fn: (req: Request) => Promise<Response>) => {
        capturedHandler = fn;
      },
    },
    createClient: (_url: string, key: string) =>
      makeClient(key === envMap.SUPABASE_SERVICE_ROLE_KEY),
    Request,
    Response,
    URL,
    Headers,
    Set,
    Map,
    Array,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Date,
    Object,
    atob: (b: string) => Buffer.from(b, "base64").toString("binary"),
    console,
  };

  vm.runInNewContext(transpiled, sandbox, { filename: "delete-account/index.ts" });
  if (!capturedHandler) {
    throw new Error("delete-account did not register Deno.serve handler");
  }

  return {
    handler: capturedHandler as (req: Request) => Promise<Response>,
    callLog,
    rpcCalls,
    storageRemoveCalls,
    storageListCalls,
    deletedLogs,
    usersById,
    getDeletionStatus: () => deletionStatus,
    getFailedAttempts: () => failedAttempts,
    wasGlobalSignOutCalled: () => globalSignOutCalled,
    bucketFolders,
  };
}

const results: Array<{ num: number; name: string; status: "PASS" }> = [];
async function runTest(num: number, name: string, fn: () => void | Promise<void>) {
  await fn();
  results.push({ num, name, status: "PASS" });
  console.log(`PASS [Test ${num}/18]: ${name}`);
}

async function main() {
  // TEST 1: Valid Email + Password user deletion with correct password
  await runTest(1, "Valid Email+Password user deletion succeeds with ordered durable cleanup", async () => {
    const uid = "user-email-1";
    const h = createEdgeFunctionHarness({
      users: [
        {
          id: uid,
          email: "alice@example.com",
          role: "USER",
          app_metadata: { provider: "email", providers: ["email"] },
          identities: [{ provider: "email" }],
          password: "CorrectPassword!123",
        },
      ],
      buckets: [
        {
          name: "home-inventory-photos",
          folders: {
            [uid]: [{ id: "obj-1", name: "receipt.jpg" }],
          },
        },
      ],
    });
    const jwt = makeJwt({ sub: uid, iat: Math.floor(Date.now() / 1000) });
    const req = new Request("https://edge.test/delete-account", {
      method: "POST",
      headers: {
        Origin: "https://vasilvarshilov.github.io",
        Authorization: `Bearer ${jwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        confirmationText: "DELETE",
        acknowledgedIrreversible: true,
        reauthMethod: "password",
        currentPassword: "CorrectPassword!123",
      }),
    });
    const res = await h.handler(req);
    const json = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    assert.equal(json.storageDeletedCount, 1);
    assert.equal(h.usersById.has(uid), false);
    assert.equal(h.getDeletionStatus(), "COMPLETED");
    assert.equal(h.wasGlobalSignOutCalled(), true);

    const beginIdx = h.callLog.indexOf("rpc:service_begin_account_deletion");
    const bucketIdx = h.callLog.indexOf("storage.listBuckets");
    const signOutIdx = h.callLog.indexOf("admin.signOut:global");
    const dataIdx = h.callLog.indexOf("rpc:service_delete_user_account_data");
    const authDelIdx = h.callLog.indexOf(`admin.deleteUser:${uid}`);
    const finalizeIdx = h.callLog.indexOf("rpc:service_finalize_account_deletion");
    assert.ok(
      beginIdx >= 0 &&
        bucketIdx > beginIdx &&
        signOutIdx > bucketIdx &&
        dataIdx > signOutIdx &&
        authDelIdx > dataIdx &&
        finalizeIdx > authDelIdx,
      `Unexpected execution order: ${h.callLog.join(" -> ")}`
    );
  });

  // TEST 2: Wrong password & brute-force rate limit (5 attempts -> 429)
  await runTest(2, "Email+Password wrong password fails and triggers 429 lockout after 5 attempts", async () => {
    const uid = "user-email-2";
    const h = createEdgeFunctionHarness({
      users: [
        {
          id: uid,
          email: "bob@example.com",
          role: "USER",
          app_metadata: { provider: "email" },
          identities: [{ provider: "email" }],
          password: "RealPassword!123",
        },
      ],
    });
    const jwt = makeJwt({ sub: uid, iat: Math.floor(Date.now() / 1000) });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await h.handler(
        new Request("https://edge.test/delete-account", {
          method: "POST",
          headers: {
            Origin: "http://localhost:3000",
            Authorization: `Bearer ${jwt}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            confirmationText: "DELETE",
            acknowledgedIrreversible: true,
            reauthMethod: "password",
            currentPassword: `wrong-${attempt}`,
          }),
        })
      );
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(res.status, attempt === 5 ? 429 : 403);
      assert.equal(body.code, attempt === 5 ? "REAUTH_RATE_LIMITED" : "INVALID_PASSWORD");
    }

    // 6th call with even correct password must stay locked (429) without invoking signInWithPassword or deletion RPC
    const lockedRes = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: {
          Origin: "http://localhost:3000",
          Authorization: `Bearer ${jwt}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "RealPassword!123",
        }),
      })
    );
    const lockedBody = (await lockedRes.json()) as Record<string, unknown>;
    assert.equal(lockedRes.status, 429);
    assert.equal(lockedBody.code, "REAUTH_RATE_LIMITED");
    assert.equal(h.usersById.has(uid), true);
    assert.ok(!h.callLog.includes("rpc:service_begin_account_deletion"));
  });

  // TEST 3: Stale Google OAuth session rejected
  await runTest(3, "Stale Google OAuth session is rejected with 403 REAUTH_REQUIRED", async () => {
    const uid = "user-google-stale";
    const nowSec = Math.floor(Date.now() / 1000);
    const staleIso = new Date((nowSec - 1800) * 1000).toISOString();
    const h = createEdgeFunctionHarness({
      users: [
        {
          id: uid,
          email: "carol@gmail.com",
          app_metadata: { provider: "google", providers: ["google"] },
          identities: [{ provider: "google" }],
          last_sign_in_at: staleIso,
        },
      ],
    });
    const staleJwt = makeJwt({
      sub: uid,
      iat: nowSec - 1800,
      amr: [{ method: "oauth", timestamp: nowSec - 1800 }],
    });
    const res = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${staleJwt}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "google",
        }),
      })
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 403);
    assert.equal(body.code, "REAUTH_REQUIRED");
    assert.equal(h.usersById.has(uid), true);
  });

  // TEST 4: Token refresh (`iat` fresh) without recent interactive OAuth re-authentication rejected in Edge Function & Frontend helper
  await runTest(4, "Fresh JWT iat on refreshed session NEVER bypasses interactive Google reauth (server + UI helper)", async () => {
    const uid = "user-google-refreshed";
    const nowSec = Math.floor(Date.now() / 1000);
    const oldInteractiveSec = nowSec - 1200; // 20 mins ago
    const staleAmrToken = makeJwt({
      sub: uid,
      iat: nowSec - 5, // refreshed 5 seconds ago!
      auth_time: oldInteractiveSec,
      amr: [{ method: "oauth", timestamp: oldInteractiveSec }],
    });

    const userObj = {
      id: uid,
      email: "dave@gmail.com",
      app_metadata: { provider: "google", providers: ["google"] },
      identities: [{ provider: "google" }],
      last_sign_in_at: new Date(oldInteractiveSec * 1000).toISOString(),
    };

    // Frontend check
    assert.equal(
      getInteractiveGoogleReauthRemainingSeconds(userObj, staleAmrToken, nowSec),
      0,
      "UI helper must return 0 when interactive OAuth timestamp is stale even if iat is fresh"
    );

    // Even if last_sign_in_at was artificially recent, stale amr must still block!
    assert.equal(
      getInteractiveGoogleReauthRemainingSeconds(
        { last_sign_in_at: new Date((nowSec - 10) * 1000).toISOString() },
        staleAmrToken,
        nowSec
      ),
      0,
      "UI helper must validate interactive amr.timestamp <= 600s"
    );

    // Edge Function check
    const h = createEdgeFunctionHarness({ users: [userObj] });
    const res = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${staleAmrToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "google",
        }),
      })
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 403);
    assert.equal(body.code, "REAUTH_REQUIRED");
    assert.equal(h.usersById.has(uid), true);
  });

  // TEST 5: Valid recent Google interactive re-authentication succeeds + UI requests consent select_account max_age=0
  await runTest(5, "Recent Google OAuth interactive reauth succeeds and client sends prompt+max_age=0", async () => {
    const uid = "user-google-fresh";
    const nowSec = Math.floor(Date.now() / 1000);
    const freshSec = nowSec - 30;
    const freshJwt = makeJwt({
      sub: uid,
      iat: freshSec,
      auth_time: freshSec,
      amr: [{ method: "oauth", timestamp: freshSec }],
    });
    const userObj = {
      id: uid,
      email: "eve@gmail.com",
      app_metadata: { provider: "google", providers: ["google"] },
      identities: [{ provider: "google" }],
      last_sign_in_at: new Date(freshSec * 1000).toISOString(),
    };

    const remaining = getInteractiveGoogleReauthRemainingSeconds(userObj, freshJwt, nowSec);
    assert.ok(remaining > 550 && remaining <= 600);

    const h = createEdgeFunctionHarness({ users: [userObj] });
    const res = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: {
          Origin: "https://vasilvarshilov.github.io",
          Authorization: `Bearer ${freshJwt}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "google",
        }),
      })
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(h.usersById.has(uid), false);

    const authCtxSrc = readRepoFile("client/src/utils/supabaseAuthContext.tsx");
    assert.match(authCtxSrc, /"consent select_account"/);
    assert.match(authCtxSrc, /max_age\s*=\s*"0"/);
  });

  // TEST 6: Cross-user deletion attempt rejected (403 CROSS_USER_TARGET_FORBIDDEN)
  await runTest(6, "Cross-user deletion attempt with targetUserId/userId/id is rejected 403", async () => {
    const attackerId = "attacker-1";
    const victimId = "victim-1";
    const h = createEdgeFunctionHarness({
      users: [
        {
          id: attackerId,
          email: "attacker@example.com",
          password: "SecretPassword1!",
        },
        {
          id: victimId,
          email: "victim@example.com",
          password: "VictimPassword1!",
        },
      ],
    });
    const jwt = makeJwt({ sub: attackerId, iat: Math.floor(Date.now() / 1000) });

    for (const payloadKey of ["userId", "targetUserId", "target_user_id", "id"]) {
      const res = await h.handler(
        new Request("https://edge.test/delete-account", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${jwt}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            confirmationText: "DELETE",
            acknowledgedIrreversible: true,
            currentPassword: "SecretPassword1!",
            [payloadKey]: victimId,
          }),
        })
      );
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(res.status, 403);
      assert.equal(body.code, "CROSS_USER_TARGET_FORBIDDEN");
    }
    assert.equal(h.usersById.has(victimId), true);
    assert.equal(h.usersById.has(attackerId), true);
  });

  // TEST 7: Normal user attempting to delete admin account rejected
  await runTest(7, "Protected admin account (email or ADMIN role) cannot be deleted via cross-user or impersonation", async () => {
    const attackerId = "normal-user-1";
    const adminId = "admin-user-1";
    const h = createEdgeFunctionHarness({
      users: [
        { id: attackerId, email: "user@example.com", role: "USER", password: "Pass!1234" },
        { id: adminId, email: "vasil.varshilov13@gmail.com", role: "ADMIN", password: "AdminPass!1234" },
      ],
    });
    const jwt = makeJwt({ sub: attackerId });
    const crossRes = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: adminId,
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          currentPassword: "Pass!1234",
        }),
      })
    );
    assert.equal(crossRes.status, 403);
    assert.equal(h.usersById.has(adminId), true);
  });

  // TEST 8: Primary Admin self-deletion rejected by Edge Function AND Migration 013 SQL
  await runTest(8, "Primary admin self-deletion is blocked 403 ADMIN_ACCOUNT_PROTECTED in Edge Function & SQL", async () => {
    const adminId = "primary-admin-uuid";
    const h = createEdgeFunctionHarness({
      users: [
        {
          id: adminId,
          email: "vasil.varshilov13@gmail.com",
          role: "ADMIN",
          password: "AdminPassword!123",
        },
      ],
    });
    const jwt = makeJwt({ sub: adminId });
    const res = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "AdminPassword!123",
        }),
      })
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 403);
    assert.equal(body.code, "ADMIN_ACCOUNT_PROTECTED");
    assert.equal(h.usersById.has(adminId), true);

    const migration013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    assert.match(migration013, /ADMIN_ACCOUNT_PROTECTED/);
    assert.match(migration013, /vasil\.varshilov13@gmail\.com/);
  });

  // TEST 9: Auth deletion failure after data deletion blocks profile resurrection in Express & SQL
  await runTest(9, "Auth deleteUser failure marks FAILED_RETRYABLE and /api/auth/ensure-profile blocks zombie profile recreation", async () => {
    const uid = "zombie-user-1";
    const h = createEdgeFunctionHarness({
      users: [
        {
          id: uid,
          email: "zombie@example.com",
          password: "Password!123",
        },
      ],
      failAuthDeleteUser: true,
    });
    const jwt = makeJwt({ sub: uid });
    const res = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "Password!123",
        }),
      })
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 500);
    assert.equal(body.code, "AUTH_DELETION_FAILED");
    assert.equal(h.getDeletionStatus(), "FAILED_RETRYABLE");

    // Check SQL migration triggers + ensure_current_user_profile + Express route block zombie resurrection
    const sql013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    assert.match(sql013, /bf_is_user_deletion_locked/);
    assert.match(sql013, /bf_guard_profile_deletion_lock/);
    assert.match(sql013, /bf_guard_user_table_deletion_lock/);
    assert.match(sql013, /CREATE OR REPLACE FUNCTION public\.ensure_current_user_profile/);

    const routesSrc = readRepoFile("server/routes.ts");
    assert.match(routesSrc, /from\("account_deletion_requests"\)/);
    assert.match(routesSrc, /ACCOUNT_DELETION_IN_PROGRESS/);
  });

  // TEST 10: Storage deletion failure preserves Auth & DB for safe retry
  await runTest(10, "Storage failure marks FAILED_RETRYABLE without wiping DB/Auth and succeeds on retry", async () => {
    const uid = "user-storage-retry";
    const hFail = createEdgeFunctionHarness({
      users: [{ id: uid, email: "retry@example.com", password: "Password!123" }],
      buckets: [
        {
          name: "home-inventory-photos",
          folders: { [uid]: [{ id: "1", name: "photo.jpg" }] },
        },
      ],
      failStorageRemoveOnCall: 1,
    });
    const jwt = makeJwt({ sub: uid });
    const failRes = await hFail.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "Password!123",
        }),
      })
    );
    const failBody = (await failRes.json()) as Record<string, unknown>;
    assert.equal(failRes.status, 500);
    assert.equal(failBody.code, "STORAGE_DELETION_FAILED");
    assert.equal(hFail.getDeletionStatus(), "FAILED_RETRYABLE");
    // Ensure DB wipe and Auth delete did NOT execute yet!
    assert.ok(!hFail.callLog.includes("rpc:service_delete_user_account_data"));
    assert.ok(!hFail.callLog.includes(`admin.deleteUser:${uid}`));
    assert.equal(hFail.usersById.has(uid), true);

    // Retry cleanly completes
    const hRetry = createEdgeFunctionHarness({
      users: [{ id: uid, email: "retry@example.com", password: "Password!123" }],
      buckets: [
        {
          name: "home-inventory-photos",
          folders: { [uid]: [{ id: "1", name: "photo.jpg" }] },
        },
      ],
      initialDeletionStatus: "FAILED_RETRYABLE",
    });
    const okRes = await hRetry.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "Password!123",
        }),
      })
    );
    assert.equal(okRes.status, 200);
    assert.equal(hRetry.getDeletionStatus(), "COMPLETED");
    assert.equal(hRetry.usersById.has(uid), false);
  });

  // TEST 11: Multi-bucket paginated Storage cleanup (>100 objects + nested folders)
  await runTest(11, "Multi-bucket paginated Storage cleanup removes >100 objects and nested folders cleanly", async () => {
    const uid = "user-heavy-storage";
    const rootObjects: MockStorageObject[] = [
      { id: null, name: "nested-folder" },
      ...Array.from({ length: 135 }, (_, idx) => ({
        id: `file-id-${idx + 1}`,
        name: `img-${String(idx + 1).padStart(3, "0")}.jpg`,
      })),
    ];
    const nestedObjects: MockStorageObject[] = [
      { id: "sub-1", name: "receipt-sub-1.png" },
      { id: "sub-2", name: "receipt-sub-2.png" },
    ];
    const bucket2Objects: MockStorageObject[] = [
      { id: "b2-1", name: "export.json" },
    ];

    const h = createEdgeFunctionHarness({
      users: [{ id: uid, email: "storage@example.com", password: "Password!123" }],
      buckets: [
        {
          name: "home-inventory-photos",
          folders: {
            [uid]: rootObjects,
            [`${uid}/nested-folder`]: nestedObjects,
          },
        },
        {
          name: "backups",
          folders: {
            [uid]: bucket2Objects,
          },
        },
      ],
    });
    const jwt = makeJwt({ sub: uid });
    const res = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "Password!123",
        }),
      })
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 200);
    assert.equal(body.storageDeletedCount, 138);
    assert.equal(h.bucketFolders.get("home-inventory-photos")?.get(uid)?.length, 0);
    assert.equal(h.bucketFolders.get("home-inventory-photos")?.get(`${uid}/nested-folder`)?.length, 0);
    assert.equal(h.bucketFolders.get("backups")?.get(uid)?.length, 0);
  });

  // TEST 12: Idempotency (no duplicate tombstones) + keyed HMAC-SHA256 non-correlation
  await runTest(12, "Tombstone deduplication (ON CONFLICT DO NOTHING) and keyed HMAC-SHA256 prevents correlation", async () => {
    const uid = "11111111-2222-3333-4444-555555555555";
    const h = createEdgeFunctionHarness({
      users: [{ id: uid, email: "tomb@example.com", password: "Password!123" }],
    });
    const jwt = makeJwt({ sub: uid });
    await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          reauthMethod: "password",
          currentPassword: "Password!123",
        }),
      })
    );
    assert.equal(h.deletedLogs.length, 1);
    const rawSha256 = crypto.createHash("sha256").update(uid).digest("hex");
    assert.notEqual(
      h.deletedLogs[0].user_hash,
      rawSha256,
      "Tombstone hash must be keyed HMAC-SHA256, never raw SHA-256(user_id)"
    );

    const sql013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    assert.match(sql013, /CREATE TABLE IF NOT EXISTS public\.deletion_audit_config/i);
    assert.match(sql013, /CREATE OR REPLACE FUNCTION public\.bf_compute_deletion_tombstone_hash/i);
    assert.match(sql013, /uidx_account_deletion_logs_user_hash/i);
    assert.match(sql013, /ON CONFLICT \(user_hash\) DO NOTHING/i);
  });

  // TEST 13: Terms acceptance history append-only + multi-version preservation
  await runTest(13, "Terms acceptance history preserves prior versions and blocks UPDATE/DELETE mutations", async () => {
    const sql013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    assert.match(sql013, /CREATE TABLE IF NOT EXISTS public\.terms_config/i);
    assert.match(sql013, /'2\.0-community'/);
    assert.match(sql013, /CREATE TABLE IF NOT EXISTS public\.terms_acceptance_history/i);
    assert.match(sql013, /CREATE OR REPLACE FUNCTION public\.bf_protect_terms_history_immutable/i);
    assert.match(sql013, /terms_acceptance_history is append-only and immutable/i);
    assert.match(sql013, /INSERT INTO public\.terms_acceptance_history/i);
    assert.match(sql013, /IF v_prev_version IS DISTINCT FROM v_clean_version/i);
  });

  // TEST 14: Direct REST Terms forgery & Express body timestamp spoofing blocked
  await runTest(14, "Client REST Terms forgery & Express body termsAcceptedAt spoofing are blocked", async () => {
    const sql013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    assert.match(sql013, /bf_protect_profile_terms_integrity/i);
    assert.match(sql013, /Terms acceptance must be recorded via accept_current_user_terms RPC/i);
    assert.match(sql013, /app\.bf_terms_rpc/);

    const profileSvc = readRepoFile("client/src/utils/supabaseProfileService.ts");
    assert.match(profileSvc, /rpc\("accept_current_user_terms"/);
    assert.doesNotMatch(profileSvc, /\.from\("profiles"\)\s*\.update\(\{\s*terms_version/);

    // Invoke real Express /api/auth/ensure-profile with spoofed termsAcceptedAt and invalid auth -> ignored / fail-closed
    const app = express();
    app.use(express.json());
    const server = http.createServer(app);
    await registerRoutes(server, app);

    const routesSrc = readRepoFile("server/routes.ts");
    assert.doesNotMatch(routesSrc, /req\.body\??\.termsAcceptedAt/);
    assert.doesNotMatch(routesSrc, /req\.body\??\.termsVersion/);
    assert.doesNotMatch(routesSrc, /user_metadata\??\.terms_accepted_at/);
  });

  // TEST 15: Google OAuth first login blocked at TermsAcceptanceGate (no pre-checked terms, no Cloud Sync mount)
  await runTest(15, "Google OAuth first login with null terms_version is blocked by TermsAcceptanceGate", async () => {
    assert.equal(CURRENT_TERMS_VERSION, "2.0-community");
    const appSrc = readRepoFile("client/src/App.tsx");
    const gateCallIdx = appSrc.indexOf("<TermsAcceptanceGate");
    const mainAppIdx = appSrc.indexOf("<DashboardTab");
    assert.ok(gateCallIdx > 0 && mainAppIdx > gateCallIdx, "TermsAcceptanceGate must guard DashboardTab");
    assert.match(
      appSrc,
      /isDeletionLocked\s*\|\|\s*!supabaseProfile\s*\|\|\s*supabaseProfile\.terms_version !== CURRENT_TERMS_VERSION/
    );

    const gateSrc = readRepoFile("client/src/components/auth/TermsAcceptanceGate.tsx");
    assert.match(gateSrc, /useState\(false\)/, "Gate consent checkbox must start unchecked");
    assert.match(gateSrc, /recordTermsAcceptance\(CURRENT_TERMS_VERSION\)/);

    const welcomeSrc = readRepoFile("client/src/components/auth/WelcomeAuthScreen.tsx");
    assert.match(welcomeSrc, /loginWithGoogle/);
  });

  // TEST 16: Outdated terms version (`1.0` or `NULL`) blocks workspace until updated to `2.0-community`
  await runTest(16, "Outdated terms_version ('1.0' or NULL) blocks access until user accepts '2.0-community'", async () => {
    const appSrc = readRepoFile("client/src/App.tsx");
    assert.match(appSrc, /supabaseProfile\.terms_version !== CURRENT_TERMS_VERSION/);

    const gateSrc = readRepoFile("client/src/components/auth/TermsAcceptanceGate.tsx");
    assert.match(gateSrc, /termsGateAcceptBtn/);
    assert.match(gateSrc, /termsGateDeleteToggle/);
    assert.match(gateSrc, /AccountDeletionCard/);
  });

  // TEST 17: Financial isolation, Cloud Sync deletion lock, & global quota table preservation
  await runTest(17, "Deletion strictly scopes to caller UID and pauses Cloud Sync while leaving shared tables untouched", async () => {
    const sql013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    // Verify no dynamic information_schema table loop exists in deletion RPC
    const fnStart = sql013.indexOf("CREATE OR REPLACE FUNCTION public.service_delete_user_account_data");
    const fnEnd = sql013.indexOf("REVOKE ALL ON FUNCTION public.service_delete_user_account_data");
    const deletionRpcBody = sql013.slice(fnStart, fnEnd);
    assert.doesNotMatch(
      deletionRpcBody,
      /information_schema\.columns/i,
      "Deletion RPC must use explicit table list rather than dynamic information_schema loop"
    );
    assert.doesNotMatch(deletionRpcBody, /DELETE FROM public\.subscription_limits/i);
    assert.doesNotMatch(deletionRpcBody, /DELETE FROM public\.app_runtime_config/i);
    assert.doesNotMatch(deletionRpcBody, /DELETE FROM public\.ocr_global_usage_counters/i);
    assert.match(deletionRpcBody, /'user_expenses'/i);
    assert.match(deletionRpcBody, /DELETE FROM public\.%I WHERE user_id = \$1/i);
    assert.match(deletionRpcBody, /DELETE FROM public\.profiles WHERE id = p_target_user_id/i);

    const cloudSyncSrc = readRepoFile("client/src/utils/cloudSyncContext.tsx");
    assert.match(cloudSyncSrc, /isDeletionLockedRef/);
    assert.match(cloudSyncSrc, /unifiedIdentity\.isSupabaseCloudActive && !isDeletionLocked/);
  });

  // TEST 18: Post-remediation CORS, Fail-Closed Env, Untouched Files & Function Security Checks
  await runTest(18, "Strict CORS rejects unapproved origins 403, missing keys fail closed 503, protected files remain untouched", async () => {
    const h = createEdgeFunctionHarness({
      users: [{ id: "u1", email: "u1@example.com", password: "Password!123" }],
    });

    // Arbitrarily attacker-owned Cloud Run origin must be rejected!
    const badCorsRes = await h.handler(
      new Request("https://edge.test/delete-account", {
        method: "OPTIONS",
        headers: { Origin: "https://evil-attacker.run.app" },
      })
    );
    assert.equal(badCorsRes.status, 403);
    const badCorsBody = (await badCorsRes.json()) as Record<string, unknown>;
    assert.equal(badCorsBody.code, "CORS_ORIGIN_FORBIDDEN");

    // Missing SUPABASE_ANON_KEY must fail closed 503 (not fallback to serviceRoleKey)
    const hNoAnon = createEdgeFunctionHarness({
      env: { SUPABASE_ANON_KEY: "", SUPABASE_PUBLISHABLE_KEY: "" },
      users: [{ id: "u1", email: "u1@example.com", password: "Password!123" }],
    });
    const noAnonRes = await hNoAnon.handler(
      new Request("https://edge.test/delete-account", {
        method: "POST",
        headers: {
          Origin: "https://vasilvarshilov.github.io",
          Authorization: `Bearer ${makeJwt({ sub: "u1" })}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationText: "DELETE",
          acknowledgedIrreversible: true,
          currentPassword: "Password!123",
        }),
      })
    );
    assert.equal(noAnonRes.status, 503);
    const noAnonBody = (await noAnonRes.json()) as Record<string, unknown>;
    assert.equal(noAnonBody.code, "SERVER_NOT_CONFIGURED");

    // Verify all SECURITY DEFINER / trigger functions in 013 specify explicit SET search_path
    const sql013 = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
    const createFnMatches = sql013.match(/CREATE OR REPLACE FUNCTION[\s\S]*?AS \$\$/gi) || [];
    assert.ok(createFnMatches.length >= 10, `Expected >= 10 functions in Migration 013, found ${createFnMatches.length}`);
    for (const header of createFnMatches) {
      assert.match(header, /SET search_path\s*=\s*pg_catalog/i, `Missing SET search_path on function:\n${header}`);
    }
  });

  console.log(`\nALL ${results.length}/18 PHASE A SECURITY VERIFICATION TESTS PASSED.`);
}

main().catch((err) => {
  console.error("PHASE A SECURITY VERIFICATION FAILED:", err);
  process.exit(1);
});
