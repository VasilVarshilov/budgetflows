import { analyzeReceiptWithGemini } from "../../shared/receiptOcrGemini";

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_BACKUP_MODELS?: string;
  GEMINI_RECEIPT_BACKUP_MODELS?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  ALLOWED_ORIGIN?: string;
  OCR_REFUND_SHARED_SECRET?: string;
  OCR_REFUND_ENDPOINT_URL?: string;
  OCR_IP_RATE_LIMITER?: RateLimitBinding;
  OCR_RATE_LIMITER?: RateLimitBinding;
}

const DEFAULT_ALLOWED_ORIGIN = "https://vasilvarshilov.github.io";
const ALLOWED_CORS_METHODS = "GET, POST, OPTIONS";
const ALLOWED_CORS_HEADERS = "Authorization, Content-Type, Accept";

const MAX_REQUEST_BODY_BYTES = 6 * 1024 * 1024; // 6 MiB
const MAX_IMAGE_BASE64_CHARS = 5_500_000;
const MAX_OCR_TEXT_CHARS = 100_000;
const MAX_BEARER_TOKEN_CHARS = 8192;
const SUPABASE_FETCH_TIMEOUT_MS = 10_000;

const REQUEST_ID_REGEX = /^[A-Za-z0-9._:-]+$/;
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/avif",
  "image/bmp",
]);

const IP_WINDOW_MS = 60_000;
const IP_MAX_REQUESTS_PER_WINDOW = 30;
const AUTH_FAIL_WINDOW_MS = 5 * 60_000;
const AUTH_FAIL_MAX_ATTEMPTS = 10;
const USER_WINDOW_MS = 60_000;
const USER_MAX_REQUESTS_PER_WINDOW = 20;
const USER_MAX_CONCURRENT_REQUESTS = 3;
const IDEMPOTENCY_CACHE_TTL_MS = 5 * 60_000;
const MAX_MAP_ENTRIES = 5000;

interface RateWindowEntry {
  count: number;
  resetAt: number;
}

interface CachedSuccessEntry {
  payloadDigest: string;
  status: number;
  body: Record<string, unknown>;
  expiresAt: number;
}

const ipRateWindows = new Map<string, RateWindowEntry>();
const ipAuthFailureWindows = new Map<string, RateWindowEntry>();
const userRateWindows = new Map<string, RateWindowEntry>();
const userConcurrentCounts = new Map<string, number>();
const inFlightRequestKeys = new Set<string>();
const completedResultCache = new Map<string, CachedSuccessEntry>();

export function resetWorkerSecurityStateForTests(): void {
  ipRateWindows.clear();
  ipAuthFailureWindows.clear();
  userRateWindows.clear();
  userConcurrentCounts.clear();
  inFlightRequestKeys.clear();
  completedResultCache.clear();
}

function pruneExpiredWindowMap(map: Map<string, RateWindowEntry>, nowMs: number): void {
  if (map.size < MAX_MAP_ENTRIES) return;
  for (const [k, v] of map.entries()) {
    if (nowMs >= v.resetAt) {
      map.delete(k);
    }
    if (map.size < MAX_MAP_ENTRIES) break;
  }
  while (map.size >= MAX_MAP_ENTRIES) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

function consumeFixedWindow(
  map: Map<string, RateWindowEntry>,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number
): { allowed: boolean; retryAfterSec: number } {
  pruneExpiredWindowMap(map, nowMs);
  const existing = map.get(key);
  if (!existing || nowMs >= existing.resetAt) {
    map.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000));
    return { allowed: false, retryAfterSec };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function isFixedWindowBlocked(
  map: Map<string, RateWindowEntry>,
  key: string,
  limit: number,
  nowMs: number
): { blocked: boolean; retryAfterSec: number } {
  const existing = map.get(key);
  if (!existing) return { blocked: false, retryAfterSec: 0 };
  if (nowMs >= existing.resetAt) {
    map.delete(key);
    return { blocked: false, retryAfterSec: 0 };
  }
  if (existing.count >= limit) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
  return { blocked: false, retryAfterSec: 0 };
}

function recordAuthFailure(ip: string, nowMs: number): void {
  consumeFixedWindow(
    ipAuthFailureWindows,
    ip,
    AUTH_FAIL_MAX_ATTEMPTS,
    AUTH_FAIL_WINDOW_MS,
    nowMs
  );
}

function clearAuthFailures(ip: string): void {
  ipAuthFailureWindows.delete(ip);
}

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "*" || trimmed.toLowerCase() === "null") {
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

interface ResolvedCors {
  headers: Record<string, string>;
  hasOriginHeader: boolean;
  requestOrigin: string;
  isOriginAllowed: boolean;
}

function resolveCorsHeaders(request: Request, env: Env): ResolvedCors {
  const configuredRaw = String(env.ALLOWED_ORIGIN || DEFAULT_ALLOWED_ORIGIN);
  const allowedOrigins = configuredRaw
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);

  if (allowedOrigins.length === 0) {
    allowedOrigins.push(DEFAULT_ALLOWED_ORIGIN);
  }

  const rawOriginHeader = request.headers.get("Origin");
  const hasOriginHeader = rawOriginHeader !== null && rawOriginHeader.trim() !== "";
  const requestOrigin = hasOriginHeader ? normalizeOrigin(rawOriginHeader!) : "";
  const isOriginAllowed = Boolean(requestOrigin) && allowedOrigins.includes(requestOrigin);

  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin",
  };

  if (isOriginAllowed) {
    headers["Access-Control-Allow-Origin"] = requestOrigin;
    headers["Access-Control-Allow-Methods"] = ALLOWED_CORS_METHODS;
    headers["Access-Control-Allow-Headers"] = ALLOWED_CORS_HEADERS;
    headers["Access-Control-Max-Age"] = "86400";
  }

  return {
    headers,
    hasOriginHeader,
    requestOrigin,
    isOriginAllowed,
  };
}

function jsonResponse(
  payload: unknown,
  status: number,
  cors: ResolvedCors,
  extraHeaders?: Record<string, string>
): Response {
  const responseHeaders: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ...cors.headers,
    ...(extraHeaders || {}),
  };

  return new Response(JSON.stringify(payload), {
    status,
    headers: responseHeaders,
  });
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  const forwarded = request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return "unknown";
}

