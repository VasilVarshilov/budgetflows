/**
 * Hardened Offline Security & Integration Verification Suite for Admin Delete User.
 * Covers Tests A–J completely offline using isolated in-memory mocks.
 * NEVER connects to or deletes any real Supabase/production users.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { invokeAdminDeleteUserEdgeFunction } from "../client/src/utils/adminApi";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";

const REPO_ROOT = process.cwd();
const readRepoFile = (rel: string) =>
  fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

interface MockUser {
  id: string;
  email: string;
  profileEmail?: string;
  emailConfirmed?: boolean;
  role: "USER" | "ADMIN";
  hasProfile?: boolean;
}

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const PRIMARY_ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ADMIN_ID = "33333333-3333-4333-8333-333333333333";
const REGULAR_USER_ID = "44444444-4444-4444-8444-444444444444";
const UNRELATED_USER_ID = "55555555-5555-4555-8555-555555555555";
const MISSING_USER_ID = "66666666-6666-4666-8666-666666666666";
const SPOOFER_USER_ID = "77777777-7777-4777-8777-777777777777";
const UNCONFIRMED_PRIMARY_ID = "88888888-8888-4888-8888-888888888888";

const VALID_ORIGIN = "https://vasilvarshilov.github.io";

function createAdminDeleteHarness(opts: {
  users: MockUser[];
  tokenMap: Record<string, string>;
  /** Map of bucketName -> flat list of full object keys (e.g. `${uid}/nested/a.jpg`). */
  bucketObjects?: Record<string, string[]>;
  failRpc?: Record<string, string>;
  failDeleteAuth?: boolean;
  failStorageRemove?: boolean;
  stuckStoragePagination?: boolean;
  extraTraversalEntries?: Record<string, Array<{ id: string | null; name: string }>>;
  envOverrides?: Record<string, string>;
}) {
  const envMap: Record<string, string> = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-mock-key",
    SUPABASE_ANON_KEY: "anon-mock-key",
    ADMIN_EMAILS: "",
    ALLOWED_ORIGIN: "",
    ...(opts.envOverrides || {}),
  };

  const usersById = new Map<string, MockUser>(
    opts.users.map((u) => [
      u.id,
      {
        ...u,
        profileEmail: u.profileEmail ?? u.email,
        emailConfirmed: u.emailConfirmed ?? true,
        hasProfile: u.hasProfile ?? true,
      },
    ])
  );
  const deletedUserIds: string[] = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const auditInserts: Array<Record<string, unknown>> = [];
  const storageRemoveCalls: Array<{ bucket: string; paths: string[] }> = [];
  let adminSignOutCalled = false;

  const bucketObjects = new Map<string, Set<string>>();
  for (const [bName, keys] of Object.entries(opts.bucketObjects || {})) {
    bucketObjects.set(bName, new Set(keys));
  }

  const listDirectory = (
    bucketName: string,
    prefix: string,
    limit: number,
    offset: number
  ) => {
    const keys = bucketObjects.get(bucketName);
    if (!keys) return [];

    const normalizedPrefix = prefix.replace(/\/+$/, "");
    const childPrefix = `${normalizedPrefix}/`;
    const entries = new Map<string, { id: string | null; name: string }>();

    for (const fullKey of Array.from(keys).sort()) {
      if (!fullKey.startsWith(childPrefix)) continue;
      const rest = fullKey.slice(childPrefix.length);
      if (!rest) continue;
      const slashIdx = rest.indexOf("/");
      if (slashIdx >= 0) {
        const folderName = rest.slice(0, slashIdx);
        if (!entries.has(folderName)) {
          entries.set(folderName, { id: null, name: folderName });
        }
      } else {
        entries.set(rest, { id: `obj-${fullKey}`, name: rest });
      }
    }

    const extra = (opts.extraTraversalEntries || {})[normalizedPrefix] || [];
    for (const item of extra) {
      entries.set(`__extra__${item.name}`, item);
    }

    const list = Array.from(entries.values());
    if (opts.stuckStoragePagination) {
      return list.slice(0, limit);
    }
    return list.slice(offset, offset + limit);
  };

  const mockClient = {
    auth: {
      async getUser(token: string) {
        const uid = opts.tokenMap[token];
        const user = uid ? usersById.get(uid) : undefined;
        if (!user) {
          return { data: { user: null }, error: { message: "Invalid JWT" } };
        }
        return {
          data: {
            user: {
              id: user.id,
              email: user.email,
              email_confirmed_at: user.emailConfirmed
                ? "2026-01-01T00:00:00.000Z"
                : null,
            },
          },
          error: null,
        };
      },
      admin: {
        async getUserById(userId: string) {
          const user = usersById.get(userId);
          if (!user) {
            return {
              data: { user: null },
              error: {
                status: 404,
                code: "user_not_found",
                message: "User not found",
              },
            };
          }
          return {
            data: { user: { id: user.id, email: user.email } },
            error: null,
          };
        },
        async deleteUser(userId: string) {
          if (opts.failDeleteAuth) {
            return { error: { message: "Simulated auth deletion failure" } };
          }
          if (!usersById.has(userId)) {
            return { error: { status: 404, message: "User not found" } };
          }
          usersById.delete(userId);
          deletedUserIds.push(userId);
          return { error: null };
        },
        async signOut() {
          adminSignOutCalled = true;
          return { error: null };
        },
      },
    },
    from(table: string) {
      if (table === "profiles") {
        let eqId = "";
        return {
          select() {
            return this;
          },
          eq(_col: string, val: string) {
            eqId = val;
            return this;
          },
          async maybeSingle() {
            const u = usersById.get(eqId);
            if (!u || !u.hasProfile) {
              return { data: null, error: null };
            }
            return {
              data: { role: u.role, email: u.profileEmail ?? u.email },
              error: null,
            };
          },
        };
      }
      if (table === "admin_audit_logs") {
        return {
          async insert(payload: Record<string, unknown>) {
            auditInserts.push(payload);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table query: ${table}`);
    },
    storage: {
      async listBuckets() {
        return {
          data: Array.from(bucketObjects.keys()).map((name) => ({ name })),
          error: null,
        };
      },
      from(bucketName: string) {
        return {
          async list(
            prefix: string,
            params?: { limit?: number; offset?: number }
          ) {
            const limit = params?.limit ?? 100;
            const offset = params?.offset ?? 0;
            return {
              data: listDirectory(bucketName, prefix, limit, offset),
              error: null,
            };
          },
          async remove(paths: string[]) {
            if (opts.failStorageRemove) {
              return { error: { message: "Simulated storage remove error" } };
            }
            storageRemoveCalls.push({ bucket: bucketName, paths });
            const keys = bucketObjects.get(bucketName);
            if (keys) {
              for (const p of paths) keys.delete(p);
            }
            return { error: null };
          },
        };
      },
    },
    async rpc(name: string, args: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      if (opts.failRpc && opts.failRpc[name]) {
        return { data: null, error: { message: opts.failRpc[name] } };
      }
      return { data: { ok: true }, error: null };
    },
  };

  let capturedHandler: ((req: Request) => Promise<Response>) | null = null;
  const rawSource = readRepoFile(
    "supabase/functions/admin-delete-user/index.ts"
  ).replace(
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
      env: { get: (k: string) => envMap[k] ?? "" },
      serve: (fn: (req: Request) => Promise<Response>) => {
        capturedHandler = fn;
      },
    },
    createClient: () => mockClient,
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
    console,
  };

  vm.runInNewContext(transpiled, sandbox, {
    filename: "admin-delete-user/index.ts",
  });
  if (!capturedHandler) {
    throw new Error("admin-delete-user did not register Deno.serve handler");
  }

  return {
    handler: capturedHandler as (req: Request) => Promise<Response>,
    usersById,
    deletedUserIds,
    rpcCalls,
    auditInserts,
    storageRemoveCalls,
    bucketObjects,
    wasAdminSignOutCalled: () => adminSignOutCalled,
  };
}

function makeRequest(params: {
  method?: string;
  origin?: string;
  token?: string;
  body?: unknown;
}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.origin !== undefined) headers.Origin = params.origin;
  if (params.token) headers.Authorization = `Bearer ${params.token}`;
  return new Request(
    "https://example.supabase.co/functions/v1/admin-delete-user",
    {
      method: params.method || "POST",
      headers,
      body:
        params.method === "OPTIONS" || params.method === "GET"
          ? undefined
          : typeof params.body === "string"
          ? params.body
          : JSON.stringify(params.body ?? {}),
    }
  );
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out.push(...collectLeafKeys(v as Record<string, unknown>, p));
    } else {
      out.push(p);
    }
  }
  return out.sort();
}

let passed = 0;
let failed = 0;

async function runTest(label: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS [${label}]`);
  } catch (err: any) {
    failed += 1;
    console.error(`FAIL [${label}]: ${err?.message || err}`);
  }
}

async function main() {
  const baseUsers = (): MockUser[] => [
    { id: ADMIN_ID, email: "admin@example.com", role: "ADMIN" },
    {
      id: PRIMARY_ADMIN_ID,
      email: "vasil.varshilov13@gmail.com",
      role: "USER",
      emailConfirmed: true,
    },
    {
      id: UNCONFIRMED_PRIMARY_ID,
      email: "vasil.varshilov13@gmail.com",
      role: "USER",
      emailConfirmed: false,
    },
    {
      id: SPOOFER_USER_ID,
      email: "attacker@example.com",
      profileEmail: "vasil.varshilov13@gmail.com",
      role: "USER",
      emailConfirmed: true,
    },
    { id: OTHER_ADMIN_ID, email: "other-admin@example.com", role: "ADMIN" },
    { id: REGULAR_USER_ID, email: "target@example.com", role: "USER" },
    { id: UNRELATED_USER_ID, email: "keep@example.com", role: "USER" },
  ];
  const baseTokens: Record<string, string> = {
    "tok.admin.valid": ADMIN_ID,
    "tok.primary.valid": PRIMARY_ADMIN_ID,
    "tok.unconfirmed.primary": UNCONFIRMED_PRIMARY_ID,
    "tok.spoofer.valid": SPOOFER_USER_ID,
    "tok.user.valid": REGULAR_USER_ID,
  };

  // TEST A: Regular user attempts admin deletion -> 403
  await runTest("Test A: Regular user receives 403 FORBIDDEN_ADMIN_REQUIRED", async () => {
    const h = createAdminDeleteHarness({ users: baseUsers(), tokenMap: baseTokens });
    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.user.valid",
        body: {
          targetUserId: UNRELATED_USER_ID,
          confirmEmail: "keep@example.com",
          role: "ADMIN",
          isAdmin: true,
        },
      })
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, "FORBIDDEN_ADMIN_REQUIRED");
    assert.equal(h.deletedUserIds.length, 0);
  });

  // TEST B: Unauthenticated request -> 401
  await runTest("Test B: Unauthenticated and invalid-token requests receive 401", async () => {
    const h = createAdminDeleteHarness({ users: baseUsers(), tokenMap: baseTokens });
    const noTok = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    assert.equal(noTok.status, 401);
    const badTok = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "bad.jwt.token",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    assert.equal(badTok.status, 401);
    assert.equal(h.deletedUserIds.length, 0);
  });

  // TEST C: Admin attempts self-deletion -> 403
  await runTest("Test C: Admin self-deletion rejected 403 SELF_DELETION_FORBIDDEN", async () => {
    const h = createAdminDeleteHarness({ users: baseUsers(), tokenMap: baseTokens });
    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: ADMIN_ID, confirmEmail: "admin@example.com" },
      })
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, "SELF_DELETION_FORBIDDEN");
    assert.equal(h.deletedUserIds.length, 0);
  });

  // TEST D: Admin attempts deleting protected primary admin or another ADMIN -> 403
  await runTest("Test D: Deleting protected primary admin or ADMIN account rejected 403", async () => {
    const h = createAdminDeleteHarness({ users: baseUsers(), tokenMap: baseTokens });
    const primaryRes = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: {
          targetUserId: PRIMARY_ADMIN_ID,
          confirmEmail: "vasil.varshilov13@gmail.com",
        },
      })
    );
    assert.equal(primaryRes.status, 403);
    assert.equal((await primaryRes.json()).code, "ADMIN_ACCOUNT_PROTECTED");

    const otherRes = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: {
          targetUserId: OTHER_ADMIN_ID,
          confirmEmail: "other-admin@example.com",
        },
      })
    );
    assert.equal(otherRes.status, 403);
    assert.equal((await otherRes.json()).code, "ADMIN_ACCOUNT_PROTECTED");
    assert.equal(h.deletedUserIds.length, 0);
  });

  // TEST E: Privilege escalation via spoofed profiles.email or unconfirmed auth email -> 403
  await runTest("Test E: Spoofed profiles.email and unconfirmed primary email rejected 403", async () => {
    const h = createAdminDeleteHarness({ users: baseUsers(), tokenMap: baseTokens });
    const spoofRes = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.spoofer.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    assert.equal(spoofRes.status, 403);
    assert.equal((await spoofRes.json()).code, "FORBIDDEN_ADMIN_REQUIRED");

    const unconfirmedRes = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.unconfirmed.primary",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    assert.equal(unconfirmedRes.status, 403);
    assert.equal((await unconfirmedRes.json()).code, "FORBIDDEN_ADMIN_REQUIRED");
    assert.equal(h.deletedUserIds.length, 0);
  });

  // TEST F: Storage deletion failure -> safe partial failure handling
  await runTest("Test F: Storage deletion failure marks FAILED_RETRYABLE without deleting DB/Auth", async () => {
    const h = createAdminDeleteHarness({
      users: baseUsers(),
      tokenMap: baseTokens,
      bucketObjects: { "inventory-photos": [`${REGULAR_USER_ID}/a.jpg`] },
      failStorageRemove: true,
    });
    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    const json = await res.json();
    assert.equal(res.status, 500);
    assert.equal(json.code, "STORAGE_DELETION_FAILED");
    assert.equal(/Simulated/i.test(JSON.stringify(json)), false);
    assert.equal(h.deletedUserIds.length, 0);
    assert.equal(
      h.rpcCalls.some((c) => c.name === "service_mark_account_deletion_failed"),
      true
    );
  });

  // TEST G: Finalization failure -> NO misleading complete-success response
  await runTest("Test G: Finalization failure returns 500 FINALIZATION_FAILED, never ok:true", async () => {
    const h = createAdminDeleteHarness({
      users: baseUsers(),
      tokenMap: baseTokens,
      failRpc: { service_finalize_account_deletion: "Simulated DB lock timeout" },
    });
    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    const json = await res.json();
    assert.equal(res.status, 500);
    assert.equal(json.ok, false);
    assert.equal(json.code, "FINALIZATION_FAILED");
    assert.equal(json.authDeleted, true);
    assert.equal(json.dataDeleted, true);
    assert.equal(/Simulated/i.test(JSON.stringify(json)), false);
    assert.equal(
      h.rpcCalls.some(
        (c) =>
          c.name === "service_mark_account_deletion_failed" &&
          c.args.p_error === "FINALIZATION_FAILED"
      ),
      true
    );
    assert.equal(
      h.auditInserts.some(
        (a) =>
          a.target_user_id === null &&
          a.target_email === null &&
          (a.details as Record<string, unknown>)?.original_action ===
            "ADMIN_DELETE_USER_FINALIZATION_FAILED"
      ),
      true
    );
  });

  // TEST H: Auth deletion failure -> safe failure state
  await runTest("Test H: Auth deletion failure marks FAILED_RETRYABLE and does not leak raw error", async () => {
    const h = createAdminDeleteHarness({
      users: baseUsers(),
      tokenMap: baseTokens,
      failDeleteAuth: true,
    });
    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    const json = await res.json();
    assert.equal(res.status, 500);
    assert.equal(json.code, "AUTH_DELETION_FAILED");
    assert.equal(/Simulated/i.test(JSON.stringify(json)), false);
    assert.equal(
      h.rpcCalls.some(
        (c) =>
          c.name === "service_mark_account_deletion_failed" &&
          c.args.p_error === "AUTH_DELETION_FAILED"
      ),
      true
    );
  });

  // TEST I: Nested multi-page Storage cleanup + cross-user isolation + traversal guard
  await runTest("Test I: Nested multi-page Storage cleanup removes all 125 user files & keeps sibling prefix intact", async () => {
    const targetFiles: string[] = [];
    for (let i = 0; i < 65; i++) {
      targetFiles.push(`${REGULAR_USER_ID}/root-${String(i).padStart(3, "0")}.jpg`);
    }
    for (let i = 0; i < 55; i++) {
      targetFiles.push(
        `${REGULAR_USER_ID}/receipts/2026/item-${String(i).padStart(3, "0")}.jpg`
      );
    }
    targetFiles.push(`${REGULAR_USER_ID}/deep/a/b/c/file1.png`);
    targetFiles.push(`${REGULAR_USER_ID}/deep/a/b/c/file2.png`);
    targetFiles.push(`${REGULAR_USER_ID}/receipts/single.png`);
    targetFiles.push(`${REGULAR_USER_ID}/extra/nested/doc.pdf`);
    targetFiles.push(`${REGULAR_USER_ID}/extra/nested/doc2.pdf`);

    const siblingLookalike = `${REGULAR_USER_ID}x/should-survive.jpg`;
    const unrelatedFile = `${UNRELATED_USER_ID}/keep.jpg`;

    const h = createAdminDeleteHarness({
      users: baseUsers(),
      tokenMap: baseTokens,
      bucketObjects: {
        "inventory-photos": [...targetFiles, siblingLookalike, unrelatedFile],
      },
      extraTraversalEntries: {
        [REGULAR_USER_ID]: [
          { id: null, name: ".." },
          { id: "evil-id", name: "../other-user/secret.jpg" },
        ],
      },
    });

    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    assert.equal(json.storageDeletedCount, targetFiles.length);
    assert.equal(h.wasAdminSignOutCalled(), false);

    const remaining = h.bucketObjects.get("inventory-photos")!;
    assert.equal(remaining.has(siblingLookalike), true, "Sibling prefix must be untouched");
    assert.equal(remaining.has(unrelatedFile), true, "Unrelated user file must be untouched");
    for (const key of targetFiles) {
      assert.equal(remaining.has(key), false, `Target file not deleted: ${key}`);
    }
  });

  // TEST I2: Non-advancing pagination fails closed (no infinite loop)
  await runTest("Test I2: Non-advancing Storage pagination fails closed instead of looping", async () => {
    const targetFiles = Array.from(
      { length: 105 },
      (_, i) => `${REGULAR_USER_ID}/f-${String(i).padStart(3, "0")}.jpg`
    );
    const h = createAdminDeleteHarness({
      users: baseUsers(),
      tokenMap: baseTokens,
      bucketObjects: { "inventory-photos": targetFiles },
      stuckStoragePagination: true,
    });
    const res = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    assert.equal(res.status, 500);
    assert.equal((await res.json()).code, "STORAGE_DELETION_FAILED");
    assert.equal(h.deletedUserIds.length, 0);
  });

  // TEST J: Existing self-service deletion unchanged & client network safety
  await runTest("Test J: Self-service delete-account unchanged and rejects targetUserId", async () => {
    const src = readRepoFile("supabase/functions/delete-account/index.ts");
    assert.equal(src.includes("body?.targetUserId !== undefined"), true);
    assert.equal(src.includes("admin-delete-user"), false);
  });

  // Additional validation: invalid UUID, email mismatch, missing user, CORS, client no-retry, 7-language parity
  await runTest("Extra: Validation, 404, CORS, client single-POST, migration 018 & 7-language parity", async () => {
    const h = createAdminDeleteHarness({ users: baseUsers(), tokenMap: baseTokens });
    const badId = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: "bad-id", confirmEmail: "target@example.com" },
      })
    );
    assert.equal(badId.status, 400);

    const notFound = await h.handler(
      makeRequest({
        origin: VALID_ORIGIN,
        token: "tok.admin.valid",
        body: { targetUserId: MISSING_USER_ID, confirmEmail: "none@example.com" },
      })
    );
    assert.equal(notFound.status, 404);

    const corsBlock = await h.handler(
      makeRequest({
        origin: "https://evil.example",
        token: "tok.admin.valid",
        body: { targetUserId: REGULAR_USER_ID, confirmEmail: "target@example.com" },
      })
    );
    assert.equal(corsBlock.status, 403);

    let calls = 0;
    const netErr = await invokeAdminDeleteUserEdgeFunction({
      supabaseUrl: "https://example.supabase.co",
      publishableKey: "pub_mock",
      accessToken: "aaa.bbb.ccc",
      targetUserId: REGULAR_USER_ID,
      confirmEmail: "target@example.com",
      fetchImpl: async () => {
        calls += 1;
        throw new TypeError("Failed to fetch");
      },
    });
    assert.equal(calls, 1);
    assert.equal(netErr.uncertainOutcome, true);

    // 7-language parity
    const bgKeys = collectLeafKeys(bg.adminDeleteUser as unknown as Record<string, unknown>);
    for (const [lang, obj] of Object.entries({
      en: en.adminDeleteUser,
      de: de.adminDeleteUser,
      es: es.adminDeleteUser,
      fr: fr.adminDeleteUser,
      it: it.adminDeleteUser,
      pt: pt.adminDeleteUser,
    })) {
      assert.deepEqual(
        collectLeafKeys(obj as unknown as Record<string, unknown>),
        bgKeys,
        `Language ${lang} adminDeleteUser keys must match bg`
      );
    }

    const migration018 = readRepoFile(
      "supabase/migrations/018_harden_profile_role_and_email_integrity.sql"
    );
    assert.equal(migration018.includes("bf_protect_profile_email_change"), true);
    assert.equal(migration018.includes("BEFORE INSERT OR UPDATE ON public.profiles"), true);
    assert.equal(migration018.includes("email_confirmed_at IS NOT NULL"), true);

    const adminApi = readRepoFile("client/src/utils/adminApi.ts");
    assert.equal(adminApi.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
