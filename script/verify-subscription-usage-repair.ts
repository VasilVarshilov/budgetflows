import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Minimal browser environment shim for running Vite/React client modules under tsx
const memoryStorage = new Map<string, string>();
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
(globalThis as any).window = {
  location: { origin: "https://budgetforce365.example", pathname: "/" },
  localStorage: {
    get length() {
      return memoryStorage.size;
    },
    key(index: number) {
      return Array.from(memoryStorage.keys())[index] ?? null;
    },
    getItem(key: string) {
      return memoryStorage.has(key) ? memoryStorage.get(key)! : null;
    },
    setItem(key: string, value: string) {
      memoryStorage.set(key, String(value));
    },
    removeItem(key: string) {
      memoryStorage.delete(key);
    },
    clear() {
      memoryStorage.clear();
    },
  },
  dispatchEvent(ev: { type: string; detail?: unknown }) {
    dispatchedEvents.push({ type: ev.type, detail: ev.detail });
    return true;
  },
};
(globalThis as any).localStorage = (globalThis as any).window.localStorage;
(globalThis as any).localStorage = (globalThis as any).window.localStorage;

import {
  ADMIN_UNRESTRICTED_ENTITLEMENTS,
  canAddFromExpenseToInventory,
  canImportArchive,
  canUseFeature,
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
  markFeatureUsageCommitted,
  PLAN_DEFINITIONS,
  reconcileSubscriptionLifecycle,
  refundFeatureUsageLocal,
  setAdminSubscriptionSimulation,
  syncSupabaseSubscriptionSnapshot,
} from "../client/src/utils/subscriptionStorage";
import {
  bindGoogleDriveAccountForUser,
  computeEffectivePlanState,
  ensureUsageStatsOutcome,
  logFeatureUsageToSupabase,
  normalizeSubscriptionLimitsRows,
  refundFeatureUsageToSupabase,
} from "../client/src/utils/supabaseProfileService";
import { fetchAdminOverview } from "../client/src/utils/adminApi";
import type { SupabaseProfileRow, SupabaseUsageStatsRow } from "../client/src/types/supabase";
import type { SubscriptionRecord } from "../client/src/types/subscription";

const DAY_MS = 24 * 60 * 60 * 1000;

interface MockDbState {
  profiles: Record<string, any>[];
  usage_stats: Record<string, any>[];
  feature_usage_logs: Record<string, any>[];
  upgrade_requests: Record<string, any>[];
  subscription_limits: Record<string, any>[];
  cloud_sync_metadata: Record<string, any>[];
  user_devices: Record<string, any>[];
  admin_audit_logs: Record<string, any>[];
  simulateUsageStatsSelectError?: string | null;
  useRpc012?: boolean;
}

