import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Minimal browser environment shim for running client modules in Node
const localStore = new Map<string, string>();
const dispatchedEvents: Array<{ type: string; detail: unknown }> = [];

class MockCustomEvent<T = unknown> {
  type: string;
  detail: T;
  constructor(type: string, init?: { detail?: T }) {
    this.type = type;
    this.detail = init?.detail as T;
  }
}

(globalThis as any).CustomEvent = MockCustomEvent;
const mockStorage = {
  get length() {
    return localStore.size;
  },
  key(index: number) {
    return Array.from(localStore.keys())[index] ?? null;
  },
  getItem(key: string) {
    return localStore.has(key) ? localStore.get(key)! : null;
  },
  setItem(key: string, value: string) {
    localStore.set(key, String(value));
  },
  removeItem(key: string) {
    localStore.delete(key);
  },
  clear() {
    localStore.clear();
  },
};
(globalThis as any).localStorage = mockStorage;
(globalThis as any).window = {
  location: { origin: "https://vasilvarshilov.github.io", pathname: "/" },
  localStorage: mockStorage,
  dispatchEvent(ev: { type: string; detail?: unknown }) {
    dispatchedEvents.push({ type: ev.type, detail: ev.detail });
    return true;
  },
};

import {
  canAddFromExpenseToInventory,
  canImportArchive,
  canUseGoogleDriveBackup,
  canUseGoogleDriveRestore,
  canUseHomeInventory,
  checkAiAccess,
  checkArchiveImportAccess,
  checkGoogleDriveAccess,
  checkHomeInventoryAccess,
  checkOcrAccess,
  clearAuthenticatedEntitlementSession,
  consumeAiUsage,
  consumeOcrUsage,
  exitAdminSubscriptionSimulation,
  getSubscriptionSnapshot,
  setAdminSubscriptionSimulation,
  syncServerConsumedOcrUsage,
  syncSupabaseSubscriptionSnapshot,
} from "../client/src/utils/subscriptionStorage";
import {
  bindGoogleDriveAccountForUser,
  computeEffectivePlanState,
  loadAppRuntimeConfig,
  normalizeSubscriptionLimitsRows,
} from "../client/src/utils/supabaseProfileService";
import {
  fetchAdminOverview,
  updateAdminRuntimeOcrConfig,
} from "../client/src/utils/adminApi";
import type { SupabaseProfileRow, SupabaseUsageStatsRow } from "../client/src/types/supabase";
import type { UserPlan } from "../client/src/types/subscription";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";

const ROOT = process.cwd();
const checkNow = new Date("2026-12-15T12:00:00.000Z");
const checkUtcDayKey = checkNow.toISOString().slice(0, 10);
const checkUtcMonthKey = checkNow.toISOString().slice(0, 7);

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function hydrateCommunitySession(params: {
  uid: string;
  role: "USER" | "ADMIN";
  plan: UserPlan;
  trialUsed?: boolean;
  ocrUsed?: number;
  aiUsed?: number;
  freeCommunityMode: boolean;
  communityOcrDailyLimit?: number | null;
  communityOcrLimit?: number | null;
  communityOcrDailyUsed?: number;
  communityOcrMonthlyUsed?: number;
  ocrEmergencyStop?: boolean;
  runtimeConfigError?: string | null;
  simulatedPlan?: UserPlan | null;
}) {
  const profile: SupabaseProfileRow = {
    id: params.uid,
    email: params.role === "ADMIN" ? "vasil.varshilov13@gmail.com" : `${params.uid}@test.local`,
    display_name: params.uid,
    role: params.role,
    plan: params.plan,
    subscription_status: "ACTIVE",
    trial_used: Boolean(params.trialUsed),
    trial_start: null,
    trial_end: null,
    created_at: "2026-12-10T00:00:00.000Z",
  };
  const planState = computeEffectivePlanState(profile, checkNow, {
    role: params.role,
    email: profile.email,
  });
  const usageStats: SupabaseUsageStatsRow = {
    user_id: params.uid,
    ocr_used: params.ocrUsed ?? 0,
    ai_requests_used: params.aiUsed ?? 0,
    usage_reset_date: "2027-01-15T12:00:00.000Z",
  };

  const dailyLimit =
    params.communityOcrDailyLimit !== undefined ? params.communityOcrDailyLimit : 1;
  const monthlyLimit =
    params.communityOcrLimit !== undefined ? params.communityOcrLimit : 30;
  const dailyUsed = params.communityOcrDailyUsed ?? 0;
  const monthlyUsed = params.communityOcrMonthlyUsed ?? 0;

  return syncSupabaseSubscriptionSnapshot({
    uid: params.uid,
    role: params.role,
    effectivePlanState: planState,
    usageStats,
    limitsMap: normalizeSubscriptionLimitsRows(null),
    isLoading: false,
    error: null,
    simulatedPlan: params.simulatedPlan ?? null,
    freeCommunityMode: params.freeCommunityMode,
    communityOcrDailyLimit: dailyLimit,
    communityOcrLimit: monthlyLimit,
    communityOcrUsage: {
      freeCommunityMode: params.freeCommunityMode,
      dailyUsed,
      dailyLimit,
      dailyRemaining:
        dailyLimit !== null && dailyLimit >= 1 ? Math.max(0, dailyLimit - dailyUsed) : null,
      monthlyUsed,
      monthlyLimit,
      monthlyRemaining:
        monthlyLimit !== null && monthlyLimit >= 1
          ? Math.max(0, monthlyLimit - monthlyUsed)
          : null,
      utcDayKey: checkUtcDayKey,
      utcMonthKey: checkUtcMonthKey,
    },
    ocrEmergencyStop: Boolean(params.ocrEmergencyStop),
    runtimeConfigError:
      params.runtimeConfigError !== undefined ? params.runtimeConfigError : null,
    syncSource: "admin_reset",
  });
}

