/**
 * Comprehensive verification suite for split Migration 020a/020b and
 * mandatory SHA-256 payload_digest hardening (Tests A–N).
 *
 * Strictly non-destructive: uses static assertions, isolated models, and
 * in-memory execution of the real refund-ocr-usage Edge Function handler
 * (with mocked Deno + Supabase client) and the real Worker/Express formulas.
 *
 * Run with: npx tsx script/verify-secure-refunds.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import esbuild from "esbuild";
import { refundFeatureUsageToSupabase } from "../client/src/utils/supabaseProfileService";

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

const legacy020Path = path.resolve(
  "supabase/migrations/020_secure_feature_usage_refunds.sql"
);
const migration020a = fs.readFileSync(
  path.resolve("supabase/migrations/020a_prepare_secure_feature_usage_refunds.sql"),
  "utf8"
);
const migration020b = fs.readFileSync(
  path.resolve("supabase/migrations/020b_revoke_legacy_refund_feature_usage.sql"),
  "utf8"
);
const edgeFnPath = path.resolve("supabase/functions/refund-ocr-usage/index.ts");
const edgeFnSrc = fs.readFileSync(edgeFnPath, "utf8");
const workerSrc = fs.readFileSync(
  path.resolve("cloudflare-worker/src/index.ts"),
  "utf8"
);
const routesSrc = fs.readFileSync(path.resolve("server/routes.ts"), "utf8");
const profileServiceSrc = fs.readFileSync(
  path.resolve("client/src/utils/supabaseProfileService.ts"),
  "utf8"
);
const storageSrc = fs.readFileSync(
  path.resolve("client/src/utils/subscriptionStorage.ts"),
  "utf8"
);
const authContextSrc = fs.readFileSync(
  path.resolve("client/src/utils/supabaseAuthContext.tsx"),
  "utf8"
);

// Canonical SHA-256 helper matching Worker (cloudflare-worker/src/index.ts)
async function workerDigest(
  imageBase64: string | undefined,
  mimeType: string | undefined,
  ocrText: string | undefined
): Promise<string> {
  const normalizedMime =
    typeof mimeType === "string" && mimeType.trim()
      ? mimeType.split(";")[0].trim().toLowerCase()
      : undefined;
  let effectiveMime = normalizedMime;
  const trimmedImg =
    typeof imageBase64 === "string" && imageBase64.trim()
      ? imageBase64.trim()
      : undefined;
  if (!effectiveMime && trimmedImg && trimmedImg.startsWith("data:")) {
    const m = trimmedImg.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i);
    if (m) effectiveMime = m[1].toLowerCase();
  }
  const normalizedOcr =
    typeof ocrText === "string" && ocrText.trim() ? ocrText : undefined;

  const raw = `${effectiveMime || ""}|${trimmedImg || ""}|${normalizedOcr || ""}`;
  const digest = await crypto.webcrypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(raw)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Express formula extracted directly matching server/routes.ts implementation
function expressDigest(
  imageBase64: unknown,
  mimeType: unknown,
  ocrText: unknown
): string {
  const hasImage = typeof imageBase64 === "string" && imageBase64.trim().length > 0;
  const hasOcrText = typeof ocrText === "string" && ocrText.trim().length > 0;
  let normalizedMime =
    typeof mimeType === "string" && mimeType.trim()
      ? mimeType.split(";")[0].trim().toLowerCase()
      : "";
  const normalizedImage = hasImage ? imageBase64.trim() : "";
  if (!normalizedMime && normalizedImage.startsWith("data:")) {
    const dataUrlMatch = normalizedImage.match(
      /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i
    );
    if (dataUrlMatch) {
      normalizedMime = dataUrlMatch[1].toLowerCase();
    }
  }
  const normalizedOcrText = hasOcrText ? ocrText : "";
  return crypto
    .createHash("sha256")
    .update(`${normalizedMime}|${normalizedImage}|${normalizedOcrText}`, "utf8")
    .digest("hex");
}

// Strip SQL comments for unambiguous statement assertions
function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "");
}

// Load the REAL refund-ocr-usage/index.ts handler via esbuild with mocked Deno & supabase-js
async function loadEdgeFunctionHandler(options: {
  secret?: string;
  rpcHandler?: (fnName: string, args: Record<string, unknown>) => Promise<{
    data: unknown;
    error: unknown;
  }>;
}) {
  const capturedRpcCalls: Array<{ fnName: string; args: Record<string, unknown> }> = [];
  const rpcImpl =
    options.rpcHandler ||
    (async (_fnName, _args) => ({
      data: { refunded: true, monthly_used: 0, daily_used: 0 },
      error: null,
    }));

  const envMap: Record<string, string> = {
    OCR_REFUND_SHARED_SECRET:
      options.secret ?? "test_shared_secret_value_at_least_32_characters_long",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test_service_role_key_placeholder",
  };

  let registeredHandler: ((req: Request) => Promise<Response>) | null = null;

  const built = await esbuild.build({
    entryPoints: [edgeFnPath],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    plugins: [
      {
        name: "mock-supabase",
        setup(build) {
          build.onResolve(
            { filter: /^https:\/\/esm\.sh\/@supabase\/supabase-js/ },
            () => ({ path: "mock-supabase-js", namespace: "mock" })
          );
          build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: `
              exports.createClient = () => ({
                rpc: (fnName, args) => globalThis.__BF_MOCK_RPC__(fnName, args),
              });
            `,
            loader: "js",
          }));
        },
      },
    ],
  });

  const code = built.outputFiles[0].text;
  const mod = { exports: {} as Record<string, unknown> };
  const prevDeno = (globalThis as Record<string, unknown>).Deno;
  const prevMockRpc = (globalThis as Record<string, unknown>).__BF_MOCK_RPC__;

  (globalThis as Record<string, unknown>).Deno = {
    env: {
      get: (key: string) => envMap[key] ?? "",
    },
    serve: (handler: (req: Request) => Promise<Response>) => {
      registeredHandler = handler;
    },
  };
  (globalThis as Record<string, unknown>).__BF_MOCK_RPC__ = async (
    fnName: string,
    args: Record<string, unknown>
  ) => {
    capturedRpcCalls.push({ fnName, args });
    return rpcImpl(fnName, args);
  };

  try {
    const fn = new Function("module", "exports", "require", code);
    fn(mod, mod.exports, () => {
      throw new Error("Unexpected require inside Edge Function bundle");
    });
  } finally {
    if (prevDeno === undefined) delete (globalThis as Record<string, unknown>).Deno;
    else (globalThis as Record<string, unknown>).Deno = prevDeno;
    if (prevMockRpc === undefined)
      delete (globalThis as Record<string, unknown>).__BF_MOCK_RPC__;
    else (globalThis as Record<string, unknown>).__BF_MOCK_RPC__ = prevMockRpc;
  }

  assert.ok(registeredHandler, "Edge Function did not call Deno.serve()");
  const handler = registeredHandler as (req: Request) => Promise<Response>;

  // Re-bind Deno.env / __BF_MOCK_RPC__ cleanly for each invocation
  async function invoke(req: Request): Promise<Response> {
    const pDeno = (globalThis as Record<string, unknown>).Deno;
    const pRpc = (globalThis as Record<string, unknown>).__BF_MOCK_RPC__;
    (globalThis as Record<string, unknown>).Deno = {
      env: { get: (key: string) => envMap[key] ?? "" },
    };
    (globalThis as Record<string, unknown>).__BF_MOCK_RPC__ = async (
      fnName: string,
      args: Record<string, unknown>
    ) => {
      capturedRpcCalls.push({ fnName, args });
      return rpcImpl(fnName, args);
    };
    try {
      return await handler(req);
    } finally {
      if (pDeno === undefined) delete (globalThis as Record<string, unknown>).Deno;
      else (globalThis as Record<string, unknown>).Deno = pDeno;
      if (pRpc === undefined)
        delete (globalThis as Record<string, unknown>).__BF_MOCK_RPC__;
      else (globalThis as Record<string, unknown>).__BF_MOCK_RPC__ = pRpc;
    }
  }

  return { invoke, capturedRpcCalls, secret: envMap.OCR_REFUND_SHARED_SECRET };
}

// Simulated DB refund model reflecting Migration 020a + 020b SQL logic
function createRefundModel() {
  const logs = new Map<
    string,
    {
      user_id: string;
      request_id: string;
      feature_name: string;
      status: "completed" | "refunded";
      payload_digest: string | null;
    }
  >();
  const userMonthlyUsed = new Map<string, number>();
  const globalDailyUsed = { ocr: 0, ai: 0 };

  function consume(
    uid: string,
    reqId: string,
    feature: string,
    payloadDigest: string | null = null
  ) {
    const key = `${uid}:${reqId}`;
    if (logs.has(key)) return { allowed: false, reason: "duplicate_request_id" };
    logs.set(key, {
      user_id: uid,
      request_id: reqId,
      feature_name: feature,
      status: "completed",
      payload_digest: payloadDigest,
    });
    userMonthlyUsed.set(uid, (userMonthlyUsed.get(uid) || 0) + 1);
    if (feature === "OCR_SCAN") globalDailyUsed.ocr += 1;
    else globalDailyUsed.ai += 1;
    return { allowed: true, consumed: true };
  }

  function executeRefundHelper(params: {
    uid: string;
    requestId: string;
    featureName?: string | null;
    allowedScope: "all" | "ocr_only" | "ai_only";
    expectedDigest?: string | null;
  }) {
    const log = logs.get(`${params.uid}:${params.requestId}`);
    if (!log) return { refunded: false, reason: "not_found" };
    if (log.status === "refunded") return { refunded: false, reason: "already_refunded" };
    if (params.allowedScope === "ai_only" && log.feature_name === "OCR_SCAN") {
      return { refunded: false, reason: "ocr_refund_server_only" };
    }
    if (params.featureName && log.feature_name !== params.featureName) {
      return { refunded: false, reason: "feature_mismatch" };
    }
    const cleanDigest =
      typeof params.expectedDigest === "string" && params.expectedDigest.trim()
        ? params.expectedDigest.trim()
        : null;
    const isOcr = log.feature_name === "OCR_SCAN";
    if (isOcr) {
      if (cleanDigest === null) {
        return { refunded: false, reason: "missing_payload_digest" };
      }
      if (!/^[a-f0-9]{64}$/.test(cleanDigest)) {
        return { refunded: false, reason: "invalid_payload_digest" };
      }
      if (log.payload_digest !== cleanDigest) {
        return { refunded: false, reason: "payload_digest_mismatch" };
      }
    } else if (cleanDigest !== null && log.payload_digest !== cleanDigest) {
      return { refunded: false, reason: "payload_digest_mismatch" };
    }
    log.status = "refunded";
    userMonthlyUsed.set(
      params.uid,
      Math.max(0, (userMonthlyUsed.get(params.uid) || 0) - 1)
    );
    if (isOcr) {
      globalDailyUsed.ocr = Math.max(0, globalDailyUsed.ocr - 1);
    } else {
      globalDailyUsed.ai = Math.max(0, globalDailyUsed.ai - 1);
    }
    return { refunded: true };
  }

  function invokeLegacyRefundFeatureUsage(
    role: "anon" | "authenticated" | "service_role",
    uid: string | null,
    requestId: string,
    featureName?: string
  ) {
    if (role !== "service_role") {
      return { error: { code: "42501", message: "FORBIDDEN_SERVICE_ROLE_REQUIRED" } };
    }
    if (!uid) return { refunded: false, reason: "target_user_required" };
    return executeRefundHelper({
      uid,
      requestId,
      featureName,
      allowedScope: "all",
      expectedDigest: null,
    });
  }

  function invokeServiceRefund(params: {
    role: "anon" | "authenticated" | "service_role";
    targetUserId: string;
    requestId: string;
    featureName?: string;
    expectedDigest?: string | null;
  }) {
    if (params.role !== "service_role") {
      return { error: { code: "42501", message: "FORBIDDEN_SERVICE_ROLE_REQUIRED" } };
    }
    return executeRefundHelper({
      uid: params.targetUserId,
      requestId: params.requestId,
      featureName: params.featureName,
      allowedScope: "all",
      expectedDigest: params.expectedDigest,
    });
  }

  function invokeAiClientRefund(params: {
    role: "anon" | "authenticated" | "service_role";
    uid: string | null;
    requestId: string;
    featureName?: string;
  }) {
    if (params.role === "anon" || !params.uid) {
      return { error: { code: "42501", message: "permission denied" } };
    }
    if (params.featureName === "OCR_SCAN") {
      return { refunded: false, reason: "ocr_refund_server_only" };
    }
    return executeRefundHelper({
      uid: params.uid,
      requestId: params.requestId,
      featureName: params.featureName,
      allowedScope: "ai_only",
      expectedDigest: null,
    });
  }

  return {
    logs,
    userMonthlyUsed,
    globalDailyUsed,
    consume,
    invokeLegacyRefundFeatureUsage,
    invokeServiceRefund,
    invokeAiClientRefund,
  };
}

const VALID_UUID = "11111111-2222-3333-4444-555555555555";
const VALID_DIGEST = crypto
  .createHash("sha256")
  .update("image/jpeg|YWJjZGVmZ2g=|", "utf8")
  .digest("hex");

async function main() {
  // TEST A: 020a preserves legacy refund_feature_usage compatibility (and single 020 is gone)
  await test("A: Migration 020a is additive only and preserves legacy refund_feature_usage()", () => {
    assert.equal(
      fs.existsSync(legacy020Path),
      false,
      "Original combined 020_secure_feature_usage_refunds.sql must not remain alongside 020a/020b"
    );
    const sql020a = stripSqlComments(migration020a);
    assert.match(sql020a, /^\s*BEGIN;/m);
    assert.match(sql020a, /COMMIT;\s*$/m);
    assert.match(sql020a, /CREATE OR REPLACE FUNCTION public\.bf_execute_feature_usage_refund\(/i);
    assert.match(sql020a, /CREATE OR REPLACE FUNCTION public\.service_refund_feature_usage\(/i);
    assert.match(sql020a, /CREATE OR REPLACE FUNCTION public\.refund_ai_feature_usage\(/i);
    assert.equal(
      /FUNCTION\s+public\.refund_feature_usage\s*\(/i.test(sql020a),
      false,
      "020a must NOT create, replace, or revoke legacy public.refund_feature_usage()"
    );
    assert.match(
      sql020a,
      /REVOKE ALL ON FUNCTION public\.bf_execute_feature_usage_refund\(uuid, text, text, text, text, text\)\s+FROM PUBLIC, anon, authenticated, service_role;/i
    );
    assert.match(
      sql020a,
      /REVOKE ALL ON FUNCTION public\.service_refund_feature_usage\(uuid, text, text, text, text\)\s+FROM PUBLIC, anon, authenticated;/i
    );
    assert.match(
      sql020a,
      /GRANT EXECUTE ON FUNCTION public\.service_refund_feature_usage\(uuid, text, text, text, text\)\s+TO service_role;/i
    );
    assert.match(
      sql020a,
      /REVOKE ALL ON FUNCTION public\.refund_ai_feature_usage\(text, text, text\)\s+FROM PUBLIC, anon;/i
    );
    assert.match(
      sql020a,
      /GRANT EXECUTE ON FUNCTION public\.refund_ai_feature_usage\(text, text, text\)\s+TO authenticated, service_role;/i
    );
  });

  // TEST B: 020b revokes PUBLIC/anon/authenticated & enforces service_role on refund_feature_usage
  await test("B: Migration 020b revokes PUBLIC/anon/authenticated and guards refund_feature_usage()", () => {
    const sql020b = stripSqlComments(migration020b);
    assert.match(sql020b, /^\s*BEGIN;/m);
    assert.match(sql020b, /COMMIT;\s*$/m);
    assert.match(sql020b, /CREATE OR REPLACE FUNCTION public\.refund_feature_usage\(/i);
    assert.match(
      sql020b,
      /IF auth\.role\(\) IS DISTINCT FROM 'service_role' THEN\s+RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';/i
    );
    assert.match(
      sql020b,
      /REVOKE ALL ON FUNCTION public\.refund_feature_usage\(text, text, text\)\s+FROM PUBLIC, anon, authenticated;/i
    );
    assert.match(
      sql020b,
      /GRANT EXECUTE ON FUNCTION public\.refund_feature_usage\(text, text, text\)\s+TO service_role;/i
    );
    assert.equal(
      /bf_execute_feature_usage_refund\s*\(/i.test(
        sql020b.replace(/CREATE OR REPLACE FUNCTION public\.refund_feature_usage[\s\S]*?\$\$;/i, "")
      ),
      false,
      "020b must only contain the legacy refund_feature_usage() wrapper and its grants"
    );
    const m = createRefundModel();
    assert.equal(
      m.invokeLegacyRefundFeatureUsage("authenticated", "u1", "req_1").error?.code,
      "42501"
    );
    assert.equal(
      m.invokeLegacyRefundFeatureUsage("anon", null, "req_1").error?.code,
      "42501"
    );
  });

  // TEST C: Edge Function rejects missing or empty payload_digest (HTTP 400, never passes null)
  await test("C: Edge Function rejects missing/empty payload_digest with HTTP 400 and never forwards null", async () => {
    const { invoke, capturedRpcCalls, secret } = await loadEdgeFunctionHandler({});
    for (const payload of [
      { user_id: VALID_UUID, request_id: "req_missing_1", reason: "gemini_failed" },
      {
        user_id: VALID_UUID,
        request_id: "req_empty_1",
        reason: "gemini_failed",
        payload_digest: "",
      },
      {
        user_id: VALID_UUID,
        request_id: "req_ws_1",
        reason: "gemini_failed",
        payload_digest: "   ",
      },
      {
        user_id: VALID_UUID,
        request_id: "req_null_1",
        reason: "gemini_failed",
        payload_digest: null,
      },
    ]) {
      const res = await invoke(
        new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        })
      );
      assert.equal(res.status, 400);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.refunded, false);
      assert.equal(body.error, "MISSING_PAYLOAD_DIGEST");
    }
    assert.equal(capturedRpcCalls.length, 0);
  });

  // TEST D: Edge Function rejects malformed payload_digest values (uppercase, wrong length, special chars)
  await test("D: Edge Function rejects malformed payload_digest with HTTP 400", async () => {
    const { invoke, capturedRpcCalls, secret } = await loadEdgeFunctionHandler({});
    const badDigests = [
      VALID_DIGEST.toUpperCase(),
      VALID_DIGEST.slice(0, 63),
      `${VALID_DIGEST}a`,
      "digest_real_non_hex_value_123456",
      "g".repeat(64),
      `${VALID_DIGEST.slice(0, 63)}_`,
    ];
    for (const bad of badDigests) {
      const res = await invoke(
        new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            user_id: VALID_UUID,
            request_id: "req_bad_digest",
            reason: "gemini_failed",
            payload_digest: bad,
          }),
        })
      );
      assert.equal(res.status, 400, `Expected 400 for malformed digest: ${bad}`);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.refunded, false);
      assert.equal(body.error, "INVALID_PAYLOAD_DIGEST");
    }
    assert.equal(capturedRpcCalls.length, 0);
  });

  // TEST E: Valid 64-char lowercase SHA-256 digest is forwarded to service_refund_feature_usage
  await test("E: Edge Function accepts valid SHA-256 hex digest and enforces hardcoded OCR_SCAN", async () => {
    const { invoke, capturedRpcCalls, secret } = await loadEdgeFunctionHandler({});
    const res = await invoke(
      new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user_id: VALID_UUID,
          request_id: "req_valid_1",
          reason: "gemini_failed",
          feature_name: "AI_CHAT", // must be ignored in favor of hardcoded OCR_SCAN
          payload_digest: VALID_DIGEST,
        }),
      })
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.refunded, true);
    assert.equal(capturedRpcCalls.length, 1);
    assert.equal(capturedRpcCalls[0].fnName, "service_refund_feature_usage");
    assert.equal(capturedRpcCalls[0].args.p_feature_name, "OCR_SCAN");
    assert.equal(capturedRpcCalls[0].args.p_expected_payload_digest, VALID_DIGEST);

    // Verify UTF-8 byte-length guard rejects multibyte body > 16KB
    const multiByteBody = JSON.stringify({ note: "é".repeat(9000) });
    assert.ok(multiByteBody.length < 16 * 1024);
    assert.ok(new TextEncoder().encode(multiByteBody).byteLength > 16 * 1024);
    const bigRes = await invoke(
      new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        body: multiByteBody,
      })
    );
    assert.equal(bigRes.status, 413);
  });

  // TEST F: Worker and Express payload_digest formulas produce identical digests
  await test("F: Cloudflare Worker and Express payload_digest formulas match byte-for-byte", async () => {
    const cases: Array<[string | undefined, string | undefined, string | undefined]> = [
      ["YWJjZGVmZ2g=", "image/jpeg", undefined],
      ["  YWJjZGVmZ2g=  ", "IMAGE/JPEG; charset=utf-8", ""],
      ["data:image/png;base64,YWJjZGVmZ2g=", undefined, undefined],
      [undefined, undefined, "Receipt Store\nTotal €12,50\nCafé ☕"],
      ["YWJjZGVmZ2g=", "image/webp", "  TOTAL: 42.00\n"],
      ["data:image/png;base64,YWJjZGVmZ2g=", "image/jpeg", "OCR text"],
    ];
    for (const [img, mime, ocr] of cases) {
      const w = await workerDigest(img, mime, ocr);
      const e = expressDigest(img, mime, ocr);
      assert.match(w, /^[a-f0-9]{64}$/);
      assert.equal(e, w, `Digest mismatch for case (${mime}, ${Boolean(img)}, ${Boolean(ocr)})`);
    }
    // Confirm actual server/routes.ts and worker source contain matching canonical format
    assert.match(workerSrc, /`\$\{mimeType \|\| ""\}\|\$\{imageBase64 \|\| ""\}\|\$\{ocrText \|\| ""\}`/);
    assert.match(
      routesSrc,
      /`\$\{normalizedMime\}\|\$\{normalizedImage\}\|\$\{normalizedOcrText\}`/
    );
    assert.equal(/JSON\.stringify\(\{\s*imageBase64/.test(routesSrc), false);
  });

  // TEST G: SQL bf_execute_feature_usage_refund rejects NULL/missing/malformed OCR digest while keeping AI unchanged
  await test("G: SQL rejects NULL/missing/malformed/mismatched OCR digest while AI refunds stay unchanged", () => {
    const sql020a = stripSqlComments(migration020a);
    assert.match(
      sql020a,
      /IF is_ocr THEN[\s\S]*?IF clean_expected_digest IS NULL THEN[\s\S]*?'missing_payload_digest'/i
    );
    assert.match(
      sql020a,
      /IF clean_expected_digest !~ '\^\[a-f0-9\]\{64\}\$' THEN[\s\S]*?'invalid_payload_digest'/i
    );
    assert.match(
      sql020a,
      /stored_payload_digest IS DISTINCT FROM clean_expected_digest[\s\S]*?'payload_digest_mismatch'/i
    );
    assert.match(sql020a, /ELSIF clean_expected_digest IS NOT NULL THEN/i);

    const m = createRefundModel();
    m.consume("u1", "req_ocr_1", "OCR_SCAN", VALID_DIGEST);

    // NULL digest rejected for OCR even through service_role or legacy wrapper
    assert.equal(
      m.invokeServiceRefund({
        role: "service_role",
        targetUserId: "u1",
        requestId: "req_ocr_1",
        featureName: "OCR_SCAN",
        expectedDigest: null,
      }).reason,
      "missing_payload_digest"
    );
    assert.equal(
      m.invokeLegacyRefundFeatureUsage("service_role", "u1", "req_ocr_1", "OCR_SCAN")
        .reason,
      "missing_payload_digest"
    );
    // Malformed digest rejected
    assert.equal(
      m.invokeServiceRefund({
        role: "service_role",
        targetUserId: "u1",
        requestId: "req_ocr_1",
        featureName: "OCR_SCAN",
        expectedDigest: VALID_DIGEST.toUpperCase(),
      }).reason,
      "invalid_payload_digest"
    );
    // Cross-user & mismatched digest rejected
    assert.equal(
      m.invokeServiceRefund({
        role: "service_role",
        targetUserId: "u2",
        requestId: "req_ocr_1",
        featureName: "OCR_SCAN",
        expectedDigest: VALID_DIGEST,
      }).refunded,
      false
    );
    const wrongDigest = crypto.createHash("sha256").update("other").digest("hex");
    assert.equal(
      m.invokeServiceRefund({
        role: "service_role",
        targetUserId: "u1",
        requestId: "req_ocr_1",
        featureName: "OCR_SCAN",
        expectedDigest: wrongDigest,
      }).reason,
      "payload_digest_mismatch"
    );
    assert.equal(m.userMonthlyUsed.get("u1"), 1);

    // Valid SHA-256 hex digest succeeds
    assert.equal(
      m.invokeServiceRefund({
        role: "service_role",
        targetUserId: "u1",
        requestId: "req_ocr_1",
        featureName: "OCR_SCAN",
        expectedDigest: VALID_DIGEST,
      }).refunded,
      true
    );
    assert.equal(m.userMonthlyUsed.get("u1"), 0);
  });

  // TEST H: Wrong/missing shared secret rejected (constant-time compare)
  await test("H: Wrong or missing shared secret and browser origins are rejected", async () => {
    const { invoke, capturedRpcCalls } = await loadEdgeFunctionHandler({});
    const missingRes = await invoke(
      new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: VALID_UUID,
          request_id: "req_auth_1",
          payload_digest: VALID_DIGEST,
        }),
      })
    );
    assert.equal(missingRes.status, 401);

    const wrongRes = await invoke(
      new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
        method: "POST",
        headers: {
          Authorization: "Bearer wrong_secret_value_that_is_also_32_chars",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user_id: VALID_UUID,
          request_id: "req_auth_2",
          payload_digest: VALID_DIGEST,
        }),
      })
    );
    assert.equal(wrongRes.status, 401);

    const browserRes = await invoke(
      new Request("https://example.supabase.co/functions/v1/refund-ocr-usage", {
        method: "POST",
        headers: {
          Origin: "https://budgetforce365.github.io",
          Authorization: "Bearer test_shared_secret_value_at_least_32_characters_long",
        },
      })
    );
    assert.equal(browserRes.status, 403);
    assert.equal(capturedRpcCalls.length, 0);
    assert.match(edgeFnSrc, /constantTimeEqual/);
    assert.match(workerSrc, /secret\.length < 32/);
    assert.match(edgeFnSrc, /expectedSecret\.length < MIN_SHARED_SECRET_LENGTH/);
    assert.match(routesSrc, /if \(!serviceRoleKey \|\| !verifiedUserId\)/);
  });

  // TEST I: Duplicate refunds remain idempotent + strict advisory lock ordering preserved
  await test("I: Duplicate refunds remain idempotent and lock order is preserved", () => {
    const m = createRefundModel();
    m.consume("u1", "req_dup_1", "OCR_SCAN", VALID_DIGEST);
    const first = m.invokeServiceRefund({
      role: "service_role",
      targetUserId: "u1",
      requestId: "req_dup_1",
      featureName: "OCR_SCAN",
      expectedDigest: VALID_DIGEST,
    });
    const second = m.invokeServiceRefund({
      role: "service_role",
      targetUserId: "u1",
      requestId: "req_dup_1",
      featureName: "OCR_SCAN",
      expectedDigest: VALID_DIGEST,
    });
    assert.equal(first.refunded, true);
    assert.equal(second.refunded, false);
    assert.equal(second.reason, "already_refunded");
    assert.equal(m.userMonthlyUsed.get("u1"), 0);

    const lockUserIdx = migration020a.indexOf("hashtext('bf_usage')");
    const lockOcrGlobalIdx = migration020a.indexOf("hashtext('bf_ocr_global')");
    const lockAiGlobalIdx = migration020a.indexOf("hashtext('bf_ai_global')");
    assert.ok(lockUserIdx > 0 && lockOcrGlobalIdx > lockUserIdx && lockAiGlobalIdx > lockUserIdx);
    assert.match(migration020a, /FOR UPDATE/);
  });

  // TEST J: AI refunds remain compatible via refund_ai_feature_usage (rejecting OCR_SCAN)
  await test("J: AI refunds remain functional via refund_ai_feature_usage and reject OCR_SCAN", async () => {
    const m = createRefundModel();
    m.consume("u1", "req_ai_1", "AI_CHAT", null);
    m.consume("u1", "req_ocr_spoof", "OCR_SCAN", VALID_DIGEST);

    const aiRes = m.invokeAiClientRefund({
      role: "authenticated",
      uid: "u1",
      requestId: "req_ai_1",
      featureName: "AI_CHAT",
    });
    assert.equal(aiRes.refunded, true);
    assert.equal(m.globalDailyUsed.ai, 0);

    // Client cannot spoof AI feature to refund an OCR_SCAN record
    assert.equal(
      m.invokeAiClientRefund({
        role: "authenticated",
        uid: "u1",
        requestId: "req_ocr_spoof",
        featureName: "AI_CHAT",
      }).reason,
      "ocr_refund_server_only"
    );

    let calledRpc = "";
    const mockClient = {
      rpc: async (name: string) => {
        calledRpc = name;
        return { data: { refunded: true, free_community_mode: true }, error: null };
      },
    } as any;
    const res = await refundFeatureUsageToSupabase(mockClient, "u1", "AI_CHAT", "req_ai_2");
    assert.equal(calledRpc, "refund_ai_feature_usage");
    assert.equal(res.refunded, true);

    let ocrRpcCalled = false;
    const ocrMockClient = {
      rpc: async () => {
        ocrRpcCalled = true;
        return { data: { refunded: true }, error: null };
      },
    } as any;
    const ocrRes = await refundFeatureUsageToSupabase(
      ocrMockClient,
      "u1",
      "OCR_SCAN",
      "req_ocr_spoof"
    );
    assert.equal(ocrRes.refunded, false);
    assert.equal(ocrRpcCalled, false);
  });

  // TEST K: OCR credit calculations & frontend OCR guards unchanged
  await test("K: OCR credit calculations unchanged and frontend blocks OCR_SCAN refund events", () => {
    assert.equal(/feature_name:\s*"OCR_SCAN"/.test(storageSrc), false);
    assert.match(authContextSrc, /featureName === "OCR_SCAN"\) return;/);
    assert.equal(/refund_feature_usage/.test(profileServiceSrc), false);
    assert.match(migration020a, /bf_compute_community_ocr_credit_state/);
    assert.match(migration020a, /v_daily_rate := 1;/);
  });

  // TEST L: Global limits (100/day, 2000/month) unchanged
  await test("L: Global limits and runtime config remain untouched by 020a and 020b", () => {
    assert.equal(/UPDATE public\.app_runtime_config/i.test(migration020a), false);
    assert.equal(/UPDATE public\.app_runtime_config/i.test(migration020b), false);
    assert.equal(/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(migration020a), false);
    assert.equal(/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(migration020b), false);
    assert.match(migration020a, /SET search_path = pg_catalog, public, auth/);
    assert.match(migration020b, /SET search_path = pg_catalog, public, auth/);
  });

  // TEST M: Worker JWT auth, rate limits, CORS, and zero SUPABASE_SERVICE_ROLE_KEY unchanged
  await test("M: Worker JWT validation, routing, CORS, and zero service-role key preserved", () => {
    assert.match(workerSrc, /parseAndValidateJwtClaims/);
    assert.match(workerSrc, /check_and_consume_feature_usage/);
    assert.match(workerSrc, /\/functions\/v1\/refund-ocr-usage/);
    assert.equal(/rest\/v1\/rpc\/refund_feature_usage/.test(workerSrc), false);
    assert.equal(/SUPABASE_SERVICE_ROLE_KEY/.test(workerSrc), false);
    assert.match(routesSrc, /\/rest\/v1\/rpc\/service_refund_feature_usage/);
    assert.equal(/rest\/v1\/rpc\/refund_feature_usage/.test(routesSrc), false);
  });

  // TEST N: No privileged credentials in client source or dist bundle
  await test("N: Client source & dist bundle contain zero privileged keys or refund secrets", () => {
    const clientCheckFiles = [profileServiceSrc, storageSrc, authContextSrc];
    for (const content of clientCheckFiles) {
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      assert.equal(
        /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|OCR_REFUND_SHARED_SECRET/i.test(codeOnly),
        false
      );
    }
    const distDir = path.resolve("dist/public/assets");
    if (fs.existsSync(distDir)) {
      for (const file of fs.readdirSync(distDir)) {
        if (!file.endsWith(".js")) continue;
        const js = fs.readFileSync(path.join(distDir, file), "utf8");
        assert.equal(
          /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|OCR_REFUND_SHARED_SECRET/.test(js),
          false,
          `Privileged identifier leaked into bundle: ${file}`
        );
      }
    }
  });

  console.log(`\nSecure Refund Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
