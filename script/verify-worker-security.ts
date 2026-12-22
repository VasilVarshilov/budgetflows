import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

// Minimal browser globals needed by subscriptionStorage/userStorage in Node
const localStore = new Map<string, string>();
const dispatchedEvents: Array<{ type: string; detail: unknown }> = [];

if (typeof (globalThis as any).window === "undefined") {
  (globalThis as any).CustomEvent = class MockCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  };
  const mockStorage = {
    get length() {
      return localStore.size;
    },
    key(idx: number) {
      return Array.from(localStore.keys())[idx] ?? null;
    },
    getItem(k: string) {
      return localStore.has(k) ? localStore.get(k)! : null;
    },
    setItem(k: string, v: string) {
      localStore.set(k, String(v));
    },
    removeItem(k: string) {
      localStore.delete(k);
    },
    clear() {
      localStore.clear();
    },
  };
  (globalThis as any).localStorage = mockStorage;
  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent(ev: { type: string; detail?: unknown }) {
      dispatchedEvents.push({ type: ev.type, detail: ev.detail });
      return true;
    },
  };
}

function makeJwt(
  payload: Record<string, unknown>,
  header: Record<string, unknown> = { alg: "HS256", typ: "JWT" },
  sig: string = "valid-sig-segment"
): string {
  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64url(header)}.${b64url(payload)}.${sig}`;
}

interface SimulatedUserRow {
  id: string;
  email: string;
  role: "USER" | "ADMIN";
  plan: "BASIC" | "TRIAL" | "PLUS" | "PREMIUM";
  trial_end_date?: string | null;
  ocr_used: number;
  ai_requests_used: number;
  usage_reset_date: string;
  created_at?: string;
  community_daily_used?: number;
  community_monthly_used?: number;
}

interface UsageLogEntry {
  user_id: string;
  feature_name: string;
  request_id: string;
  consumed_amount: number;
  refunded: boolean;
  effective_entitlement: string;
  free_community_mode?: boolean;
  community_utc_day?: string;
  community_utc_month?: string;
  global_utc_day?: string;
  global_utc_month?: string;
  metadata?: Record<string, unknown>;
}

const PLAN_OCR_LIMITS: Record<string, number> = {
  BASIC: 0,
  TRIAL: 10,
  PLUS: 15,
  PREMIUM: 100,
};

async function runVerification() {
  const workerModule = await import("../cloudflare-worker/src/index");
  const worker = workerModule.default;
  const resetWorkerState = workerModule.resetWorkerSecurityStateForTests;

  const {
    FEATURE_USAGE_EVENT,
    SERVER_USAGE_SYNCED_EVENT,
    SUBSCRIPTION_UPDATED_EVENT,
    checkOcrAccess,
    getUserMonthlyAnalytics,
    syncServerConsumedOcrUsage,
    syncSupabaseSubscriptionSnapshot,
    clearAuthenticatedEntitlementSession,
  } = await import("../client/src/utils/subscriptionStorage");

  const { computeAccumulatingOcrCredits } = await import("../shared/ocrCredits");

  const {
    parseReceiptTextLocally,
    reconcileReceiptItemQuantities,
    reconcileReceiptLevelDiscounts,
    validateReceiptTotals,
    formatReceiptNotes,
  } = await import("../client/src/utils/receiptParser");

  const SUPABASE_URL = "https://mockproj.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_mock_key_123";
  const ALLOWED_ORIGIN = "https://vasilvarshilov.github.io";

  const REFUND_SHARED_SECRET = "test-ocr-refund-shared-secret-minimum-32-chars!!";

  const env = {
    GEMINI_API_KEY: "test-gemini-secret-key",
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    ALLOWED_ORIGIN,
    OCR_REFUND_SHARED_SECRET: REFUND_SHARED_SECRET,
  };

  // Stateful mock backing Supabase Auth + Migration 012/014 SQL RPCs + Gemini API
  let nowSec = Math.floor(Date.now() / 1000);
  let users = new Map<string, SimulatedUserRow>();
  let tokenToUserId = new Map<string, string>();
  let usageLogs = new Map<string, UsageLogEntry>();
  let communityDailyBuckets = new Map<string, number>();
  let communityMonthlyBuckets = new Map<string, number>();
  let globalDailyBuckets = new Map<string, number>();
  let globalMonthlyBuckets = new Map<string, number>();
  let rpcCallsCount = 0;
  let refundCallsCount = 0;
  let geminiCallsCount = 0;
  let geminiMode: "success" | "fail_503" | "timeout_504" | "slow_success" = "success";
  let geminiDelayMs = 0;
  let mockFreeCommunityMode = false;
  let mockCommunityDailyLimit: number | null = 1;
  let mockCommunityMonthlyLimit: number | null = 30;
  let mockGlobalDailyLimit: number | null = 100;
  let mockGlobalMonthlyLimit: number | null = 2000;
  let mockUtcDayOverride: string | null = null;
  let mockUtcMonthOverride: string | null = null;
  let mockOcrEmergencyStop = false;
  let mockOcrConfigUnavailable = false;

  const getActiveUtcDay = () =>
    mockUtcDayOverride || new Date().toISOString().slice(0, 10);
  const getActiveUtcMonth = () =>
    mockUtcMonthOverride || new Date().toISOString().slice(0, 7);

  const resetMockDb = () => {
    resetWorkerState();
    nowSec = Math.floor(Date.now() / 1000);
    users = new Map();
    tokenToUserId = new Map();
    usageLogs = new Map();
    communityDailyBuckets = new Map();
    communityMonthlyBuckets = new Map();
    globalDailyBuckets = new Map();
    globalMonthlyBuckets = new Map();
    rpcCallsCount = 0;
    refundCallsCount = 0;
    geminiCallsCount = 0;
    geminiMode = "success";
    geminiDelayMs = 0;
    mockFreeCommunityMode = false;
    mockCommunityDailyLimit = 1;
    mockCommunityMonthlyLimit = 30;
    mockGlobalDailyLimit = 100;
    mockGlobalMonthlyLimit = 2000;
    mockUtcDayOverride = null;
    mockUtcMonthOverride = null;
    mockOcrEmergencyStop = false;
    mockOcrConfigUnavailable = false;
  };

  const registerUser = (user: SimulatedUserRow): string => {
    users.set(user.id, { ...user });
    const day = getActiveUtcDay();
    const month = getActiveUtcMonth();
    if (typeof user.community_daily_used === "number") {
      communityDailyBuckets.set(`${user.id}:${day}`, user.community_daily_used);
    }
    if (typeof user.community_monthly_used === "number") {
      communityMonthlyBuckets.set(`${user.id}:${month}`, user.community_monthly_used);
    }
    const jwt = makeJwt({
      sub: user.id,
      email: user.email,
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: nowSec + 3600,
    });
    tokenToUserId.set(jwt, user.id);
    return jwt;
  };

  const resolveEffectivePlan = (row: SimulatedUserRow): "BASIC" | "TRIAL" | "PLUS" | "PREMIUM" => {
    if (row.plan === "TRIAL" && row.trial_end_date) {
      if (Date.parse(row.trial_end_date) <= Date.now()) {
        return "BASIC";
      }
    }
    return row.plan;
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    // Mock Supabase /auth/v1/user verification
    if (url === `${SUPABASE_URL}/auth/v1/user`) {
      const headers = new Headers(init?.headers);
      const auth = headers.get("Authorization") || "";
      const token = auth.replace(/^Bearer\s+/i, "").trim();
      const uid = tokenToUserId.get(token);
      if (!uid || !users.has(uid)) {
        return new Response(JSON.stringify({ message: "Invalid JWT" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      const u = users.get(uid)!;
      return new Response(JSON.stringify({ id: u.id, email: u.email }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Mock Migration 012 check_and_consume_feature_usage RPC
    if (url === `${SUPABASE_URL}/rest/v1/rpc/check_and_consume_feature_usage`) {
      rpcCallsCount += 1;
      const headers = new Headers(init?.headers);
      const token = (headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
      const uid = tokenToUserId.get(token);
      if (!uid || !users.has(uid)) {
        return new Response(JSON.stringify({ message: "JWT rejected" }), { status: 401 });
      }
      const user = users.get(uid)!;
      const body = JSON.parse(String(init?.body || "{}"));
      const reqId = String(body.p_request_id || "");
      const logKey = `${uid}:${reqId}`;

      const isAdmin = user.role === "ADMIN";
      const effPlan = resolveEffectivePlan(user);
      const limit = isAdmin ? null : PLAN_OCR_LIMITS[effPlan] ?? 0;

      // Idempotent log check
      const existingLog = usageLogs.get(logKey);
      if (existingLog) {
        if (existingLog.refunded) {
          return new Response(
            JSON.stringify({
              allowed: false,
              consumed: false,
              reason: "request_already_refunded",
              effective_entitlement: existingLog.effective_entitlement,
              is_admin_unrestricted: isAdmin,
              used: user.ocr_used,
              limit,
              remaining: isAdmin ? null : Math.max(0, (limit ?? 0) - user.ocr_used),
              usage_stats: {
                user_id: uid,
                ocr_used: user.ocr_used,
                ai_requests_used: user.ai_requests_used,
                usage_reset_date: user.usage_reset_date,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            allowed: true,
            consumed: true,
            idempotent_replay: true,
            effective_entitlement: existingLog.effective_entitlement,
            is_admin_unrestricted: isAdmin,
            used: user.ocr_used,
            limit,
            remaining: isAdmin ? null : Math.max(0, (limit ?? 0) - user.ocr_used),
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      const utcDay = getActiveUtcDay();
      const utcMonth = getActiveUtcMonth();
      const curDailyUsed = communityDailyBuckets.get(`${uid}:${utcDay}`) || 0;
      const curMonthlyUsed = communityMonthlyBuckets.get(`${uid}:${utcMonth}`) || 0;
      const curGlobalDailyUsed = globalDailyBuckets.get(utcDay) || 0;
      const curGlobalMonthlyUsed = globalMonthlyBuckets.get(utcMonth) || 0;
      const effEnt = isAdmin ? "ADMIN_UNRESTRICTED" : effPlan;

      // Fail-closed config & emergency stop guards apply even to ADMIN_UNRESTRICTED
      if (mockOcrConfigUnavailable) {
        return new Response(
          JSON.stringify({
            allowed: false,
            consumed: false,
            reason: "ocr_config_unavailable",
            free_community_mode: false,
            ocr_emergency_stop: true,
            effective_entitlement: effEnt,
            is_admin_unrestricted: isAdmin,
            used: curMonthlyUsed,
            limit: 0,
            remaining: 0,
            daily_used: curDailyUsed,
            daily_limit: 0,
            daily_remaining: 0,
            monthly_used: curMonthlyUsed,
            monthly_limit: 0,
            monthly_remaining: 0,
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (mockOcrEmergencyStop) {
        return new Response(
          JSON.stringify({
            allowed: false,
            consumed: false,
            reason: "ocr_emergency_stop",
            free_community_mode: mockFreeCommunityMode,
            ocr_emergency_stop: true,
            effective_entitlement: effEnt,
            is_admin_unrestricted: isAdmin,
            used: mockFreeCommunityMode ? curMonthlyUsed : user.ocr_used,
            limit: 0,
            remaining: 0,
            daily_used: curDailyUsed,
            daily_limit: 0,
            daily_remaining: 0,
            monthly_used: curMonthlyUsed,
            monthly_limit: 0,
            monthly_remaining: 0,
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (mockFreeCommunityMode) {
        const dLim = mockCommunityDailyLimit ?? 0;
        const mLim = mockCommunityMonthlyLimit ?? 0;
        const gdLim = mockGlobalDailyLimit ?? 0;
        const gmLim = mockGlobalMonthlyLimit ?? 0;
        const nowDate = new Date(`${utcDay}T12:00:00.000Z`);
        const regAt = user.created_at || `${utcDay}T00:00:00.000Z`;
        const creditBefore = computeAccumulatingOcrCredits({
          registeredAt: regAt,
          now: nowDate,
          usedThisMonth: curMonthlyUsed,
        });

        if (dLim <= 0 || mLim <= 0 || gdLim <= 0 || gmLim <= 0) {
          return new Response(
            JSON.stringify({
              allowed: false,
              consumed: false,
              reason: "ocr_config_unavailable",
              free_community_mode: true,
              effective_entitlement: effEnt,
              is_admin_unrestricted: isAdmin,
              used: curMonthlyUsed,
              limit: 0,
              remaining: 0,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        // Global caps apply to EVERYONE including ADMIN_UNRESTRICTED
        if (curGlobalDailyUsed >= gdLim) {
          return new Response(
            JSON.stringify({
              allowed: false,
              consumed: false,
              reason: "global_daily_limit_reached",
              free_community_mode: true,
              credit_model: "accumulating_daily_utc",
              effective_entitlement: effEnt,
              is_admin_unrestricted: isAdmin,
              used: curMonthlyUsed,
              limit: isAdmin ? null : creditBefore.earnedCredits,
              remaining: isAdmin ? null : creditBefore.availableCredits,
              daily_used: curDailyUsed,
              daily_limit: isAdmin ? null : dLim,
              daily_remaining: isAdmin ? null : creditBefore.availableCredits,
              monthly_used: curMonthlyUsed,
              monthly_limit: isAdmin ? null : creditBefore.daysInMonth,
              monthly_remaining: isAdmin ? null : creditBefore.availableCredits,
              earned_credits: isAdmin ? null : creditBefore.earnedCredits,
              used_credits: curMonthlyUsed,
              available_credits: isAdmin ? null : creditBefore.availableCredits,
              monthly_max_credits: creditBefore.monthlyMaxCredits,
              days_in_month: creditBefore.daysInMonth,
              next_credit_at: creditBefore.nextCreditAt,
              monthly_reset_at: creditBefore.monthlyResetAt,
              usage_stats: {
                user_id: uid,
                ocr_used: user.ocr_used,
                ai_requests_used: user.ai_requests_used,
                usage_reset_date: user.usage_reset_date,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (curGlobalMonthlyUsed >= gmLim) {
          return new Response(
            JSON.stringify({
              allowed: false,
              consumed: false,
              reason: "global_monthly_limit_reached",
              free_community_mode: true,
              credit_model: "accumulating_daily_utc",
              effective_entitlement: effEnt,
              is_admin_unrestricted: isAdmin,
              used: curMonthlyUsed,
              limit: isAdmin ? null : creditBefore.earnedCredits,
              remaining: isAdmin ? null : creditBefore.availableCredits,
              daily_used: curDailyUsed,
              daily_limit: isAdmin ? null : dLim,
              daily_remaining: isAdmin ? null : creditBefore.availableCredits,
              monthly_used: curMonthlyUsed,
              monthly_limit: isAdmin ? null : creditBefore.daysInMonth,
              monthly_remaining: isAdmin ? null : creditBefore.availableCredits,
              earned_credits: isAdmin ? null : creditBefore.earnedCredits,
              used_credits: curMonthlyUsed,
              available_credits: isAdmin ? null : creditBefore.availableCredits,
              monthly_max_credits: creditBefore.monthlyMaxCredits,
              days_in_month: creditBefore.daysInMonth,
              next_credit_at: creditBefore.nextCreditAt,
              monthly_reset_at: creditBefore.monthlyResetAt,
              usage_stats: {
                user_id: uid,
                ocr_used: user.ocr_used,
                ai_requests_used: user.ai_requests_used,
                usage_reset_date: user.usage_reset_date,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (!isAdmin && creditBefore.availableCredits <= 0) {
          return new Response(
            JSON.stringify({
              allowed: false,
              consumed: false,
              reason: "no_credits_remaining",
              free_community_mode: true,
              credit_model: "accumulating_daily_utc",
              effective_entitlement: effEnt,
              is_admin_unrestricted: false,
              used: curMonthlyUsed,
              limit: creditBefore.earnedCredits,
              remaining: 0,
              daily_used: curDailyUsed,
              daily_limit: dLim,
              daily_remaining: 0,
              monthly_used: curMonthlyUsed,
              monthly_limit: creditBefore.daysInMonth,
              monthly_remaining: 0,
              earned_credits: creditBefore.earnedCredits,
              used_credits: curMonthlyUsed,
              available_credits: 0,
              monthly_max_credits: creditBefore.monthlyMaxCredits,
              days_in_month: creditBefore.daysInMonth,
              next_credit_at: creditBefore.nextCreditAt,
              monthly_reset_at: creditBefore.monthlyResetAt,
              usage_stats: {
                user_id: uid,
                ocr_used: user.ocr_used,
                ai_requests_used: user.ai_requests_used,
                usage_reset_date: user.usage_reset_date,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        // Atomic Community increment (does NOT touch commercial user.ocr_used)
        const nextDaily = curDailyUsed + 1;
        const nextMonthly = curMonthlyUsed + 1;
        communityDailyBuckets.set(`${uid}:${utcDay}`, nextDaily);
        communityMonthlyBuckets.set(`${uid}:${utcMonth}`, nextMonthly);
        globalDailyBuckets.set(utcDay, curGlobalDailyUsed + 1);
        globalMonthlyBuckets.set(utcMonth, curGlobalMonthlyUsed + 1);

        const creditAfter = computeAccumulatingOcrCredits({
          registeredAt: regAt,
          now: nowDate,
          usedThisMonth: nextMonthly,
        });

        usageLogs.set(logKey, {
          user_id: uid,
          feature_name: "OCR_SCAN",
          request_id: reqId,
          consumed_amount: 1,
          refunded: false,
          effective_entitlement: effEnt,
          free_community_mode: true,
          community_utc_day: utcDay,
          community_utc_month: utcMonth,
          global_utc_day: utcDay,
          global_utc_month: utcMonth,
          metadata:
            body.p_metadata && typeof body.p_metadata === "object"
              ? { ...(body.p_metadata as Record<string, unknown>) }
              : {},
        });

        return new Response(
          JSON.stringify({
            allowed: true,
            consumed: true,
            idempotent_replay: false,
            free_community_mode: true,
            credit_model: "accumulating_daily_utc",
            effective_entitlement: effEnt,
            is_admin_unrestricted: isAdmin,
            used: nextMonthly,
            limit: isAdmin ? null : creditAfter.earnedCredits,
            remaining: isAdmin ? null : creditAfter.availableCredits,
            daily_used: nextDaily,
            daily_limit: isAdmin ? null : dLim,
            daily_remaining: isAdmin ? null : creditAfter.availableCredits,
            monthly_used: nextMonthly,
            monthly_limit: isAdmin ? null : creditAfter.daysInMonth,
            monthly_remaining: isAdmin ? null : creditAfter.availableCredits,
            earned_credits: isAdmin ? null : creditAfter.earnedCredits,
            used_credits: nextMonthly,
            available_credits: isAdmin ? null : creditAfter.availableCredits,
            monthly_max_credits: creditAfter.monthlyMaxCredits,
            days_in_month: creditAfter.daysInMonth,
            next_credit_at: creditAfter.nextCreditAt,
            monthly_reset_at: creditAfter.monthlyResetAt,
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (!isAdmin && (effPlan === "BASIC" || (limit ?? 0) <= 0)) {
        return new Response(
          JSON.stringify({
            allowed: false,
            consumed: false,
            reason: "plan_restricted",
            effective_entitlement: effPlan,
            is_admin_unrestricted: false,
            used: user.ocr_used,
            limit: 0,
            remaining: 0,
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (!isAdmin && limit !== null && user.ocr_used >= limit) {
        return new Response(
          JSON.stringify({
            allowed: false,
            consumed: false,
            reason: "limit_reached",
            effective_entitlement: effPlan,
            is_admin_unrestricted: false,
            used: user.ocr_used,
            limit,
            remaining: 0,
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Commercial atomic increment
      user.ocr_used += 1;
      usageLogs.set(logKey, {
        user_id: uid,
        feature_name: "OCR_SCAN",
        request_id: reqId,
        consumed_amount: 1,
        refunded: false,
        effective_entitlement: effEnt,
        free_community_mode: false,
        metadata:
          body.p_metadata && typeof body.p_metadata === "object"
            ? { ...(body.p_metadata as Record<string, unknown>) }
            : {},
      });

      return new Response(
        JSON.stringify({
          allowed: true,
          consumed: true,
          idempotent_replay: false,
          free_community_mode: false,
          effective_entitlement: effEnt,
          is_admin_unrestricted: isAdmin,
          used: user.ocr_used,
          limit,
          remaining: isAdmin ? null : Math.max(0, (limit ?? 0) - user.ocr_used),
          usage_stats: {
            user_id: uid,
            ocr_used: user.ocr_used,
            ai_requests_used: user.ai_requests_used,
            usage_reset_date: user.usage_reset_date,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // Migration 020: authenticated user-JWT callers can NO LONGER invoke refund_feature_usage directly
    if (url === `${SUPABASE_URL}/rest/v1/rpc/refund_feature_usage`) {
      return new Response(
        JSON.stringify({ code: "42501", message: "FORBIDDEN_SERVICE_ROLE_REQUIRED" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }

    // Mock dedicated server-to-server refund-ocr-usage Edge Function (Migration 020)
    if (url === `${SUPABASE_URL}/functions/v1/refund-ocr-usage`) {
      refundCallsCount += 1;
      const headers = new Headers(init?.headers);
      const secret = (headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
      if (secret !== REFUND_SHARED_SECRET) {
        return new Response(JSON.stringify({ refunded: false, error: "UNAUTHORIZED" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      const body = JSON.parse(String(init?.body || "{}"));
      const uid = String(body.user_id || "");
      if (!uid || !users.has(uid)) {
        return new Response(JSON.stringify({ refunded: false, reason: "not_found" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const user = users.get(uid)!;
      const isAdmin = user.role === "ADMIN";
      const reqId = String(body.request_id || "");
      const expectedDigest = String(body.payload_digest || "").trim();
      if (!expectedDigest) {
        return new Response(
          JSON.stringify({ refunded: false, error: "MISSING_PAYLOAD_DIGEST" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }
      if (!/^[a-f0-9]{64}$/.test(expectedDigest)) {
        return new Response(
          JSON.stringify({ refunded: false, error: "INVALID_PAYLOAD_DIGEST" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }
      const log = usageLogs.get(`${uid}:${reqId}`);
      if (!log || log.refunded) {
        return new Response(JSON.stringify({ refunded: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const storedDigest = String(log.metadata?.payload_digest || "").trim();
      if (storedDigest !== expectedDigest) {
        return new Response(
          JSON.stringify({ refunded: false, reason: "payload_digest_mismatch" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      log.refunded = true;
      if (log.free_community_mode) {
        const origDay = log.community_utc_day || getActiveUtcDay();
        const origMonth = log.community_utc_month || getActiveUtcMonth();
        const origGDay = log.global_utc_day || origDay;
        const origGMonth = log.global_utc_month || origMonth;

        communityDailyBuckets.set(
          `${uid}:${origDay}`,
          Math.max(0, (communityDailyBuckets.get(`${uid}:${origDay}`) || 0) - 1)
        );
        communityMonthlyBuckets.set(
          `${uid}:${origMonth}`,
          Math.max(0, (communityMonthlyBuckets.get(`${uid}:${origMonth}`) || 0) - 1)
        );
        globalDailyBuckets.set(
          origGDay,
          Math.max(0, (globalDailyBuckets.get(origGDay) || 0) - 1)
        );
        globalMonthlyBuckets.set(
          origGMonth,
          Math.max(0, (globalMonthlyBuckets.get(origGMonth) || 0) - 1)
        );

        const activeDay = getActiveUtcDay();
        const activeMonth = getActiveUtcMonth();
        const curDaily = communityDailyBuckets.get(`${uid}:${activeDay}`) || 0;
        const curMonthly = communityMonthlyBuckets.get(`${uid}:${activeMonth}`) || 0;
        const dLim = mockCommunityDailyLimit ?? 0;
        const creditAfterRefund = computeAccumulatingOcrCredits({
          registeredAt: user.created_at || `${activeDay}T00:00:00.000Z`,
          now: new Date(`${activeDay}T12:00:00.000Z`),
          usedThisMonth: curMonthly,
        });

        return new Response(
          JSON.stringify({
            refunded: true,
            credit_model: "accumulating_daily_utc",
            daily_used: curDaily,
            daily_limit: isAdmin ? null : dLim,
            daily_remaining: isAdmin ? null : creditAfterRefund.availableCredits,
            monthly_used: curMonthly,
            monthly_limit: isAdmin ? null : creditAfterRefund.daysInMonth,
            monthly_remaining: isAdmin ? null : creditAfterRefund.availableCredits,
            earned_credits: isAdmin ? null : creditAfterRefund.earnedCredits,
            used_credits: curMonthly,
            available_credits: isAdmin ? null : creditAfterRefund.availableCredits,
            monthly_max_credits: creditAfterRefund.monthlyMaxCredits,
            days_in_month: creditAfterRefund.daysInMonth,
            usage_stats: {
              user_id: uid,
              ocr_used: user.ocr_used,
              ai_requests_used: user.ai_requests_used,
              usage_reset_date: user.usage_reset_date,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      user.ocr_used = Math.max(0, user.ocr_used - 1);
      return new Response(
        JSON.stringify({
          refunded: true,
          usage_stats: {
            user_id: uid,
            ocr_used: user.ocr_used,
            ai_requests_used: user.ai_requests_used,
            usage_reset_date: user.usage_reset_date,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // Mock Supabase RLS SELECT on public.feature_usage_logs
    if (url.startsWith(`${SUPABASE_URL}/rest/v1/feature_usage_logs`)) {
      const headers = new Headers(init?.headers);
      const token = (headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
      const uid = tokenToUserId.get(token);
      if (!uid || !users.has(uid)) {
        return new Response(JSON.stringify({ message: "JWT rejected" }), { status: 401 });
      }
      const parsed = new URL(url);
      const reqFilter = parsed.searchParams.get("request_id") || "";
      const reqId = reqFilter.startsWith("eq.") ? reqFilter.slice(3) : "";
      const log = usageLogs.get(`${uid}:${reqId}`);
      if (!log) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify([
          {
            request_id: log.request_id,
            status: log.refunded ? "refunded" : "completed",
            metadata: log.metadata || {},
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // Mock Gemini upstream API
    if (url.startsWith("https://generativelanguage.googleapis.com/")) {
      geminiCallsCount += 1;
      if (geminiDelayMs > 0) {
        await new Promise((r) => setTimeout(r, geminiDelayMs));
      }
      if (geminiMode === "fail_503") {
        return new Response(
          JSON.stringify({
            error: { code: 503, message: "Upstream model overloaded", status: "UNAVAILABLE" },
          }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        );
      }
      if (geminiMode === "timeout_504") {
        return new Response(
          JSON.stringify({
            error: { code: 504, message: "DEADLINE_EXCEEDED", status: "DEADLINE_EXCEEDED" },
          }),
          { status: 504, headers: { "Content-Type": "application/json" } }
        );
      }
      const receiptPayload = {
        merchantName: "Lidl",
        date: "2026-11-23",
        totalAmount: 12.5,
        currency: "€",
        items: [{ name: "Мляко Верея", price: 3.2, quantity: 1 }],
        notesFormatted: "1 x Мляко Верея - €3.20",
        rawText: "ЛИДЛ БЪЛГАРИЯ\nМляко Верея 3.20\nОБЩО 12.50",
        suggestedCategory: "храна",
      };
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify(receiptPayload) }] },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; detail: string }> = [];
  const runTest = async (id: number, name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      results.push({ id, name, status: "PASS", detail: "Verified" });
    } catch (err: any) {
      results.push({ id, name, status: "FAIL", detail: err?.message || String(err) });
    }
  };

  const makeOcrReq = (
    body: unknown,
    opts?: {
      token?: string;
      origin?: string;
      ip?: string;
      contentType?: string;
      rawBody?: string;
    }
  ) => {
    const headers: Record<string, string> = {};
    if (opts?.origin !== "") {
      headers.Origin = opts?.origin ?? ALLOWED_ORIGIN;
    }
    if (opts?.token) {
      headers.Authorization = opts.token.startsWith("Basic ")
        ? opts.token
        : `Bearer ${opts.token}`;
    }
    if (opts?.contentType !== "") {
      headers["Content-Type"] = opts?.contentType ?? "application/json";
    }
    headers["CF-Connecting-IP"] = opts?.ip ?? "203.0.113.10";

    return new Request("https://worker.example.com/api/ocr/receipt", {
      method: "POST",
      headers,
      body: opts?.rawBody !== undefined ? opts.rawBody : JSON.stringify(body),
    });
  };

  const validBody = (reqId: string) => ({
    request_id: reqId,
    mimeType: "image/jpeg",
    imageBase64: "AQIDBAUGBwgJCgsMDQ4P",
    ocrText: "LIDL\nОБЩО 12.50 EUR",
  });

  // TEST 1: Unauthenticated requests rejected with 401 before quota & Gemini
  await runTest(1, "Unauthenticated Requests Rejected (401)", async () => {
    resetMockDb();
    for (const badAuth of [undefined, "Basic dXNlcjpwYXNz", "Bearer   "]) {
      const req = new Request("https://worker.example.com/api/ocr/receipt", {
        method: "POST",
        headers: {
          Origin: ALLOWED_ORIGIN,
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.11",
          ...(badAuth ? { Authorization: badAuth } : {}),
        },
        body: JSON.stringify(validBody("req_unauth_1")),
      });
      const res = await worker.fetch(req, env);
      assert.equal(res.status, 401);
      const data = (await res.json()) as any;
      assert.equal(data.success, false);
      assert.equal(data.errorCode, "AUTH_REQUIRED");
    }
    assert.equal(rpcCallsCount, 0);
    assert.equal(geminiCallsCount, 0);
  });

  // TEST 2: Forged, alg=none, expired, wrong-issuer, tampered JWT rejected with 401
  await runTest(2, "Forged, Expired, Wrong-Issuer & alg=none JWT Rejected (401)", async () => {
    resetMockDb();
    const algNoneJwt = makeJwt(
      { sub: "user-1", exp: nowSec + 3600, iss: `${SUPABASE_URL}/auth/v1` },
      { alg: "none" }
    );
    const expiredJwt = makeJwt({
      sub: "user-1",
      exp: nowSec - 60,
      iss: `${SUPABASE_URL}/auth/v1`,
    });
    const wrongIssJwt = makeJwt({
      sub: "user-1",
      exp: nowSec + 3600,
      iss: "https://evil.supabase.co/auth/v1",
    });
    const forgedJwt = makeJwt(
      {
        sub: "user-forged",
        exp: nowSec + 3600,
        iss: `${SUPABASE_URL}/auth/v1`,
      },
      { alg: "HS256" },
      "forged-sig"
    );

    for (const [idx, tok] of [algNoneJwt, expiredJwt, wrongIssJwt, forgedJwt].entries()) {
      const res = await worker.fetch(
        makeOcrReq(validBody(`req_badjwt_${idx}`), {
          token: tok,
          ip: `203.0.113.${20 + idx}`,
        }),
        env
      );
      assert.equal(res.status, 401);
      const data = (await res.json()) as any;
      assert.equal(data.errorCode, "INVALID_TOKEN");
    }
    assert.equal(rpcCallsCount, 0);
    assert.equal(geminiCallsCount, 0);
  });

  // TEST 3: Spoofed client fields (user_id, plan, role, ocr_used) ignored
  await runTest(3, "Spoofed Client Plan/Role/User Fields Ignored", async () => {
    resetMockDb();
    const basicToken = registerUser({
      id: "user-basic-spoof",
      email: "basic@example.com",
      role: "USER",
      plan: "BASIC",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 86400_000).toISOString(),
    });
    const res = await worker.fetch(
      makeOcrReq(
        {
          ...validBody("req_spoof_1"),
          user_id: "user-admin-real",
          plan: "PREMIUM",
          role: "ADMIN",
          ocr_used: 0,
        },
        { token: basicToken }
      ),
      env
    );
    assert.equal(res.status, 403);
    const data = (await res.json()) as any;
    assert.equal(data.errorCode, "PLAN_RESTRICTED");
    assert.equal(geminiCallsCount, 0);
  });

  // TEST 4: BASIC plan rejected (403)
  await runTest(4, "BASIC Plan Rejected (403)", async () => {
    resetMockDb();
    const basicToken = registerUser({
      id: "user-basic",
      email: "basic2@example.com",
      role: "USER",
      plan: "BASIC",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 86400_000).toISOString(),
    });
    const res = await worker.fetch(
      makeOcrReq(validBody("req_basic_1"), { token: basicToken }),
      env
    );
    assert.equal(res.status, 403);
    const data = (await res.json()) as any;
    assert.equal(data.errorCode, "PLAN_RESTRICTED");
    assert.equal(data.message, "Receipt scanning is available with Plus or Premium.");
    assert.equal(geminiCallsCount, 0);
  });

  // TEST 5: TRIAL quota 10/10 succeeds, 11th blocked (429)
  await runTest(5, "TRIAL Quota 10/10 Allowed & 11th Blocked (429)", async () => {
    resetMockDb();
    const trialToken = registerUser({
      id: "user-trial",
      email: "trial@example.com",
      role: "USER",
      plan: "TRIAL",
      trial_end_date: new Date(Date.now() + 5 * 86400_000).toISOString(),
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 5 * 86400_000).toISOString(),
    });
    for (let i = 1; i <= 10; i++) {
      const res = await worker.fetch(
        makeOcrReq(validBody(`req_trial_${i}`), { token: trialToken }),
        env
      );
      assert.equal(res.status, 200, `Trial scan #${i} failed`);
      const d = (await res.json()) as any;
      assert.equal(d.success, true);
      assert.equal(d.usage.used, i);
      assert.equal(d.usage.limit, 10);
      assert.equal(d.usage.remaining, 10 - i);
    }
    const eleventh = await worker.fetch(
      makeOcrReq(validBody("req_trial_11"), { token: trialToken }),
      env
    );
    assert.equal(eleventh.status, 429);
    const blocked = (await eleventh.json()) as any;
    assert.equal(blocked.errorCode, "LIMIT_REACHED");
    assert.equal(blocked.message, "Your trial receipt scanning limit has been reached.");
    assert.equal(geminiCallsCount, 10);
    assert.equal(users.get("user-trial")!.ocr_used, 10);
  });

  // TEST 6: Expired TRIAL downgraded to BASIC rejected (403)
  await runTest(6, "Expired TRIAL Treated as BASIC & Rejected (403)", async () => {
    resetMockDb();
    const expiredTrialToken = registerUser({
      id: "user-expired-trial",
      email: "exp@example.com",
      role: "USER",
      plan: "TRIAL",
      trial_end_date: new Date(Date.now() - 3600_000).toISOString(),
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() - 3600_000).toISOString(),
    });
    const res = await worker.fetch(
      makeOcrReq(validBody("req_exp_trial_1"), { token: expiredTrialToken }),
      env
    );
    assert.equal(res.status, 403);
    const data = (await res.json()) as any;
    assert.equal(data.errorCode, "PLAN_RESTRICTED");
    assert.equal(geminiCallsCount, 0);
  });

  // TEST 7: PLUS plan 15/15 allowed & 16th blocked (429)
  await runTest(7, "PLUS Plan 15/15 Allowed & 16th Blocked (429)", async () => {
    resetMockDb();
    const plusToken = registerUser({
      id: "user-plus",
      email: "plus@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    for (let i = 1; i <= 15; i++) {
      const res = await worker.fetch(
        makeOcrReq(validBody(`req_plus_${i}`), { token: plusToken }),
        env
      );
      assert.equal(res.status, 200);
      const d = (await res.json()) as any;
      assert.equal(d.usage.used, i);
      assert.equal(d.usage.limit, 15);
      assert.equal(d.usage.remaining, 15 - i);
    }
    const sixteenth = await worker.fetch(
      makeOcrReq(validBody("req_plus_16"), { token: plusToken }),
      env
    );
    assert.equal(sixteenth.status, 429);
    const blocked = (await sixteenth.json()) as any;
    assert.equal(blocked.errorCode, "LIMIT_REACHED");
    assert.equal(blocked.message, "Monthly receipt scanning limit reached.");
    assert.equal(geminiCallsCount, 15);
  });

  // TEST 8: PREMIUM plan 100/100 limit enforced on 101st (429)
  await runTest(8, "PREMIUM Plan 100 Limit Enforced & 101st Blocked (429)", async () => {
    resetMockDb();
    const premToken = registerUser({
      id: "user-prem",
      email: "prem@example.com",
      role: "USER",
      plan: "PREMIUM",
      ocr_used: 99,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    const scan100 = await worker.fetch(
      makeOcrReq(validBody("req_prem_100"), { token: premToken }),
      env
    );
    assert.equal(scan100.status, 200);
    const ok = (await scan100.json()) as any;
    assert.equal(ok.usage.used, 100);
    assert.equal(ok.usage.remaining, 0);

    const scan101 = await worker.fetch(
      makeOcrReq(validBody("req_prem_101"), { token: premToken }),
      env
    );
    assert.equal(scan101.status, 429);
    assert.equal(geminiCallsCount, 1);
  });

  // TEST 9: ADMIN_UNRESTRICTED allowed above normal limits & audit logged
  await runTest(9, "ADMIN_UNRESTRICTED Unrestricted Access & Audit Logged", async () => {
    resetMockDb();
    const adminToken = registerUser({
      id: "user-admin",
      email: "admin@example.com",
      role: "ADMIN",
      plan: "BASIC",
      ocr_used: 250,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    const res = await worker.fetch(
      makeOcrReq(validBody("req_admin_1"), { token: adminToken }),
      env
    );
    assert.equal(res.status, 200);
    const d = (await res.json()) as any;
    assert.equal(d.success, true);
    assert.equal(d.usage.is_admin_unrestricted, true);
    assert.equal(d.usage.effective_entitlement, "ADMIN_UNRESTRICTED");
    assert.equal(d.usage.limit, null);
    assert.equal(d.usage.remaining, null);
    assert.equal(usageLogs.get("user-admin:req_admin_1")?.effective_entitlement, "ADMIN_UNRESTRICTED");
  });

  // TEST 10: Single-credit consumption without frontend double-counting
  await runTest(10, "Single-Credit Consumption Without Frontend Double Counting", async () => {
    resetMockDb();
    clearAuthenticatedEntitlementSession();
    localStore.clear();
    dispatchedEvents.length = 0;

    const uid = "user-single-credit";
    const resetDate = new Date(Date.now() + 20 * 86400_000).toISOString();
    const token = registerUser({
      id: uid,
      email: "single@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: resetDate,
    });

    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: {
        role: "USER",
        storedPlan: "PLUS",
        effectivePlan: "PLUS",
        effectiveEntitlement: "PLUS",
        isAdminUnrestricted: false,
        subscriptionStatus: "ACTIVE",
        trialUsed: false,
        trialStartDate: null,
        trialEndDate: null,
        trialDaysRemaining: 0,
        isTrialActive: false,
        isTrialExpired: false,
        canStartTrial: false,
        source: "supabase_db",
      },
      usageStats: {
        user_id: uid,
        ocr_used: 0,
        ai_requests_used: 0,
        usage_reset_date: resetDate,
      },
    });

    dispatchedEvents.length = 0;
    const scanRes = await worker.fetch(
      makeOcrReq(validBody("req_single_1"), { token }),
      env
    );
    assert.equal(scanRes.status, 200);
    const scanJson = (await scanRes.json()) as any;
    assert.equal(scanJson.usage.used, 1);

    // Frontend syncs server result -> MUST NOT fire FEATURE_USAGE_EVENT
    syncServerConsumedOcrUsage({
      specificUid: uid,
      ocrUsed: scanJson.usage.used,
      usageStats: scanJson.usage.usage_stats,
      requestId: "req_single_1",
      refunded: false,
      recordAnalytics: true,
    });
    // Repeat sync with same requestId -> analytics must still stay 1
    syncServerConsumedOcrUsage({
      specificUid: uid,
      ocrUsed: scanJson.usage.used,
      usageStats: scanJson.usage.usage_stats,
      requestId: "req_single_1",
      refunded: false,
      recordAnalytics: true,
    });

    assert.equal(
      dispatchedEvents.some((e) => e.type === FEATURE_USAGE_EVENT),
      false,
      "Frontend must never dispatch FEATURE_USAGE_EVENT after server-consumed OCR scan"
    );
    assert.equal(
      dispatchedEvents.some((e) => e.type === SERVER_USAGE_SYNCED_EVENT),
      true
    );
    assert.equal(
      dispatchedEvents.some((e) => e.type === SUBSCRIPTION_UPDATED_EVENT),
      true
    );
    assert.equal(checkOcrAccess(uid).used, 1);
    assert.equal(checkOcrAccess(uid).remaining, 14);
    assert.equal(users.get(uid)!.ocr_used, 1);
    assert.equal(rpcCallsCount, 1);
    assert.equal(getUserMonthlyAnalytics(uid)?.total_ocr_usage, 1);

    // Verify ScanReceiptModal keeps consumeOcrUsage gated strictly behind !hasSupabase
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/monthly/ScanReceiptModal.tsx"),
      "utf8"
    );
    assert.match(modalSource, /if \(!serverHandledQuota && !hasSupabase\) \{\s*consumeOcrUsage\(\);/);
  });

  // TEST 11: Duplicate request_id idempotency + conflict detection
  await runTest(11, "Duplicate request_id Idempotency & Conflict Detection", async () => {
    resetMockDb();
    const token = registerUser({
      id: "user-idem",
      email: "idem@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });

    const first = await worker.fetch(
      makeOcrReq(validBody("req_dup_1"), { token }),
      env
    );
    assert.equal(first.status, 200);
    assert.equal(geminiCallsCount, 1);
    assert.equal(users.get("user-idem")!.ocr_used, 1);

    // Identical retry -> cached 200 replay, 0 new RPC or Gemini calls
    const retry = await worker.fetch(
      makeOcrReq(validBody("req_dup_1"), { token }),
      env
    );
    assert.equal(retry.status, 200);
    const retryJson = (await retry.json()) as any;
    assert.equal(retryJson.idempotentReplay, true);
    assert.equal(geminiCallsCount, 1);
    assert.equal(users.get("user-idem")!.ocr_used, 1);

    // Same request_id with different receipt payload -> 409 conflict
    const mismatch = await worker.fetch(
      makeOcrReq(
        {
          request_id: "req_dup_1",
          mimeType: "image/jpeg",
          imageBase64: "RElGRkVSRU5USU1BR0U=",
        },
        { token }
      ),
      env
    );
    assert.equal(mismatch.status, 409);
    assert.equal(((await mismatch.json()) as any).errorCode, "REQUEST_ID_CONFLICT");
    assert.equal(geminiCallsCount, 1);

    // Simulate cold isolate where in-memory cache is cleared, DB RPC says idempotent_replay -> 409 DUPLICATE_REQUEST_ID (no duplicate Gemini!)
    resetWorkerState();
    const coldReplay = await worker.fetch(
      makeOcrReq(validBody("req_dup_1"), { token }),
      env
    );
    assert.equal(coldReplay.status, 409);
    assert.equal(((await coldReplay.json()) as any).errorCode, "DUPLICATE_REQUEST_ID");
    assert.equal(geminiCallsCount, 1);
    assert.equal(users.get("user-idem")!.ocr_used, 1);

    // Cold isolate (missing cache) + DIFFERENT payload using existing request_id -> MUST reject with 409 REQUEST_ID_CONFLICT
    resetWorkerState();
    const coldConflict = await worker.fetch(
      makeOcrReq(
        {
          request_id: "req_dup_1",
          mimeType: "image/jpeg",
          imageBase64: "RElGRkVSRU5USU1BR0U=",
        },
        { token }
      ),
      env
    );
    assert.equal(coldConflict.status, 409);
    assert.equal(((await coldConflict.json()) as any).errorCode, "REQUEST_ID_CONFLICT");
    assert.equal(geminiCallsCount, 1);

    // Full SHA-256 payload digest check: modifying only middle chars (>1KB) of payload must still reject as REQUEST_ID_CONFLICT
    const longPrefix = "A".repeat(700);
    const longSuffix = "Z".repeat(700);
    const largeRes1 = await worker.fetch(
      makeOcrReq(
        { request_id: "req_large_digest", mimeType: "image/jpeg", imageBase64: `${longPrefix}MMMM1111${longSuffix}` },
        { token }
      ),
      env
    );
    assert.equal(largeRes1.status, 200);
    assert.equal(geminiCallsCount, 2);

    resetWorkerState();
    const largeConflict = await worker.fetch(
      makeOcrReq(
        { request_id: "req_large_digest", mimeType: "image/jpeg", imageBase64: `${longPrefix}NNNN2222${longSuffix}` },
        { token }
      ),
      env
    );
    assert.equal(largeConflict.status, 409);
    assert.equal(((await largeConflict.json()) as any).errorCode, "REQUEST_ID_CONFLICT");
    assert.equal(geminiCallsCount, 2);
  });

  // TEST 12: Gemini failure triggers automatic quota refund
  await runTest(12, "Automatic Quota Refund on Gemini Upstream Failure", async () => {
    resetMockDb();
    const token = registerUser({
      id: "user-refund",
      email: "refund@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 2,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    geminiMode = "fail_503";

    const failed = await worker.fetch(
      makeOcrReq(validBody("req_fail_1"), { token }),
      env
    );
    assert.equal(failed.status, 503);
    const failJson = (await failed.json()) as any;
    assert.equal(failJson.success, false);
    assert.equal(failJson.refunded, true);
    assert.equal(failJson.usage.used, 2);
    assert.equal(failJson.usage.refunded, true);
    assert.equal(refundCallsCount, 1);
    assert.equal(users.get("user-refund")!.ocr_used, 2);

    // Retry with new request_id and healthy Gemini -> succeeds cleanly, ocr_used = 3
    geminiMode = "success";
    const ok = await worker.fetch(
      makeOcrReq(validBody("req_retry_ok"), { token }),
      env
    );
    assert.equal(ok.status, 200);
    assert.equal(users.get("user-refund")!.ocr_used, 3);
  });

  // TEST 13: No refund called on Gemini success
  await runTest(13, "No Refund Triggered When Gemini Succeeds", async () => {
    resetMockDb();
    const token = registerUser({
      id: "user-norefund",
      email: "norefund@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    const res = await worker.fetch(
      makeOcrReq(validBody("req_ok_1"), { token }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(refundCallsCount, 0);
    assert.equal(users.get("user-norefund")!.ocr_used, 1);
  });

  // TEST 14: Request validation rejects malformed/oversized/wrong-type inputs before quota & Gemini
  await runTest(14, "Request Validation Before Quota RPC & Gemini (400/413/415)", async () => {
    resetMockDb();
    const token = registerUser({
      id: "user-val",
      email: "val@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });

    const wrongType = await worker.fetch(
      makeOcrReq({}, { token, contentType: "text/plain", rawBody: "hello" }),
      env
    );
    assert.equal(wrongType.status, 415);

    const invalidJson = await worker.fetch(
      makeOcrReq({}, { token, rawBody: "{bad json" }),
      env
    );
    assert.equal(invalidJson.status, 400);

    const emptyPayload = await worker.fetch(
      makeOcrReq({ request_id: "req_empty_1" }, { token }),
      env
    );
    assert.equal(emptyPayload.status, 400);

    const badMime = await worker.fetch(
      makeOcrReq(
        { request_id: "req_svg_1", mimeType: "image/svg+xml", ocrText: "test" },
        { token }
      ),
      env
    );
    assert.equal(badMime.status, 400);

    const badReqId = await worker.fetch(
      makeOcrReq({ request_id: "bad id!!", ocrText: "test" }, { token }),
      env
    );
    assert.equal(badReqId.status, 400);

    const hugeBase64 = "A".repeat(6 * 1024 * 1024 + 50);
    const oversized = await worker.fetch(
      makeOcrReq({ request_id: "req_big_1", imageBase64: hugeBase64 }, { token }),
      env
    );
    assert.equal(oversized.status, 413);

    assert.equal(rpcCallsCount, 0);
    assert.equal(geminiCallsCount, 0);
  });

  // TEST 15: CORS Origin enforcement + Sanitized Health Endpoint + Express Routes Check
  await runTest(15, "Strict CORS Enforcement & Sanitized /api/ocr/health", async () => {
    resetMockDb();
    const evilPreflight = await worker.fetch(
      new Request("https://worker.example.com/api/ocr/receipt", {
        method: "OPTIONS",
        headers: { Origin: "https://evil.attacker.com" },
      }),
      env
    );
    assert.equal(evilPreflight.status, 403);
    assert.equal(evilPreflight.headers.get("Access-Control-Allow-Origin"), null);

    const goodPreflight = await worker.fetch(
      new Request("https://worker.example.com/api/ocr/receipt", {
        method: "OPTIONS",
        headers: { Origin: ALLOWED_ORIGIN },
      }),
      env
    );
    assert.equal(goodPreflight.status, 204);
    assert.equal(goodPreflight.headers.get("Access-Control-Allow-Origin"), ALLOWED_ORIGIN);
    assert.equal(
      goodPreflight.headers.get("Access-Control-Allow-Headers"),
      "Authorization, Content-Type, Accept"
    );

    const evilPost = await worker.fetch(
      makeOcrReq(validBody("req_cors_evil"), { origin: "https://evil.attacker.com" }),
      env
    );
    assert.equal(evilPost.status, 403);
    assert.equal(evilPost.headers.get("Access-Control-Allow-Origin"), null);

    const health = await worker.fetch(
      new Request("https://worker.example.com/api/ocr/health", {
        method: "GET",
        headers: { Origin: ALLOWED_ORIGIN },
      }),
      env
    );
    assert.equal(health.status, 200);
    const healthJson = (await health.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(healthJson).sort(), ["ok", "service", "status"]);
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.service, "budget-force-ocr");
    assert.equal(healthJson.status, "healthy");

    // Verify Express server/routes.ts also strips health telemetry and enforces auth
    const routesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/routes.ts"),
      "utf8"
    );
    assert.equal(/recentRequestLogs|requestHeadersSeen|workerResponseHeaders/.test(routesSrc), false);
    assert.match(routesSrc, /check_and_consume_feature_usage/);
    assert.match(routesSrc, /service_refund_feature_usage/);
  });

  // TEST 16: Concurrency race condition (14/15 -> max 1 succeeds) + Brute-force auth throttle
  await runTest(16, "Concurrency Race Protection (14/15) & Auth Brute-Force Throttle", async () => {
    resetMockDb();
    const token = registerUser({
      id: "user-race",
      email: "race@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 14,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    geminiDelayMs = 20;

    const parallelResponses = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        worker.fetch(
          makeOcrReq(validBody(`req_race_${n}`), {
            token,
            ip: `198.51.100.${n}`,
          }),
          env
        )
      )
    );
    const statuses = parallelResponses.map((r) => r.status);
    const okCount = statuses.filter((s) => s === 200).length;
    assert.equal(okCount, 1, `Expected max 1 winner at 14/15, got statuses: ${statuses.join(",")}`);
    assert.equal(users.get("user-race")!.ocr_used, 15);
    assert.equal(geminiCallsCount, 1);

    // Brute-force auth failures from one IP -> throttled with 429 on 11th request
    for (let i = 1; i <= 10; i++) {
      const r = await worker.fetch(
        makeOcrReq(validBody(`req_bf_${i}`), { ip: "192.0.2.77" }),
        env
      );
      assert.equal(r.status, 401);
    }
    const throttled = await worker.fetch(
      makeOcrReq(validBody("req_bf_11"), { ip: "192.0.2.77" }),
      env
    );
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get("Retry-After") || "0") >= 1);
  });

  // TEST 17: OCR Freeze Policy & 6-Receipt Parser Regression Check
  await runTest(17, "OCR Freeze Integrity & 6-Receipt Regression Verification", async () => {
    // 1. Verify frozen OCR files are intact and preserve all engine exports/prompts
    const frozenPaths = [
      "shared/receiptOcrGemini.ts",
      "client/src/utils/receiptParser.ts",
      "client/src/utils/tesseractOcr.ts",
      "client/src/components/monthly/ReceiptItemsEditor.tsx",
    ];
    for (const rel of frozenPaths) {
      assert.equal(fs.existsSync(path.resolve(process.cwd(), rel)), true, `Missing ${rel}`);
    }
    const geminiOcrMod = await import("../shared/receiptOcrGemini");
    assert.ok(Array.isArray(geminiOcrMod.GEMINI_RECEIPT_MODELS) && geminiOcrMod.GEMINI_RECEIPT_MODELS.length >= 10);
    assert.equal(typeof geminiOcrMod.analyzeReceiptWithGemini, "function");

    // 2. Verify deterministic parsing across all 6 representative receipts
    const fixtures = [
      {
        label: "Lexi",
        text: "ЛЕКСИ ФУУДС ЕООД\nКАСОВА БЕЛЕЖКА\n1 x Кисело мляко Боженци 1.45\n1 x Хляб Добруджа 1.85\n23-11-2026 13:12:08\nОБЩО EUR 3.30",
        expectedTotal: 3.3,
        expectedMinItems: 2,
      },
      {
        label: "Lidl",
        text: "LIDL БЪЛГАРИЯ\n2.000 x 1.50\nБанани 3.00 Б\nВода 1.20 Б\nОБЩО 4.20 €\n05.12.2026 10:15",
        expectedTotal: 4.2,
        expectedMinItems: 2,
      },
      {
        label: "Triumph",
        text: "TRIUMPH INTERNATIONAL\nСутиен Amourette 45.00 А\nОтстъпка -9.00\nЗА ПЛАЩАНЕ 36.00 EUR\n11.12.2026 16:40",
        expectedTotal: 36.0,
        expectedMinItems: 1,
      },
      {
        label: "Shampoo/Cinnamon",
        text: "DM DROGERIE MARKT\nШампоан 5.50\nКанела цейлонска 2.40\nОБЩО 7.90 EUR\nАртикули: 2\n10.12.2026 12:00",
        expectedTotal: 7.9,
        expectedMinItems: 2,
      },
      {
        label: "Bate Koce",
        text: "БАТЕ КОЦЕ ЕООД\nСкара микс 14.50\nСалата Шопска 6.50\nОБЩО: 21.00 EUR\n12.12.2026 19:22",
        expectedTotal: 21.0,
        expectedMinItems: 2,
      },
      {
        label: "7 DAYS MAX",
        text: "ФАНТАСТИКО\n7 DAYS MAX Кроасан 1.65\nЕспресо 1.35\nОБЩО EUR 3.00\n13.12.2026 08:45",
        expectedTotal: 3.0,
        expectedMinItems: 2,
      },
    ];

    for (const fx of fixtures) {
      const parsed = parseReceiptTextLocally(fx.text);
      assert.ok(
        Math.abs(parsed.totalAmount - fx.expectedTotal) <= 0.05,
        `${fx.label} total mismatch: expected ${fx.expectedTotal}, got ${parsed.totalAmount}`
      );
      assert.ok(
        parsed.items.length >= fx.expectedMinItems,
        `${fx.label} item count too low: got ${parsed.items.length}`
      );
      const qtyRec = reconcileReceiptItemQuantities(
        parsed.items.map((it) => ({
          name: it.name,
          price: it.price,
          quantity: it.quantity || 1,
        })),
        fx.text,
        parsed.items
      );
      const discRec = reconcileReceiptLevelDiscounts(
        qtyRec,
        parsed.totalAmount,
        fx.text,
        parsed.currency
      );
      const validation = validateReceiptTotals(
        discRec.items,
        parsed.totalAmount,
        parsed.expectedItemsCount,
        0,
        parsed.currency
      );
      const notes = formatReceiptNotes(discRec.items, parsed.currency);
      assert.ok(notes.length > 0, `${fx.label} notesFormatted empty`);
      assert.ok(validation.receiptTotal > 0, `${fx.label} validation total missing`);
    }
  });

  // TEST 18: Concurrent Duplicate request_id Across Separate Worker Isolates
  await runTest(18, "Concurrent Duplicate request_id Across Separate Worker Isolates", async () => {
    resetMockDb();
    const token = registerUser({
      id: "user-cross-isolate",
      email: "cross@example.com",
      role: "USER",
      plan: "PLUS",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    geminiDelayMs = 40;

    // Fire Isolate A request
    const p1 = worker.fetch(
      makeOcrReq(validBody("req_concurrent_cross"), { token, ip: "198.51.100.41" }),
      env
    );
    // Clear isolate-local memory to force Isolate B execution concurrently while Isolate A is still running
    await new Promise((r) => setTimeout(r, 10));
    resetWorkerState();

    const p2 = worker.fetch(
      makeOcrReq(validBody("req_concurrent_cross"), { token, ip: "198.51.100.42" }),
      env
    );
    const p3 = worker.fetch(
      makeOcrReq(
        { request_id: "req_concurrent_cross", mimeType: "image/jpeg", imageBase64: "RElGRkVSRU5UUEFZTE9BRA==" },
        { token, ip: "198.51.100.43" }
      ),
      env
    );

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 409);
    assert.equal(((await r2.json()) as any).errorCode, "DUPLICATE_REQUEST_ID");
    assert.equal(r3.status, 409);
    assert.equal(((await r3.json()) as any).errorCode, "REQUEST_ID_CONFLICT");
    assert.equal(users.get("user-cross-isolate")!.ocr_used, 1);
    assert.equal(geminiCallsCount, 1);
  });

  // TEST 19: Distributed Rate Limiting Bindings Across Isolates + Wrangler Config & Secret Guard
  await runTest(19, "Distributed Rate Limiting Across Isolates & Wrangler Secret/Config Sync", async () => {
    resetMockDb();
    const createSharedLimiter = (maxCount: number) => {
      const counts = new Map<string, number>();
      return {
        async limit({ key }: { key: string }) {
          const next = (counts.get(key) || 0) + 1;
          counts.set(key, next);
          return { success: next <= maxCount };
        },
      };
    };

    const distributedEnv = {
      ...env,
      OCR_IP_RATE_LIMITER: createSharedLimiter(30),
      OCR_RATE_LIMITER: createSharedLimiter(20),
    };

    const userToken = registerUser({
      id: "user-dist-rl",
      email: "rl@example.com",
      role: "ADMIN",
      plan: "PREMIUM",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });

    // 20 requests across different isolates AND different IPs hit per-user limit on 21st
    for (let i = 1; i <= 20; i++) {
      resetWorkerState();
      const res = await worker.fetch(
        makeOcrReq(validBody(`req_dist_user_${i}`), {
          token: userToken,
          ip: `203.0.114.${i}`,
        }),
        distributedEnv
      );
      assert.equal(res.status, 200, `User request #${i} should pass`);
    }
    resetWorkerState();
    const blockedUserReq = await worker.fetch(
      makeOcrReq(validBody("req_dist_user_21"), {
        token: userToken,
        ip: "203.0.114.200",
      }),
      distributedEnv
    );
    assert.equal(blockedUserReq.status, 429);
    assert.equal(((await blockedUserReq.json()) as any).errorCode, "RATE_LIMIT_EXCEEDED");

    // Per-IP 30/min across different isolates and different users -> 31st hits 429
    for (let i = 1; i <= 30; i++) {
      resetWorkerState();
      const tok = registerUser({
        id: `user-ip-rl-${i}`,
        email: `iprl${i}@example.com`,
        role: "ADMIN",
        plan: "PREMIUM",
        ocr_used: 0,
        ai_requests_used: 0,
        usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
      });
      const res = await worker.fetch(
        makeOcrReq(validBody(`req_dist_ip_${i}`), {
          token: tok,
          ip: "198.51.100.99",
        }),
        distributedEnv
      );
      assert.equal(res.status, 200, `IP request #${i} should pass`);
    }
    resetWorkerState();
    const tok31 = registerUser({
      id: "user-ip-rl-31",
      email: "iprl31@example.com",
      role: "ADMIN",
      plan: "PREMIUM",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
    const blockedIpReq = await worker.fetch(
      makeOcrReq(validBody("req_dist_ip_31"), {
        token: tok31,
        ip: "198.51.100.99",
      }),
      distributedEnv
    );
    assert.equal(blockedIpReq.status, 429);
    assert.equal(((await blockedIpReq.json()) as any).errorCode, "RATE_LIMIT_EXCEEDED");

    // Verify wrangler.toml configuration synchronization and zero secrets
    const wranglerRaw = fs.readFileSync(
      path.resolve(process.cwd(), "cloudflare-worker/wrangler.toml"),
      "utf8"
    );
    const wranglerNonComment = wranglerRaw
      .split(/\r?\n/)
      .filter((ln) => !ln.trim().startsWith("#"))
      .join("\n");
    assert.equal((wranglerNonComment.match(/^\[vars\]/gm) || []).length, 1);
    assert.match(wranglerNonComment, /ALLOWED_ORIGIN = "https:\/\/vasilvarshilov\.github\.io"/);
    assert.match(wranglerNonComment, /SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Z3_VmrEW4h8xMElhWa8Bvw_jaGpeEmN"/);
    assert.match(wranglerNonComment, /SUPABASE_URL = "https:\/\/hktgmelzlpzhmlurhzwu\.supabase\.co"/);
    assert.match(wranglerNonComment, /name = "OCR_IP_RATE_LIMITER"/);
    assert.match(wranglerNonComment, /name = "OCR_RATE_LIMITER"/);
    assert.equal(
      /GEMINI_API_KEY\s*=|AIza[0-9A-Za-z_-]{15,}|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/i.test(
        wranglerNonComment
      ),
      false
    );
  });

  // TEST 20: Accumulating Daily OCR Credits + Multiple Same-Day Scans + Exact-Bucket Refunds + Isolated usage_stats
  await runTest(20, "Accumulating Daily OCR Credits, Multiple Same-Day Scans, Isolated usage_stats & Cross-Boundary Refund", async () => {
    resetMockDb();
    mockFreeCommunityMode = true;
    mockCommunityDailyLimit = 1;
    mockCommunityMonthlyLimit = 31;
    mockGlobalDailyLimit = 100;
    mockGlobalMonthlyLimit = 2000;
    mockUtcDayOverride = "2026-12-15";
    mockUtcMonthOverride = "2026-12";

    // Basic user registered Dec 14 -> on Dec 15 earned = 2 credits; commercial ocr_used = 4 preserved
    const basicTok = registerUser({
      id: "user-community-basic",
      email: "comm@example.com",
      role: "USER",
      plan: "BASIC",
      ocr_used: 4,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
      created_at: "2026-12-14T00:00:00.000Z",
      community_daily_used: 0,
      community_monthly_used: 0,
    });

    // 1st scan today succeeds & increments ONLY community counters, NEVER usage_stats.ocr_used
    const scan1 = await worker.fetch(
      makeOcrReq(validBody("req_comm_day1"), { token: basicTok, ip: "203.0.115.10" }),
      env
    );
    assert.equal(scan1.status, 200);
    const body1 = (await scan1.json()) as any;
    assert.equal(body1.usage.free_community_mode, true);
    assert.equal(body1.usage.daily_used, 1);
    assert.equal(body1.usage.earned_credits, 2);
    assert.equal(body1.usage.available_credits, 1);
    assert.equal(body1.usage.monthly_used, 1);
    assert.equal(body1.usage.monthly_max_credits, 31);
    assert.equal(body1.usage.usage_stats.ocr_used, 4);
    assert.equal(geminiCallsCount, 1);

    // 2nd scan on the SAME UTC day also succeeds because 1 accumulated credit remains!
    const scan2 = await worker.fetch(
      makeOcrReq(validBody("req_comm_day2"), { token: basicTok, ip: "203.0.115.10" }),
      env
    );
    assert.equal(scan2.status, 200);
    const body2 = (await scan2.json()) as any;
    assert.equal(body2.usage.daily_used, 2);
    assert.equal(body2.usage.monthly_used, 2);
    assert.equal(body2.usage.available_credits, 0);
    assert.equal(geminiCallsCount, 2);

    // 3rd scan on the same day blocked with 429 NO_CREDITS_REMAINING and exact user message
    const scan3 = await worker.fetch(
      makeOcrReq(validBody("req_comm_day3"), { token: basicTok, ip: "203.0.115.10" }),
      env
    );
    assert.equal(scan3.status, 429);
    const body3 = (await scan3.json()) as any;
    assert.equal(body3.errorCode, "NO_CREDITS_REMAINING");
    assert.equal(body3.errorCategory, "technical_quota");
    assert.equal(
      body3.message,
      "You have used all your available receipt scans. Your next free scan will become available tomorrow."
    );
    assert.equal(geminiCallsCount, 2);

    // User registered Dec 1 with monthly=15 on Dec 15 (0 available) blocked -> 429 NO_CREDITS_REMAINING
    const exhaustedTok = registerUser({
      id: "user-community-monthly-max",
      email: "comm-month@example.com",
      role: "USER",
      plan: "BASIC",
      ocr_used: 2,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
      created_at: "2026-12-01T00:00:00.000Z",
      community_daily_used: 0,
      community_monthly_used: 15,
    });
    const scanMonthly = await worker.fetch(
      makeOcrReq(validBody("req_comm_month31"), { token: exhaustedTok, ip: "203.0.115.14" }),
      env
    );
    assert.equal(scanMonthly.status, 429);
    const bodyMonthly = (await scanMonthly.json()) as any;
    assert.equal(bodyMonthly.errorCode, "NO_CREDITS_REMAINING");
    assert.equal(bodyMonthly.errorCategory, "technical_quota");
    assert.equal(geminiCallsCount, 2);

    // Gemini failure in Community Mode refunds original day/month & global buckets cleanly without touching commercial ocr_used
    const refundTok = registerUser({
      id: "user-community-refund",
      email: "comm-refund@example.com",
      role: "USER",
      plan: "BASIC",
      ocr_used: 7,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
      created_at: "2026-12-01T00:00:00.000Z",
      community_daily_used: 0,
      community_monthly_used: 5,
    });
    geminiMode = "fail_503";
    const failScan = await worker.fetch(
      makeOcrReq(validBody("req_comm_fail_refund"), { token: refundTok, ip: "203.0.115.15" }),
      env
    );
    assert.equal(failScan.status, 503);
    const failBody = (await failScan.json()) as any;
    assert.equal(failBody.refunded, true);
    assert.equal(failBody.usage.daily_used, 0);
    assert.equal(failBody.usage.monthly_used, 5);
    assert.equal(failBody.usage.available_credits, 10);
    assert.equal(failBody.usage.usage_stats.ocr_used, 7);
    // Global counters also restored back to 2 (from the 2 successful scans earlier)
    assert.equal(globalDailyBuckets.get("2026-12-15"), 2);
    assert.equal(globalMonthlyBuckets.get("2026-12"), 2);

    // Retrying with a new request_id and healthy Gemini now succeeds cleanly!
    geminiMode = "success";
    const retryScan = await worker.fetch(
      makeOcrReq(validBody("req_comm_retry_ok"), { token: refundTok, ip: "203.0.115.15" }),
      env
    );
    assert.equal(retryScan.status, 200);
    const retryBody = (await retryScan.json()) as any;
    assert.equal(retryBody.usage.daily_used, 1);
    assert.equal(retryBody.usage.monthly_used, 6);
    assert.equal(retryBody.usage.available_credits, 9);
    assert.equal(retryBody.usage.usage_stats.ocr_used, 7);
  });

  // TEST 21: Admin Exemptions & Unbypassable Global Daily/Monthly & Emergency Guards
  await runTest(21, "Admin Per-User Exemption vs Unbypassable Global & Emergency Guardrails", async () => {
    resetMockDb();
    mockFreeCommunityMode = true;
    mockCommunityDailyLimit = 1;
    mockCommunityMonthlyLimit = 31;
    mockGlobalDailyLimit = 100;
    mockGlobalMonthlyLimit = 2000;
    mockUtcDayOverride = "2026-12-15";
    mockUtcMonthOverride = "2026-12";

    const adminTok = registerUser({
      id: "user-community-admin",
      email: "admin-comm@example.com",
      role: "ADMIN",
      plan: "PREMIUM",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
      created_at: "2026-12-15T00:00:00.000Z",
    });
    const freshUserTok = registerUser({
      id: "user-community-fresh",
      email: "fresh-comm@example.com",
      role: "USER",
      plan: "BASIC",
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: new Date(Date.now() + 20 * 86400_000).toISOString(),
      created_at: "2026-12-15T00:00:00.000Z",
    });

    // Admin registered today still bypasses personal accumulating credit count (1 credit earned, 2 scans allowed)
    const adminScan1 = await worker.fetch(
      makeOcrReq(validBody("req_admin_1"), { token: adminTok, ip: "203.0.115.11" }),
      env
    );
    const adminScan2 = await worker.fetch(
      makeOcrReq(validBody("req_admin_2"), { token: adminTok, ip: "203.0.115.11" }),
      env
    );
    assert.equal(adminScan1.status, 200);
    assert.equal(adminScan2.status, 200);
    assert.equal(geminiCallsCount, 2);

    // Emergency stop fails closed with 503 OCR_SERVICE_DISABLED even for Admin
    mockOcrEmergencyStop = true;
    const stopRes = await worker.fetch(
      makeOcrReq(validBody("req_comm_stop"), { token: adminTok, ip: "203.0.115.11" }),
      env
    );
    assert.equal(stopRes.status, 503);
    assert.equal(((await stopRes.json()) as any).errorCode, "OCR_SERVICE_DISABLED");

    // Missing config fails closed with 503 OCR_CONFIG_UNAVAILABLE even for Admin
    mockOcrEmergencyStop = false;
    mockOcrConfigUnavailable = true;
    const cfgRes = await worker.fetch(
      makeOcrReq(validBody("req_comm_noconfig"), { token: adminTok, ip: "203.0.115.12" }),
      env
    );
    assert.equal(cfgRes.status, 503);
    assert.equal(((await cfgRes.json()) as any).errorCode, "OCR_CONFIG_UNAVAILABLE");

    // Global daily cap (100) blocks BOTH regular users AND ADMIN_UNRESTRICTED with exact capacity message
    mockOcrConfigUnavailable = false;
    globalDailyBuckets.set("2026-12-15", 100);
    const globalDailyUserRes = await worker.fetch(
      makeOcrReq(validBody("req_comm_gd_user"), { token: freshUserTok, ip: "203.0.115.13" }),
      env
    );
    assert.equal(globalDailyUserRes.status, 429);
    const globalDailyUserJson = (await globalDailyUserRes.json()) as any;
    assert.equal(globalDailyUserJson.errorCode, "GLOBAL_DAILY_LIMIT_REACHED");
    assert.equal(
      globalDailyUserJson.message,
      "Receipt scanning is temporarily unavailable due to high demand."
    );

    const globalDailyAdminRes = await worker.fetch(
      makeOcrReq(validBody("req_comm_gd_admin"), { token: adminTok, ip: "203.0.115.11" }),
      env
    );
    assert.equal(globalDailyAdminRes.status, 429);
    const globalDailyAdminJson = (await globalDailyAdminRes.json()) as any;
    assert.equal(globalDailyAdminJson.errorCode, "GLOBAL_DAILY_LIMIT_REACHED");
    assert.equal(
      globalDailyAdminJson.message,
      "Receipt scanning is temporarily unavailable due to high demand."
    );

    // Global monthly cap (2000) blocks BOTH regular users AND ADMIN_UNRESTRICTED with exact capacity message
    globalDailyBuckets.set("2026-12-15", 0);
    globalMonthlyBuckets.set("2026-12", 2000);
    const globalMonthlyUserRes = await worker.fetch(
      makeOcrReq(validBody("req_comm_gm_user"), { token: freshUserTok, ip: "203.0.115.16" }),
      env
    );
    assert.equal(globalMonthlyUserRes.status, 429);
    const globalMonthlyUserJson = (await globalMonthlyUserRes.json()) as any;
    assert.equal(globalMonthlyUserJson.errorCode, "GLOBAL_MONTHLY_LIMIT_REACHED");
    assert.equal(
      globalMonthlyUserJson.message,
      "Receipt scanning is temporarily unavailable due to high demand."
    );

    const globalMonthlyAdminRes = await worker.fetch(
      makeOcrReq(validBody("req_comm_gm_admin"), { token: adminTok, ip: "203.0.115.11" }),
      env
    );
    assert.equal(globalMonthlyAdminRes.status, 429);
    assert.equal(((await globalMonthlyAdminRes.json()) as any).errorCode, "GLOBAL_MONTHLY_LIMIT_REACHED");
    assert.equal(geminiCallsCount, 2);
  });

  globalThis.fetch = originalFetch;

  console.log("=== Worker Security, Quota & OCR Regression Verification ===");
  for (const r of results) {
    console.log(`[${r.status}] Test ${r.id}: ${r.name} — ${r.detail}`);
  }
  const failed = results.filter((r) => r.status === "FAIL");
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

runVerification().catch((err) => {
  console.error("Verification crashed:", err);
  process.exitCode = 1;
});
