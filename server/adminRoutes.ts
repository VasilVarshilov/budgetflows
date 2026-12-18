import type { Express, Request, Response } from "express";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import {
  isAdminEmail,
  normalizeUserRole,
  resolveUserRole,
  type UserRole,
} from "../shared/adminAccess";
import {
  computeAccumulatingOcrCredits,
  getNextUtcMidnightIso,
  getNextUtcMonthResetIso,
  getUtcDaysInMonth,
} from "../shared/ocrCredits";

type UserPlan = "TRIAL" | "BASIC" | "PLUS" | "PREMIUM";

const VALID_PLANS = new Set<UserPlan>(["TRIAL", "BASIC", "PLUS", "PREMIUM"]);
const VALID_ROLES = new Set<UserRole>(["USER", "ADMIN"]);
const VALID_SUBSCRIPTION_STATUSES = new Set(["ACTIVE", "EXPIRED", "CANCELED", "PAST_DUE"]);

const DAY_MS = 24 * 60 * 60 * 1000;

function normalizePlan(raw: unknown): UserPlan {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "PRO" || upper === "PLUS") return "PLUS";
  if (upper === "BASIC" || upper === "PREMIUM" || upper === "TRIAL") {
    return upper;
  }
  return "BASIC";
}

function resolveSupabaseServerEnv(): { url: string; secretKey: string } | null {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (!url || !secretKey) return null;
  return { url, secretKey };
}

function createServerSupabaseClient(url: string, secretKey: string): SupabaseClient {
  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function extractBearerToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || "");
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || null;
}

function resolveDisplayNameFromAuthUser(authUser: User): string {
  const identityData =
    Array.isArray(authUser.identities) && authUser.identities[0]?.identity_data
      ? (authUser.identities[0].identity_data as Record<string, unknown>)
      : {};
  return (
    String(authUser.user_metadata?.display_name || "").trim() ||
    String(authUser.user_metadata?.full_name || "").trim() ||
    String(authUser.user_metadata?.name || "").trim() ||
    String(identityData.full_name || "").trim() ||
    String(identityData.name || "").trim() ||
    (authUser.email ? authUser.email.split("@")[0] : "") ||
    "User"
  );
}

function detectDeviceFromUserAgent(
  userAgent: string,
  hint?: string | null
): { deviceLabel: string; platform: string; browserInfo: string } {
  const ua = (userAgent || "").toLowerCase();
  const cleanHint = typeof hint === "string" ? hint.trim().toLowerCase() : "";

  let deviceLabel = "Desktop";
  let platform = "desktop";

  if (/iphone/.test(ua)) {
    deviceLabel = "iPhone";
    platform = "ios";
  } else if (/ipad/.test(ua)) {
    deviceLabel = "iPad";
    platform = "ios";
  } else if (/android/.test(ua)) {
    deviceLabel = /mobile/.test(ua) ? "Android Phone" : "Android";
    platform = "android";
  } else if (cleanHint === "mobile_web") {
    deviceLabel = "Mobile Browser";
    platform = "mobile_web";
  } else if (/macintosh|mac os x/.test(ua)) {
    deviceLabel = "Mac Desktop";
    platform = "desktop";
  } else if (/windows/.test(ua)) {
    deviceLabel = "Windows Desktop";
    platform = "desktop";
  } else if (/linux/.test(ua)) {
    deviceLabel = "Linux Desktop";
    platform = "desktop";
  }

  let browser = "Browser";
  if (/edg\//.test(ua)) browser = "Edge";
  else if (/chrome|crios/.test(ua)) browser = "Chrome";
  else if (/firefox|fxios/.test(ua)) browser = "Firefox";
  else if (/safari/.test(ua)) browser = "Safari";

  return {
    deviceLabel,
    platform,
    browserInfo: browser,
  };
}

async function authenticateAdminRequest(
  req: Request,
  res: Response
): Promise<{ adminClient: SupabaseClient; adminUser: User; adminRole: UserRole } | null> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      code: "AUTH_REQUIRED",
      message: "Authentication required.",
    });
    return null;
  }

  const env = resolveSupabaseServerEnv();
  if (!env) {
    res.status(503).json({
      ok: false,
      code: "ADMIN_CONFIG_MISSING",
      message: "Supabase server administration credentials are not configured.",
    });
    return null;
  }

  const adminClient = createServerSupabaseClient(env.url, env.secretKey);
  const {
    data: { user },
    error,
  } = await adminClient.auth.getUser(token);

  if (error || !user) {
    res.status(401).json({
      ok: false,
      code: "INVALID_TOKEN",
      message: "Invalid or expired session.",
    });
    return null;
  }

  // Admin role is strictly independent from Subscription Plan (TRIAL/BASIC/PLUS/PREMIUM).
  const extraAdminEmails = process.env.ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || "";
  let profileRole: unknown = null;
  const { data: roleRow, error: roleErr } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!roleErr && roleRow) {
    profileRole = (roleRow as { role?: unknown }).role;
  }

  const resolvedRole = resolveUserRole({
    role: profileRole,
    email: user.email,
    extraAllowlistRaw: extraAdminEmails,
  });

  if (resolvedRole !== "ADMIN") {
    res.status(403).json({
      ok: false,
      code: "ADMIN_FORBIDDEN",
      message: "Administrator access required.",
    });
    return null;
  }

  return { adminClient, adminUser: user, adminRole: resolvedRole };
}

async function listAllAuthUsers(adminClient: SupabaseClient): Promise<User[]> {
  const users: User[] = [];
  let page = 1;
  const perPage = 1000;

  while (page <= 20) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw new Error(`auth.admin.listUsers failed: ${error.message}`);
    }
    const batch = Array.isArray(data?.users) ? data.users : [];
    users.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }

  return users;
}

async function safeSelectRows<T = Record<string, any>>(
  adminClient: SupabaseClient,
  relation: string,
  columns: string,
  warnings: string[],
  fallbackRelation?: string
): Promise<T[]> {
  const { data, error } = await adminClient.from(relation).select(columns);
  if (!error) {
    return (data || []) as T[];
  }
  if (fallbackRelation) {
    const fallbackRes = await adminClient.from(fallbackRelation).select("user_id");
    if (!fallbackRes.error) {
      return (fallbackRes.data || []) as T[];
    }
  }
  warnings.push(`${relation}: ${error.message}`);
  return [];
}

function normalizeUid(raw: unknown): string {
  return String(raw || "").trim().toLowerCase();
}

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /does not exist|schema cache|Could not find the/i.test(String(error.message || ""))
  );
}

async function upsertUsageStatsResilient(
  adminClient: SupabaseClient,
  payload: {
    user_id: string;
    ocr_used: number;
    ai_requests_used: number;
    usage_reset_date?: string;
    updated_at?: string;
  }
): Promise<{ data: Record<string, any> | null; error: { message: string } | null }> {
  const candidates: Record<string, unknown>[] = [
    payload,
    {
      user_id: payload.user_id,
      ocr_used: payload.ocr_used,
      ai_requests_used: payload.ai_requests_used,
      ...(payload.usage_reset_date ? { usage_reset_date: payload.usage_reset_date } : {}),
    },
    {
      user_id: payload.user_id,
      ocr_used: payload.ocr_used,
      ai_requests_used: payload.ai_requests_used,
    },
  ];

  let lastError: { message: string } | null = null;
  for (const candidate of candidates) {
    const res = await adminClient
      .from("usage_stats")
      .upsert(candidate, { onConflict: "user_id" })
      .select("*")
      .maybeSingle();

    if (!res.error) {
      return { data: (res.data as Record<string, any> | null) ?? candidate, error: null };
    }
    lastError = res.error;
    if (!isMissingColumnError(res.error)) {
      return { data: null, error: res.error };
    }
  }

  return { data: null, error: lastError };
}

async function countUserIdsFromRelation(
  adminClient: SupabaseClient,
  viewName: string,
  fallbackTable: string,
  warnings: string[]
): Promise<Map<string, number>> {
  const rows = await safeSelectRows<{ user_id?: string }>(
    adminClient,
    viewName,
    "user_id",
    warnings,
    fallbackTable
  );
  const map = new Map<string, number>();
  for (const row of rows) {
    const uid = normalizeUid(row?.user_id);
    if (!uid) continue;
    map.set(uid, (map.get(uid) || 0) + 1);
  }
  return map;
}