function normalizeSupabaseUrl(raw?: string): string {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function resolveSupabaseConfig(env: Env): {
  supabaseUrl: string;
  publishableKey: string;
} | null {
  const supabaseUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  const publishableKey = String(
    env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || ""
  ).trim();
  if (!supabaseUrl || !publishableKey) {
    return null;
  }
  return { supabaseUrl, publishableKey };
}

function decodeBase64UrlToString(segment: string): string | null {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) {
    return null;
  }
  try {
    const padded =
      segment.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (segment.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

interface ParsedJwtClaims {
  sub: string;
  exp: number;
  nbf?: number;
  iss?: string;
}

function parseAndValidateJwtClaims(
  token: string,
  expectedSupabaseUrl: string | null,
  nowSec: number
): ParsedJwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg || !/^[A-Za-z0-9_-]+$/.test(sigSeg)) {
    return null;
  }

  const headerStr = decodeBase64UrlToString(headerSeg);
  const payloadStr = decodeBase64UrlToString(payloadSeg);
  if (!headerStr || !payloadStr) return null;

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(headerStr);
    payload = JSON.parse(payloadStr);
  } catch {
    return null;
  }

  if (
    !header ||
    typeof header !== "object" ||
    Array.isArray(header) ||
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return null;
  }

  const alg = typeof header.alg === "string" ? header.alg.trim() : "";
  if (!alg || alg.toLowerCase() === "none") {
    return null;
  }

  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  if (!sub || sub.length > 128) {
    return null;
  }

  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return null;
  }
  if (payload.exp <= nowSec) {
    return null;
  }

  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== "number" ||
      !Number.isFinite(payload.nbf) ||
      payload.nbf > nowSec + 30)
  ) {
    return null;
  }

  if (expectedSupabaseUrl && typeof payload.iss === "string" && payload.iss.trim()) {
    const cleanIss = payload.iss.trim().replace(/\/+$/, "");
    const expectedIss = `${expectedSupabaseUrl}/auth/v1`;
    if (cleanIss !== expectedIss) {
      return null;
    }
  }

  return {
    sub,
    exp: payload.exp,
    nbf: typeof payload.nbf === "number" ? payload.nbf : undefined,
    iss: typeof payload.iss === "string" ? payload.iss : undefined,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

interface VerifiedSupabaseUser {
  id: string;
  token: string;
}

async function verifySupabaseJwt(
  token: string,
  claims: ParsedJwtClaims,
  config: { supabaseUrl: string; publishableKey: string }
): Promise<
  | { ok: true; user: VerifiedSupabaseUser }
  | { ok: false; status: 401 | 503; errorCode: string; message: string }
> {
  try {
    const res = await fetchWithTimeout(
      `${config.supabaseUrl}/auth/v1/user`,
      {
        method: "GET",
        headers: {
          apikey: config.publishableKey,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      },
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 401,
        errorCode: "INVALID_TOKEN",
        message: "Authentication failed.",
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: 503,
        errorCode: "AUTH_SERVICE_UNAVAILABLE",
        message: "Authentication verification service is temporarily unavailable.",
      };
    }

    let userJson: any = null;
    try {
      userJson = await res.json();
    } catch {
      return {
        ok: false,
        status: 503,
        errorCode: "AUTH_SERVICE_UNAVAILABLE",
        message: "Authentication verification service is temporarily unavailable.",
      };
    }

    const verifiedId =
      typeof userJson?.id === "string" ? userJson.id.trim() : "";
    if (!verifiedId || verifiedId !== claims.sub) {
      return {
        ok: false,
        status: 401,
        errorCode: "INVALID_TOKEN",
        message: "Authentication failed.",
      };
    }

    return {
      ok: true,
      user: {
        id: verifiedId,
        token,
      },
    };
  } catch {
    return {
      ok: false,
      status: 503,
      errorCode: "AUTH_SERVICE_UNAVAILABLE",
      message: "Authentication verification service is temporarily unavailable.",
    };
  }
}

async function readBoundedBodyText(
  request: Request,
  maxBytes: number
): Promise<
  | { ok: true; text: string; byteLength: number }
  | { ok: false; status: 413 | 400; errorCode: string; message: string }
> {
  if (!request.body) {
    const text = await request.text();
    const byteLength = new TextEncoder().encode(text).byteLength;
    if (byteLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        errorCode: "PAYLOAD_TOO_LARGE",
        message: "Request payload exceeds maximum allowed size.",
      };
    }
    return { ok: true, text, byteLength };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        return {
          ok: false,
          status: 413,
          errorCode: "PAYLOAD_TOO_LARGE",
          message: "Request payload exceeds maximum allowed size.",
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_BODY",
      message: "Unable to read request body.",
    };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    ok: true,
    text: new TextDecoder().decode(combined),
    byteLength: totalBytes,
  };
}

interface ValidatedOcrPayload {
  requestId: string;
  imageBase64?: string;
  mimeType?: string;
  ocrText?: string;
  stream: boolean;
  payloadDigest: string;
}

async function computePayloadDigest(
  imageBase64: string | undefined,
  mimeType: string | undefined,
  ocrText: string | undefined
): Promise<string> {
  const raw = `${mimeType || ""}|${imageBase64 || ""}|${ocrText || ""}`;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(raw)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function parseAndValidateOcrPayload(
  rawText: string
): Promise<
  | { ok: true; payload: ValidatedOcrPayload }
  | { ok: false; status: 400 | 413; errorCode: string; message: string }
> {
  if (!rawText || !rawText.trim()) {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_JSON",
      message: "Request body cannot be empty.",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_JSON",
      message: "Request body must be valid JSON.",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_JSON",
      message: "Request body must be a JSON object.",
    };
  }

  const obj = parsed as Record<string, unknown>;

  // Validate or generate request_id
  let requestId = "";
  const rawReqId =
    obj.request_id !== undefined ? obj.request_id : obj.requestId;
  if (rawReqId !== undefined) {
    if (typeof rawReqId !== "string") {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_REQUEST_ID",
        message: "request_id must be a valid identifier string.",
      };
    }
    const cleanId = rawReqId.trim();
    if (
      cleanId.length < 3 ||
      cleanId.length > 128 ||
      !REQUEST_ID_REGEX.test(cleanId)
    ) {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_REQUEST_ID",
        message: "request_id must be 3-128 characters matching [A-Za-z0-9._:-].",
      };
    }
    requestId = cleanId;
  } else {
    requestId = `ocr_w_${crypto.randomUUID()}`;
  }

  if (obj.stream !== undefined && typeof obj.stream !== "boolean") {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_PAYLOAD",
      message: "stream must be a boolean.",
    };
  }

  let mimeType: string | undefined;
  if (obj.mimeType !== undefined && obj.mimeType !== null && obj.mimeType !== "") {
    if (typeof obj.mimeType !== "string") {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_MIME_TYPE",
        message: "mimeType must be a string.",
      };
    }
    const normalizedMime = obj.mimeType.split(";")[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_MIME_TYPE",
        message: "Unsupported image mimeType.",
      };
    }
    mimeType = normalizedMime;
  }

  let imageBase64: string | undefined;
  if (
    obj.imageBase64 !== undefined &&
    obj.imageBase64 !== null &&
    obj.imageBase64 !== ""
  ) {
    if (typeof obj.imageBase64 !== "string") {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_IMAGE_PAYLOAD",
        message: "imageBase64 must be a string.",
      };
    }
    const trimmedImg = obj.imageBase64.trim();
    if (trimmedImg.length > MAX_IMAGE_BASE64_CHARS) {
      return {
        ok: false,
        status: 413,
        errorCode: "PAYLOAD_TOO_LARGE",
        message: "Receipt image exceeds maximum allowed size.",
      };
    }

    if (trimmedImg.startsWith("data:")) {
      const dataUrlMatch = trimmedImg.match(
        /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i
      );
      if (!dataUrlMatch) {
        return {
          ok: false,
          status: 400,
          errorCode: "INVALID_IMAGE_PAYLOAD",
          message: "Invalid image data URL format.",
        };
      }
      const embeddedMime = dataUrlMatch[1].toLowerCase();
      if (!ALLOWED_IMAGE_MIMES.has(embeddedMime)) {
        return {
          ok: false,
          status: 400,
          errorCode: "INVALID_MIME_TYPE",
          message: "Unsupported image mimeType.",
        };
      }
      if (!mimeType) mimeType = embeddedMime;
      if (dataUrlMatch[2].replace(/\s+/g, "").length < 8) {
        return {
          ok: false,
          status: 400,
          errorCode: "INVALID_IMAGE_PAYLOAD",
          message: "Receipt image payload is empty or invalid.",
        };
      }
    } else {
      const compactB64 = trimmedImg.replace(/\s+/g, "");
      if (compactB64.length < 8 || !/^[A-Za-z0-9+/=]+$/.test(compactB64)) {
        return {
          ok: false,
          status: 400,
          errorCode: "INVALID_IMAGE_PAYLOAD",
          message: "Invalid base64 image payload.",
        };
      }
    }
    imageBase64 = trimmedImg;
  }

  let ocrText: string | undefined;
  if (obj.ocrText !== undefined && obj.ocrText !== null) {
    if (typeof obj.ocrText !== "string") {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_PAYLOAD",
        message: "ocrText must be a string.",
      };
    }
    if (obj.ocrText.length > MAX_OCR_TEXT_CHARS) {
      return {
        ok: false,
        status: 413,
        errorCode: "PAYLOAD_TOO_LARGE",
        message: "OCR text exceeds maximum allowed length.",
      };
    }
    if (obj.ocrText.trim()) {
      ocrText = obj.ocrText;
    }
  }

  if (!imageBase64 && !ocrText) {
    return {
      ok: false,
      status: 400,
      errorCode: "MISSING_DATA",
      message: "Missing receipt image or OCR text.",
    };
  }

  const payloadDigest = await computePayloadDigest(imageBase64, mimeType, ocrText);

  return {
    ok: true,
    payload: {
      requestId,
      imageBase64,
      mimeType,
      ocrText,
      stream: Boolean(obj.stream),
      payloadDigest,
    },
  };
}

interface SanitizedUsageStats {
  ocr_used: number;
  ai_requests_used: number;
  usage_reset_date: string | null;
}

