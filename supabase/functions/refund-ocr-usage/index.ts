import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID_REGEX = /^[A-Za-z0-9._:-]+$/;
const PAYLOAD_DIGEST_REGEX = /^[a-f0-9]{64}$/;
const MIN_SHARED_SECRET_LENGTH = 32;
const MAX_BODY_BYTES = 16 * 1024;

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  if (bytesA.length !== bytesB.length) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

function extractCallerSecret(req: Request): string {
  const authHeader = (req.headers.get("authorization") || "").trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(\S+)$/i);
  if (bearerMatch?.[1]) {
    return bearerMatch[1].trim();
  }
  const altHeader = (req.headers.get("x-bf-refund-secret") || "").trim();
  return altHeader;
}

Deno.serve(async (req: Request): Promise<Response> => {
  // Server-to-server endpoint only: reject browser-origin requests and preflight CORS.
  if (req.headers.get("origin")) {
    return jsonResponse(
      { refunded: false, error: "BROWSER_ORIGIN_FORBIDDEN" },
      403
    );
  }

  if (req.method !== "POST") {
    return jsonResponse(
      { refunded: false, error: "METHOD_NOT_ALLOWED" },
      405
    );
  }

  const expectedSecret = (Deno.env.get("OCR_REFUND_SHARED_SECRET") || "").trim();
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim().replace(/\/+$/, "");
  const serviceRoleKey = (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SUPABASE_SECRET_KEY") ||
    ""
  ).trim();

  if (
    expectedSecret.length < MIN_SHARED_SECRET_LENGTH ||
    !supabaseUrl ||
    !serviceRoleKey
  ) {
    return jsonResponse(
      { refunded: false, error: "REFUND_SERVICE_UNCONFIGURED" },
      503
    );
  }

  const providedSecret = extractCallerSecret(req);
  if (!providedSecret || !(await constantTimeEqual(providedSecret, expectedSecret))) {
    return jsonResponse(
      { refunded: false, error: "UNAUTHORIZED" },
      401
    );
  }

  const contentLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse(
      { refunded: false, error: "PAYLOAD_TOO_LARGE" },
      413
    );
  }

  let rawText = "";
  try {
    rawText = await req.text();
  } catch {
    return jsonResponse(
      { refunded: false, error: "INVALID_BODY" },
      400
    );
  }

  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse(
      { refunded: false, error: "PAYLOAD_TOO_LARGE" },
      413
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ refunded: false, error: "INVALID_JSON" }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ refunded: false, error: "INVALID_JSON" }, 400);
  }

  const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
  const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
  const rawReason = typeof body.reason === "string" ? body.reason.trim() : "execution_failed";
  const safeReason =
    rawReason.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 120) || "execution_failed";
  const rawDigest =
    typeof body.payload_digest === "string" ? body.payload_digest.trim() : "";

  if (!UUID_REGEX.test(userId)) {
    return jsonResponse({ refunded: false, error: "INVALID_USER_ID" }, 400);
  }

  if (
    requestId.length < 3 ||
    requestId.length > 128 ||
    !REQUEST_ID_REGEX.test(requestId)
  ) {
    return jsonResponse({ refunded: false, error: "INVALID_REQUEST_ID" }, 400);
  }

  if (!rawDigest) {
    return jsonResponse({ refunded: false, error: "MISSING_PAYLOAD_DIGEST" }, 400);
  }

  if (!PAYLOAD_DIGEST_REGEX.test(rawDigest)) {
    return jsonResponse({ refunded: false, error: "INVALID_PAYLOAD_DIGEST" }, 400);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  try {
    const { data, error } = await supabaseAdmin.rpc("service_refund_feature_usage", {
      p_target_user_id: userId,
      p_request_id: requestId,
      p_reason: safeReason,
      p_feature_name: "OCR_SCAN",
      p_expected_payload_digest: rawDigest,
    });

    if (error || !data || typeof data !== "object") {
      return jsonResponse(
        { refunded: false, error: "REFUND_RPC_FAILED" },
        502
      );
    }

    const result = data as Record<string, unknown>;
    return jsonResponse(
      {
        refunded: Boolean(result.refunded),
        ...(typeof result.reason === "string" ? { reason: result.reason } : {}),
        ...(result.usage_stats !== undefined ? { usage_stats: result.usage_stats } : {}),
        ...(result.daily_used !== undefined ? { daily_used: result.daily_used } : {}),
        ...(result.daily_limit !== undefined ? { daily_limit: result.daily_limit } : {}),
        ...(result.daily_remaining !== undefined
          ? { daily_remaining: result.daily_remaining }
          : {}),
        ...(result.monthly_used !== undefined ? { monthly_used: result.monthly_used } : {}),
        ...(result.monthly_limit !== undefined ? { monthly_limit: result.monthly_limit } : {}),
        ...(result.monthly_remaining !== undefined
          ? { monthly_remaining: result.monthly_remaining }
          : {}),
        ...(result.earned_credits !== undefined
          ? { earned_credits: result.earned_credits }
          : {}),
        ...(result.used_credits !== undefined ? { used_credits: result.used_credits } : {}),
        ...(result.available_credits !== undefined
          ? { available_credits: result.available_credits }
          : {}),
        ...(result.monthly_max_credits !== undefined
          ? { monthly_max_credits: result.monthly_max_credits }
          : {}),
        ...(result.days_in_month !== undefined ? { days_in_month: result.days_in_month } : {}),
        ...(result.next_credit_at !== undefined
          ? { next_credit_at: result.next_credit_at }
          : {}),
        ...(result.monthly_reset_at !== undefined
          ? { monthly_reset_at: result.monthly_reset_at }
          : {}),
      },
      200
    );
  } catch {
    return jsonResponse(
      { refunded: false, error: "REFUND_SERVICE_ERROR" },
      502
    );
  }
});