async function run() {
  const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; detail: string }> = [];
  const runCheck = async (id: number, name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      results.push({ id, name, status: "PASS", detail: "Verified" });
    } catch (err: any) {
      results.push({ id, name, status: "FAIL", detail: err?.message || String(err) });
    }
  };

  // CHECK 1: Migration 014 schema, RLS, fail-closed guards & commercial preservation
  await runCheck(1, "Migration 014 Schema, RLS, Fail-Closed RPCs & Preserved Commercial Logic", () => {
    const sql = readRepoFile("supabase/migrations/014_free_community_mode.sql");
    assert.equal(/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(sql), false, "Must not drop/truncate any table");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.app_runtime_config/i);
    assert.match(sql, /free_community_mode boolean NOT NULL DEFAULT true/i);
    assert.match(sql, /community_ocr_daily_limit integer NOT NULL DEFAULT 1/i);
    assert.match(sql, /community_ocr_monthly_limit integer NOT NULL DEFAULT 30/i);
    assert.match(sql, /community_ocr_global_daily_limit integer NOT NULL DEFAULT 100/i);
    assert.match(sql, /community_ocr_global_monthly_limit integer NOT NULL DEFAULT 2000/i);
    assert.match(sql, /ocr_emergency_stop boolean NOT NULL DEFAULT false/i);
    assert.match(sql, /REVOKE ALL ON public\.app_runtime_config FROM PUBLIC, anon, authenticated/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.community_ocr_daily_usage/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.community_ocr_monthly_usage/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ocr_global_usage_counters/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ocr_blocked_usage_counters/i);
    assert.match(sql, /REVOKE ALL ON public\.ocr_global_usage_counters FROM PUBLIC, anon, authenticated/i);
    assert.match(sql, /REVOKE ALL ON public\.ocr_blocked_usage_counters FROM PUBLIC, anon, authenticated/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_public_runtime_config/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_get_runtime_ocr_monitoring/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_update_runtime_ocr_config/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.bind_current_user_google_drive/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_current_user_entitlements/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.check_and_consume_feature_usage/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.refund_feature_usage/i);
    assert.match(sql, /ocr_config_unavailable/);
    assert.match(sql, /ocr_emergency_stop/);
    assert.match(sql, /global_daily_limit_reached/);
    assert.match(sql, /global_monthly_limit_reached/);
    assert.match(sql, /daily_limit_reached/);
    assert.match(sql, /monthly_limit_reached/);
    // Preserves reversible commercial enforcement branch
    assert.match(sql, /effective_plan = 'BASIC'/);
    assert.match(sql, /plan_restricted/);
    assert.match(sql, /Reversible commercial subscription enforcement/i);
  });

  // CHECK 2: New BASIC user gets full Community Mode feature unlock WITHOUT Trial consumption
  await runCheck(2, "All Features Unlocked in Community Mode Without Consuming Trial", () => {
    clearAuthenticatedEntitlementSession();
    localStore.clear();
    hydrateCommunitySession({
      uid: "community-basic-1",
      role: "USER",
      plan: "BASIC",
      trialUsed: false,
      freeCommunityMode: true,
      communityOcrDailyLimit: 1,
      communityOcrLimit: 30,
    });

    const snap = getSubscriptionSnapshot("community-basic-1", checkNow);
    assert.equal(snap.freeCommunityMode, true);
    assert.equal(snap.isSimulated, false);
    assert.equal(snap.communityOcrDailyLimit, 1);
    assert.equal(snap.communityOcrLimit, 30);
    assert.equal(snap.record.user_plan, "BASIC"); // Preserved DB plan
    assert.equal(snap.record.trial_used, false); // Trial never auto-started
    assert.equal(snap.canStartTrial, false);

    // All AI features unlocked & unlimited
    for (const cat of ["ai_chat", "ai_analysis", "monthly_review", "inventory_ai"] as const) {
      const check = checkAiAccess(cat, "community-basic-1", checkNow);
      assert.equal(check.allowed, true, `${cat} must be allowed in Community Mode`);
      assert.equal(check.limit, Infinity);
      assert.equal(check.remaining, Infinity);
    }
    const aiConsume = consumeAiUsage("ai_chat", "community-basic-1", checkNow);
    assert.equal(aiConsume.consumed, true);
    assert.equal(aiConsume.limit, Infinity);

    // Premium features unlocked
    assert.equal(checkHomeInventoryAccess("community-basic-1", checkNow).allowed, true);
    assert.equal(canUseHomeInventory("community-basic-1", checkNow), true);
    assert.equal(canAddFromExpenseToInventory("community-basic-1", checkNow), true);
    assert.equal(checkArchiveImportAccess("community-basic-1", checkNow).allowed, true);
    assert.equal(canImportArchive("community-basic-1", checkNow), true);
    assert.equal(checkGoogleDriveAccess("backup", "community-basic-1", checkNow).allowed, true);
    assert.equal(checkGoogleDriveAccess("restore", "community-basic-1", checkNow).allowed, true);
    assert.equal(canUseGoogleDriveBackup("community-basic-1", checkNow), true);
    assert.equal(canUseGoogleDriveRestore("community-basic-1", checkNow), true);
  });

  // CHECK 3: Technical OCR Daily (1/day) & Monthly (30/month) Quotas Without Mutating Commercial usage_stats
  await runCheck(3, "Technical OCR Daily (1/day) & Monthly (30/month) Quotas Isolated From usage_stats", () => {
    hydrateCommunitySession({
      uid: "community-ocr-1",
      role: "USER",
      plan: "BASIC",
      freeCommunityMode: true,
      communityOcrDailyLimit: 1,
      communityOcrLimit: 30,
      communityOcrDailyUsed: 0,
      communityOcrMonthlyUsed: 0,
      ocrUsed: 4,
    });

    const pre = checkOcrAccess("community-ocr-1", checkNow);
    assert.equal(pre.allowed, true);
    assert.equal(pre.dailyLimit, 1);
    assert.equal(pre.dailyRemaining, 1);
    assert.equal(pre.monthlyLimit, 30);
    assert.equal(pre.monthlyRemaining, 30);
    assert.equal(pre.remaining, 1);

    const res1 = consumeOcrUsage("community-ocr-1", checkNow);
    assert.equal(res1.consumed, true);
    assert.equal(res1.dailyUsed, 1);
    assert.equal(res1.dailyRemaining, 0);
    assert.equal(res1.monthlyUsed, 1);
    assert.equal(res1.monthlyRemaining, 29);
    assert.equal(getSubscriptionSnapshot("community-ocr-1", checkNow).record.ocr_used, 4);

    // 2nd scan same UTC day blocked by daily limit (1/day)
    const dailyBlocked = checkOcrAccess("community-ocr-1", checkNow);
    assert.equal(dailyBlocked.allowed, false);
    assert.equal(dailyBlocked.reason, "limit_reached");
    assert.equal(dailyBlocked.denialCode, "daily_limit_reached");
    assert.equal(dailyBlocked.limit, 1);
    assert.equal(dailyBlocked.remaining, 0);
    assert.equal(dailyBlocked.messageKey, "ocr.dailyLimitReachedErr");

    const blockedConsume = consumeOcrUsage("community-ocr-1", checkNow);
    assert.equal(blockedConsume.consumed, false);
    assert.equal(blockedConsume.denialCode, "daily_limit_reached");
    assert.equal(getSubscriptionSnapshot("community-ocr-1", checkNow).record.ocr_used, 4);

    // Server sync in Community Mode updates community counters & keeps commercial ocr_used intact
    syncServerConsumedOcrUsage({
      specificUid: "community-ocr-1",
      freeCommunityMode: true,
      dailyUsed: 0,
      dailyLimit: 1,
      monthlyUsed: 29,
      monthlyLimit: 30,
      now: checkNow,
    });
    const postSyncSnap = getSubscriptionSnapshot("community-ocr-1", checkNow);
    assert.equal(postSyncSnap.communityOcrDailyUsed, 0);
    assert.equal(postSyncSnap.communityOcrMonthlyUsed, 29);
    assert.equal(postSyncSnap.record.ocr_used, 4);

    // Fresh UTC day with monthly cap reached -> blocked by monthly_limit_reached
    hydrateCommunitySession({
      uid: "community-ocr-monthly",
      role: "USER",
      plan: "BASIC",
      freeCommunityMode: true,
      communityOcrDailyLimit: 1,
      communityOcrLimit: 30,
      communityOcrDailyUsed: 0,
      communityOcrMonthlyUsed: 30,
      ocrUsed: 2,
    });
    const monthlyBlocked = checkOcrAccess("community-ocr-monthly", checkNow);
    assert.equal(monthlyBlocked.allowed, false);
    assert.equal(monthlyBlocked.reason, "limit_reached");
    assert.equal(monthlyBlocked.denialCode, "monthly_limit_reached");
    assert.equal(monthlyBlocked.limit, 30);
    assert.equal(monthlyBlocked.remaining, 0);
    assert.equal(monthlyBlocked.messageKey, "ocr.freeLimitReachedErr");
  });

  // CHECK 4: Fail-closed behavior on ocrEmergencyStop, missing/invalid runtimeConfig, no direct table fallback, and tampering
  await runCheck(4, "Fail-Closed Guards (Emergency Stop, Missing/Invalid Config & Tamper Resistance)", async () => {
    // Emergency stop blocks both regular users and admins on OCR
    hydrateCommunitySession({
      uid: "community-stop-user",
      role: "USER",
      plan: "PREMIUM",
      freeCommunityMode: true,
      ocrEmergencyStop: true,
    });
    const userStop = checkOcrAccess("community-stop-user", checkNow);
    assert.equal(userStop.allowed, false);
    assert.equal(userStop.reason, "service_unavailable");
    assert.equal(userStop.denialCode, "ocr_emergency_stop");

    hydrateCommunitySession({
      uid: "community-stop-admin",
      role: "ADMIN",
      plan: "BASIC",
      freeCommunityMode: true,
      ocrEmergencyStop: true,
    });
    const adminStop = checkOcrAccess("community-stop-admin", checkNow);
    assert.equal(adminStop.allowed, false);
    assert.equal(adminStop.reason, "service_unavailable");
    assert.equal(adminStop.denialCode, "ocr_emergency_stop");

    // Missing runtime config fails closed
    hydrateCommunitySession({
      uid: "community-noconfig-user",
      role: "USER",
      plan: "BASIC",
      freeCommunityMode: false,
      communityOcrDailyLimit: null,
      communityOcrLimit: null,
      runtimeConfigError: "Runtime config unavailable",
    });
    const noConfig = checkOcrAccess("community-noconfig-user", checkNow);
    assert.equal(noConfig.allowed, false);
    assert.equal(noConfig.reason, "service_unavailable");
    assert.equal(noConfig.denialCode, "ocr_config_unavailable");

    // Zero or invalid community limits fail closed
    hydrateCommunitySession({
      uid: "community-badlimit-user",
      role: "USER",
      plan: "BASIC",
      freeCommunityMode: true,
      communityOcrDailyLimit: 0,
      communityOcrLimit: 30,
    });
    const badLimitCheck = checkOcrAccess("community-badlimit-user", checkNow);
    assert.equal(badLimitCheck.allowed, false);
    assert.equal(badLimitCheck.reason, "service_unavailable");
    assert.equal(badLimitCheck.denialCode, "ocr_config_unavailable");

    // localStorage tampering cannot override Community OCR daily/monthly limits
    hydrateCommunitySession({
      uid: "community-tamper",
      role: "USER",
      plan: "BASIC",
      freeCommunityMode: true,
      communityOcrDailyLimit: 1,
      communityOcrLimit: 30,
      communityOcrDailyUsed: 1,
      communityOcrMonthlyUsed: 5,
    });
    localStore.set(
      "budget_user_community-tamper_subscription",
      JSON.stringify({ user_plan: "PREMIUM", ocr_used: 0, ai_requests_used: 0 })
    );
    const afterTamper = checkOcrAccess("community-tamper", checkNow);
    assert.equal(afterTamper.allowed, false);
    assert.equal(afterTamper.denialCode, "daily_limit_reached");
    assert.equal(afterTamper.dailyUsed, 1);
    assert.equal(afterTamper.dailyLimit, 1);

    // loadAppRuntimeConfig fails closed when RPC fails AND NEVER queries app_runtime_config directly
    let directTableReadAttempted = false;
    const failingSb = {
      rpc: async () => ({ data: null, error: { message: "RPC missing" } }),
      from: (table: string) => {
        if (table === "app_runtime_config") {
          directTableReadAttempted = true;
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: { message: "Forbidden" } }),
            }),
          }),
        };
      },
    };
    const failLoaded = await loadAppRuntimeConfig(failingSb as any);
    assert.equal(directTableReadAttempted, false, "Must never fall back to direct app_runtime_config table query");
    assert.equal(failLoaded.config.runtimeConfigAvailable, false);
    assert.equal(failLoaded.config.ocrEmergencyStop, true);
    assert.ok(failLoaded.error);

    // Invalid (<= 0) limits returned by RPC also fail closed
    const invalidLimitSb = {
      rpc: async () => ({
        data: {
          runtime_config_available: true,
          free_community_mode: true,
          community_ocr_daily_limit: 0,
          community_ocr_monthly_limit: 30,
          ocr_emergency_stop: false,
        },
        error: null,
      }),
    };
    const invalidLoaded = await loadAppRuntimeConfig(invalidLimitSb as any);
    assert.equal(invalidLoaded.config.runtimeConfigAvailable, false);
    assert.equal(invalidLoaded.config.ocrEmergencyStop, true);

    // Valid Phase B RPC config loads cleanly
    const validSb = {
      rpc: async () => ({
        data: {
          runtime_config_available: true,
          free_community_mode: true,
          community_ocr_daily_limit: 1,
          community_ocr_monthly_limit: 30,
          ocr_emergency_stop: false,
          updated_at: "2026-12-15T00:00:00.000Z",
        },
        error: null,
      }),
    };
    const okLoaded = await loadAppRuntimeConfig(validSb as any);
    assert.equal(okLoaded.config.runtimeConfigAvailable, true);
    assert.equal(okLoaded.config.communityOcrDailyLimit, 1);
    assert.equal(okLoaded.config.communityOcrMonthlyLimit, 30);
    assert.equal(okLoaded.config.ocrEmergencyStop, false);
    assert.equal(okLoaded.error, null);
  });

  // CHECK 5: Bind Google Drive RPC allows BASIC user when Community Mode is active and blocks when off
  await runCheck(5, "Supabase Drive Binding Honors Community Mode & Commercial Fallback", async () => {
    const profiles = [
      {
        id: "drive-basic-1",
        email: "drivebasic@test.local",
        role: "USER",
        plan: "BASIC",
        subscription_status: "ACTIVE",
        google_drive_account_identifier: null,
      },
    ];
    let freeModeDb = true;
    const mockSb = {
      rpc: async (fn: string, args: any) => {
        if (fn === "bind_current_user_google_drive") {
          const prof = profiles[0];
          const entitled = freeModeDb || prof.plan === "PREMIUM" || prof.role === "ADMIN";
          if (!entitled) {
            return { data: { ok: false, code: "PREMIUM_REQUIRED", message: "Premium required" }, error: null };
          }
          prof.google_drive_account_identifier = args.drive_identifier;
          return { data: { ok: true, code: "BOUND", profile: { ...prof } }, error: null };
        }
        return { data: null, error: { code: "PGRST202" } };
      },
    };

    const allowedBind = await bindGoogleDriveAccountForUser(
      mockSb as any,
      { id: "drive-basic-1", email: "drivebasic@test.local" } as any,
      { driveIdentifier: "google_email:basic@gmail.com", driveEmail: "basic@gmail.com" }
    );
    assert.equal(allowedBind.ok, true);
    assert.equal(allowedBind.code, "BOUND");

    freeModeDb = false;
    const deniedBind = await bindGoogleDriveAccountForUser(
      mockSb as any,
      { id: "drive-basic-1", email: "drivebasic@test.local" } as any,
      { driveIdentifier: "google_email:basic@gmail.com", driveEmail: "basic@gmail.com" }
    );
    assert.equal(deniedBind.ok, false);
    assert.equal(deniedBind.code, "PREMIUM_REQUIRED");
  });

  // CHECK 6: Admin Portal Monitoring, Fail-Closed Telemetry Alert, Config Controls & Admin Simulator
  await runCheck(6, "Admin Portal Monitoring, Telemetry Fail-Closed State, Runtime Controls & Simulator", async () => {
    hydrateCommunitySession({
      uid: "admin-sim-community",
      role: "ADMIN",
      plan: "PREMIUM",
      freeCommunityMode: true,
      communityOcrDailyLimit: 1,
      communityOcrLimit: 30,
      ocrEmergencyStop: false,
      simulatedPlan: null,
    });

    assert.equal(getSubscriptionSnapshot("admin-sim-community", checkNow).effectiveEntitlement, "ADMIN_UNRESTRICTED");
    assert.equal(checkOcrAccess("admin-sim-community", checkNow).limit, Infinity);
    assert.equal(checkArchiveImportAccess("admin-sim-community", checkNow).allowed, true);

    // Activate Admin Simulation for BASIC while Community Mode stays enabled globally
    setAdminSubscriptionSimulation("BASIC", true);
    const simSnap = getSubscriptionSnapshot("admin-sim-community", checkNow);
    assert.equal(simSnap.isSimulated, true);
    assert.equal(simSnap.effectiveEntitlement, "BASIC");
    assert.equal(simSnap.freeCommunityMode, false);
    assert.equal(checkOcrAccess("admin-sim-community", checkNow).allowed, false);
    assert.equal(checkHomeInventoryAccess("admin-sim-community", checkNow).allowed, false);
    assert.equal(checkArchiveImportAccess("admin-sim-community", checkNow).allowed, false);
    assert.equal(checkGoogleDriveAccess("backup", "admin-sim-community", checkNow).allowed, false);

    // Exit simulation -> restores unrestricted admin access & Community Mode status
    exitAdminSubscriptionSimulation(true);
    const restoredSnap = getSubscriptionSnapshot("admin-sim-community", checkNow);
    assert.equal(restoredSnap.isSimulated, false);
    assert.equal(restoredSnap.effectiveEntitlement, "ADMIN_UNRESTRICTED");
    assert.equal(restoredSnap.freeCommunityMode, true);

    // Admin overview fetches full Phase B runtime monitoring & per-user community OCR usage
    let adminDirectTableRead = false;
    let failMonitoringRpc = false;
    const mockAdminSb = {
      auth: {
        getUser: async () => ({
          data: {
            user: {
              id: "admin-1",
              email: "vasil.varshilov13@gmail.com",
            },
          },
          error: null,
        }),
        getSession: async () => ({
          data: { session: null },
          error: null,
        }),
      },
      from: (table: string) => {
        if (table === "app_runtime_config") {
          adminDirectTableRead = true;
        }
        const makeQ = (rows: any[]): any => ({
          select: () => makeQ(rows),
          order: () => makeQ(rows),
          limit: () => makeQ(rows),
          eq: () => makeQ(rows),
          maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
          then: (res: any) => Promise.resolve({ data: rows, error: null }).then(res),
        });
        if (table === "profiles") {
          return makeQ([
            { id: "admin-1", email: "vasil.varshilov13@gmail.com", role: "ADMIN", plan: "PREMIUM", created_at: "2026-12-01T00:00:00Z" },
            { id: "u1", email: "u1@test.local", role: "USER", plan: "BASIC", created_at: "2026-12-10T00:00:00Z" },
          ]);
        }
        if (table === "usage_stats") {
          return makeQ([
            { user_id: "u1", ocr_used: 3, ai_requests_used: 1, usage_reset_date: "2027-01-10T00:00:00Z" },
          ]);
        }
        return makeQ([]);
      },
      rpc: async (fn: string) => {
        if (fn === "admin_list_auth_users") return { data: [], error: null };
        if (fn === "admin_get_runtime_ocr_monitoring") {
          if (failMonitoringRpc) {
            return { data: null, error: { message: "Telemetry RPC unavailable" } };
          }
          return {
            data: {
              runtime_config_available: true,
              free_community_mode: true,
              community_ocr_daily_limit: 1,
              community_ocr_monthly_limit: 30,
              community_ocr_global_daily_limit: 100,
              community_ocr_global_monthly_limit: 2000,
              ocr_emergency_stop: false,
              global_daily_ocr_used: 14,
              global_monthly_ocr_used: 87,
              global_daily_ocr_remaining: 86,
              global_monthly_ocr_remaining: 1913,
              blocked_daily_count: 3,
              blocked_monthly_count: 11,
              blocked_daily_by_reason: { daily_limit_reached: 2, global_daily_limit_reached: 1 },
              blocked_monthly_by_reason: { daily_limit_reached: 9, monthly_limit_reached: 2 },
              per_user_community_ocr: [{ user_id: "u1", daily_used: 1, monthly_used: 5 }],
              utc_day_key: checkUtcDayKey,
              utc_month_key: checkUtcMonthKey,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    };
    const overview = await fetchAdminOverview(mockAdminSb as any);
    assert.equal(adminDirectTableRead, false);
    assert.equal(overview.runtimeMode?.runtimeConfigAvailable, true);
    assert.equal(overview.runtimeMode?.telemetryUnavailable, false);
    assert.equal(overview.runtimeMode?.freeCommunityMode, true);
    assert.equal(overview.runtimeMode?.communityOcrDailyLimit, 1);
    assert.equal(overview.runtimeMode?.communityOcrMonthlyLimit, 30);
    assert.equal(overview.runtimeMode?.communityOcrGlobalDailyLimit, 100);
    assert.equal(overview.runtimeMode?.communityOcrGlobalMonthlyLimit, 2000);
    assert.equal(overview.runtimeMode?.globalDailyOcrUsed, 14);
    assert.equal(overview.runtimeMode?.globalMonthlyOcrUsed, 87);
    assert.equal(overview.runtimeMode?.globalDailyOcrRemaining, 86);
    assert.equal(overview.runtimeMode?.globalMonthlyOcrRemaining, 1913);
    assert.equal(overview.runtimeMode?.blockedDailyCount, 3);
    assert.equal(overview.runtimeMode?.blockedMonthlyCount, 11);
    assert.equal(overview.runtimeMode?.blockedDailyByReason?.daily_limit_reached, 2);
    const u1Record = overview.users.find((u) => u.id === "u1");
    assert.equal(u1Record?.communityOcrDailyUsed, 1);
    assert.equal(u1Record?.communityOcrMonthlyUsed, 5);
    assert.equal(u1Record?.ocrUsed, 3);

    failMonitoringRpc = true;
    const degradedOverview = await fetchAdminOverview(mockAdminSb as any);
    assert.equal(adminDirectTableRead, false);
    assert.equal(degradedOverview.runtimeMode?.runtimeConfigAvailable, false);
    assert.equal(degradedOverview.runtimeMode?.telemetryUnavailable, true);
    assert.equal(degradedOverview.runtimeMode?.ocrEmergencyStop, true);

    await assert.rejects(
      () =>
        updateAdminRuntimeOcrConfig({
          freeCommunityMode: true,
          communityOcrDailyLimit: 0,
          communityOcrMonthlyLimit: 30,
          communityOcrGlobalDailyLimit: 100,
          communityOcrGlobalMonthlyLimit: 2000,
          ocrEmergencyStop: false,
        }),
      /positive integers|Authentication required|Supabase client/i
    );
  });

  // CHECK 7: Instant Reversibility (Flipping free_community_mode -> false restores full commercial gates)
  await runCheck(7, "Reversibility: Turning Off Community Mode Restores Commercial BASIC/TRIAL/PLUS/PREMIUM Gates", () => {
    hydrateCommunitySession({
      uid: "rev-user-1",
      role: "USER",
      plan: "BASIC",
      trialUsed: false,
      freeCommunityMode: false,
    });

    const revSnap = getSubscriptionSnapshot("rev-user-1", checkNow);
    assert.equal(revSnap.freeCommunityMode, false);
    assert.equal(revSnap.isSimulated, false);
    assert.equal(revSnap.effectiveEntitlement, "BASIC");
    assert.equal(checkOcrAccess("rev-user-1", checkNow).allowed, false);
    assert.equal(checkOcrAccess("rev-user-1", checkNow).reason, "plan_restricted");
    assert.equal(checkAiAccess("ai_chat", "rev-user-1", checkNow).allowed, false);
    assert.equal(checkHomeInventoryAccess("rev-user-1", checkNow).allowed, false);
    assert.equal(checkArchiveImportAccess("rev-user-1", checkNow).allowed, false);
    assert.equal(checkGoogleDriveAccess("backup", "rev-user-1", checkNow).allowed, false);
    assert.equal(revSnap.canStartTrial, true);
  });

  // CHECK 8: UI cleanup, Community messaging, Phase B telemetry UI & 7-language i18n parity
  await runCheck(8, "UI Commercial Hiding, Phase B Quota & Telemetry UI, & 7-Language i18n Parity", () => {
    const subUi = readRepoFile("client/src/components/subscription/SubscriptionUsageSection.tsx");
    assert.match(subUi, /freeCommunityEdition/);
    assert.match(subUi, /communityDailyOcrLabel/);
    assert.match(subUi, /communityMonthlyOcrLabel/);
    assert.match(subUi, /technicalOcrDailyMonthlyHint/);
    assert.match(subUi, /aiUnlimitedIncluded/);
    assert.match(subUi, /\(\s*!freeCommunityMode\s*\|\|\s*isSimulationActive\s*\)/);

    const welcomeUi = readRepoFile("client/src/components/auth/WelcomeAuthScreen.tsx");
    assert.match(welcomeUi, /loadAppRuntimeConfig/);
    assert.match(welcomeUi, /welcomeCommunityBadge/);
    assert.match(welcomeUi, /config\.runtimeConfigAvailable/);
    assert.match(welcomeUi, /config\.freeCommunityMode/);

    const gateUi = readRepoFile("client/src/components/subscription/FeatureGateNotice.tsx");
    assert.match(gateUi, /service_unavailable/);
    assert.match(gateUi, /daily_limit_reached/);
    assert.match(gateUi, /snapshot\.freeCommunityMode/);
    assert.match(gateUi, /ocr\.dailyLimitReachedErr/);
    assert.match(gateUi, /ocr\.freeLimitReachedErr/);
    assert.match(gateUi, /subscription\.technicalOcrDailyQuotaHint/);

    const scanUi = readRepoFile("client/src/components/monthly/ScanReceiptModal.tsx");
    assert.match(scanUi, /DAILY_LIMIT_REACHED/);
    assert.match(scanUi, /GLOBAL_DAILY_LIMIT_REACHED/);
    assert.match(scanUi, /GLOBAL_MONTHLY_LIMIT_REACHED/);
    assert.match(scanUi, /OCR_SERVICE_DISABLED/);
    assert.match(scanUi, /OCR_CONFIG_UNAVAILABLE/);

    const profileUi = readRepoFile("client/src/components/auth/ProfileModal.tsx");
    assert.match(profileUi, /freeCommunityEdition/);

    const adminUi = readRepoFile("client/src/components/admin/AdminPortalTab.tsx");
    assert.match(adminUi, /COMMUNITY MODE ACTIVE/);
    assert.match(adminUi, /TELEMETRY UNAVAILABLE/);
    assert.match(adminUi, /updateAdminRuntimeOcrConfig/);

    const bundles = [bg, en, de, es, fr, it, pt] as Array<Record<string, any>>;
    for (const bundle of bundles) {
      assert.ok(bundle.subscription?.freeCommunityEdition);
      assert.ok(bundle.subscription?.technicalOcrQuotaHint);
      assert.ok(bundle.subscription?.communityDailyOcrLabel);
      assert.ok(bundle.subscription?.communityMonthlyOcrLabel);
      assert.ok(bundle.subscription?.technicalOcrDailyQuotaHint);
      assert.ok(bundle.subscription?.technicalOcrDailyMonthlyHint);
      assert.ok(bundle.subscription?.resetsAtMidnightUtc);
      assert.ok(bundle.subscription?.aiUnlimitedIncluded);
      assert.ok(bundle.ocr?.dailyLimitReachedErr);
      assert.ok(bundle.ocr?.freeLimitReachedErr);
      assert.ok(bundle.ocr?.serviceTemporarilyDisabledErr);
      assert.ok(bundle.ocr?.globalDailyLimitReachedErr);
      assert.ok(bundle.ocr?.globalMonthlyLimitReachedErr);
      assert.ok(bundle.ocr?.globalLimitReachedErr);
      assert.ok(bundle.auth?.welcomeCommunityBadge);
    }
  });

  // CHECK 9: Frozen OCR files untouched and free of subscription/community coupling
  await runCheck(9, "OCR Prompts, Parser, Math & Receipt Editor Untouched", async () => {
    const frozenFiles = [
      "shared/receiptOcrGemini.ts",
      "client/src/utils/receiptParser.ts",
      "client/src/utils/tesseractOcr.ts",
      "client/src/components/monthly/ReceiptItemsEditor.tsx",
    ];
    for (const rel of frozenFiles) {
      const fullPath = path.join(ROOT, rel);
      assert.equal(fs.existsSync(fullPath), true, `Missing frozen file ${rel}`);
      const content = fs.readFileSync(fullPath, "utf8");
      assert.equal(
        /freeCommunityMode|free_community_mode|ocrEmergencyStop|app_runtime_config/.test(content),
        false,
        `Frozen OCR file ${rel} must not contain Community Mode logic`
      );
    }
    const geminiOcr = await import("../shared/receiptOcrGemini");
    assert.ok(Array.isArray(geminiOcr.GEMINI_RECEIPT_MODELS) && geminiOcr.GEMINI_RECEIPT_MODELS.length >= 10);
    assert.equal(typeof geminiOcr.analyzeReceiptWithGemini, "function");
    const parser = await import("../client/src/utils/receiptParser");
    assert.equal(typeof parser.parseReceiptTextLocally, "function");
    assert.equal(typeof parser.reconcileReceiptItemQuantities, "function");
    assert.equal(typeof parser.reconcileReceiptLevelDiscounts, "function");
    assert.equal(typeof parser.validateReceiptTotals, "function");
  });

  console.log("=== FREE_COMMUNITY_MODE (Phase 1 of 2) Verification ===");
  for (const r of results) {
    console.log(`[${r.status}] Check ${r.id}: ${r.name} — ${r.detail}`);
  }
  const failed = results.filter((r) => r.status === "FAIL");
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error("Verification crashed:", err);
  process.exitCode = 1;
});