function sanitizeUsageStats(raw: unknown): SanitizedUsageStats | null {
  if (!raw || typeof raw !== "object") return null;
  const stats = raw as Record<string, unknown>;
  const ocrUsed = Number(stats.ocr_used);
  const aiUsed = Number(stats.ai_requests_used);
  return {
    ocr_used: Number.isFinite(ocrUsed) && ocrUsed >= 0 ? Math.floor(ocrUsed) : 0,
    ai_requests_used: Number.isFinite(aiUsed) && aiUsed >= 0 ? Math.floor(aiUsed) : 0,
    usage_reset_date:
      typeof stats.usage_reset_date === "string" && stats.usage_reset_date.trim()
        ? stats.usage_reset_date.trim()
        : null,
  };
}

interface UsageRpcResult {
  allowed: boolean;
  consumed: boolean;
  idempotent_replay?: boolean;
  reason?: string | null;
  free_community_mode?: boolean;
  credit_model?: string | null;
  ocr_emergency_stop?: boolean;
  request_id?: string | null;
  effective_entitlement?: string;
  is_admin_unrestricted?: boolean;
  used?: number;
  limit?: number | null;
  remaining?: number | null;
  daily_used?: number;
  daily_limit?: number | null;
  daily_remaining?: number | null;
  monthly_used?: number;
  monthly_limit?: number | null;
  monthly_remaining?: number | null;
  earned_credits?: number | null;
  used_credits?: number | null;
  available_credits?: number | null;
  monthly_max_credits?: number | null;
  days_in_month?: number | null;
  registration_utc_date?: string | null;
  next_credit_at?: string | null;
  monthly_reset_at?: string | null;
  usage_stats?: Record<string, unknown> | null;
}

interface SafeUsageMetadata {
  request_id: string;
  effective_entitlement: string;
  is_admin_unrestricted: boolean;
  free_community_mode?: boolean;
  credit_model?: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  daily_used?: number;
  daily_limit?: number | null;
  daily_remaining?: number | null;
  monthly_used?: number;
  monthly_limit?: number | null;
  monthly_remaining?: number | null;
  earned_credits?: number | null;
  used_credits?: number | null;
  available_credits?: number | null;
  monthly_max_credits?: number | null;
  days_in_month?: number | null;
  registration_utc_date?: string | null;
  next_credit_at?: string | null;
  monthly_reset_at?: string | null;
  consumed: boolean;
  refunded: boolean;
  usage_stats: SanitizedUsageStats | null;
}

function toOptionalCount(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.floor(num));
}

function toOptionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string" && value.trim()) {
    return value.trim();
  }
  return undefined;
}

function buildSafeUsageMetadata(
  rpc: UsageRpcResult,
  requestId: string,
  overrides?: Partial<SafeUsageMetadata>
): SafeUsageMetadata {
  const cleanStats = sanitizeUsageStats(rpc.usage_stats);
  const usedNum = Number.isFinite(Number(rpc.used))
    ? Math.max(0, Math.floor(Number(rpc.used)))
    : cleanStats?.ocr_used ?? 0;
  const isAdmin = Boolean(rpc.is_admin_unrestricted);
  const limitNum = isAdmin
    ? null
    : rpc.limit === null || rpc.limit === undefined
    ? null
    : Math.max(0, Math.floor(Number(rpc.limit)));
  const remainingNum = isAdmin
    ? null
    : rpc.remaining === null || rpc.remaining === undefined
    ? limitNum !== null
      ? Math.max(0, limitNum - usedNum)
      : null
    : Math.max(0, Math.floor(Number(rpc.remaining)));

  const dailyUsed = toOptionalCount(rpc.daily_used);
  const dailyLimit = isAdmin ? null : toOptionalCount(rpc.daily_limit);
  const dailyRemaining = isAdmin
    ? null
    : toOptionalCount(rpc.daily_remaining) ??
      (dailyLimit !== null && dailyLimit !== undefined && dailyUsed !== null && dailyUsed !== undefined
        ? Math.max(0, dailyLimit - dailyUsed)
        : undefined);
  const monthlyUsed = toOptionalCount(rpc.monthly_used);
  const monthlyLimit = isAdmin ? null : toOptionalCount(rpc.monthly_limit);
  const monthlyRemaining = isAdmin
    ? null
    : toOptionalCount(rpc.monthly_remaining) ??
      (monthlyLimit !== null &&
      monthlyLimit !== undefined &&
      monthlyUsed !== null &&
      monthlyUsed !== undefined
        ? Math.max(0, monthlyLimit - monthlyUsed)
        : undefined);
  const earnedCredits = isAdmin ? null : toOptionalCount(rpc.earned_credits);
  const usedCredits = toOptionalCount(rpc.used_credits);
  const availableCredits = isAdmin ? null : toOptionalCount(rpc.available_credits);
  const monthlyMaxCredits = toOptionalCount(rpc.monthly_max_credits);
  const daysInMonth = toOptionalCount(rpc.days_in_month);
  const registrationUtcDate = toOptionalString(rpc.registration_utc_date);
  const nextCreditAt = toOptionalString(rpc.next_credit_at);
  const monthlyResetAt = toOptionalString(rpc.monthly_reset_at);

  return {
    request_id: requestId,
    effective_entitlement: String(rpc.effective_entitlement || "BASIC"),
    is_admin_unrestricted: isAdmin,
    ...(typeof rpc.free_community_mode === "boolean"
      ? { free_community_mode: rpc.free_community_mode }
      : {}),
    ...(typeof rpc.credit_model === "string" && rpc.credit_model.trim()
      ? { credit_model: rpc.credit_model.trim() }
      : {}),
    used: usedNum,
    limit: limitNum,
    remaining: remainingNum,
    ...(typeof dailyUsed === "number" ? { daily_used: dailyUsed } : {}),
    ...(dailyLimit !== undefined ? { daily_limit: dailyLimit } : {}),
    ...(dailyRemaining !== undefined ? { daily_remaining: dailyRemaining } : {}),
    ...(typeof monthlyUsed === "number" ? { monthly_used: monthlyUsed } : {}),
    ...(monthlyLimit !== undefined ? { monthly_limit: monthlyLimit } : {}),
    ...(monthlyRemaining !== undefined ? { monthly_remaining: monthlyRemaining } : {}),
    ...(earnedCredits !== undefined ? { earned_credits: earnedCredits } : {}),
    ...(usedCredits !== undefined ? { used_credits: usedCredits } : {}),
    ...(availableCredits !== undefined ? { available_credits: availableCredits } : {}),
    ...(monthlyMaxCredits !== undefined ? { monthly_max_credits: monthlyMaxCredits } : {}),
    ...(daysInMonth !== undefined ? { days_in_month: daysInMonth } : {}),
    ...(registrationUtcDate !== undefined ? { registration_utc_date: registrationUtcDate } : {}),
    ...(nextCreditAt !== undefined ? { next_credit_at: nextCreditAt } : {}),
    ...(monthlyResetAt !== undefined ? { monthly_reset_at: monthlyResetAt } : {}),
    consumed: Boolean(rpc.consumed),
    refunded: false,
    usage_stats: cleanStats,
    ...(overrides || {}),
  };
}

async function callCheckAndConsumeOcrQuota(params: {
  config: { supabaseUrl: string; publishableKey: string };
  token: string;
  requestId: string;
  payloadDigest: string;
  hasImage: boolean;
  hasOcrText: boolean;
}): Promise<
  | { ok: true; data: UsageRpcResult }
  | { ok: false; status: 401 | 503; errorCode: string; message: string }