async function writeAdminAuditLog(
  adminClient: SupabaseClient,
  entry: {
    adminUserId: string;
    adminEmail: string;
    action: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    previousValue?: Record<string, unknown> | null;
    newValue?: Record<string, unknown> | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const payload = {
      admin_user_id: entry.adminUserId,
      admin_email: entry.adminEmail,
      action: entry.action,
      target_user_id: entry.targetUserId || null,
      target_email: entry.targetEmail || null,
      previous_value: entry.previousValue || null,
      new_value: entry.newValue || null,
      details: entry.details || {},
    };
    const { error } = await adminClient.from("admin_audit_logs").insert(payload);
    if (error) {
      // Fallback if DB CHECK constraint only has Phase 1 action names prior to migration 006
      if (error.code === "23514" || /check constraint/i.test(error.message || "")) {
        const { error: fallbackErr } = await adminClient.from("admin_audit_logs").insert({
          ...payload,
          action: "MANUAL_MODIFICATION",
          details: {
            ...(entry.details || {}),
            original_action: entry.action,
          },
        });
        if (!fallbackErr) return;
      }
      console.warn("[AdminAuditLog] Insert warning:", error.message);
    }
  } catch (err) {
    console.warn("[AdminAuditLog] Failed writing audit entry:", err);
  }
}

async function ensureProfileRowForTargetUser(
  adminClient: SupabaseClient,
  userId: string
): Promise<{ profile: Record<string, any>; created: boolean }> {
  const { data: existing } = await adminClient
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (existing) {
    return { profile: existing as Record<string, any>, created: false };
  }

  const { data: authData, error: authErr } = await adminClient.auth.admin.getUserById(userId);
  if (authErr || !authData?.user) {
    throw new Error(authErr?.message || "Target authentication user not found.");
  }

  const authUser = authData.user;
  const now = new Date();
  const createdIso = now.toISOString();
  const extraAdminEmails = process.env.ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || "";
  const bootstrapAdmin = isAdminEmail(authUser.email, extraAdminEmails);

  const insertPayload: Record<string, unknown> = {
    id: authUser.id,
    email: authUser.email || null,
    display_name: resolveDisplayNameFromAuthUser(authUser),
    role: bootstrapAdmin ? "ADMIN" : "USER",
    plan: bootstrapAdmin ? "PREMIUM" : "BASIC",
    subscription_status: "ACTIVE",
    trial_used: false,
    trial_start: null,
    trial_end: null,
    created_at: authUser.created_at || createdIso,
  };

  let { data: inserted, error: insertErr } = await adminClient
    .from("profiles")
    .insert(insertPayload)
    .select("*")
    .maybeSingle();

  if (insertErr && isMissingColumnError(insertErr)) {
    const fallbackPayload: Record<string, unknown> = { ...insertPayload };
    if (/role/i.test(insertErr.message || "")) {
      delete fallbackPayload.role;
    }
    if (/trial_used/i.test(insertErr.message || "")) {
      delete fallbackPayload.trial_used;
    }
    const retryRes = await adminClient
      .from("profiles")
      .insert(fallbackPayload)
      .select("*")
      .maybeSingle();
    inserted = retryRes.data;
    insertErr = retryRes.error;
    if (insertErr && isMissingColumnError(insertErr)) {
      const { role: _omittedRole, trial_used: _omittedTrialUsed, ...minimalPayload } =
        insertPayload;
      const minimalRes = await adminClient
        .from("profiles")
        .insert(minimalPayload)
        .select("*")
        .maybeSingle();
      inserted = minimalRes.data;
      insertErr = minimalRes.error;
    }
  }

  if (insertErr && insertErr.code !== "23505") {
    throw new Error(`Failed creating missing profile: ${insertErr.message}`);
  }

  if (insertErr?.code === "23505") {
    const { data: refetch } = await adminClient
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (refetch) {
      return { profile: refetch as Record<string, any>, created: false };
    }
  }

  return { profile: (inserted as Record<string, any>) || insertPayload, created: true };
}

function formatFeatureLabel(featureName: string): string {
  switch (featureName) {
    case "OCR_SCAN":
      return "Receipt OCR Scans";
    case "AI_CHAT":
      return "AI Assistant Chat";
    case "AI_MONTHLY_REVIEW":
      return "Monthly AI Reviews";
    case "AI_ANALYSIS":
      return "Financial AI Analysis";
    case "INVENTORY_AI":
      return "Inventory AI Insights";
    default:
      return featureName;
  }
}