function createStatefulMockSupabase(
  db: MockDbState,
  actingUser: { id: string; email: string; role?: "USER" | "ADMIN" }
): any {
  const getTable = (name: string): Record<string, any>[] => {
    switch (name) {
      case "profiles":
        return db.profiles;
      case "usage_stats":
        return db.usage_stats;
      case "feature_usage_logs":
        return db.feature_usage_logs;
      case "upgrade_requests":
        return db.upgrade_requests;
      case "subscription_limits":
        return db.subscription_limits;
      case "cloud_sync_metadata":
        return db.cloud_sync_metadata;
      case "user_devices":
        return db.user_devices;
      case "admin_audit_logs":
        return db.admin_audit_logs;
      case "app_runtime_config":
        return [
          {
            id: 1,
            free_community_mode: false,
            community_ocr_monthly_limit: 10,
            ocr_emergency_stop: false,
            updated_at: "2026-12-12T00:00:00.000Z",
          },
        ];
      default:
        return [];
    }
  };

  const makeBuilder = (tableName: string) => {
    let filters: Array<(row: Record<string, any>) => boolean> = [];
    let action: "select" | "insert" | "update" | "upsert" = "select";
    let payloadData: any = null;
    let upsertOptions: any = null;
    let returnSingle = false;
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;

    const execute = async (): Promise<{ data: any; error: any }> => {
      if (tableName === "usage_stats" && action === "select" && db.simulateUsageStatsSelectError) {
        return {
          data: null,
          error: { code: "42501", message: db.simulateUsageStatsSelectError },
        };
      }

      const table = getTable(tableName);

      if (action === "insert") {
        const rowsToInsert = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted: any[] = [];
        for (const r of rowsToInsert) {
          if (
            tableName === "feature_usage_logs" &&
            r.request_id &&
            table.some((x) => x.user_id === r.user_id && x.request_id === r.request_id)
          ) {
            return {
              data: null,
              error: { code: "23505", message: "duplicate key violates unique constraint" },
            };
          }
          const copy = {
            id: r.id || `row_${table.length + 1}_${Math.random().toString(36).slice(2, 6)}`,
            ...structuredClone(r),
          };
          table.push(copy);
          inserted.push(copy);
        }
        return {
          data: returnSingle ? inserted[0] ?? null : inserted,
          error: null,
        };
      }

      if (action === "upsert") {
        const rowsToUpsert = Array.isArray(payloadData) ? payloadData : [payloadData];
        const conflictCol = upsertOptions?.onConflict || "id";
        const ignoreDuplicates = Boolean(upsertOptions?.ignoreDuplicates);
        const resultRows: any[] = [];

        for (const r of rowsToUpsert) {
          const existingIdx = table.findIndex((row) => row[conflictCol] === r[conflictCol]);
          if (existingIdx >= 0) {
            if (ignoreDuplicates) {
              // Real PostgREST returns null on ON CONFLICT DO NOTHING!
              continue;
            }
            table[existingIdx] = { ...table[existingIdx], ...structuredClone(r) };
            resultRows.push(table[existingIdx]);
          } else {
            const copy = { ...structuredClone(r) };
            table.push(copy);
            resultRows.push(copy);
          }
        }
        return {
          data: returnSingle ? resultRows[0] ?? null : resultRows,
          error: null,
        };
      }

      if (action === "update") {
        const matched = table.filter((row) => filters.every((fn) => fn(row)));
        const updated = matched.map((row) => {
          Object.assign(row, structuredClone(payloadData));
          return structuredClone(row);
        });
        return {
          data: returnSingle ? updated[0] ?? null : updated,
          error: null,
        };
      }

      // select
      let rows = table.filter((row) => filters.every((fn) => fn(row))).map((r) => structuredClone(r));
      if (orderCol) {
        rows.sort((a, b) => {
          const av = String(a[orderCol!] || "");
          const bv = String(b[orderCol!] || "");
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (limitNum !== null) {
        rows = rows.slice(0, limitNum);
      }
      return {
        data: returnSingle ? rows[0] ?? null : rows,
        error: null,
      };
    };

    const builder: any = {
      select() {
        return builder;
      },
      insert(data: any) {
        action = "insert";
        payloadData = data;
        return builder;
      },
      update(data: any) {
        action = "update";
        payloadData = data;
        return builder;
      },
      upsert(data: any, opts?: any) {
        action = "upsert";
        payloadData = data;
        upsertOptions = opts;
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((row) => row[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((row) => row[col] !== val);
        return builder;
      },
      ilike(col: string, val: string) {
        const target = String(val || "").toLowerCase();
        filters.push((row) => String(row[col] || "").toLowerCase() === target);
        return builder;
      },
      is(col: string, val: any) {
        filters.push((row) => (val === null ? row[col] == null : row[col] === val));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        limitNum = n;
        return builder;
      },
      maybeSingle() {
        returnSingle = true;
        return builder;
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  };

  return {
    auth: {
      async getUser() {
        return {
          data: {
            user: {
              id: actingUser.id,
              email: actingUser.email,
              app_metadata: { provider: "email" },
              last_sign_in_at: "2026-12-12T08:00:00.000Z",
            },
          },
          error: null,
        };
      },
      async getSession() {
        return {
          data: {
            session: {
              user: {
                id: actingUser.id,
                email: actingUser.email,
              },
            },
          },
        };
      },
    },
    from(tableName: string) {
      return makeBuilder(tableName);
    },
    async rpc(fnName: string, args: any = {}) {
      if (fnName === "admin_list_auth_users") {
        return {
          data: db.profiles.map((p) => ({
            id: p.id,
            email: p.email,
            created_at: p.created_at,
            last_sign_in_at: p.created_at,
            auth_provider: "email",
            display_name: p.display_name,
          })),
          error: null,
        };
      }

      if (fnName === "get_public_runtime_config") {
        return {
          data: {
            runtime_config_available: true,
            free_community_mode: false,
            community_ocr_daily_limit: 1,
            community_ocr_monthly_limit: 30,
            ocr_emergency_stop: false,
            updated_at: "2026-12-12T00:00:00.000Z",
          },
          error: null,
        };
      }

      if (!db.useRpc012 && (fnName === "check_and_consume_feature_usage" || fnName === "refund_feature_usage")) {
        return {
          data: null,
          error: { code: "PGRST202", message: `Could not find the function public.${fnName}` },
        };
      }

      if (fnName === "bind_current_user_google_drive") {
        const prof = db.profiles.find((p) => p.id === actingUser.id);
        const state = computeEffectivePlanState(prof as SupabaseProfileRow, new Date(), {
          email: actingUser.email,
        });
        if (!state.isAdminUnrestricted && state.effectivePlan !== "PREMIUM") {
          return {
            data: {
              ok: false,
              code: "PREMIUM_REQUIRED",
              message: "Google Drive Backup is available with Premium.",
            },
            error: null,
          };
        }
        const conflict = db.profiles.find(
          (p) =>
            p.id !== actingUser.id &&
            String(p.google_drive_account_identifier || "").toLowerCase() ===
              String(args.drive_identifier || "").toLowerCase()
        );
        if (conflict) {
          return {
            data: {
              ok: false,
              code: "DRIVE_ACCOUNT_ALREADY_CONNECTED",
              message: "Already connected",
            },
            error: null,
          };
        }
        prof.google_drive_account_identifier = args.drive_identifier;
        prof.google_drive_email = args.drive_email;
        prof.google_drive_connected_at = new Date().toISOString();
        return { data: { ok: true, code: "BOUND", profile: structuredClone(prof) }, error: null };
      }

      if (fnName === "check_and_consume_feature_usage") {
        const prof = db.profiles.find((p) => p.id === actingUser.id);
        const state = computeEffectivePlanState(prof as SupabaseProfileRow, new Date(), {
          email: actingUser.email,
        });
        let stats = db.usage_stats.find((u) => u.user_id === actingUser.id);
        if (!stats) {
          stats = {
            user_id: actingUser.id,
            ocr_used: 0,
            ai_requests_used: 0,
            usage_reset_date:
              state.effectivePlan === "TRIAL" && state.trialEndDate
                ? state.trialEndDate
                : new Date(Date.now() + 30 * DAY_MS).toISOString(),
          };
          db.usage_stats.push(stats);
        }
        const feature = String(args.p_feature_name || "").toUpperCase();
        const isOcr = feature === "OCR_SCAN";
        const reqId = args.p_request_id || args.p_metadata?.request_id || null;

        if (
          reqId &&
          db.feature_usage_logs.some(
            (l) =>
              l.user_id === actingUser.id &&
              l.request_id === reqId &&
              (l.status || "completed") === "completed"
          )
        ) {
          return {
            data: {
              allowed: true,
              consumed: true,
              request_id: reqId,
              is_admin_unrestricted: state.isAdminUnrestricted,
              usage_stats: structuredClone(stats),
            },
            error: null,
          };
        }

        const lims = normalizeSubscriptionLimitsRows(db.subscription_limits as any);
        const limit = isOcr ? lims[state.effectivePlan].ocr_limit : lims[state.effectivePlan].ai_limit;
        const used = isOcr ? stats.ocr_used : stats.ai_requests_used;

        if (!state.isAdminUnrestricted) {
          if (
            state.effectivePlan === "BASIC" ||
            (feature === "INVENTORY_AI" && state.effectivePlan === "PLUS") ||
            limit <= 0
          ) {
            return {
              data: {
                allowed: false,
                consumed: false,
                reason: "plan_restricted",
                is_admin_unrestricted: false,
                usage_stats: structuredClone(stats),
              },
              error: null,
            };
          }
          if (used >= limit) {
            return {
              data: {
                allowed: false,
                consumed: false,
                reason: "limit_reached",
                is_admin_unrestricted: false,
                usage_stats: structuredClone(stats),
              },
              error: null,
            };
          }
        }

        if (args.p_consume !== false) {
          if (isOcr) stats.ocr_used += 1;
          else stats.ai_requests_used += 1;
          db.feature_usage_logs.push({
            id: `log_${db.feature_usage_logs.length + 1}`,
            user_id: actingUser.id,
            feature_name: feature,
            created_at: new Date().toISOString(),
            request_id: reqId,
            usage_period:
              state.effectivePlan === "TRIAL" ? "trial_7_days:2026-12-10" : "monthly:2026-12",
            status: "completed",
            metadata: args.p_metadata || {},
          });
        }

        return {
          data: {
            allowed: true,
            consumed: args.p_consume !== false,
            request_id: reqId,
            is_admin_unrestricted: state.isAdminUnrestricted,
            usage_stats: structuredClone(stats),
          },
          error: null,
        };
      }

      if (fnName === "refund_feature_usage") {
        return {
          data: null,
          error: { code: "42501", message: "FORBIDDEN_SERVICE_ROLE_REQUIRED" },
        };
      }

      if (fnName === "refund_ai_feature_usage") {
        if (String(args.p_feature_name || "").toUpperCase() === "OCR_SCAN") {
          return { data: { refunded: false, reason: "ocr_refund_server_only" }, error: null };
        }
        const stats = db.usage_stats.find((u) => u.user_id === actingUser.id);
        const log = db.feature_usage_logs.find(
          (l) =>
            l.user_id === actingUser.id &&
            l.request_id === args.p_request_id &&
            (l.status || "completed") === "completed"
        );
        if (!log || !stats) {
          return { data: { refunded: false }, error: null };
        }
        if (log.feature_name === "OCR_SCAN") {
          return { data: { refunded: false, reason: "ocr_refund_server_only" }, error: null };
        }
        log.status = "refunded";
        stats.ai_requests_used = Math.max(0, stats.ai_requests_used - 1);
        return {
          data: { refunded: true, usage_stats: structuredClone(stats) },
          error: null,
        };
      }

      return { data: null, error: { code: "PGRST202", message: `Unknown rpc ${fnName}` } };
    },
  };
}

function hydrateSessionForTest(params: {
  uid: string;
  role: "USER" | "ADMIN";
  plan: "TRIAL" | "BASIC" | "PLUS" | "PREMIUM";
  ocrUsed?: number;
  aiUsed?: number;
  trialStart?: string | null;
  trialEnd?: string | null;
  usageResetDate?: string | null;
  simulatedPlan?: "TRIAL" | "BASIC" | "PLUS" | "PREMIUM" | null;
  now?: Date;
}) {
  const now = params.now ?? new Date("2026-12-13T12:00:00.000Z");
  const trialStart =
    params.trialStart !== undefined
      ? params.trialStart
      : params.plan === "TRIAL"
      ? new Date(now.getTime() - 3 * DAY_MS).toISOString()
      : null;
  const trialEnd =
    params.trialEnd !== undefined
      ? params.trialEnd
      : params.plan === "TRIAL"
      ? new Date(now.getTime() + 4 * DAY_MS).toISOString()
      : null;

  const profile: SupabaseProfileRow = {
    id: params.uid,
    email: params.role === "ADMIN" ? "vasil.varshilov13@gmail.com" : `${params.uid}@test.local`,
    display_name: params.uid,
    role: params.role,
    plan: params.plan,
    subscription_status: "ACTIVE",
    trial_used: params.plan === "TRIAL" || Boolean(trialStart),
    trial_start: trialStart,
    trial_end: trialEnd,
    created_at: "2026-12-01T00:00:00.000Z",
  };
  const planState = computeEffectivePlanState(profile, now, {
    role: params.role,
    email: profile.email,
  });
  const usageStats: SupabaseUsageStatsRow = {
    user_id: params.uid,
    ocr_used: params.ocrUsed ?? 0,
    ai_requests_used: params.aiUsed ?? 0,
    usage_reset_date:
      params.usageResetDate ??
      (params.plan === "TRIAL" && trialEnd
        ? trialEnd
        : "2027-01-13T12:00:00.000Z"),
  };

  syncSupabaseSubscriptionSnapshot({
    uid: params.uid,
    role: params.role,
    effectivePlanState: planState,
    usageStats,
    limitsMap: normalizeSubscriptionLimitsRows(null),
    isLoading: false,
    error: null,
    simulatedPlan: params.simulatedPlan ?? null,
    syncSource: "admin_reset",
  });
}

async function runTests() {
  const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; detail: string }> = [];
  const checkNow = new Date("2026-12-13T12:00:00.000Z");

  const recordResult = (id: number, name: string, fn: () => void | Promise<void>) =>
    Promise.resolve()
      .then(fn)
      .then(() => results.push({ id, name, status: "PASS", detail: "Verified" }))
      .catch((err: any) => {
        results.push({ id, name, status: "FAIL", detail: err?.message || String(err) });
      });

  // TEST 1: Trial Archive Import Blocked
  await recordResult(1, "Trial Archive Import Blocked", () => {
    clearAuthenticatedEntitlementSession();
    hydrateSessionForTest({ uid: "trial-user-1", role: "USER", plan: "TRIAL" });
    const archiveCheck = checkArchiveImportAccess("trial-user-1", checkNow);
    assert.equal(archiveCheck.allowed, false);
    assert.equal(archiveCheck.reason, "plan_restricted");
    assert.equal(archiveCheck.messageKey, "subscription.errors.archiveImportRequiresPremium");
    assert.equal(canImportArchive("trial-user-1", checkNow), false);
    assert.equal(canUseFeature("archiveImport", "trial-user-1", checkNow), false);
    assert.equal(PLAN_DEFINITIONS.TRIAL.features.archiveImport, false);
  });

  // TEST 2: Trial Google Drive Backup & Restore Blocked (Client + RPC/Fallback)
  await recordResult(2, "Trial Google Drive Backup & Restore Blocked", async () => {
    hydrateSessionForTest({ uid: "trial-user-2", role: "USER", plan: "TRIAL" });
    const backupCheck = checkGoogleDriveAccess("backup", "trial-user-2", checkNow);
    const restoreCheck = checkGoogleDriveAccess("restore", "trial-user-2", checkNow);
    assert.equal(backupCheck.allowed, false);
    assert.equal(restoreCheck.allowed, false);
    assert.equal(canUseGoogleDriveBackup("trial-user-2", checkNow), false);
    assert.equal(canUseGoogleDriveRestore("trial-user-2", checkNow), false);
    assert.equal(PLAN_DEFINITIONS.TRIAL.features.googleDriveBackup, false);
    assert.equal(PLAN_DEFINITIONS.TRIAL.features.googleDriveRestore, false);

    const db: MockDbState = {
      profiles: [
        {
          id: "trial-user-2",
          email: "trial2@test.local",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: "2026-12-10T00:00:00.000Z",
          trial_end: "2026-12-17T00:00:00.000Z",
        },
      ],
      usage_stats: [],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: true,
    };
    const sbRpc = createStatefulMockSupabase(db, { id: "trial-user-2", email: "trial2@test.local" });
    const rpcBind = await bindGoogleDriveAccountForUser(
      sbRpc,
      { id: "trial-user-2", email: "trial2@test.local" } as any,
      { driveIdentifier: "google_email:trial2@gmail.com", driveEmail: "trial2@gmail.com" }
    );
    assert.equal(rpcBind.ok, false);
    assert.equal(rpcBind.code, "PREMIUM_REQUIRED");

    const sbFallback = createStatefulMockSupabase({ ...db, useRpc012: false }, {
      id: "trial-user-2",
      email: "trial2@test.local",
    });
    sbFallback.rpc = undefined;
    const fallbackBind = await bindGoogleDriveAccountForUser(
      sbFallback,
      { id: "trial-user-2", email: "trial2@test.local" } as any,
      { driveIdentifier: "google_email:trial2@gmail.com", driveEmail: "trial2@gmail.com" }
    );
    assert.equal(fallbackBind.ok, false);
    assert.equal(fallbackBind.code, "PREMIUM_REQUIRED");
  });

  // TEST 3: Trial Retained Features (OCR, All AI, Home Inventory, Add From Expense)
  await recordResult(3, "Trial Retained Features Allowed", () => {
    hydrateSessionForTest({ uid: "trial-user-3", role: "USER", plan: "TRIAL" });
    assert.equal(checkOcrAccess("trial-user-3", checkNow).allowed, true);
    assert.equal(checkOcrAccess("trial-user-3", checkNow).limit, 10);
    assert.equal(checkAiAccess("ai_chat", "trial-user-3", checkNow).allowed, true);
    assert.equal(checkAiAccess("ai_analysis", "trial-user-3", checkNow).allowed, true);
    assert.equal(checkAiAccess("monthly_review", "trial-user-3", checkNow).allowed, true);
    assert.equal(checkAiAccess("inventory_ai", "trial-user-3", checkNow).allowed, true);
    assert.equal(checkAiAccess("ai_chat", "trial-user-3", checkNow).limit, 25);
    assert.equal(checkHomeInventoryAccess("trial-user-3", checkNow).allowed, true);
    assert.equal(canUseHomeInventory("trial-user-3", checkNow), true);
    assert.equal(canAddFromExpenseToInventory("trial-user-3", checkNow), true);
  });

  // TEST 4: Trial OCR 5+ Scans Increment Monotonically (Client + Supabase RPC & Fallback)
  await recordResult(4, "Trial OCR 5+ Monotonic Increment", async () => {
    const liveNow = new Date();
    const liveTrialStart = new Date(liveNow.getTime() - 2 * DAY_MS).toISOString();
    const liveTrialEnd = new Date(liveNow.getTime() + 5 * DAY_MS).toISOString();
    hydrateSessionForTest({
      uid: "trial-ocr-5",
      role: "USER",
      plan: "TRIAL",
      trialStart: liveTrialStart,
      trialEnd: liveTrialEnd,
      usageResetDate: liveTrialEnd,
      now: liveNow,
    });
    const db: MockDbState = {
      profiles: [
        {
          id: "trial-ocr-5",
          email: "ocr5@test.local",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: liveTrialStart,
          trial_end: liveTrialEnd,
        },
      ],
      usage_stats: [
        {
          user_id: "trial-ocr-5",
          ocr_used: 0,
          ai_requests_used: 0,
          usage_reset_date: liveTrialEnd,
        },
      ],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: false, // Test fallback direct single-column path too!
    };
    const sb = createStatefulMockSupabase(db, { id: "trial-ocr-5", email: "ocr5@test.local" });

    for (let i = 1; i <= 6; i++) {
      const res = consumeOcrUsage("trial-ocr-5", liveNow);
      assert.equal(res.consumed, true);
      assert.equal(res.used, i);
      const dbRes = await logFeatureUsageToSupabase(sb, "trial-ocr-5", "OCR_SCAN", {
        request_id: res.requestId,
      });
      assert.equal(dbRes.logged, true);
      assert.equal(dbRes.updatedStats?.ocr_used, i);
      assert.equal(dbRes.updatedStats?.ai_requests_used, 0);
      markFeatureUsageCommitted(res.requestId, "ocr");
    }
    assert.equal(getSubscriptionSnapshot("trial-ocr-5", liveNow).record.ocr_used, 6);
    assert.equal(db.usage_stats[0].ocr_used, 6);
    assert.equal(db.usage_stats[0].ai_requests_used, 0);
    assert.equal(db.feature_usage_logs.length, 6);
  });

  // TEST 5: Trial AI 3+ Operations Across Types Increment Monotonically
  await recordResult(5, "Trial AI 3+ Monotonic Increment Across Types", async () => {
    const liveNow = new Date();
    const liveTrialStart = new Date(liveNow.getTime() - 2 * DAY_MS).toISOString();
    const liveTrialEnd = new Date(liveNow.getTime() + 5 * DAY_MS).toISOString();
    hydrateSessionForTest({
      uid: "trial-ai-4",
      role: "USER",
      plan: "TRIAL",
      trialStart: liveTrialStart,
      trialEnd: liveTrialEnd,
      usageResetDate: liveTrialEnd,
      now: liveNow,
    });
    const db: MockDbState = {
      profiles: [
        {
          id: "trial-ai-4",
          email: "ai4@test.local",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: liveTrialStart,
          trial_end: liveTrialEnd,
        },
      ],
      usage_stats: [
        {
          user_id: "trial-ai-4",
          ocr_used: 0,
          ai_requests_used: 0,
          usage_reset_date: liveTrialEnd,
        },
      ],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: true,
    };
    const sb = createStatefulMockSupabase(db, { id: "trial-ai-4", email: "ai4@test.local" });
    const sequence = [
      { cat: "ai_chat" as const, fname: "AI_CHAT" as const },
      { cat: "ai_analysis" as const, fname: "AI_ANALYSIS" as const },
      { cat: "monthly_review" as const, fname: "AI_MONTHLY_REVIEW" as const },
      { cat: "inventory_ai" as const, fname: "INVENTORY_AI" as const },
    ];
    for (let idx = 0; idx < sequence.length; idx++) {
      const step = sequence[idx];
      const res = consumeAiUsage(step.cat, "trial-ai-4", liveNow);
      assert.equal(res.consumed, true);
      assert.equal(res.used, idx + 1);
      const dbRes = await logFeatureUsageToSupabase(sb, "trial-ai-4", step.fname, {
        request_id: res.requestId,
      });
      assert.equal(dbRes.logged, true);
      assert.equal(dbRes.updatedStats?.ai_requests_used, idx + 1);
      assert.equal(dbRes.updatedStats?.ocr_used, 0);
    }
    assert.equal(db.usage_stats[0].ai_requests_used, 4);
    assert.equal(db.usage_stats[0].ocr_used, 0);
  });

  // TEST 6: OCR Followed By AI Does NOT Reset OCR (+ Error & Stale Hydration Protection)
  await recordResult(6, "OCR Followed By AI Preserves OCR & Hydration Guard", async () => {
    hydrateSessionForTest({ uid: "trial-iso-6", role: "USER", plan: "TRIAL" });
    const db: MockDbState = {
      profiles: [
        {
          id: "trial-iso-6",
          email: "iso6@test.local",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: "2026-12-10T12:00:00.000Z",
          trial_end: "2026-12-17T12:00:00.000Z",
        },
      ],
      usage_stats: [
        {
          user_id: "trial-iso-6",
          ocr_used: 0,
          ai_requests_used: 0,
          usage_reset_date: "2026-12-17T12:00:00.000Z",
        },
      ],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: false,
    };
    const sb = createStatefulMockSupabase(db, { id: "trial-iso-6", email: "iso6@test.local" });

    // Perform 3 OCR scans
    for (let i = 1; i <= 3; i++) {
      const r = consumeOcrUsage("trial-iso-6", checkNow);
      await logFeatureUsageToSupabase(sb, "trial-iso-6", "OCR_SCAN", { request_id: r.requestId });
    }
    // Simulate a stale out-of-order hydration carrying old ocr_used=1 while pending AI/OCR exists
    const stalePlanState = computeEffectivePlanState(db.profiles[0] as any, checkNow);
    syncSupabaseSubscriptionSnapshot({
      uid: "trial-iso-6",
      role: "USER",
      effectivePlanState: stalePlanState,
      usageStats: { user_id: "trial-iso-6", ocr_used: 1, ai_requests_used: 0, usage_reset_date: "2026-12-17T00:00:00.000Z" },
      syncSource: "hydration",
    });
    assert.equal(getSubscriptionSnapshot("trial-iso-6", checkNow).record.ocr_used, 3);

    // Perform AI Analysis + AI Chat
    const ai1 = consumeAiUsage("ai_analysis", "trial-iso-6", checkNow);
    const dbAi1 = await logFeatureUsageToSupabase(sb, "trial-iso-6", "AI_ANALYSIS", {
      request_id: ai1.requestId,
    });
    const ai2 = consumeAiUsage("ai_chat", "trial-iso-6", checkNow);
    const dbAi2 = await logFeatureUsageToSupabase(sb, "trial-iso-6", "AI_CHAT", {
      request_id: ai2.requestId,
    });

    assert.equal(dbAi1.updatedStats?.ocr_used, 3);
    assert.equal(dbAi2.updatedStats?.ocr_used, 3);
    assert.equal(dbAi2.updatedStats?.ai_requests_used, 2);
    assert.equal(getSubscriptionSnapshot("trial-iso-6", checkNow).record.ocr_used, 3);
    assert.equal(getSubscriptionSnapshot("trial-iso-6", checkNow).record.ai_requests_used, 2);

    // Verify DB read error does NOT synthesize { ocr_used: 0, ai_requests_used: 0 }
    db.simulateUsageStatsSelectError = "permission denied for table usage_stats";
    const errOutcome = await ensureUsageStatsOutcome(sb, "trial-iso-6", checkNow);
    assert.equal(errOutcome.stats, null);
    assert.match(String(errOutcome.error), /permission denied/);
    db.simulateUsageStatsSelectError = null;
  });

  // TEST 7: Trial Limit Reached (10 OCR, 25 AI Total)
  await recordResult(7, "Trial Limit Enforced (10 OCR & 25 AI Total)", () => {
    hydrateSessionForTest({ uid: "trial-cap", role: "USER", plan: "TRIAL" });
    for (let i = 1; i <= 10; i++) {
      const r = consumeOcrUsage("trial-cap", checkNow);
      assert.equal(r.consumed, true);
      assert.equal(r.used, i);
    }
    const ocr11 = checkOcrAccess("trial-cap", checkNow);
    assert.equal(ocr11.allowed, false);
    assert.equal(ocr11.reason, "limit_reached");
    assert.equal(consumeOcrUsage("trial-cap", checkNow).consumed, false);

    for (let i = 1; i <= 25; i++) {
      const cat = i % 2 === 0 ? "ai_analysis" : "inventory_ai";
      const r = consumeAiUsage(cat, "trial-cap", checkNow);
      assert.equal(r.consumed, true);
      assert.equal(r.used, i);
    }
    const ai26 = checkAiAccess("ai_chat", "trial-cap", checkNow);
    assert.equal(ai26.allowed, false);
    assert.equal(ai26.reason, "limit_reached");
    assert.equal(consumeAiUsage("ai_chat", "trial-cap", checkNow).consumed, false);
  });

  // TEST 8: Trial Across Calendar Month Boundary Does NOT Reset
  await recordResult(8, "Trial Across Month Boundary Does NOT Reset", async () => {
    const dec28 = "2026-12-28T10:00:00.000Z";
    const jan4 = "2027-01-04T10:00:00.000Z";
    const jan1 = new Date("2027-01-01T12:00:00.000Z");
    const jan5 = new Date("2027-01-05T10:00:00.000Z");

    // 8A: Client lifecycle reconciliation across Dec 28 -> Jan 1 with poisoned calendar reset date Dec 31
    const rawTrial: Partial<SubscriptionRecord> = {
      user_plan: "TRIAL",
      trial_used: true,
      trial_start_date: dec28,
      trial_end_date: jan4,
      usage_reset_date: "2026-12-31T23:59:59.000Z",
      ocr_used: 4,
      ai_requests_used: 7,
    };
    const midTrial = reconcileSubscriptionLifecycle(rawTrial, jan1);
    assert.equal(midTrial.record.user_plan, "TRIAL");
    assert.equal(midTrial.record.ocr_used, 4);
    assert.equal(midTrial.record.ai_requests_used, 7);
    assert.equal(midTrial.record.usage_reset_date, jan4);

    // 8B: Supabase ensureUsageStatsOutcome across Jan 1 with poisoned usage_reset_date
    const db: MockDbState = {
      profiles: [
        {
          id: "trial-xmonth",
          email: "xmonth@test.local",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: dec28,
          trial_end: jan4,
        },
      ],
      usage_stats: [
        {
          user_id: "trial-xmonth",
          ocr_used: 4,
          ai_requests_used: 7,
          usage_reset_date: "2026-12-31T23:59:59.000Z",
        },
      ],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
    };
    const sb = createStatefulMockSupabase(db, { id: "trial-xmonth", email: "xmonth@test.local" });
    const statsMid = await ensureUsageStatsOutcome(sb, "trial-xmonth", jan1, {
      profile: db.profiles[0] as any,
    });
    assert.equal(statsMid.stats?.ocr_used, 4);
    assert.equal(statsMid.stats?.ai_requests_used, 7);
    assert.equal(statsMid.stats?.usage_reset_date, jan4);

    // 8C: After Jan 4 (Jan 5) -> Trial auto-expires cleanly to BASIC
    const afterTrial = reconcileSubscriptionLifecycle(midTrial.record, jan5);
    assert.equal(afterTrial.record.user_plan, "BASIC");
    assert.equal(afterTrial.record.trial_used, true);
  });

  // TEST 9: Plus User Monthly Limits & Reset
  await recordResult(9, "Plus User Limits (15 OCR, 50 AI) & Monthly Rollover", () => {
    hydrateSessionForTest({ uid: "plus-user", role: "USER", plan: "PLUS", ocrUsed: 14, aiUsed: 49 });
    assert.equal(checkOcrAccess("plus-user", checkNow).limit, 15);
    assert.equal(checkAiAccess("ai_chat", "plus-user", checkNow).limit, 50);
    assert.equal(checkHomeInventoryAccess("plus-user", checkNow).allowed, false);
    assert.equal(checkAiAccess("inventory_ai", "plus-user", checkNow).allowed, false);
    assert.equal(checkArchiveImportAccess("plus-user", checkNow).allowed, false);
    assert.equal(checkGoogleDriveAccess("backup", "plus-user", checkNow).allowed, false);

    assert.equal(consumeOcrUsage("plus-user", checkNow).used, 15);
    assert.equal(checkOcrAccess("plus-user", checkNow).reason, "limit_reached");
    assert.equal(consumeAiUsage("ai_analysis", "plus-user", checkNow).used, 50);
    assert.equal(checkAiAccess("ai_chat", "plus-user", checkNow).reason, "limit_reached");

    const rolled = reconcileSubscriptionLifecycle(
      {
        user_plan: "PLUS",
        ocr_used: 15,
        ai_requests_used: 50,
        usage_reset_date: "2026-12-10T00:00:00.000Z",
      },
      checkNow
    );
    assert.equal(rolled.record.ocr_used, 0);
    assert.equal(rolled.record.ai_requests_used, 0);
    assert.equal(rolled.record.usage_reset_date, "2027-01-10T00:00:00.000Z");
  });

  // TEST 10: Premium User Full Access & Limits
  await recordResult(10, "Premium User Full Access (100 OCR, 250 AI, Inventory, Archive, Drive)", async () => {
    hydrateSessionForTest({ uid: "premium-user", role: "USER", plan: "PREMIUM", ocrUsed: 10, aiUsed: 20 });
    assert.equal(checkOcrAccess("premium-user", checkNow).limit, 100);
    assert.equal(checkAiAccess("inventory_ai", "premium-user", checkNow).limit, 250);
    assert.equal(checkHomeInventoryAccess("premium-user", checkNow).allowed, true);
    assert.equal(canAddFromExpenseToInventory("premium-user", checkNow), true);
    assert.equal(checkArchiveImportAccess("premium-user", checkNow).allowed, true);
    assert.equal(checkGoogleDriveAccess("backup", "premium-user", checkNow).allowed, true);
    assert.equal(checkGoogleDriveAccess("restore", "premium-user", checkNow).allowed, true);

    const db: MockDbState = {
      profiles: [
        {
          id: "premium-user",
          email: "prem@test.local",
          role: "USER",
          plan: "PREMIUM",
          subscription_status: "ACTIVE",
        },
      ],
      usage_stats: [],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: true,
    };
    const sb = createStatefulMockSupabase(db, { id: "premium-user", email: "prem@test.local" });
    const bound = await bindGoogleDriveAccountForUser(
      sb,
      { id: "premium-user", email: "prem@test.local" } as any,
      { driveIdentifier: "google_email:prem@gmail.com", driveEmail: "prem@gmail.com" }
    );
    assert.equal(bound.ok, true);
    assert.equal(bound.code, "BOUND");
  });

  // TEST 11: Admin Unrestricted Override + Telemetry Logging
  await recordResult(11, "Admin Unrestricted Override & Telemetry", async () => {
    hydrateSessionForTest({
      uid: "admin-1",
      role: "ADMIN",
      plan: "PREMIUM",
      ocrUsed: 500,
      aiUsed: 900,
      simulatedPlan: null,
    });
    const snap = getSubscriptionSnapshot("admin-1", checkNow);
    assert.equal(snap.effectiveEntitlement, "ADMIN_UNRESTRICTED");
    assert.equal(snap.isAdminUnrestricted, true);
    assert.equal(checkOcrAccess("admin-1", checkNow).allowed, true);
    assert.equal(checkAiAccess("inventory_ai", "admin-1", checkNow).allowed, true);
    assert.equal(checkHomeInventoryAccess("admin-1", checkNow).allowed, true);
    assert.equal(checkArchiveImportAccess("admin-1", checkNow).allowed, true);
    assert.equal(checkGoogleDriveAccess("backup", "admin-1", checkNow).allowed, true);
    assert.equal(checkGoogleDriveAccess("restore", "admin-1", checkNow).allowed, true);
    assert.equal(ADMIN_UNRESTRICTED_ENTITLEMENTS.isAdminUnrestricted, true);

    const db: MockDbState = {
      profiles: [
        {
          id: "admin-1",
          email: "vasil.varshilov13@gmail.com",
          role: "ADMIN",
          plan: "BASIC",
          subscription_status: "ACTIVE",
        },
      ],
      usage_stats: [{ user_id: "admin-1", ocr_used: 500, ai_requests_used: 900 }],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: true,
    };
    const sb = createStatefulMockSupabase(db, {
      id: "admin-1",
      email: "vasil.varshilov13@gmail.com",
      role: "ADMIN",
    });
    const res = await logFeatureUsageToSupabase(sb, "admin-1", "INVENTORY_AI", {
      request_id: "req_admin_1",
    });
    assert.equal(res.logged, true);
    assert.equal(res.blocked, false);
    assert.equal(db.usage_stats[0].ai_requests_used, 901);
    assert.equal(db.usage_stats[0].ocr_used, 500);
    assert.equal(db.feature_usage_logs.length, 1);
  });

  // TEST 12: Admin Subscription Simulator
  await recordResult(12, "Admin Subscription Simulator (TRIAL / BASIC / PLUS / Exit)", () => {
    hydrateSessionForTest({ uid: "admin-sim", role: "ADMIN", plan: "PREMIUM", simulatedPlan: null });
    assert.equal(getSubscriptionSnapshot("admin-sim", checkNow).effectiveEntitlement, "ADMIN_UNRESTRICTED");

    setAdminSubscriptionSimulation("TRIAL", true);
    assert.equal(getSubscriptionSnapshot("admin-sim", checkNow).effectiveEntitlement, "TRIAL");
    assert.equal(checkArchiveImportAccess("admin-sim", checkNow).allowed, false);
    assert.equal(checkGoogleDriveAccess("backup", "admin-sim", checkNow).allowed, false);
    assert.equal(checkHomeInventoryAccess("admin-sim", checkNow).allowed, true);

    setAdminSubscriptionSimulation("PLUS", true);
    assert.equal(checkHomeInventoryAccess("admin-sim", checkNow).allowed, false);
    assert.equal(checkOcrAccess("admin-sim", checkNow).allowed, true);

    exitAdminSubscriptionSimulation(true);
    assert.equal(getSubscriptionSnapshot("admin-sim", checkNow).effectiveEntitlement, "ADMIN_UNRESTRICTED");
    assert.equal(checkArchiveImportAccess("admin-sim", checkNow).allowed, true);
    assert.equal(checkGoogleDriveAccess("backup", "admin-sim", checkNow).allowed, true);
  });

  // TEST 13: Admin Analytics Aggregation (Non-Zero, Normalized, Deduped, Refund-Excluded)
  await recordResult(13, "Admin Analytics Aggregation & Reset Accuracy", async () => {
    const db: MockDbState = {
      profiles: [
        {
          id: "admin-1",
          email: "vasil.varshilov13@gmail.com",
          display_name: "Admin",
          role: "ADMIN",
          plan: "PREMIUM",
          subscription_status: "ACTIVE",
          created_at: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "user-trial",
          email: "trialuser@test.local",
          display_name: "Trial User",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: "2026-12-10T00:00:00.000Z",
          trial_end: "2026-12-17T00:00:00.000Z",
          created_at: "2026-12-10T00:00:00.000Z",
        },
      ],
      usage_stats: [
        { user_id: "user-trial", ocr_used: 2, ai_requests_used: 3 },
        { user_id: "admin-1", ocr_used: 0, ai_requests_used: 1 },
      ],
      feature_usage_logs: [
        { id: "l1", user_id: "user-trial", feature_name: "OCR_SCAN", request_id: "r1", status: "completed", created_at: "2026-12-12T10:00:00.000Z" },
        { id: "l2", user_id: "user-trial", feature_name: "ocr_scan", request_id: "r2", status: "completed", created_at: "2026-12-12T10:01:00.000Z" },
        // Duplicate retry with same request_id should be deduplicated
        { id: "l2_dup", user_id: "user-trial", feature_name: "OCR_SCAN", request_id: "r2", status: "completed", created_at: "2026-12-12T10:01:05.000Z" },
        { id: "l3", user_id: "user-trial", feature_name: "AI_CHAT", request_id: "r3", status: "completed", created_at: "2026-12-12T10:02:00.000Z" },
        { id: "l4", user_id: "user-trial", feature_name: "AI_ANALYSIS", request_id: "r4", status: "completed", created_at: "2026-12-12T10:03:00.000Z" },
        { id: "l5", user_id: "user-trial", feature_name: "monthly_review", request_id: "r5", status: "completed", created_at: "2026-12-12T10:04:00.000Z" },
        { id: "l6", user_id: "admin-1", feature_name: "INVENTORY_AI", request_id: "r6", status: "completed", created_at: "2026-12-12T10:05:00.000Z" },
        // Refunded & blocked entries must NOT inflate totals
        { id: "l7", user_id: "user-trial", feature_name: "OCR_SCAN", request_id: "r7", status: "refunded", created_at: "2026-12-12T10:06:00.000Z" },
        { id: "l8", user_id: "user-trial", feature_name: "AI_CHAT", request_id: "r8", status: "blocked", created_at: "2026-12-12T10:07:00.000Z" },
      ],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
    };
    const sb = createStatefulMockSupabase(db, {
      id: "admin-1",
      email: "vasil.varshilov13@gmail.com",
      role: "ADMIN",
    });
    const overview = await fetchAdminOverview(sb);
    assert.equal(overview.usageAnalytics.totalOcrScans, 2);
    assert.equal(overview.usageAnalytics.totalAiChat, 1);
    assert.equal(overview.usageAnalytics.totalAiAnalysis, 1);
    assert.equal(overview.usageAnalytics.totalMonthlyReviews, 1);
    assert.equal(overview.usageAnalytics.totalInventoryAiRequests, 1);
    assert.equal(overview.usageAnalytics.totalAiRequests, 4);
  });

  // TEST 14: Request Idempotency & Execution-Failure Refund
  await recordResult(14, "Request Idempotency & Execution-Failure Refund", async () => {
    const liveNow = new Date();
    const liveTrialStart = new Date(liveNow.getTime() - 2 * DAY_MS).toISOString();
    const liveTrialEnd = new Date(liveNow.getTime() + 5 * DAY_MS).toISOString();
    hydrateSessionForTest({
      uid: "idemp-user",
      role: "USER",
      plan: "TRIAL",
      trialStart: liveTrialStart,
      trialEnd: liveTrialEnd,
      usageResetDate: liveTrialEnd,
      now: liveNow,
    });
    const db: MockDbState = {
      profiles: [
        {
          id: "idemp-user",
          email: "idemp@test.local",
          role: "USER",
          plan: "TRIAL",
          subscription_status: "ACTIVE",
          trial_used: true,
          trial_start: liveTrialStart,
          trial_end: liveTrialEnd,
        },
      ],
      usage_stats: [{ user_id: "idemp-user", ocr_used: 0, ai_requests_used: 0, usage_reset_date: liveTrialEnd }],
      feature_usage_logs: [],
      upgrade_requests: [],
      subscription_limits: [],
      cloud_sync_metadata: [],
      user_devices: [],
      admin_audit_logs: [],
      useRpc012: true,
    };
    const sb = createStatefulMockSupabase(db, { id: "idemp-user", email: "idemp@test.local" });

    // Local + Supabase duplicate requestId -> increments ONLY ONCE
    const first = consumeOcrUsage("idemp-user", liveNow, { requestId: "req_same_1" });
    const dupLocal = consumeOcrUsage("idemp-user", liveNow, { requestId: "req_same_1" });
    assert.equal(first.used, 1);
    assert.equal(dupLocal.used, 1);

    await logFeatureUsageToSupabase(sb, "idemp-user", "OCR_SCAN", { request_id: "req_same_1" });
    await logFeatureUsageToSupabase(sb, "idemp-user", "OCR_SCAN", { request_id: "req_same_1" });
    assert.equal(db.usage_stats[0].ocr_used, 1);
    assert.equal(db.feature_usage_logs.length, 1);

    // Refund locally + Supabase -> returns counter to 0 & marks log status refunded
    const localRefund = refundFeatureUsageLocal("ocr", "req_same_1", {
      specificUid: "idemp-user",
      now: liveNow,
    });
    assert.equal(localRefund.refunded, true);
    assert.equal(localRefund.record.ocr_used, 0);

    const dbOcrRefund = await refundFeatureUsageToSupabase(
      sb,
      "idemp-user",
      "OCR_SCAN",
      "req_same_1",
      "ocr_failed"
    );
    assert.equal(dbOcrRefund.refunded, false);
    assert.equal(db.usage_stats[0].ocr_used, 1);
    assert.equal(db.feature_usage_logs[0].status, "completed");

    // AI feature client refund continues to work via scoped refund_ai_feature_usage RPC
    await logFeatureUsageToSupabase(sb, "idemp-user", "AI_CHAT", { request_id: "req_ai_1" });
    const dbAiRefund = await refundFeatureUsageToSupabase(
      sb,
      "idemp-user",
      "AI_CHAT",
      "req_ai_1",
      "ai_failed"
    );
    assert.equal(dbAiRefund.refunded, true);
    assert.equal(dbAiRefund.updatedStats?.ai_requests_used, 0);
  });

  // TEST 15: Non-Destructive Data Safety & SQL Migration 012 Verification
  await recordResult(15, "SQL Migration 012 Static Safety & Entitlement Audit", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/012_trial_gating_and_atomic_usage_repair.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    assert.equal(/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(sql), false);
    assert.match(sql, /bf_usage_stats_select_own/);
    assert.match(sql, /bf_usage_stats_insert_own/);
    assert.match(sql, /bf_admin_usage_stats_update/);
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON public\.usage_stats TO authenticated/i);
    assert.match(sql, /REVOKE ALL ON public\.feature_usage_logs FROM PUBLIC, anon, authenticated/i);
    assert.match(sql, /GRANT SELECT ON public\.feature_usage_logs TO authenticated/i);
    assert.match(sql, /'archive_import', caller_is_admin OR effective_plan = 'PREMIUM'/);
    assert.match(sql, /'google_drive_backup', caller_is_admin OR effective_plan = 'PREMIUM'/);
    assert.match(sql, /'google_drive_restore', caller_is_admin OR effective_plan = 'PREMIUM'/);
    assert.match(sql, /IF effective_plan = 'TRIAL' THEN/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.refund_feature_usage/);
  });

  // TEST 16: Frozen OCR Files Untouched Verification
  await recordResult(16, "Frozen OCR Engine Files Exist & Preserve Hooks", () => {
    const frozenFiles = [
      "client/src/components/monthly/ScanReceiptModal.tsx",
      "client/src/components/monthly/ReceiptItemsEditor.tsx",
      "client/src/utils/receiptParser.ts",
      "client/src/utils/tesseractOcr.ts",
      "shared/receiptOcrGemini.ts",
    ];
    for (const rel of frozenFiles) {
      assert.equal(fs.existsSync(path.resolve(process.cwd(), rel)), true, `Missing ${rel}`);
    }
    const modal = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/monthly/ScanReceiptModal.tsx"),
      "utf8"
    );
    assert.match(modal, /checkOcrAccess\(\)/);
    assert.match(modal, /consumeOcrUsage\(\)/);
  });

  console.log("=== Subscription Usage & Entitlement Repair Verification Results ===");
  for (const r of results) {
    console.log(`[${r.status}] Test ${r.id}: ${r.name} — ${r.detail}`);
  }

  const failed = results.filter((r) => r.status === "FAIL");
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

runTests();