> {
  try {
    const res = await fetchWithTimeout(
      `${params.config.supabaseUrl}/rest/v1/rpc/check_and_consume_feature_usage`,
      {
        method: "POST",
        headers: {
          apikey: params.config.publishableKey,
          Authorization: `Bearer ${params.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          p_feature_name: "OCR_SCAN",
          p_consume: true,
          p_request_id: params.requestId,
          p_metadata: {
            request_id: params.requestId,
            source: "cloudflare_worker",
            payload_digest: params.payloadDigest,
            has_image: params.hasImage,
            has_ocr_text: params.hasOcrText,
          },
        }),
      },
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        errorCode: "INVALID_TOKEN",
        message: "Authentication failed.",
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: 503,
        errorCode: "QUOTA_SERVICE_UNAVAILABLE",
        message: "Receipt scanning quota service is temporarily unavailable.",
      };
    }

    const data = (await res.json()) as UsageRpcResult;
    if (!data || typeof data !== "object") {
      return {
        ok: false,
        status: 503,
        errorCode: "QUOTA_SERVICE_UNAVAILABLE",
        message: "Receipt scanning quota service is temporarily unavailable.",
      };
    }

    return { ok: true, data };
  } catch {
    return {
      ok: false,
      status: 503,
      errorCode: "QUOTA_SERVICE_UNAVAILABLE",
      message: "Receipt scanning quota service is temporarily unavailable.",
    };
  }
}

async function fetchExistingOcrUsageLog(params: {
  config: { supabaseUrl: string; publishableKey: string };
  token: string;
  requestId: string;
}): Promise<{ status?: string; payloadDigest?: string } | null> {
  try {
    const res = await fetchWithTimeout(
      `${params.config.supabaseUrl}/rest/v1/feature_usage_logs?select=request_id,status,metadata&request_id=eq.${encodeURIComponent(
        params.requestId
      )}&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: params.config.publishableKey,
          Authorization: `Bearer ${params.token}`,
          Accept: "application/json",
        },
      },
      SUPABASE_FETCH_TIMEOUT_MS
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      status?: unknown;
      metadata?: Record<string, unknown> | null;
    }>;
    if (!Array.isArray(rows) || rows.length === 0 || !rows[0]) return null;
    const row = rows[0];
    const digest =
      typeof row.metadata?.payload_digest === "string"
        ? row.metadata.payload_digest.trim()
        : undefined;
    const status =
      typeof row.status === "string" ? row.status.trim().toLowerCase() : undefined;
    return { status, payloadDigest: digest };
  } catch {
    return null;
  }
}

interface RefundRpcOutcome {
  refunded: boolean;
  usage_stats?: SanitizedUsageStats | null;
  daily_used?: number;
  daily_limit?: number | null;
  daily_remaining?: number | null;
  monthly_used?: number;
  monthly_limit?: number | null;
  monthly_remaining?: number | null;
  earned_credits?: number | null;
  used_credits?: number | null;
  available_credits?: number | null;
  monthly_max_credits?: number | null;
  days_in_month?: number | null;
  next_credit_at?: string | null;
  monthly_reset_at?: string | null;
}

async function callRefundOcrQuota(params: {
  config: { supabaseUrl: string; publishableKey: string };
  userId: string;
  requestId: string;
  payloadDigest: string;
  reason: string;
  refundSecret?: string;
  refundEndpointUrl?: string;
}): Promise<RefundRpcOutcome> {
  const secret = (params.refundSecret || "").trim();
  if (secret.length < 32) {
    return { refunded: false };
  }

  const endpointUrl =
    (params.refundEndpointUrl || "").trim() ||
    `${params.config.supabaseUrl}/functions/v1/refund-ocr-usage`;

  const safeReason =
    params.reason
      .replace(/[^A-Za-z0-9_.:-]/g, "_")
      .slice(0, 120) || "execution_failed";

  try {
    const res = await fetchWithTimeout(
      endpointUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          user_id: params.userId,
          request_id: params.requestId,
          reason: safeReason,
          payload_digest: params.payloadDigest,
        }),
      },
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (!res.ok) {
      return { refunded: false };
    }

    const data = (await res.json()) as {
      refunded?: boolean;
      usage_stats?: Record<string, unknown> | null;
      daily_used?: unknown;
      daily_limit?: unknown;
      daily_remaining?: unknown;
      monthly_used?: unknown;
      monthly_limit?: unknown;
      monthly_remaining?: unknown;
      earned_credits?: unknown;
      used_credits?: unknown;
      available_credits?: unknown;
      monthly_max_credits?: unknown;
      days_in_month?: unknown;
      next_credit_at?: unknown;
      monthly_reset_at?: unknown;
    };
    const dailyUsed = toOptionalCount(data?.daily_used);
    const dailyLimit = toOptionalCount(data?.daily_limit);
    const dailyRemaining = toOptionalCount(data?.daily_remaining);
    const monthlyUsed = toOptionalCount(data?.monthly_used);
    const monthlyLimit = toOptionalCount(data?.monthly_limit);
    const monthlyRemaining = toOptionalCount(data?.monthly_remaining);
    const earnedCredits = toOptionalCount(data?.earned_credits);
    const usedCredits = toOptionalCount(data?.used_credits);
    const availableCredits = toOptionalCount(data?.available_credits);
    const monthlyMaxCredits = toOptionalCount(data?.monthly_max_credits);
    const daysInMonth = toOptionalCount(data?.days_in_month);
    const nextCreditAt = toOptionalString(data?.next_credit_at);
    const monthlyResetAt = toOptionalString(data?.monthly_reset_at);
    return {
      refunded: Boolean(data?.refunded),
      usage_stats: sanitizeUsageStats(data?.usage_stats),
      ...(typeof dailyUsed === "number" ? { daily_used: dailyUsed } : {}),
      ...(dailyLimit !== undefined ? { daily_limit: dailyLimit } : {}),
      ...(dailyRemaining !== undefined ? { daily_remaining: dailyRemaining } : {}),
      ...(typeof monthlyUsed === "number" ? { monthly_used: monthlyUsed } : {}),
      ...(monthlyLimit !== undefined ? { monthly_limit: monthlyLimit } : {}),
      ...(monthlyRemaining !== undefined ? { monthly_remaining: monthlyRemaining } : {}),
      ...(earnedCredits !== undefined ? { earned_credits: earnedCredits } : {}),
      ...(usedCredits !== undefined ? { used_credits: usedCredits } : {}),
      ...(availableCredits !== undefined ? { available_credits: availableCredits } : {}),
      ...(monthlyMaxCredits !== undefined ? { monthly_max_credits: monthlyMaxCredits } : {}),
      ...(daysInMonth !== undefined ? { days_in_month: daysInMonth } : {}),
      ...(nextCreditAt !== undefined ? { next_credit_at: nextCreditAt } : {}),
      ...(monthlyResetAt !== undefined ? { monthly_reset_at: monthlyResetAt } : {}),
    };
  } catch {
    return { refunded: false };
  }
}

function getDefaultEdgeCache(): Cache | null {
  try {
    if (typeof caches !== "undefined" && caches && "default" in caches) {
      return (caches as unknown as { default: Cache }).default;
    }
  } catch {
    // Node/test environments without CacheStorage
  }
  return null;
}

function buildEdgeCacheRequest(userId: string, requestId: string): Request {
  const encodedUser = encodeURIComponent(userId);
  const encodedReq = encodeURIComponent(requestId);
  return new Request(
    `https://ocr-idempotency.internal/v1/${encodedUser}/${encodedReq}`,
    { method: "GET" }
  );
}