export function registerAdminRoutes(app: Express): void {
  // Non-admin passive device tracking heartbeat for multi-device sync debugging
  app.post("/api/device/heartbeat", async (req, res) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        return res.status(401).json({ ok: false, code: "AUTH_REQUIRED" });
      }
      const env = resolveSupabaseServerEnv();
      if (!env) {
        return res.status(200).json({ ok: false, skipped: true });
      }

      const deviceId = String(req.body?.deviceId || "")
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 128);
      if (deviceId.length < 3) {
        return res.status(400).json({ ok: false, code: "INVALID_DEVICE_ID" });
      }

      const adminClient = createServerSupabaseClient(env.url, env.secretKey);
      const {
        data: { user },
        error: authErr,
      } = await adminClient.auth.getUser(token);
      if (authErr || !user) {
        return res.status(401).json({ ok: false, code: "INVALID_TOKEN" });
      }

      const ua = String(req.headers["user-agent"] || "");
      const parsed = detectDeviceFromUserAgent(ua, req.body?.platformHint);
      const nowIso = new Date().toISOString();

      const { error: upsertError } = await adminClient.from("user_devices").upsert(
        {
          user_id: user.id,
          device_id: deviceId,
          device_label: parsed.deviceLabel,
          platform: parsed.platform,
          browser_info: parsed.browserInfo,
          last_seen_at: nowIso,
        },
        { onConflict: "user_id,device_id" }
      );

      if (upsertError) {
        return res.status(200).json({ ok: false, skipped: true });
      }

      return res.json({ ok: true, deviceLabel: parsed.deviceLabel });
    } catch {
      return res.status(200).json({ ok: false, skipped: true });
    }
  });

  // Main Admin Overview & Support Telemetry Endpoint (Strict Admin Allowlist + JWT)
  app.get("/api/admin/overview", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const { adminClient } = auth;
    const warnings: string[] = [];

    try {
      const [
        authUsers,
        profilesResult,
        usageStatsRows,
        upgradeRequestRows,
        featureLogsRows,
        cloudSyncRows,
        userDevicesRows,
        auditLogsRows,
        monthlyUsersRows,
        expensesCountMap,
        incomesCountMap,
        inventoryCountMap,
        budgetsCountMap,
        shoppingCountMap,
        savingsGoalsCountMap,
        savingsTxCountMap,
        runtimeMonitoringResult,
      ] = await Promise.all([
        listAllAuthUsers(adminClient),
        (async (): Promise<{ rows: Record<string, any>[]; loaded: boolean }> => {
          const primary = await adminClient.from("profiles").select("*");
          if (!primary.error) {
            return {
              rows: (primary.data || []) as Record<string, any>[],
              loaded: true,
            };
          }
          const coreColumns = await adminClient
            .from("profiles")
            .select(
              "id, email, display_name, plan, subscription_status, trial_start, trial_end, created_at"
            );
          if (!coreColumns.error) {
            return {
              rows: (coreColumns.data || []) as Record<string, any>[],
              loaded: true,
            };
          }
          warnings.push(`profiles: ${primary.error.message}`);
          return { rows: [], loaded: false };
        })(),
        (async (): Promise<Record<string, any>[]> => {
          const primary = await adminClient.from("usage_stats").select("*");
          if (!primary.error) {
            return (primary.data || []) as Record<string, any>[];
          }
          const coreUsage = await adminClient
            .from("usage_stats")
            .select("user_id, ocr_used, ai_requests_used");
          if (!coreUsage.error) {
            return (coreUsage.data || []) as Record<string, any>[];
          }
          warnings.push(`usage_stats: ${primary.error.message}`);
          return [];
        })(),
        safeSelectRows<Record<string, any>>(
          adminClient,
          "upgrade_requests",
          "id, user_id, requested_plan, status, created_at",
          warnings
        ),
        safeSelectRows<Record<string, any>>(
          adminClient,
          "feature_usage_logs",
          "id, user_id, feature_name, created_at",
          warnings
        ),
        safeSelectRows<Record<string, any>>(
          adminClient,
          "cloud_sync_metadata",
          "user_id, last_synced_at, last_device_id, records_synced, migrated_from_local_at, updated_at",
          warnings
        ),
        safeSelectRows<Record<string, any>>(
          adminClient,
          "user_devices",
          "user_id, device_id, device_label, platform, browser_info, last_seen_at",
          warnings
        ),
        safeSelectRows<Record<string, any>>(
          adminClient,
          "admin_audit_logs",
          "id, created_at, admin_user_id, admin_email, action, target_user_id, target_email, previous_value, new_value, details",
          warnings
        ),
        safeSelectRows<{ user_id?: string }>(
          adminClient,
          "monthly_records_with_users",
          "user_id",
          warnings,
          "user_monthly_records"
        ),
        countUserIdsFromRelation(adminClient, "expenses_with_users", "user_expenses", warnings),
        countUserIdsFromRelation(adminClient, "income_with_users", "user_incomes", warnings),
        countUserIdsFromRelation(adminClient, "inventory_with_users", "home_inventory", warnings),
        countUserIdsFromRelation(adminClient, "budgets_with_users", "user_budgets", warnings),
        countUserIdsFromRelation(
          adminClient,
          "shopping_checklists_with_users",
          "shopping_checklists",
          warnings
        ),
        countUserIdsFromRelation(
          adminClient,
          "savings_goals_with_users",
          "savings_goals",
          warnings
        ),
        countUserIdsFromRelation(adminClient, "savings_with_users", "user_savings", warnings),
        (async () => {
          const nowUtc = new Date();
          const dailyBucket = nowUtc.toISOString().slice(0, 10);
          const monthlyBucket = nowUtc.toISOString().slice(0, 7);
          const utcMonthDays = getUtcDaysInMonth(nowUtc);
          const nextCreditAt = getNextUtcMidnightIso(nowUtc);
          const monthlyResetAt = getNextUtcMonthResetIso(nowUtc);
          const perUserCommunityMap = new Map<
            string,
            { dailyUsed: number; monthlyUsed: number }
          >();

          const makeUnavailable = (msg: string) => ({
            monitoring: {
              runtimeConfigAvailable: false,
              telemetryUnavailable: true,
              errorMessage: msg,
              freeCommunityMode: false,
              creditModel: "accumulating_daily_utc",
              communityOcrDailyLimit: null,
              communityOcrMonthlyLimit: null,
              monthlyMaxCredits: utcMonthDays,
              utcMonthDays,
              nextCreditAt,
              monthlyResetAt,
              communityOcrGlobalDailyLimit: null,
              communityOcrGlobalMonthlyLimit: null,
              ocrEmergencyStop: true,
              globalDailyOcrUsed: 0,
              globalMonthlyOcrUsed: 0,
              globalDailyOcrRemaining: null,
              globalMonthlyOcrRemaining: null,
              blockedDailyCount: 0,
              blockedMonthlyCount: 0,
              blockedDailyByReason: {},
              blockedMonthlyByReason: {},
              utcDayKey: dailyBucket,
              utcMonthKey: monthlyBucket,
              updatedAt: null,
            },
            perUserCommunityMap,
          });

          try {
            const [
              { data: cfg, error: cfgErr },
              { data: counters },
              blockedRes,
              dailyUserRes,
              monthlyUserRes,
            ] = await Promise.all([
              adminClient.from("app_runtime_config").select("*").eq("id", 1).maybeSingle(),
              adminClient
                .from("ocr_global_usage_counters")
                .select("bucket_type, bucket_key, used_count")
                .in("bucket_key", [dailyBucket, monthlyBucket]),
              adminClient
                .from("ocr_blocked_usage_counters")
                .select("bucket_type, bucket_key, reason, blocked_count")
                .in("bucket_key", [dailyBucket, monthlyBucket]),
              adminClient
                .from("community_ocr_daily_usage")
                .select("user_id, used_count")
                .eq("utc_day", dailyBucket),
              adminClient
                .from("community_ocr_monthly_usage")
                .select("user_id, used_count")
                .eq("utc_month", monthlyBucket),
            ]);

            if (cfgErr || !cfg) {
              const errMsg = cfgErr?.message || "Runtime OCR configuration row missing.";
              warnings.push(`runtime_ocr_monitoring: ${errMsg}`);
              return makeUnavailable(errMsg);
            }

            if (!dailyUserRes.error && Array.isArray(dailyUserRes.data)) {
              for (const row of dailyUserRes.data) {
                const uid = normalizeUid((row as any).user_id);
                if (!uid) continue;
                const existing = perUserCommunityMap.get(uid) || {
                  dailyUsed: 0,
                  monthlyUsed: 0,
                };
                existing.dailyUsed = Math.max(0, Number((row as any).used_count ?? 0) || 0);
                perUserCommunityMap.set(uid, existing);
              }
            }
            if (!monthlyUserRes.error && Array.isArray(monthlyUserRes.data)) {
              for (const row of monthlyUserRes.data) {
                const uid = normalizeUid((row as any).user_id);
                if (!uid) continue;
                const existing = perUserCommunityMap.get(uid) || {
                  dailyUsed: 0,
                  monthlyUsed: 0,
                };
                existing.monthlyUsed = Math.max(0, Number((row as any).used_count ?? 0) || 0);
                perUserCommunityMap.set(uid, existing);
              }
            }

            const dailyRow = (counters || []).find(
              (c: any) => c.bucket_type === "daily" && c.bucket_key === dailyBucket
            );
            const monthlyRow = (counters || []).find(
              (c: any) => c.bucket_type === "monthly" && c.bucket_key === monthlyBucket
            );

            let blockedDailyCount = 0;
            let blockedMonthlyCount = 0;
            const blockedDailyByReason: Record<string, number> = {};
            const blockedMonthlyByReason: Record<string, number> = {};

            if (!blockedRes.error && Array.isArray(blockedRes.data)) {
              for (const bRow of blockedRes.data) {
                const bType = String((bRow as any).bucket_type || "");
                const bKey = String((bRow as any).bucket_key || "");
                const reason = String((bRow as any).reason || "").trim();
                const cnt = Math.max(0, Number((bRow as any).blocked_count ?? 0) || 0);
                if (bType === "daily" && bKey === dailyBucket && reason) {
                  blockedDailyCount += cnt;
                  blockedDailyByReason[reason] = (blockedDailyByReason[reason] || 0) + cnt;
                } else if (bType === "monthly" && bKey === monthlyBucket && reason) {
                  blockedMonthlyCount += cnt;
                  blockedMonthlyByReason[reason] =
                    (blockedMonthlyByReason[reason] || 0) + cnt;
                }
              }
            }

            const dailyLimit =
              (cfg as any).community_ocr_daily_limit === null ||
              (cfg as any).community_ocr_daily_limit === undefined
                ? null
                : Math.trunc(Number((cfg as any).community_ocr_daily_limit));
            const monthlyLimit =
              (cfg as any).community_ocr_monthly_limit === null ||
              (cfg as any).community_ocr_monthly_limit === undefined
                ? null
                : Math.trunc(Number((cfg as any).community_ocr_monthly_limit));
            const globalDailyLimit =
              (cfg as any).community_ocr_global_daily_limit === null ||
              (cfg as any).community_ocr_global_daily_limit === undefined
                ? null
                : Math.trunc(Number((cfg as any).community_ocr_global_daily_limit));
            const globalMonthlyLimit =
              (cfg as any).community_ocr_global_monthly_limit === null ||
              (cfg as any).community_ocr_global_monthly_limit === undefined
                ? null
                : Math.trunc(Number((cfg as any).community_ocr_global_monthly_limit));

            const limitsValid =
              dailyLimit !== null &&
              dailyLimit >= 1 &&
              monthlyLimit !== null &&
              monthlyLimit >= 1 &&
              globalDailyLimit !== null &&
              globalDailyLimit >= 1 &&
              globalMonthlyLimit !== null &&
              globalMonthlyLimit >= 1;

            const globalDailyOcrUsed = Math.max(0, Number(dailyRow?.used_count ?? 0) || 0);
            const globalMonthlyOcrUsed = Math.max(0, Number(monthlyRow?.used_count ?? 0) || 0);
            const freeCommunityMode = Boolean((cfg as any).free_community_mode);
            const runtimeConfigAvailable = !freeCommunityMode || limitsValid;

            return {
              monitoring: {
                runtimeConfigAvailable,
                telemetryUnavailable: false,
                errorMessage: runtimeConfigAvailable
                  ? null
                  : "Runtime OCR limits are invalid; fail-closed protection active.",
                freeCommunityMode,
                creditModel: "accumulating_daily_utc",
                communityOcrDailyLimit: dailyLimit,
                communityOcrMonthlyLimit: utcMonthDays,
                monthlyMaxCredits: utcMonthDays,
                utcMonthDays,
                nextCreditAt,
                monthlyResetAt,
                communityOcrGlobalDailyLimit: globalDailyLimit,
                communityOcrGlobalMonthlyLimit: globalMonthlyLimit,
                ocrEmergencyStop: Boolean((cfg as any).ocr_emergency_stop),
                globalDailyOcrUsed,
                globalMonthlyOcrUsed,
                globalDailyOcrRemaining:
                  globalDailyLimit !== null
                    ? Math.max(0, globalDailyLimit - globalDailyOcrUsed)
                    : null,
                globalMonthlyOcrRemaining:
                  globalMonthlyLimit !== null
                    ? Math.max(0, globalMonthlyLimit - globalMonthlyOcrUsed)
                    : null,
                blockedDailyCount,
                blockedMonthlyCount,
                blockedDailyByReason,
                blockedMonthlyByReason,
                utcDayKey: dailyBucket,
                utcMonthKey: monthlyBucket,
                updatedAt: (cfg as any).updated_at ? String((cfg as any).updated_at) : null,
              },
              perUserCommunityMap,
            };
          } catch (err: any) {
            const errMsg = err?.message || "Failed reading runtime OCR monitoring state.";
            warnings.push(`runtime_ocr_monitoring: ${errMsg}`);
            return makeUnavailable(errMsg);
          }
        })(),
      ]);

      const runtimeModeMonitoring = runtimeMonitoringResult.monitoring;
      const perUserCommunityMap = runtimeMonitoringResult.perUserCommunityMap;

      const profilesLoaded = profilesResult.loaded;
      const profilesRows = profilesResult.rows;

      const authMap = new Map<string, User>(
        authUsers.map((u) => [normalizeUid(u.id), u])
      );
      const profileMap = new Map<string, Record<string, any>>(
        profilesRows.filter((p) => p?.id).map((p) => [normalizeUid(p.id), p])
      );
      const usageMap = new Map<string, Record<string, any>>(
        usageStatsRows.filter((u) => u?.user_id).map((u) => [normalizeUid(u.user_id), u])
      );
      const cloudMap = new Map<string, Record<string, any>>(
        cloudSyncRows.filter((c) => c?.user_id).map((c) => [normalizeUid(c.user_id), c])
      );
      const monthlyCountMap = new Map<string, number>();
      for (const r of monthlyUsersRows) {
        const uid = normalizeUid(r?.user_id);
        if (uid) {
          monthlyCountMap.set(uid, (monthlyCountMap.get(uid) || 0) + 1);
        }
      }

      const devicesByUser = new Map<string, Array<{
        deviceId: string;
        deviceLabel: string;
        platform: string;
        browserInfo: string | null;
        lastSeenAt: string | null;
      }>>();
      for (const row of userDevicesRows) {
        const uid = normalizeUid(row?.user_id);
        if (!uid) continue;
        const list = devicesByUser.get(uid) || [];
        list.push({
          deviceId: String(row.device_id || ""),
          deviceLabel: String(row.device_label || "Desktop"),
          platform: String(row.platform || "web"),
          browserInfo: row.browser_info ? String(row.browser_info) : null,
          lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : null,
        });
        devicesByUser.set(uid, list);
      }

      const lastFeatureActivityByUser = new Map<string, string>();
      const perUserFeatureCounts = new Map<string, { ocr: number; ai: number }>();
      const featureCounts = new Map<string, number>();
      const dailyTrendMap = new Map<string, { ocrScans: number; aiRequests: number }>();

      const now = new Date();
      for (let offset = 13; offset >= 0; offset--) {
        const d = new Date(now.getTime() - offset * DAY_MS);
        const key = d.toISOString().slice(0, 10);
        dailyTrendMap.set(key, { ocrScans: 0, aiRequests: 0 });
      }

      for (const logRow of featureLogsRows) {
        const uid = normalizeUid(logRow?.user_id);
        const fname = String(logRow?.feature_name || "");
        const createdAt = logRow?.created_at ? String(logRow.created_at) : "";
        if (fname) {
          featureCounts.set(fname, (featureCounts.get(fname) || 0) + 1);
        }
        if (uid) {
          const prev = lastFeatureActivityByUser.get(uid);
          if (createdAt && (!prev || createdAt > prev)) {
            lastFeatureActivityByUser.set(uid, createdAt);
          }
          const counters = perUserFeatureCounts.get(uid) || { ocr: 0, ai: 0 };
          if (fname === "OCR_SCAN") counters.ocr += 1;
          else if (fname) counters.ai += 1;
          perUserFeatureCounts.set(uid, counters);
        }
        if (createdAt) {
          const dayKey = createdAt.slice(0, 10);
          const bucket = dailyTrendMap.get(dayKey);
          if (bucket) {
            if (fname === "OCR_SCAN") bucket.ocrScans += 1;
            else bucket.aiRequests += 1;
          }
        }
      }

      const allUserIds = new Set<string>([
        ...Array.from(authMap.keys()),
        ...Array.from(profileMap.keys()),
      ]);

      const nowMs = now.getTime();
      const startOfTodayUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
      ).getTime();
      const startOfMonthUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
      ).getTime();

      let trialUsers = 0;
      let basicUsers = 0;
      let plusUsers = 0;
      let premiumUsers = 0;
      let registeredToday = 0;
      let registeredThisMonth = 0;

      const extraAdminEmails =
        process.env.ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || "";

      const users = Array.from(allUserIds).map((uidKey) => {
        const authUser = authMap.get(uidKey) || null;
        const prof = profileMap.get(uidKey) || null;
        const usage = usageMap.get(uidKey) || null;
        const cloud = cloudMap.get(uidKey) || null;
        const canonicalUid = String(prof?.id || authUser?.id || uidKey);

        const hasProfile = profilesLoaded ? Boolean(prof) : true;
        const isActuallyMissingProfile = profilesLoaded && !prof;
        const email =
          String(prof?.email || authUser?.email || "").trim() || "(no-email)";
        const displayName =
          String(prof?.display_name || "").trim() ||
          (authUser ? resolveDisplayNameFromAuthUser(authUser) : "User");
        const role = resolveUserRole({
          role: prof?.role,
          email: prof?.email || authUser?.email,
          extraAllowlistRaw: extraAdminEmails,
        });
        const rawPlan = normalizePlan(prof?.plan);
        const trialEndIso = prof?.trial_end ? String(prof.trial_end) : null;
        const trialEndMs = trialEndIso ? Date.parse(trialEndIso) : NaN;
        const isExpiredTrial =
          rawPlan === "TRIAL" && Number.isFinite(trialEndMs) && trialEndMs <= nowMs;
        const plan: UserPlan = isExpiredTrial ? "BASIC" : rawPlan;
        const subscriptionStatus = isExpiredTrial
          ? "EXPIRED"
          : String(prof?.subscription_status || "ACTIVE").toUpperCase();
        const trialUsed = Boolean(
          prof?.trial_used ||
            rawPlan === "TRIAL" ||
            prof?.trial_start ||
            trialEndIso ||
            subscriptionStatus === "EXPIRED"
        );
        const createdAt =
          (authUser?.created_at ? String(authUser.created_at) : null) ||
          (prof?.created_at ? String(prof.created_at) : null);

        if (prof) {
          if (plan === "TRIAL") trialUsers += 1;
          else if (plan === "BASIC") basicUsers += 1;
          else if (plan === "PLUS") plusUsers += 1;
          else if (plan === "PREMIUM") premiumUsers += 1;
        }

        const createdMs = createdAt ? Date.parse(createdAt) : NaN;
        if (Number.isFinite(createdMs)) {
          if (createdMs >= startOfTodayUtc) registeredToday += 1;
          if (createdMs >= startOfMonthUtc) registeredThisMonth += 1;
        }

        const expensesCount = expensesCountMap.get(uidKey) || 0;
        const incomesCount = incomesCountMap.get(uidKey) || 0;
        const inventoryCount = inventoryCountMap.get(uidKey) || 0;
        const budgetsCount = budgetsCountMap.get(uidKey) || 0;
        const shoppingListsCount = shoppingCountMap.get(uidKey) || 0;
        const savingsGoalsCount = savingsGoalsCountMap.get(uidKey) || 0;
        const savingsTransactionsCount = savingsTxCountMap.get(uidKey) || 0;
        const monthlyCount = monthlyCountMap.get(uidKey) || 0;
        const totalCloudRecordsCalculated =
          expensesCount +
          incomesCount +
          inventoryCount +
          budgetsCount +
          shoppingListsCount +
          savingsGoalsCount +
          savingsTransactionsCount +
          monthlyCount;

        const userDevices = [...(devicesByUser.get(uidKey) || [])].sort((a, b) =>
          String(b.lastSeenAt || "").localeCompare(String(a.lastSeenAt || ""))
        );
        const lastCloudDeviceId = cloud?.last_device_id ? String(cloud.last_device_id) : null;
        if (
          lastCloudDeviceId &&
          !userDevices.some((d) => d.deviceId === lastCloudDeviceId)
        ) {
          userDevices.push({
            deviceId: lastCloudDeviceId,
            deviceLabel: "Desktop",
            platform: "web",
            browserInfo: null,
            lastSeenAt: cloud?.last_synced_at ? String(cloud.last_synced_at) : null,
          });
        }

        const currentDeviceCount = userDevices.length;
        const lastActiveDevice = userDevices[0]?.deviceLabel || null;
        const lastActiveDeviceAt =
          userDevices[0]?.lastSeenAt ||
          (cloud?.last_synced_at ? String(cloud.last_synced_at) : null);

        const lastSyncedAt = cloud?.last_synced_at ? String(cloud.last_synced_at) : null;
        const lastSyncMs = lastSyncedAt ? Date.parse(lastSyncedAt) : NaN;
        const recordsSynced = Number(cloud?.records_synced ?? 0) || 0;

        let storageHealthIssue: string | null = null;
        if (isActuallyMissingProfile) {
          storageHealthIssue = "Missing public.profiles row for authenticated user.";
        } else if (totalCloudRecordsCalculated > 0 && !cloud) {
          storageHealthIssue =
            "Cloud domain records exist without a cloud_sync_metadata record.";
        } else if (cloud && (recordsSynced < 0 || (recordsSynced === 0 && totalCloudRecordsCalculated > 5))) {
          storageHealthIssue =
            "cloud_sync_metadata records_synced counter is out of sync with stored rows.";
        }

        let cloudSyncStatus:
          | "healthy"
          | "stale_7d"
          | "stale_30d"
          | "never_synced"
          | "missing_profile"
          | "error" = "never_synced";

        if (isActuallyMissingProfile) {
          cloudSyncStatus = "missing_profile";
        } else if (storageHealthIssue) {
          cloudSyncStatus = "error";
        } else if (Number.isFinite(lastSyncMs)) {
          const ageMs = nowMs - lastSyncMs;
          if (ageMs >= 30 * DAY_MS) cloudSyncStatus = "stale_30d";
          else if (ageMs >= 7 * DAY_MS) cloudSyncStatus = "stale_7d";
          else cloudSyncStatus = "healthy";
        } else {
          cloudSyncStatus = "never_synced";
        }

        const ocrFromLogs = perUserFeatureCounts.get(uidKey)?.ocr || 0;
        const aiFromLogs = perUserFeatureCounts.get(uidKey)?.ai || 0;
        const ocrUsed = Math.max(Number(usage?.ocr_used ?? 0) || 0, ocrFromLogs);
        const aiRequestsUsed = Math.max(
          Number(usage?.ai_requests_used ?? 0) || 0,
          aiFromLogs
        );

        const lastActivityCandidates = [
          lastFeatureActivityByUser.get(uidKey),
          usage?.updated_at ? String(usage.updated_at) : null,
          lastSyncedAt,
          authUser?.last_sign_in_at ? String(authUser.last_sign_in_at) : null,
        ].filter((v): v is string => Boolean(v));
        const lastFeatureActivityAt = lastActivityCandidates.sort((a, b) =>
          b.localeCompare(a)
        )[0] || null;

        const usageResetDate = usage?.usage_reset_date
          ? String(usage.usage_reset_date)
          : usage?.reset_date
          ? String(usage.reset_date)
          : usage?.reset_at
          ? String(usage.reset_at)
          : null;

        const regCandidates = [
          authUser?.created_at ? String(authUser.created_at) : null,
          prof?.created_at ? String(prof.created_at) : null,
        ]
          .filter((v): v is string => Boolean(v))
          .sort((a, b) => Date.parse(a) - Date.parse(b));
        const communityDailyUsed = perUserCommunityMap.get(uidKey)?.dailyUsed ?? 0;
        const communityMonthlyUsed = perUserCommunityMap.get(uidKey)?.monthlyUsed ?? 0;
        const creditCalc = computeAccumulatingOcrCredits({
          registeredAt: regCandidates[0] ?? now,
          now,
          usedThisMonth: communityMonthlyUsed,
        });

        return {
          id: canonicalUid,
          email,
          displayName,
          role,
          plan,
          subscriptionStatus,
          trialUsed,
          createdAt,
          trialStart: prof?.trial_start ? String(prof.trial_start) : null,
          trialEnd: prof?.trial_end ? String(prof.trial_end) : null,
          lastLogin: authUser?.last_sign_in_at ? String(authUser.last_sign_in_at) : null,
          authProvider: String(
            authUser?.app_metadata?.provider || "email"
          ).toLowerCase(),
          hasProfile,
          ocrUsed,
          aiRequestsUsed,
          communityOcrDailyUsed: communityDailyUsed,
          communityOcrMonthlyUsed: communityMonthlyUsed,
          ...(role !== "ADMIN"
            ? {
                communityOcrEarnedCredits: creditCalc.earnedCredits,
                communityOcrAvailableCredits: creditCalc.availableCredits,
              }
            : {}),
          communityOcrMonthlyMaxCredits: creditCalc.monthlyMaxCredits,
          usageResetDate,
          lastFeatureActivityAt,
          currentDeviceCount,
          lastActiveDevice,
          lastActiveDeviceAt,
          devices: userDevices,
          cloudSyncStatus,
          lastSyncedAt,
          recordsSynced,
          storageHealthIssue,
          storageStats: {
            expensesCount,
            incomesCount,
            inventoryCount,
            budgetsCount,
            shoppingListsCount,
            savingsGoalsCount,
            savingsTransactionsCount,
            totalCloudRecordsCalculated,
          },
        };
      });

      users.sort((a, b) =>
        String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
      );

      const userById = new Map(users.map((u) => [normalizeUid(u.id), u]));

      const upgradeRequests = [...upgradeRequestRows]
        .map((r) => {
          const target = userById.get(normalizeUid(r.user_id));
          return {
            id: String(r.id || ""),
            userId: String(r.user_id || ""),
            email: target?.email || "(unknown user)",
            displayName: target?.displayName || "User",
            currentPlan: target?.plan || "BASIC",
            requestedPlan:
              String(r.requested_plan || "").toUpperCase() === "PREMIUM"
                ? ("PREMIUM" as const)
                : ("PLUS" as const),
            status: String(r.status || "PENDING").toUpperCase(),
            createdAt: String(r.created_at || new Date().toISOString()),
          };
        })
        .filter((r) => Boolean(r.id))
        .sort((a, b) => {
          if (a.status === "PENDING" && b.status !== "PENDING") return -1;
          if (a.status !== "PENDING" && b.status === "PENDING") return 1;
          return b.createdAt.localeCompare(a.createdAt);
        });

      // Usage Analytics aggregation from both feature_usage_logs and usage_stats
      const totalOcrFromLogs = featureCounts.get("OCR_SCAN") || 0;
      const totalMonthlyReviews = featureCounts.get("AI_MONTHLY_REVIEW") || 0;
      const totalInventoryAiRequests = featureCounts.get("INVENTORY_AI") || 0;
      const totalAiChat = featureCounts.get("AI_CHAT") || 0;
      const totalAiAnalysis = featureCounts.get("AI_ANALYSIS") || 0;

      const totalOcrFromStats = users.reduce((sum, u) => sum + u.ocrUsed, 0);
      const totalAiFromStats = users.reduce((sum, u) => sum + u.aiRequestsUsed, 0);
      const totalAiFromLogs =
        totalMonthlyReviews + totalInventoryAiRequests + totalAiChat + totalAiAnalysis;

      const totalOcrScans = Math.max(totalOcrFromLogs, totalOcrFromStats);
      const totalAiRequests = Math.max(totalAiFromLogs, totalAiFromStats);

      const knownFeatures = [
        "OCR_SCAN",
        "AI_CHAT",
        "AI_MONTHLY_REVIEW",
        "AI_ANALYSIS",
        "INVENTORY_AI",
      ];
      for (const key of Array.from(featureCounts.keys())) {
        if (!knownFeatures.includes(key)) knownFeatures.push(key);
      }

      const rawBreakdown = knownFeatures.map((fname) => ({
        featureName: fname,
        label: formatFeatureLabel(fname),
        count: featureCounts.get(fname) || 0,
      }));
      const totalEvents = rawBreakdown.reduce((sum, item) => sum + item.count, 0);
      const featureBreakdown = rawBreakdown
        .map((item) => ({
          ...item,
          sharePercent:
            totalEvents > 0 ? Math.round((item.count / totalEvents) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count);

      const dailyTrend = Array.from(dailyTrendMap.entries()).map(([date, vals]) => ({
        date,
        ocrScans: vals.ocrScans,
        aiRequests: vals.aiRequests,
        total: vals.ocrScans + vals.aiRequests,
      }));

      const mostActiveUsers = users
        .map((u) => ({
          userId: u.id,
          email: u.email,
          displayName: u.displayName,
          plan: u.plan,
          ocrUsage: u.ocrUsed,
          aiUsage: u.aiRequestsUsed,
          totalUsage: u.ocrUsed + u.aiRequestsUsed,
          lastActivity: u.lastFeatureActivityAt || u.lastLogin,
        }))
        .filter((u) => u.totalUsage > 0 || Boolean(u.lastActivity))
        .sort((a, b) => {
          if (b.totalUsage !== a.totalUsage) return b.totalUsage - a.totalUsage;
          return String(b.lastActivity || "").localeCompare(String(a.lastActivity || ""));
        })
        .slice(0, 25);

      const profilesCreated = profilesLoaded
        ? users.filter((u) => u.hasProfile).length
        : profileMap.size;
      const missingProfileUsers = profilesLoaded
        ? users.filter((u) => !u.hasProfile)
        : [];
      const totalCloudUsers = users.filter(
        (u) => Boolean(u.lastSyncedAt) || u.storageStats.totalCloudRecordsCalculated > 0
      ).length;
      const cloudStorageEnabled = users.filter((u) => Boolean(u.lastSyncedAt)).length;
      const notSynced7dUsers = users.filter((u) => {
        if (!u.lastSyncedAt) return u.hasProfile;
        return nowMs - Date.parse(u.lastSyncedAt) >= 7 * DAY_MS;
      });
      const notSynced30dUsers = users.filter((u) => {
        if (!u.lastSyncedAt) return u.hasProfile;
        return nowMs - Date.parse(u.lastSyncedAt) >= 30 * DAY_MS;
      });
      const storageErrorUsers = users.filter((u) => Boolean(u.storageHealthIssue));
      const healthyUsersCount = users.filter(
        (u) => u.cloudSyncStatus === "healthy"
      ).length;
      const syncHealthPercent =
        users.length > 0
          ? Math.round(
              ((users.length - storageErrorUsers.length) / users.length) * 100
            )
          : 100;

      const auditLogs = [...auditLogsRows]
        .map((row) => ({
          id: String(row.id || ""),
          createdAt: String(row.created_at || new Date().toISOString()),
          adminUserId: row.admin_user_id ? String(row.admin_user_id) : null,
          adminEmail: String(row.admin_email || ""),
          action: String(row.action || "MANUAL_MODIFICATION"),
          targetUserId: row.target_user_id ? String(row.target_user_id) : null,
          targetEmail: row.target_email ? String(row.target_email) : null,
          previousValue:
            row.previous_value && typeof row.previous_value === "object"
              ? (row.previous_value as Record<string, unknown>)
              : null,
          newValue:
            row.new_value && typeof row.new_value === "object"
              ? (row.new_value as Record<string, unknown>)
              : null,
          details:
            row.details && typeof row.details === "object"
              ? (row.details as Record<string, unknown>)
              : null,
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 200);

      return res.json({
        ok: true,
        generatedAt: now.toISOString(),
        summary: {
          totalUsers: users.length,
          trialUsers,
          basicUsers,
          plusUsers,
          premiumUsers,
          registeredToday,
          registeredThisMonth,
          pendingUpgradeRequests: upgradeRequests.filter((r) => r.status === "PENDING")
            .length,
        },
        users,
        upgradeRequests,
        usageAnalytics: {
          totalOcrScans,
          totalAiRequests,
          totalMonthlyReviews,
          totalInventoryAiRequests,
          totalAiChat,
          totalAiAnalysis,
          featureBreakdown,
          dailyTrend,
          mostActiveUsers,
        },
        cloudHealth: {
          totalCloudUsers,
          profilesCreated,
          usersMissingProfile: missingProfileUsers.length,
          cloudStorageEnabled,
          healthyUsersCount,
          syncHealthPercent,
          notSynced7dCount: notSynced7dUsers.length,
          notSynced30dCount: notSynced30dUsers.length,
          storageErrorCount: storageErrorUsers.length,
          notSynced7dUsers: notSynced7dUsers.slice(0, 50),
          notSynced30dUsers: notSynced30dUsers.slice(0, 50),
          missingProfileUsers: missingProfileUsers.slice(0, 50),
          storageErrorUsers: storageErrorUsers.slice(0, 50),
        },
        auditLogs,
        runtimeMode: runtimeModeMonitoring,
        warnings,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "ADMIN_OVERVIEW_FAILED",
        message: err?.message || "Failed loading Admin Portal telemetry.",
      });
    }
  });

  // Admin Action: Change User Plan / Subscription Status & Log to Audit History
  app.post("/api/admin/users/:userId/plan", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const targetUserId = String(req.params.userId || "").trim();
    if (!targetUserId) {
      return res.status(400).json({ ok: false, message: "Target user ID is required." });
    }

    const rawReqPlan = String(req.body?.plan || "").trim().toUpperCase();
    const nextPlan = (rawReqPlan === "PRO" ? "PLUS" : rawReqPlan) as UserPlan;
    if (!VALID_PLANS.has(nextPlan)) {
      return res.status(400).json({
        ok: false,
        message: "Invalid plan. Allowed plans: TRIAL, BASIC, PLUS, PREMIUM.",
      });
    }

    const requestedStatusRaw = req.body?.subscriptionStatus
      ? String(req.body.subscriptionStatus).trim().toUpperCase()
      : null;
    if (requestedStatusRaw && !VALID_SUBSCRIPTION_STATUSES.has(requestedStatusRaw)) {
      return res.status(400).json({
        ok: false,
        message: "Invalid subscription status.",
      });
    }

    const note =
      typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";
    const actionVariant =
      typeof req.body?.actionVariant === "string"
        ? req.body.actionVariant.trim().slice(0, 60)
        : "";
    const resetUsage = req.body?.resetUsage === true;

    try {
      const { adminClient, adminUser } = auth;
      const { profile: existingProfile } = await ensureProfileRowForTargetUser(
        adminClient,
        targetUserId
      );

      const previousPlan = normalizePlan(existingProfile.plan);
      const previousStatus = String(existingProfile.subscription_status || "ACTIVE").toUpperCase();
      const nextStatus = requestedStatusRaw || "ACTIVE";

      const updatePayload: Record<string, unknown> = {
        plan: nextPlan,
        subscription_status: nextStatus,
      };

      // Whenever assigning TRIAL (including via Simulator "Set User To Trial"), ensure a fresh active 7-day trial window
      if (nextPlan === "TRIAL") {
        const now = new Date();
        updatePayload.trial_used = true;
        updatePayload.trial_start = now.toISOString();
        updatePayload.trial_end = new Date(now.getTime() + 7 * DAY_MS).toISOString();
      }

      let { data: updatedProfile, error: updateError } = await adminClient
        .from("profiles")
        .update(updatePayload)
        .eq("id", targetUserId)
        .select("*")
        .maybeSingle();

      if (updateError && isMissingColumnError(updateError) && "trial_used" in updatePayload) {
        const { trial_used: _omittedTrialUsed, ...fallbackPayload } = updatePayload;
        const retryRes = await adminClient
          .from("profiles")
          .update(fallbackPayload)
          .eq("id", targetUserId)
          .select("*")
          .maybeSingle();
        updatedProfile = retryRes.data;
        updateError = retryRes.error;
      }

      if (updateError) {
        return res.status(500).json({
          ok: false,
          code: "PLAN_UPDATE_FAILED",
          message: updateError.message,
        });
      }

      if (resetUsage) {
        const nextResetDate = new Date(Date.now() + 30 * DAY_MS).toISOString();
        await upsertUsageStatsResilient(adminClient, {
          user_id: targetUserId,
          ocr_used: 0,
          ai_requests_used: 0,
          usage_reset_date: nextResetDate,
          updated_at: new Date().toISOString(),
        });
      }

      const action =
        previousPlan !== nextPlan || actionVariant
          ? "PLAN_CHANGED"
          : previousStatus !== nextStatus
          ? "SUBSCRIPTION_STATUS_UPDATED"
          : "MANUAL_MODIFICATION";

      await writeAdminAuditLog(adminClient, {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email || "admin",
        action,
        targetUserId,
        targetEmail: existingProfile.email || null,
        previousValue: {
          plan: previousPlan,
          subscription_status: previousStatus,
        },
        newValue: {
          plan: nextPlan,
          subscription_status: nextStatus,
        },
        details: {
          ...(note ? { note } : {}),
          ...(actionVariant ? { action_variant: actionVariant } : {}),
          ...(resetUsage ? { usage_reset: true } : {}),
        },
      });

      return res.json({
        ok: true,
        profile: updatedProfile || { ...existingProfile, ...updatePayload },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "PLAN_UPDATE_ERROR",
        message: err?.message || "Failed updating user plan.",
      });
    }
  });

  // Admin Action: Expire Trial Immediately (sets trial_end = yesterday, plan = BASIC, status = EXPIRED)
  app.post("/api/admin/users/:userId/expire-trial", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const targetUserId = String(req.params.userId || "").trim();
    if (!targetUserId) {
      return res.status(400).json({ ok: false, message: "Target user ID is required." });
    }

    const note =
      typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";

    try {
      const { adminClient, adminUser } = auth;
      const { profile: existingProfile } = await ensureProfileRowForTargetUser(
        adminClient,
        targetUserId
      );

      const previousPlan = normalizePlan(existingProfile.plan);
      const previousStatus = String(existingProfile.subscription_status || "ACTIVE").toUpperCase();
      const previousTrialEnd = existingProfile.trial_end
        ? String(existingProfile.trial_end)
        : null;

      const now = new Date();
      const yesterdayIso = new Date(now.getTime() - DAY_MS).toISOString();
      const existingStartMs = existingProfile.trial_start
        ? Date.parse(String(existingProfile.trial_start))
        : NaN;
      const safeTrialStartIso =
        Number.isFinite(existingStartMs) && existingStartMs < now.getTime() - DAY_MS
          ? String(existingProfile.trial_start)
          : new Date(now.getTime() - 8 * DAY_MS).toISOString();

      const updatePayload = {
        plan: "BASIC",
        subscription_status: "EXPIRED",
        trial_used: true,
        trial_start: safeTrialStartIso,
        trial_end: yesterdayIso,
      };

      let { data: updatedProfile, error: updateError } = await adminClient
        .from("profiles")
        .update(updatePayload)
        .eq("id", targetUserId)
        .select("*")
        .maybeSingle();

      if (updateError && isMissingColumnError(updateError)) {
        const { trial_used: _omittedTrialUsed, ...fallbackPayload } = updatePayload;
        const retryRes = await adminClient
          .from("profiles")
          .update(fallbackPayload)
          .eq("id", targetUserId)
          .select("*")
          .maybeSingle();
        updatedProfile = retryRes.data;
        updateError = retryRes.error;
      }

      if (updateError) {
        return res.status(500).json({
          ok: false,
          code: "EXPIRE_TRIAL_FAILED",
          message: updateError.message,
        });
      }

      await writeAdminAuditLog(adminClient, {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email || "admin",
        action: "TRIAL_EXPIRED",
        targetUserId,
        targetEmail: existingProfile.email || null,
        previousValue: {
          plan: previousPlan,
          subscription_status: previousStatus,
          trial_end: previousTrialEnd,
        },
        newValue: {
          plan: "BASIC",
          subscription_status: "EXPIRED",
          trial_end: yesterdayIso,
        },
        details: note ? { note } : { source: "admin_expire_trial" },
      });

      return res.json({
        ok: true,
        profile: updatedProfile || { ...existingProfile, ...updatePayload },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "EXPIRE_TRIAL_ERROR",
        message: err?.message || "Failed expiring user trial.",
      });
    }
  });

  // Admin Action: Reset OCR / AI Monthly Usage Counters
  app.post("/api/admin/users/:userId/reset-usage", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const targetUserId = String(req.params.userId || "").trim();
    if (!targetUserId) {
      return res.status(400).json({ ok: false, message: "Target user ID is required." });
    }

    const scopeRaw = String(req.body?.scope || "all").trim().toLowerCase();
    if (scopeRaw !== "ocr" && scopeRaw !== "ai" && scopeRaw !== "all") {
      return res.status(400).json({
        ok: false,
        message: "Invalid reset scope. Allowed values: ocr, ai, all.",
      });
    }

    const note =
      typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";

    try {
      const { adminClient, adminUser } = auth;
      const { profile: targetProfile } = await ensureProfileRowForTargetUser(
        adminClient,
        targetUserId
      );

      const { data: existingUsage } = await adminClient
        .from("usage_stats")
        .select("*")
        .eq("user_id", targetUserId)
        .maybeSingle();

      const prevOcrUsed = Number(existingUsage?.ocr_used ?? 0) || 0;
      const prevAiUsed = Number(existingUsage?.ai_requests_used ?? 0) || 0;

      const nextOcrUsed = scopeRaw === "ocr" || scopeRaw === "all" ? 0 : prevOcrUsed;
      const nextAiUsed = scopeRaw === "ai" || scopeRaw === "all" ? 0 : prevAiUsed;
      const nowIso = new Date().toISOString();
      const usageResetDate =
        existingUsage?.usage_reset_date ||
        new Date(Date.now() + 30 * DAY_MS).toISOString();

      const upsertPayload = {
        user_id: targetUserId,
        ocr_used: nextOcrUsed,
        ai_requests_used: nextAiUsed,
        usage_reset_date: usageResetDate,
        updated_at: nowIso,
      };

      const { data: updatedUsage, error: upsertError } =
        await upsertUsageStatsResilient(adminClient, upsertPayload);

      if (upsertError) {
        return res.status(500).json({
          ok: false,
          code: "USAGE_RESET_FAILED",
          message: upsertError.message,
        });
      }

      const action =
        scopeRaw === "ocr"
          ? "OCR_USAGE_RESET"
          : scopeRaw === "ai"
          ? "AI_USAGE_RESET"
          : "USAGE_RESET";

      await writeAdminAuditLog(adminClient, {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email || "admin",
        action,
        targetUserId,
        targetEmail: targetProfile.email || null,
        previousValue: {
          ocr_used: prevOcrUsed,
          ai_requests_used: prevAiUsed,
        },
        newValue: {
          ocr_used: nextOcrUsed,
          ai_requests_used: nextAiUsed,
        },
        details: {
          scope: scopeRaw,
          ...(note ? { note } : {}),
        },
      });

      return res.json({
        ok: true,
        scope: scopeRaw,
        usage: updatedUsage || upsertPayload,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "USAGE_RESET_ERROR",
        message: err?.message || "Failed resetting usage counters.",
      });
    }
  });

  // Admin Action: Promote / Demote User Admin Role (independent of subscription plan)
  app.post("/api/admin/users/:userId/role", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const targetUserId = String(req.params.userId || "").trim();
    if (!targetUserId) {
      return res.status(400).json({ ok: false, message: "Target user ID is required." });
    }

    const nextRole = String(req.body?.role || "").trim().toUpperCase() as UserRole;
    if (!VALID_ROLES.has(nextRole)) {
      return res.status(400).json({
        ok: false,
        message: "Invalid role. Allowed values: USER, ADMIN.",
      });
    }

    const note =
      typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";

    try {
      const { adminClient, adminUser } = auth;

      // Safety Guard: Admin cannot remove their own admin role
      if (targetUserId === adminUser.id && nextRole === "USER") {
        return res.status(400).json({
          ok: false,
          code: "SELF_DEMOTION_FORBIDDEN",
          message: "Safety guard: You cannot remove your own admin role.",
        });
      }

      const { profile: existingProfile } = await ensureProfileRowForTargetUser(
        adminClient,
        targetUserId
      );

      const extraAdminEmails =
        process.env.ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || "";
      if (
        nextRole === "USER" &&
        isAdminEmail(existingProfile.email, extraAdminEmails)
      ) {
        return res.status(400).json({
          ok: false,
          code: "PRIMARY_ADMIN_PROTECTED",
          message: "Primary bootstrap administrator account cannot be demoted.",
        });
      }

      const previousRole = normalizeUserRole(existingProfile.role);

      const { data: updatedProfile, error: updateError } = await adminClient
        .from("profiles")
        .update({ role: nextRole })
        .eq("id", targetUserId)
        .select("*")
        .maybeSingle();

      if (updateError) {
        return res.status(500).json({
          ok: false,
          code: "ROLE_UPDATE_FAILED",
          message: updateError.message,
        });
      }

      const action =
        nextRole === "ADMIN" ? "PROMOTED_TO_ADMIN" : "DEMOTED_TO_USER";

      await writeAdminAuditLog(adminClient, {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email || "admin",
        action,
        targetUserId,
        targetEmail: existingProfile.email || null,
        previousValue: {
          role: previousRole,
          plan: normalizePlan(existingProfile.plan),
        },
        newValue: {
          role: nextRole,
          plan: normalizePlan(existingProfile.plan),
        },
        details: note ? { note } : { source: "admin_role_management" },
      });

      return res.json({
        ok: true,
        profile: {
          ...(updatedProfile || existingProfile),
          role: nextRole,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "ROLE_UPDATE_ERROR",
        message: err?.message || "Failed updating user admin role.",
      });
    }
  });

  // Admin Action: Recover Missing User Profile & Log to Audit History
  app.post("/api/admin/users/:userId/recover-profile", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const targetUserId = String(req.params.userId || "").trim();
    if (!targetUserId) {
      return res.status(400).json({ ok: false, message: "Target user ID is required." });
    }

    try {
      const { adminClient, adminUser } = auth;
      const { profile, created } = await ensureProfileRowForTargetUser(
        adminClient,
        targetUserId
      );

      if (created) {
        await writeAdminAuditLog(adminClient, {
          adminUserId: adminUser.id,
          adminEmail: adminUser.email || "admin",
          action: "PROFILE_RECOVERED",
          targetUserId,
          targetEmail: profile.email || null,
          previousValue: { profile_exists: false },
          newValue: {
            profile_exists: true,
            plan: profile.plan,
            subscription_status: profile.subscription_status,
          },
          details: { source: "admin_portal_recovery" },
        });
      }

      return res.json({ ok: true, created, profile });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "PROFILE_RECOVER_ERROR",
        message: err?.message || "Failed recovering user profile.",
      });
    }
  });

  // Admin Action: Approve / Reject Upgrade Request & Log to Audit History
  app.post("/api/admin/upgrade-requests/:requestId/decision", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const requestId = String(req.params.requestId || "").trim();
    const decision = String(req.body?.decision || "").trim().toUpperCase();
    if (!requestId || (decision !== "APPROVE" && decision !== "REJECT")) {
      return res.status(400).json({
        ok: false,
        message: "Valid requestId and decision (APPROVE or REJECT) are required.",
      });
    }

    try {
      const { adminClient, adminUser } = auth;
      const { data: reqRow, error: reqFetchErr } = await adminClient
        .from("upgrade_requests")
        .select("*")
        .eq("id", requestId)
        .maybeSingle();

      if (reqFetchErr) {
        return res.status(500).json({ ok: false, message: reqFetchErr.message });
      }
      if (!reqRow) {
        return res.status(404).json({ ok: false, message: "Upgrade request not found." });
      }

      const targetUserId = String(reqRow.user_id || "");
      const requestedPlan = normalizePlan(reqRow.requested_plan);
      const nextRequestStatus = decision === "APPROVE" ? "APPROVED" : "REJECTED";

      const { profile: targetProfile } = await ensureProfileRowForTargetUser(
        adminClient,
        targetUserId
      );
      const previousPlan = normalizePlan(targetProfile.plan);
      const previousSubStatus = String(
        targetProfile.subscription_status || "ACTIVE"
      ).toUpperCase();

      if (decision === "APPROVE") {
        const { error: planErr } = await adminClient
          .from("profiles")
          .update({
            plan: requestedPlan,
            subscription_status: "ACTIVE",
          })
          .eq("id", targetUserId);

        if (planErr) {
          return res.status(500).json({
            ok: false,
            code: "APPROVAL_PLAN_UPDATE_FAILED",
            message: planErr.message,
          });
        }
      }

      const { data: updatedReq, error: reqUpdateErr } = await adminClient
        .from("upgrade_requests")
        .update({ status: nextRequestStatus })
        .eq("id", requestId)
        .select("*")
        .maybeSingle();

      if (reqUpdateErr) {
        return res.status(500).json({
          ok: false,
          code: "UPGRADE_REQUEST_UPDATE_FAILED",
          message: reqUpdateErr.message,
        });
      }

      await writeAdminAuditLog(adminClient, {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email || "admin",
        action: decision === "APPROVE" ? "UPGRADE_APPROVED" : "UPGRADE_REJECTED",
        targetUserId,
        targetEmail: targetProfile.email || null,
        previousValue: {
          plan: previousPlan,
          subscription_status: previousSubStatus,
          request_status: reqRow.status,
        },
        newValue: {
          plan: decision === "APPROVE" ? requestedPlan : previousPlan,
          subscription_status: decision === "APPROVE" ? "ACTIVE" : previousSubStatus,
          request_status: nextRequestStatus,
        },
        details: {
          request_id: requestId,
          requested_plan: requestedPlan,
        },
      });

      return res.json({
        ok: true,
        decision: nextRequestStatus,
        request: updatedReq || { ...reqRow, status: nextRequestStatus },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "UPGRADE_DECISION_ERROR",
        message: err?.message || "Failed processing upgrade request.",
      });
    }
  });

  // Admin Action: Update Runtime OCR Quotas, Free Community Mode & Emergency Stop
  app.post("/api/admin/runtime-ocr-config", async (req, res) => {
    const auth = await authenticateAdminRequest(req, res);
    if (!auth) return;

    const {
      freeCommunityMode,
      communityOcrDailyLimit,
      communityOcrMonthlyLimit,
      communityOcrGlobalDailyLimit,
      communityOcrGlobalMonthlyLimit,
      ocrEmergencyStop,
      note,
    } = req.body || {};

    if (
      typeof freeCommunityMode !== "boolean" ||
      typeof ocrEmergencyStop !== "boolean"
    ) {
      return res.status(400).json({
        ok: false,
        code: "INVALID_BOOLEAN_FLAGS",
        message: "Boolean flags freeCommunityMode and ocrEmergencyStop are required.",
      });
    }

    const dailyLimit = Math.trunc(Number(communityOcrDailyLimit));
    const monthlyLimit = Math.trunc(Number(communityOcrMonthlyLimit));
    const globalDailyLimit = Math.trunc(Number(communityOcrGlobalDailyLimit));
    const globalMonthlyLimit = Math.trunc(Number(communityOcrGlobalMonthlyLimit));

    if (
      !Number.isFinite(dailyLimit) ||
      dailyLimit < 1 ||
      dailyLimit > 10000 ||
      !Number.isFinite(monthlyLimit) ||
      monthlyLimit < 1 ||
      monthlyLimit > 100000 ||
      !Number.isFinite(globalDailyLimit) ||
      globalDailyLimit < 1 ||
      globalDailyLimit > 1000000 ||
      !Number.isFinite(globalMonthlyLimit) ||
      globalMonthlyLimit < 1 ||
      globalMonthlyLimit > 10000000
    ) {
      return res.status(400).json({
        ok: false,
        code: "INVALID_OCR_LIMITS",
        message: "All OCR quota limits must be positive integers within valid bounds.",
      });
    }

    try {
      const { adminClient, adminUser } = auth;
      const { data: prevRow } = await adminClient
        .from("app_runtime_config")
        .select("*")
        .eq("id", 1)
        .maybeSingle();

      const { data: nextRow, error: upsertErr } = await adminClient
        .from("app_runtime_config")
        .upsert(
          {
            id: 1,
            free_community_mode: freeCommunityMode,
            community_ocr_daily_limit: dailyLimit,
            community_ocr_monthly_limit: monthlyLimit,
            community_ocr_global_daily_limit: globalDailyLimit,
            community_ocr_global_monthly_limit: globalMonthlyLimit,
            ocr_emergency_stop: ocrEmergencyStop,
            updated_by: adminUser.id,
          },
          { onConflict: "id" }
        )
        .select("*")
        .maybeSingle();

      if (upsertErr || !nextRow) {
        return res.status(500).json({
          ok: false,
          code: "RUNTIME_CONFIG_UPDATE_FAILED",
          message: upsertErr?.message || "Failed updating runtime OCR configuration.",
        });
      }

      const cleanNote =
        typeof note === "string" ? note.trim().slice(0, 300) : "";

      await writeAdminAuditLog(adminClient, {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email || "admin",
        action: "MANUAL_MODIFICATION",
        targetUserId: null,
        targetEmail: null,
        previousValue: prevRow
          ? {
              free_community_mode: Boolean((prevRow as any).free_community_mode),
              community_ocr_daily_limit: (prevRow as any).community_ocr_daily_limit,
              community_ocr_monthly_limit: (prevRow as any).community_ocr_monthly_limit,
              community_ocr_global_daily_limit: (prevRow as any)
                .community_ocr_global_daily_limit,
              community_ocr_global_monthly_limit: (prevRow as any)
                .community_ocr_global_monthly_limit,
              ocr_emergency_stop: Boolean((prevRow as any).ocr_emergency_stop),
            }
          : null,
        newValue: {
          free_community_mode: Boolean((nextRow as any).free_community_mode),
          community_ocr_daily_limit: (nextRow as any).community_ocr_daily_limit,
          community_ocr_monthly_limit: (nextRow as any).community_ocr_monthly_limit,
          community_ocr_global_daily_limit: (nextRow as any)
            .community_ocr_global_daily_limit,
          community_ocr_global_monthly_limit: (nextRow as any)
            .community_ocr_global_monthly_limit,
          ocr_emergency_stop: Boolean((nextRow as any).ocr_emergency_stop),
        },
        details: {
          original_action: "RUNTIME_OCR_CONFIG_UPDATED",
          ...(cleanNote ? { note: cleanNote } : {}),
        },
      });

      return res.json({
        ok: true,
        runtimeConfig: nextRow,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "RUNTIME_CONFIG_UPDATE_ERROR",
        message: err?.message || "Failed updating runtime OCR configuration.",
      });
    }
  });
}