async function readCachedSuccessResult(
  cacheKey: string,
  userId: string,
  requestId: string,
  nowMs: number
): Promise<CachedSuccessEntry | null> {
  const mem = completedResultCache.get(cacheKey);
  if (mem) {
    if (nowMs < mem.expiresAt) {
      return mem;
    }
    completedResultCache.delete(cacheKey);
  }

  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return null;

  try {
    const cachedRes = await edgeCache.match(buildEdgeCacheRequest(userId, requestId));
    if (!cachedRes) return null;
    const parsed = (await cachedRes.json()) as CachedSuccessEntry;
    if (!parsed || typeof parsed !== "object" || nowMs >= Number(parsed.expiresAt || 0)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function storeCachedSuccessResult(
  cacheKey: string,
  userId: string,
  requestId: string,
  entry: CachedSuccessEntry
): Promise<void> {
  if (completedResultCache.size >= MAX_MAP_ENTRIES) {
    const oldest = completedResultCache.keys().next().value;
    if (oldest !== undefined) completedResultCache.delete(oldest);
  }
  completedResultCache.set(cacheKey, entry);

  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;

  try {
    const ttlSeconds = Math.max(
      1,
      Math.floor((entry.expiresAt - Date.now()) / 1000)
    );
    await edgeCache.put(
      buildEdgeCacheRequest(userId, requestId),
      new Response(JSON.stringify(entry), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `private, max-age=${ttlSeconds}`,
        },
      })
    );
  } catch {
    // Isolate memory cache remains populated
  }
}

function buildRefundedUsageOverrides(
  initialRpc: UsageRpcResult,
  refundResult: RefundRpcOutcome
): Partial<SafeUsageMetadata> {
  const updatedStats = refundResult.refunded
    ? refundResult.usage_stats ?? sanitizeUsageStats(initialRpc.usage_stats)
    : sanitizeUsageStats(initialRpc.usage_stats);

  const isFree = initialRpc.free_community_mode === true;
  const restoredMonthlyUsed =
    refundResult.monthly_used !== undefined
      ? refundResult.monthly_used
      : isFree
      ? refundResult.refunded
        ? Math.max(0, Number(initialRpc.monthly_used ?? initialRpc.used ?? 1) - 1)
        : Number(initialRpc.monthly_used ?? initialRpc.used ?? 0)
      : undefined;

  const restoredDailyUsed =
    refundResult.daily_used !== undefined
      ? refundResult.daily_used
      : isFree
      ? refundResult.refunded
        ? Math.max(0, Number(initialRpc.daily_used ?? 1) - 1)
        : Number(initialRpc.daily_used ?? 0)
      : undefined;

  const restoredUsed = refundResult.refunded
    ? isFree
      ? restoredMonthlyUsed ?? Math.max(0, Number(initialRpc.used || 1) - 1)
      : updatedStats?.ocr_used ?? Math.max(0, Number(initialRpc.used || 1) - 1)
    : Number(initialRpc.used || 0);

  const fallbackAvailableCredits =
    !initialRpc.is_admin_unrestricted &&
    isFree &&
    initialRpc.earned_credits !== null &&
    initialRpc.earned_credits !== undefined &&
    typeof restoredMonthlyUsed === "number"
      ? Math.max(0, Number(initialRpc.earned_credits) - restoredMonthlyUsed)
      : undefined;

  const restoredAvailableCredits = initialRpc.is_admin_unrestricted
    ? null
    : refundResult.available_credits !== undefined
    ? refundResult.available_credits
    : fallbackAvailableCredits;

  const restoredRemaining = initialRpc.is_admin_unrestricted
    ? null
    : typeof restoredAvailableCredits === "number"
    ? restoredAvailableCredits
    : initialRpc.limit !== null && initialRpc.limit !== undefined
    ? Math.max(0, Number(initialRpc.limit) - restoredUsed)
    : null;

  return {
    consumed: !refundResult.refunded,
    refunded: refundResult.refunded,
    used: restoredUsed,
    remaining: restoredRemaining,
    ...(typeof restoredDailyUsed === "number" ? { daily_used: restoredDailyUsed } : {}),
    ...(refundResult.daily_limit !== undefined ? { daily_limit: refundResult.daily_limit } : {}),
    ...(refundResult.daily_remaining !== undefined
      ? { daily_remaining: refundResult.daily_remaining }
      : typeof restoredAvailableCredits === "number"
      ? { daily_remaining: restoredAvailableCredits }
      : typeof restoredDailyUsed === "number" &&
        !initialRpc.is_admin_unrestricted &&
        initialRpc.daily_limit !== null &&
        initialRpc.daily_limit !== undefined
      ? { daily_remaining: Math.max(0, Number(initialRpc.daily_limit) - restoredDailyUsed) }
      : {}),
    ...(typeof restoredMonthlyUsed === "number" ? { monthly_used: restoredMonthlyUsed } : {}),
    ...(refundResult.monthly_limit !== undefined ? { monthly_limit: refundResult.monthly_limit } : {}),
    ...(refundResult.monthly_remaining !== undefined
      ? { monthly_remaining: refundResult.monthly_remaining }
      : typeof restoredAvailableCredits === "number"
      ? { monthly_remaining: restoredAvailableCredits }
      : typeof restoredMonthlyUsed === "number" &&
        !initialRpc.is_admin_unrestricted &&
        initialRpc.monthly_limit !== null &&
        initialRpc.monthly_limit !== undefined
      ? { monthly_remaining: Math.max(0, Number(initialRpc.monthly_limit) - restoredMonthlyUsed) }
      : {}),
    ...(refundResult.earned_credits !== undefined
      ? { earned_credits: initialRpc.is_admin_unrestricted ? null : refundResult.earned_credits }
      : {}),
    ...(typeof restoredMonthlyUsed === "number" && isFree
      ? { used_credits: refundResult.used_credits ?? restoredMonthlyUsed }
      : {}),
    ...(restoredAvailableCredits !== undefined ? { available_credits: restoredAvailableCredits } : {}),
    ...(refundResult.monthly_max_credits !== undefined ? { monthly_max_credits: refundResult.monthly_max_credits } : {}),
    ...(refundResult.days_in_month !== undefined ? { days_in_month: refundResult.days_in_month } : {}),
    ...(refundResult.next_credit_at !== undefined ? { next_credit_at: refundResult.next_credit_at } : {}),
    ...(refundResult.monthly_reset_at !== undefined ? { monthly_reset_at: refundResult.monthly_reset_at } : {}),
    usage_stats: updatedStats,
  };
}

function buildSanitizedGeminiFailurePayload(params: {
  geminiBody: Record<string, unknown>;
  refundResult: RefundRpcOutcome;
  initialRpc: UsageRpcResult;
  requestId: string;
}): { status: number; body: Record<string, unknown> } {
  const rawErrorCode = String(
    params.geminiBody.errorCode || params.geminiBody.error || "GEMINI_UNAVAILABLE"
  );
  const rawCategory = String(
    params.geminiBody.errorCategory || "gemini_response_error"
  );
  const isTimeout = rawCategory === "timeout" || rawErrorCode === "GEMINI_TIMEOUT";
  const httpStatus = isTimeout ? 504 : 503;

  const safeUsage = buildSafeUsageMetadata(
    params.initialRpc,
    params.requestId,
    buildRefundedUsageOverrides(params.initialRpc, params.refundResult)
  );

  return {
    status: httpStatus,
    body: {
      success: false,
      error: isTimeout ? "GEMINI_TIMEOUT" : "GEMINI_UNAVAILABLE",
      errorCode: isTimeout ? "GEMINI_TIMEOUT" : "GEMINI_UNAVAILABLE",
      workerErrorCode: isTimeout ? "GEMINI_TIMEOUT" : "GEMINI_UNAVAILABLE",
      errorCategory: isTimeout ? "timeout" : "gemini_response_error",
      geminiErrorCode: rawErrorCode === "NO_API_KEY" ? "SERVICE_UNAVAILABLE" : rawErrorCode,
      failingStage: isTimeout ? "GEMINI_REQUEST" : "GEMINI_RESPONSE",
      httpStatus,
      refunded: params.refundResult.refunded,
      message: "Receipt scanning service is temporarily unavailable. Please try again.",
      usage: safeUsage,
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const parsedUrl = new URL(request.url);
    const pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";
    let cors: ResolvedCors = {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        Vary: "Origin",
      },
      hasOriginHeader: request.headers.has("Origin"),
      requestOrigin: "",
      isOriginAllowed: false,
    };

    try {
      cors = resolveCorsHeaders(request, env);

      // Handle CORS preflight strictly against approved origins
      if (request.method === "OPTIONS") {
        if (cors.hasOriginHeader && !cors.isOriginAllowed) {
          return jsonResponse(
            {
              success: false,
              error: "CORS_ORIGIN_FORBIDDEN",
              errorCode: "CORS_ORIGIN_FORBIDDEN",
              message: "Origin not allowed.",
            },
            403,
            cors
          );
        }
        return new Response(null, { status: 204, headers: cors.headers });
      }

      // Minimal, non-sensitive health check
      if (pathname === "/api/ocr/health") {
        if (request.method !== "GET") {
          return jsonResponse(
            {
              success: false,
              error: "METHOD_NOT_ALLOWED",
              errorCode: "METHOD_NOT_ALLOWED",
              message: "Method not allowed.",
            },
            405,
            cors
          );
        }

        return jsonResponse(
          {
            ok: true,
            service: "budget-force-ocr",
            status: "healthy",
          },
          200,
          cors
        );
      }

      // Authenticated + Quota-Enforced OCR endpoint
      if (pathname === "/api/ocr/receipt") {
        if (request.method !== "POST") {
          return jsonResponse(
            {
              success: false,
              error: "METHOD_NOT_ALLOWED",
              errorCode: "METHOD_NOT_ALLOWED",
              message: "Method not allowed.",
            },
            405,
            cors
          );
        }

        if (cors.hasOriginHeader && !cors.isOriginAllowed) {
          return jsonResponse(
            {
              success: false,
              error: "CORS_ORIGIN_FORBIDDEN",
              errorCode: "CORS_ORIGIN_FORBIDDEN",
              message: "Origin not allowed.",
            },
            403,
            cors
          );
        }

        const nowMs = Date.now();
        const nowSec = Math.floor(nowMs / 1000);
        const clientIp = getClientIp(request);

        // Layer 1 & 2: IP rate limiting and auth-failure brute-force throttling
        const authPenalty = isFixedWindowBlocked(
          ipAuthFailureWindows,
          clientIp,
          AUTH_FAIL_MAX_ATTEMPTS,
          nowMs
        );
        if (authPenalty.blocked) {
          return jsonResponse(
            {
              success: false,
              error: "RATE_LIMIT_EXCEEDED",
              errorCode: "RATE_LIMIT_EXCEEDED",
              workerErrorCode: "RATE_LIMIT_EXCEEDED",
              message: "Too many requests. Please wait and try again.",
            },
            429,
            cors,
            { "Retry-After": String(authPenalty.retryAfterSec) }
          );
        }

        if (env.OCR_IP_RATE_LIMITER && typeof env.OCR_IP_RATE_LIMITER.limit === "function") {
          try {
            const cfIpRate = await env.OCR_IP_RATE_LIMITER.limit({ key: `ip:${clientIp}` });
            if (!cfIpRate.success) {
              return jsonResponse(
                {
                  success: false,
                  error: "RATE_LIMIT_EXCEEDED",
                  errorCode: "RATE_LIMIT_EXCEEDED",
                  workerErrorCode: "RATE_LIMIT_EXCEEDED",
                  message: "Too many requests. Please wait and try again.",
                },
                429,
                cors,
                { "Retry-After": "60" }
              );
            }
          } catch {
            // Fall through to isolate rate limiter
          }
        }

        const ipRate = consumeFixedWindow(
          ipRateWindows,
          clientIp,
          IP_MAX_REQUESTS_PER_WINDOW,
          IP_WINDOW_MS,
          nowMs
        );
        if (!ipRate.allowed) {
          return jsonResponse(
            {
              success: false,
              error: "RATE_LIMIT_EXCEEDED",
              errorCode: "RATE_LIMIT_EXCEEDED",
              workerErrorCode: "RATE_LIMIT_EXCEEDED",
              message: "Too many requests. Please wait and try again.",
            },
            429,
            cors,
            { "Retry-After": String(ipRate.retryAfterSec) }
          );
        }

        // Step 1: Extract and validate Bearer JWT before any quota/Gemini work
        const authHeader = request.headers.get("Authorization") || "";
        const bearerMatch = authHeader.match(/^Bearer\s+(\S+)$/i);
        const token = bearerMatch?.[1]?.trim() || "";

        if (!token || token.length > MAX_BEARER_TOKEN_CHARS) {
          recordAuthFailure(clientIp, nowMs);
          return jsonResponse(
            {
              success: false,
              error: "AUTH_REQUIRED",
              errorCode: "AUTH_REQUIRED",
              workerErrorCode: "AUTH_REQUIRED",
              message: "Authentication required.",
            },
            401,
            cors
          );
        }

        // Fast fail-closed check on Supabase configuration
        const supabaseConfig = resolveSupabaseConfig(env);
        const jwtClaims = parseAndValidateJwtClaims(
          token,
          supabaseConfig?.supabaseUrl ?? null,
          nowSec
        );
        if (!jwtClaims) {
          recordAuthFailure(clientIp, nowMs);
          return jsonResponse(
            {
              success: false,
              error: "INVALID_TOKEN",
              errorCode: "INVALID_TOKEN",
              workerErrorCode: "INVALID_TOKEN",
              message: "Invalid or expired authentication token.",
            },
            401,
            cors
          );
        }

        if (!supabaseConfig) {
          return jsonResponse(
            {
              success: false,
              error: "AUTH_SERVICE_UNAVAILABLE",
              errorCode: "AUTH_SERVICE_UNAVAILABLE",
              workerErrorCode: "AUTH_SERVICE_UNAVAILABLE",
              message: "Receipt scanning service is temporarily unavailable.",
            },
            503,
            cors
          );
        }

        const verification = await verifySupabaseJwt(token, jwtClaims, supabaseConfig);
        if (!verification.ok) {
          if (verification.status === 401) {
            recordAuthFailure(clientIp, nowMs);
          }
          return jsonResponse(
            {
              success: false,
              error: verification.errorCode,
              errorCode: verification.errorCode,
              workerErrorCode: verification.errorCode,
              message: verification.message,
            },
            verification.status,
            cors
          );
        }

        clearAuthFailures(clientIp);
        const verifiedUser = verification.user;

        // Layer 3: Per-user distributed rate limit (Cloudflare Rate Limiting binding + isolate fallback)
        if (env.OCR_RATE_LIMITER && typeof env.OCR_RATE_LIMITER.limit === "function") {
          try {
            const cfRate = await env.OCR_RATE_LIMITER.limit({ key: `user:${verifiedUser.id}` });
            if (!cfRate.success) {
              return jsonResponse(
                {
                  success: false,
                  error: "RATE_LIMIT_EXCEEDED",
                  errorCode: "RATE_LIMIT_EXCEEDED",
                  workerErrorCode: "RATE_LIMIT_EXCEEDED",
                  message: "Too many requests. Please wait and try again.",
                },
                429,
                cors,
                { "Retry-After": "60" }
              );
            }
          } catch {
            // Fall through to isolate rate limiter
          }
        }

        const userRate = consumeFixedWindow(
          userRateWindows,
          verifiedUser.id,
          USER_MAX_REQUESTS_PER_WINDOW,
          USER_WINDOW_MS,
          nowMs
        );
        if (!userRate.allowed) {
          return jsonResponse(
            {
              success: false,
              error: "RATE_LIMIT_EXCEEDED",
              errorCode: "RATE_LIMIT_EXCEEDED",
              workerErrorCode: "RATE_LIMIT_EXCEEDED",
              message: "Too many requests. Please wait and try again.",
            },
            429,
            cors,
            { "Retry-After": String(userRate.retryAfterSec) }
          );
        }

        const activeConcurrent = userConcurrentCounts.get(verifiedUser.id) || 0;
        if (activeConcurrent >= USER_MAX_CONCURRENT_REQUESTS) {
          return jsonResponse(
            {
              success: false,
              error: "RATE_LIMIT_EXCEEDED",
              errorCode: "RATE_LIMIT_EXCEEDED",
              workerErrorCode: "RATE_LIMIT_EXCEEDED",
              message: "Too many concurrent receipt scans. Please wait a moment.",
            },
            429,
            cors,
            { "Retry-After": "5" }
          );
        }

        // Step 2: Strict request validation BEFORE quota consumption or Gemini
        const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
        if (!contentType.includes("application/json")) {
          return jsonResponse(
            {
              success: false,
              error: "UNSUPPORTED_MEDIA_TYPE",
              errorCode: "UNSUPPORTED_MEDIA_TYPE",
              workerErrorCode: "UNSUPPORTED_MEDIA_TYPE",
              message: "Content-Type must be application/json.",
            },
            415,
            cors
          );
        }

        const declaredLengthHeader = request.headers.get("Content-Length");
        if (declaredLengthHeader !== null) {
          const declaredLen = Number(declaredLengthHeader);
          if (Number.isFinite(declaredLen) && declaredLen > MAX_REQUEST_BODY_BYTES) {
            return jsonResponse(
              {
                success: false,
                error: "PAYLOAD_TOO_LARGE",
                errorCode: "PAYLOAD_TOO_LARGE",
                workerErrorCode: "PAYLOAD_TOO_LARGE",
                message: "Request payload exceeds maximum allowed size.",
              },
              413,
              cors
            );
          }
        }

        const rawRead = await readBoundedBodyText(request, MAX_REQUEST_BODY_BYTES);
        if (!rawRead.ok) {
          return jsonResponse(
            {
              success: false,
              error: rawRead.errorCode,
              errorCode: rawRead.errorCode,
              workerErrorCode: rawRead.errorCode,
              message: rawRead.message,
            },
            rawRead.status,
            cors
          );
        }

        const validated = await parseAndValidateOcrPayload(rawRead.text);
        if (!validated.ok) {
          return jsonResponse(
            {
              success: false,
              error: validated.errorCode,
              errorCode: validated.errorCode,
              workerErrorCode: validated.errorCode,
              message: validated.message,
            },
            validated.status,
            cors
          );
        }

        const payload = validated.payload;
        const requestCacheKey = `${verifiedUser.id}:${payload.requestId}`;

        // Guard concurrent duplicate request_id in flight
        if (inFlightRequestKeys.has(requestCacheKey)) {
          return jsonResponse(
            {
              success: false,
              error: "REQUEST_IN_FLIGHT",
              errorCode: "REQUEST_IN_FLIGHT",
              workerErrorCode: "REQUEST_IN_FLIGHT",
              message: "This OCR scan request is already being processed.",
            },
            409,
            cors
          );
        }

        // Return cached successful result for legitimate network retry with identical payload
        const preCached = await readCachedSuccessResult(
          requestCacheKey,
          verifiedUser.id,
          payload.requestId,
          Date.now()
        );
        if (preCached) {
          if (preCached.payloadDigest !== payload.payloadDigest) {
            return jsonResponse(
              {
                success: false,
                error: "REQUEST_ID_CONFLICT",
                errorCode: "REQUEST_ID_CONFLICT",
                workerErrorCode: "REQUEST_ID_CONFLICT",
                message: "This request_id has already been used for a different receipt.",
              },
              409,
              cors
            );
          }
          return jsonResponse(
            {
              ...preCached.body,
              idempotentReplay: true,
            },
            preCached.status,
            cors
          );
        }

        // Step 3: Atomically verify subscription & consume 1 OCR credit via Supabase RPC
        userConcurrentCounts.set(verifiedUser.id, activeConcurrent + 1);
        inFlightRequestKeys.add(requestCacheKey);
        let consumedThisCall = false;
        let geminiSucceeded = false;
        let rpcResult: UsageRpcResult | null = null;

        try {
          const quotaCheck = await callCheckAndConsumeOcrQuota({
            config: supabaseConfig,
            token: verifiedUser.token,
            requestId: payload.requestId,
            payloadDigest: payload.payloadDigest,
            hasImage: Boolean(payload.imageBase64),
            hasOcrText: Boolean(payload.ocrText),
          });

          if (!quotaCheck.ok) {
            return jsonResponse(
              {
                success: false,
                error: quotaCheck.errorCode,
                errorCode: quotaCheck.errorCode,
                workerErrorCode: quotaCheck.errorCode,
                message: quotaCheck.message,
              },
              quotaCheck.status,
              cors
            );
          }

          rpcResult = quotaCheck.data;

          const denyReason = String(rpcResult.reason || "");
          const isFreeCommunityMode = rpcResult.free_community_mode === true;
          if (
            !rpcResult.allowed &&
            (denyReason === "auth_required" ||
              denyReason === "ocr_emergency_stop" ||
              denyReason === "ocr_config_unavailable" ||
              denyReason === "global_daily_limit_reached" ||
              denyReason === "global_monthly_limit_reached" ||
              denyReason === "global_limit_reached" ||
              denyReason.startsWith("request_already_") ||
              !rpcResult.is_admin_unrestricted)
          ) {
            const usageMeta = buildSafeUsageMetadata(rpcResult, payload.requestId);

            if (denyReason === "auth_required") {
              return jsonResponse(
                {
                  success: false,
                  error: "AUTH_REQUIRED",
                  errorCode: "AUTH_REQUIRED",
                  workerErrorCode: "AUTH_REQUIRED",
                  message: "Authentication required.",
                },
                401,
                cors
              );
            }

            if (denyReason === "ocr_emergency_stop") {
              return jsonResponse(
                {
                  success: false,
                  error: "OCR_SERVICE_DISABLED",
                  errorCode: "OCR_SERVICE_DISABLED",
                  workerErrorCode: "OCR_SERVICE_DISABLED",
                  errorCategory: "service_unavailable",
                  message: "Receipt scanning service is temporarily disabled.",
                  usage: usageMeta,
                },
                503,
                cors
              );
            }

            if (denyReason === "ocr_config_unavailable") {
              return jsonResponse(
                {
                  success: false,
                  error: "OCR_CONFIG_UNAVAILABLE",
                  errorCode: "OCR_CONFIG_UNAVAILABLE",
                  workerErrorCode: "OCR_CONFIG_UNAVAILABLE",
                  errorCategory: "service_unavailable",
                  message: "Receipt scanning service is temporarily unavailable.",
                  usage: usageMeta,
                },
                503,
                cors
              );
            }

            if (denyReason === "global_daily_limit_reached") {
              return jsonResponse(
                {
                  success: false,
                  error: "GLOBAL_DAILY_LIMIT_REACHED",
                  errorCode: "GLOBAL_DAILY_LIMIT_REACHED",
                  workerErrorCode: "GLOBAL_DAILY_LIMIT_REACHED",
                  errorCategory: "technical_quota",
                  message: "Receipt scanning is temporarily unavailable due to high demand.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason === "global_monthly_limit_reached") {
              return jsonResponse(
                {
                  success: false,
                  error: "GLOBAL_MONTHLY_LIMIT_REACHED",
                  errorCode: "GLOBAL_MONTHLY_LIMIT_REACHED",
                  workerErrorCode: "GLOBAL_MONTHLY_LIMIT_REACHED",
                  errorCategory: "technical_quota",
                  message: "Receipt scanning is temporarily unavailable due to high demand.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason === "global_limit_reached") {
              return jsonResponse(
                {
                  success: false,
                  error: "GLOBAL_LIMIT_REACHED",
                  errorCode: "GLOBAL_LIMIT_REACHED",
                  workerErrorCode: "GLOBAL_LIMIT_REACHED",
                  errorCategory: "technical_quota",
                  message: "Receipt scanning is temporarily unavailable due to high demand.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason === "no_credits_remaining") {
              return jsonResponse(
                {
                  success: false,
                  error: "NO_CREDITS_REMAINING",
                  errorCode: "NO_CREDITS_REMAINING",
                  workerErrorCode: "NO_CREDITS_REMAINING",
                  errorCategory: "technical_quota",
                  message:
                    "You have used all your available receipt scans. Your next free scan will become available tomorrow.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason === "daily_limit_reached") {
              return jsonResponse(
                {
                  success: false,
                  error: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "DAILY_LIMIT_REACHED",
                  errorCode: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "DAILY_LIMIT_REACHED",
                  workerErrorCode: isFreeCommunityMode
                    ? "NO_CREDITS_REMAINING"
                    : "DAILY_LIMIT_REACHED",
                  errorCategory: "technical_quota",
                  message:
                    "You have used all your available receipt scans. Your next free scan will become available tomorrow.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason === "monthly_limit_reached") {
              return jsonResponse(
                {
                  success: false,
                  error: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "MONTHLY_LIMIT_REACHED",
                  errorCode: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "MONTHLY_LIMIT_REACHED",
                  workerErrorCode: isFreeCommunityMode
                    ? "NO_CREDITS_REMAINING"
                    : "MONTHLY_LIMIT_REACHED",
                  errorCategory: isFreeCommunityMode
                    ? "technical_quota"
                    : "subscription_quota",
                  message: isFreeCommunityMode
                    ? "You have used all your available receipt scans. Your next free scan will become available tomorrow."
                    : usageMeta.effective_entitlement === "TRIAL"
                    ? "Your trial receipt scanning limit has been reached."
                    : "Monthly receipt scanning limit reached.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason === "limit_reached") {
              return jsonResponse(
                {
                  success: false,
                  error: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "LIMIT_REACHED",
                  errorCode: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "LIMIT_REACHED",
                  workerErrorCode: isFreeCommunityMode ? "NO_CREDITS_REMAINING" : "LIMIT_REACHED",
                  errorCategory: isFreeCommunityMode
                    ? "technical_quota"
                    : "subscription_quota",
                  message: isFreeCommunityMode
                    ? "You have used all your available receipt scans. Your next free scan will become available tomorrow."
                    : usageMeta.effective_entitlement === "TRIAL"
                    ? "Your trial receipt scanning limit has been reached."
                    : "Monthly receipt scanning limit reached.",
                  usage: usageMeta,
                },
                429,
                cors
              );
            }

            if (denyReason.startsWith("request_already_")) {
              return jsonResponse(
                {
                  success: false,
                  error: "REQUEST_ALREADY_PROCESSED",
                  errorCode: "REQUEST_ALREADY_PROCESSED",
                  workerErrorCode: "REQUEST_ALREADY_PROCESSED",
                  message: "This scan request has already been processed or refunded.",
                  usage: usageMeta,
                },
                409,
                cors
              );
            }

            return jsonResponse(
              {
                success: false,
                error: "PLAN_RESTRICTED",
                errorCode: "PLAN_RESTRICTED",
                workerErrorCode: "PLAN_RESTRICTED",
                errorCategory: "subscription_quota",
                message: "Receipt scanning is available with Plus or Premium.",
                usage: usageMeta,
              },
              403,
              cors
            );
          }

          if (rpcResult.idempotent_replay) {
            const replayCached = await readCachedSuccessResult(
              requestCacheKey,
              verifiedUser.id,
              payload.requestId,
              Date.now()
            );
            if (replayCached) {
              if (replayCached.payloadDigest !== payload.payloadDigest) {
                return jsonResponse(
                  {
                    success: false,
                    error: "REQUEST_ID_CONFLICT",
                    errorCode: "REQUEST_ID_CONFLICT",
                    workerErrorCode: "REQUEST_ID_CONFLICT",
                    message: "This request_id has already been used for a different receipt.",
                  },
                  409,
                  cors
                );
              }
              return jsonResponse(
                {
                  ...replayCached.body,
                  idempotentReplay: true,
                },
                replayCached.status,
                cors
              );
            }

            // Cross-isolate / missing-cache authoritative verification against Supabase usage log metadata
            const existingLog = await fetchExistingOcrUsageLog({
              config: supabaseConfig,
              token: verifiedUser.token,
              requestId: payload.requestId,
            });
            if (existingLog?.payloadDigest && existingLog.payloadDigest !== payload.payloadDigest) {
              return jsonResponse(
                {
                  success: false,
                  error: "REQUEST_ID_CONFLICT",
                  errorCode: "REQUEST_ID_CONFLICT",
                  workerErrorCode: "REQUEST_ID_CONFLICT",
                  message: "This request_id has already been used for a different receipt.",
                },
                409,
                cors
              );
            }
            if (existingLog?.status && existingLog.status !== "completed") {
              return jsonResponse(
                {
                  success: false,
                  error: "REQUEST_ALREADY_PROCESSED",
                  errorCode: "REQUEST_ALREADY_PROCESSED",
                  workerErrorCode: "REQUEST_ALREADY_PROCESSED",
                  message: "This scan request has already been processed or refunded.",
                  usage: buildSafeUsageMetadata(rpcResult, payload.requestId),
                },
                409,
                cors
              );
            }

            return jsonResponse(
              {
                success: false,
                error: "DUPLICATE_REQUEST_ID",
                errorCode: "DUPLICATE_REQUEST_ID",
                workerErrorCode: "DUPLICATE_REQUEST_ID",
                message: "Duplicate request_id. Please start a new scan.",
                usage: buildSafeUsageMetadata(rpcResult, payload.requestId),
              },
              409,
              cors
            );
          }

          if (!rpcResult.consumed) {
            return jsonResponse(
              {
                success: false,
                error: "QUOTA_CONSUME_FAILED",
                errorCode: "QUOTA_CONSUME_FAILED",
                workerErrorCode: "QUOTA_CONSUME_FAILED",
                message: "Unable to verify OCR quota.",
              },
              403,
              cors
            );
          }

          consumedThisCall = true;

          // Step 4: Execute Gemini OCR processing ONLY after verified auth + quota consumption
          if (!env.GEMINI_API_KEY?.trim()) {
            const refundResult = await callRefundOcrQuota({
              config: supabaseConfig,
              userId: verifiedUser.id,
              requestId: payload.requestId,
              payloadDigest: payload.payloadDigest,
              reason: "service_unconfigured",
              refundSecret: env.OCR_REFUND_SHARED_SECRET,
              refundEndpointUrl: env.OCR_REFUND_ENDPOINT_URL,
            });
            const failed = buildSanitizedGeminiFailurePayload({
              geminiBody: { errorCode: "NO_API_KEY", errorCategory: "configuration_error" },
              refundResult,
              initialRpc: rpcResult,
              requestId: payload.requestId,
            });
            return jsonResponse(failed.body, failed.status, cors);
          }

          const result = await analyzeReceiptWithGemini({
            apiKey: env.GEMINI_API_KEY,
            backupModels:
              env.GEMINI_BACKUP_MODELS || env.GEMINI_RECEIPT_BACKUP_MODELS,
            imageBase64: payload.imageBase64,
            mimeType: payload.mimeType,
            ocrText: payload.ocrText,
          });

          const bodyObj = (result.body || {}) as Record<string, unknown>;
          if (Boolean(bodyObj.success)) {
            geminiSucceeded = true;
            const successPayload: Record<string, unknown> = {
              ...bodyObj,
              usage: buildSafeUsageMetadata(rpcResult, payload.requestId),
            };

            await storeCachedSuccessResult(
              requestCacheKey,
              verifiedUser.id,
              payload.requestId,
              {
                payloadDigest: payload.payloadDigest,
                status: 200,
                body: successPayload,
                expiresAt: Date.now() + IDEMPOTENCY_CACHE_TTL_MS,
              }
            );

            return jsonResponse(successPayload, 200, cors);
          }

          // Gemini failed across all configured models -> refund 1 OCR credit
          const safeFailureReason = `gemini_${String(
            bodyObj.errorCode || bodyObj.error || "execution_failed"
          ).toLowerCase()}`;
          const refundResult = await callRefundOcrQuota({
            config: supabaseConfig,
            userId: verifiedUser.id,
            requestId: payload.requestId,
            payloadDigest: payload.payloadDigest,
            reason: safeFailureReason,
            refundSecret: env.OCR_REFUND_SHARED_SECRET,
            refundEndpointUrl: env.OCR_REFUND_ENDPOINT_URL,
          });

          const sanitizedFailure = buildSanitizedGeminiFailurePayload({
            geminiBody: bodyObj,
            refundResult,
            initialRpc: rpcResult,
            requestId: payload.requestId,
          });
          return jsonResponse(sanitizedFailure.body, sanitizedFailure.status, cors);
        } catch {
          let refundResult: RefundRpcOutcome = {
            refunded: false,
          };
          if (consumedThisCall && !geminiSucceeded && rpcResult) {
            refundResult = await callRefundOcrQuota({
              config: supabaseConfig,
              userId: verifiedUser.id,
              requestId: payload.requestId,
              payloadDigest: payload.payloadDigest,
              reason: "worker_exception",
              refundSecret: env.OCR_REFUND_SHARED_SECRET,
              refundEndpointUrl: env.OCR_REFUND_ENDPOINT_URL,
            });
          }

          const fallbackUsage = rpcResult
            ? buildSafeUsageMetadata(
                rpcResult,
                payload.requestId,
                buildRefundedUsageOverrides(rpcResult, refundResult)
              )
            : undefined;

          return jsonResponse(
            {
              success: false,
              error: "WORKER_EXCEPTION",
              errorCode: "WORKER_EXCEPTION",
              workerErrorCode: "WORKER_EXCEPTION",
              refunded: refundResult.refunded,
              message: "Receipt scanning service encountered an error. Please try again.",
              ...(fallbackUsage ? { usage: fallbackUsage } : {}),
            },
            500,
            cors
          );
        } finally {
          inFlightRequestKeys.delete(requestCacheKey);
          const cur = userConcurrentCounts.get(verifiedUser.id) || 0;
          if (cur <= 1) {
            userConcurrentCounts.delete(verifiedUser.id);
          } else {
            userConcurrentCounts.set(verifiedUser.id, cur - 1);
          }
        }
      }

      return jsonResponse(
        {
          success: false,
          error: "ROUTE_NOT_FOUND",
          errorCode: "ROUTE_NOT_FOUND",
          message: "API route not found.",
        },
        404,
        cors
      );
    } catch {
      return jsonResponse(
        {
          success: false,
          error: "WORKER_EXCEPTION",
          errorCode: "WORKER_EXCEPTION",
          message: "Receipt scanning service encountered an error. Please try again.",
        },
        500,
        cors
      );
    }
  },
};
