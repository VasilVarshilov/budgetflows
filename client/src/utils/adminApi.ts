import type { SupabaseClient, User } from "@supabase/supabase-js";
import type {
  AdminCloudSyncStatus,
  AdminEmergencyControlAction,
  AdminEmergencyControlResult,
  AdminOverviewResponse,
  AdminRuntimeModeMonitoring,
  AdminUserRecord,
} from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { SubscriptionStatus } from "@/types/supabase";
import {
  isAdminEmail,
  normalizeUserRole,
  resolveUserRole,
  type UserRole,
} from "@shared/adminAccess";
import {
  computeAccumulatingOcrCredits,
  getNextUtcMidnightIso,
  getNextUtcMonthResetIso,
  getUtcDaysInMonth,
} from "@shared/ocrCredits";
import { computeAccumulatingAiCredits } from "@shared/aiCredits";
import { getSupabaseClientAsync, loadSupabaseConfigAsync } from "./supabaseClient";

const DAY_MS = 24 * 60 * 60 * 1000;

interface AuthDirectoryEntry {
  id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  auth_provider: string | null;
  display_name: string | null;
}

function normalizePlan(raw: unknown): UserPlan {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "PRO" || upper === "PLUS") {
    return "PLUS";
  }
  if (
    upper === "BASIC" ||
    upper === "PREMIUM" ||
    upper === "TRIAL"
  ) {
    return upper;
  }
  return "BASIC";
}

function normalizeReasonCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k || "").trim();
    const num = Number(v);
    if (key && Number.isFinite(num) && num >= 0) {
      result[key] = Math.trunc(num);
    }
  }
  return result;
}

function parseOptionalPositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function mapRuntimeOcrMonitoringRpcRow(
  row: Record<string, unknown>
): {
  monitoring: AdminRuntimeModeMonitoring;
  perUserCommunityMap: Map<
    string,
    {
      dailyUsed: number;
      monthlyUsed: number;
      earnedCredits?: number;
      availableCredits?: number;
      monthlyMaxCredits?: number;
    }
  >;
  perUserCommunityAiMap: Map<
    string,
    {
      dailyUsed: number;
      monthlyUsed: number;
      earnedCredits?: number;
      availableCredits?: number;
      monthlyMaxCredits?: number;
    }
  >;
} {
  const now = new Date();
  const runtimeConfigAvailable = Boolean(row.runtime_config_available);
  const utcMonthDays =
    parseOptionalPositiveInt(row.utc_month_days) ?? getUtcDaysInMonth(now);
  const dailyLimit = parseOptionalPositiveInt(row.community_ocr_daily_limit);
  const monthlyMaxCredits =
    parseOptionalPositiveInt(row.monthly_max_credits) ??
    parseOptionalPositiveInt(row.community_ocr_monthly_limit) ??
    utcMonthDays;
  const monthlyLimit = monthlyMaxCredits;
  const globalDailyLimit = parseOptionalPositiveInt(row.community_ocr_global_daily_limit);
  const globalMonthlyLimit = parseOptionalPositiveInt(row.community_ocr_global_monthly_limit);
  const globalDailyUsed = Math.max(
    0,
    Number(row.global_daily_ocr_used ?? row.daily_ocr_used ?? 0) || 0
  );
  const globalMonthlyUsed = Math.max(
    0,
    Number(row.global_monthly_ocr_used ?? row.monthly_ocr_used ?? 0) || 0
  );
  const globalDailyRemaining =
    parseOptionalPositiveInt(row.global_daily_ocr_remaining) ??
    (globalDailyLimit !== null ? Math.max(0, globalDailyLimit - globalDailyUsed) : null);
  const globalMonthlyRemaining =
    parseOptionalPositiveInt(row.global_monthly_ocr_remaining) ??
    (globalMonthlyLimit !== null ? Math.max(0, globalMonthlyLimit - globalMonthlyUsed) : null);

  // AI runtime monitoring fields
  const aiDailyLimit = parseOptionalPositiveInt(row.community_ai_daily_limit);
  const aiDailyRate =
    parseOptionalPositiveInt(row.ai_daily_credit_rate) ?? aiDailyLimit ?? 2;
  const aiMonthlyMaxCredits =
    parseOptionalPositiveInt(row.ai_monthly_max_credits) ??
    parseOptionalPositiveInt(row.community_ai_monthly_limit) ??
    utcMonthDays * aiDailyRate;
  const aiGlobalDailyLimit = parseOptionalPositiveInt(row.community_ai_global_daily_limit);
  const aiGlobalMonthlyLimit = parseOptionalPositiveInt(row.community_ai_global_monthly_limit);
  const aiGlobalDailyUsed = Math.max(0, Number(row.global_daily_ai_used ?? 0) || 0);
  const aiGlobalMonthlyUsed = Math.max(0, Number(row.global_monthly_ai_used ?? 0) || 0);
  const aiGlobalDailyRemaining =
    parseOptionalPositiveInt(row.global_daily_ai_remaining) ??
    (aiGlobalDailyLimit !== null ? Math.max(0, aiGlobalDailyLimit - aiGlobalDailyUsed) : null);
  const aiGlobalMonthlyRemaining =
    parseOptionalPositiveInt(row.global_monthly_ai_remaining) ??
    (aiGlobalMonthlyLimit !== null
      ? Math.max(0, aiGlobalMonthlyLimit - aiGlobalMonthlyUsed)
      : null);

  const parsePerUserList = (list: unknown) => {
    const map = new Map<
      string,
      {
        dailyUsed: number;
        monthlyUsed: number;
        earnedCredits?: number;
        availableCredits?: number;
        monthlyMaxCredits?: number;
      }
    >();
    if (!Array.isArray(list)) return map;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const uid = String(rec.user_id || "").trim().toLowerCase();
      if (!uid) continue;
      const earnedParsed = parseOptionalPositiveInt(rec.earned_credits);
      const availParsed =
        rec.available_credits !== null &&
        rec.available_credits !== undefined &&
        rec.available_credits !== "" &&
        Number.isFinite(Number(rec.available_credits))
          ? Math.max(0, Math.trunc(Number(rec.available_credits)))
          : undefined;
      const maxParsed = parseOptionalPositiveInt(rec.monthly_max_credits);
      map.set(uid, {
        dailyUsed: Math.max(0, Number(rec.daily_used ?? 0) || 0),
        monthlyUsed: Math.max(
          0,
          Number(rec.used_credits ?? rec.monthly_used ?? 0) || 0
        ),
        ...(earnedParsed !== null ? { earnedCredits: earnedParsed } : {}),
        ...(availParsed !== undefined ? { availableCredits: availParsed } : {}),
        ...(maxParsed !== null ? { monthlyMaxCredits: maxParsed } : {}),
      });
    }
    return map;
  };

  const perUserCommunityMap = parsePerUserList(row.per_user_community_ocr);
  const perUserCommunityAiMap = parsePerUserList(row.per_user_community_ai);

  return {
    monitoring: {
      runtimeConfigAvailable,
      telemetryUnavailable: false,
      errorMessage: runtimeConfigAvailable
        ? null
        : "Runtime OCR configuration row is missing or invalid. Fail-closed protection is active.",
      freeCommunityMode: Boolean(row.free_community_mode),
      creditModel: row.credit_model ? String(row.credit_model) : "accumulating_daily_utc",
      communityOcrDailyLimit: dailyLimit,
      communityOcrMonthlyLimit: monthlyLimit,
      monthlyMaxCredits,
      utcMonthDays,
      nextCreditAt: row.next_credit_at
        ? String(row.next_credit_at)
        : getNextUtcMidnightIso(now),
      monthlyResetAt: row.monthly_reset_at
        ? String(row.monthly_reset_at)
        : getNextUtcMonthResetIso(now),
      communityOcrGlobalDailyLimit: globalDailyLimit,
      communityOcrGlobalMonthlyLimit: globalMonthlyLimit,
      ocrEmergencyStop: Boolean(row.ocr_emergency_stop),
      globalDailyOcrUsed: globalDailyUsed,
      globalMonthlyOcrUsed: globalMonthlyUsed,
      globalDailyOcrRemaining: globalDailyRemaining,
      globalMonthlyOcrRemaining: globalMonthlyRemaining,
      blockedDailyCount: Math.max(0, Number(row.blocked_daily_count ?? 0) || 0),
      blockedMonthlyCount: Math.max(0, Number(row.blocked_monthly_count ?? 0) || 0),
      blockedDailyByReason: normalizeReasonCounts(row.blocked_daily_by_reason),
      blockedMonthlyByReason: normalizeReasonCounts(row.blocked_monthly_by_reason),
      aiCreditModel: row.ai_credit_model
        ? String(row.ai_credit_model)
        : "accumulating_daily_utc",
      aiDailyCreditRate: aiDailyRate,
      communityAiDailyLimit: aiDailyLimit,
      communityAiMonthlyLimit: aiMonthlyMaxCredits,
      aiMonthlyMaxCredits,
      aiNextCreditAt: row.ai_next_credit_at
        ? String(row.ai_next_credit_at)
        : getNextUtcMidnightIso(now),
      aiMonthlyResetAt: row.ai_monthly_reset_at
        ? String(row.ai_monthly_reset_at)
        : getNextUtcMonthResetIso(now),
      communityAiGlobalDailyLimit: aiGlobalDailyLimit,
      communityAiGlobalMonthlyLimit: aiGlobalMonthlyLimit,
      aiEmergencyStop:
        typeof row.ai_emergency_stop === "boolean"
          ? row.ai_emergency_stop
          : !runtimeConfigAvailable,
      globalDailyAiUsed: aiGlobalDailyUsed,
      globalMonthlyAiUsed: aiGlobalMonthlyUsed,
      globalDailyAiRemaining: aiGlobalDailyRemaining,
      globalMonthlyAiRemaining: aiGlobalMonthlyRemaining,
      aiBlockedDailyCount: Math.max(0, Number(row.ai_blocked_daily_count ?? 0) || 0),
      aiBlockedMonthlyCount: Math.max(0, Number(row.ai_blocked_monthly_count ?? 0) || 0),
      aiBlockedDailyByReason: normalizeReasonCounts(row.ai_blocked_daily_by_reason),
      aiBlockedMonthlyByReason: normalizeReasonCounts(row.ai_blocked_monthly_by_reason),
      utcDayKey: String(
        row.utc_day_key ?? row.daily_bucket_key ?? now.toISOString().slice(0, 10)
      ),
      utcMonthKey: String(
        row.utc_month_key ?? row.monthly_bucket_key ?? now.toISOString().slice(0, 7)
      ),
      updatedAt: row.updated_at ? String(row.updated_at) : null,
    },
    perUserCommunityMap,
    perUserCommunityAiMap,
  };
}

function getExtraAdminAllowlist(): string {
  try {
    return String(import.meta.env.VITE_ADMIN_EMAILS || "");
  } catch {
    return "";
  }
}

function normalizeAnalyticsFeatureName(rawName: unknown): string {
  const upper = String(rawName || "").trim().toUpperCase();
  if (!upper) return "";
  if (upper === "OCR_SCAN" || upper === "OCR" || upper === "RECEIPT_OCR") {
    return "OCR_SCAN";
  }
  if (upper === "AI_CHAT" || upper === "CHAT") {
    return "AI_CHAT";
  }
  if (
    upper === "AI_MONTHLY_REVIEW" ||
    upper === "MONTHLY_REVIEW" ||
    upper === "MONTHLY_FINANCIAL_REVIEW"
  ) {
    return "AI_MONTHLY_REVIEW";
  }
  if (upper === "AI_ANALYSIS" || upper === "FINANCIAL_ANALYSIS") {
    return "AI_ANALYSIS";
  }
  if (upper === "INVENTORY_AI" || upper === "HOME_INVENTORY_AI") {
    return "INVENTORY_AI";
  }
  return upper;
}

function formatFeatureLabel(featureName: string): string {
  switch (normalizeAnalyticsFeatureName(featureName)) {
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

function resolveDisplayNameFromMeta(
  email?: string | null,
  fallbackName?: string | null
): string {
  const clean = String(fallbackName || "").trim();
  if (clean) return clean;
  if (email && email.includes("@")) {
    return email.split("@")[0] || "User";
  }
  return "User";
}

function detectDeviceFromNavigator(
  userAgent: string,
  isMobileViewport: boolean
): { deviceLabel: string; platform: string; browserInfo: string } {
  const ua = (userAgent || "").toLowerCase();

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
  } else if (isMobileViewport) {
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

async function requireSupabaseAdmin(
  clientOverride?: SupabaseClient
): Promise<{
  supabase: SupabaseClient;
  adminUser: User;
  adminRole: UserRole;
}> {
  const supabase = clientOverride || (await getSupabaseClientAsync());
  if (!supabase) {
    throw new Error("Supabase client is not configured.");
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  let activeUser = user;
  if (authError || !activeUser) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    activeUser = session?.user ?? null;
  }

  if (!activeUser) {
    throw new Error("Authentication required to access Admin Portal.");
  }

  let profileRole: unknown = null;
  const { data: roleRow, error: roleErr } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", activeUser.id)
    .maybeSingle();

  if (!roleErr && roleRow) {
    profileRole = (roleRow as { role?: unknown }).role;
  }

  const extraAllowlist = getExtraAdminAllowlist();
  const resolvedRole = resolveUserRole({
    role: profileRole,
    email: activeUser.email,
    extraAllowlistRaw: extraAllowlist,
  });

  if (resolvedRole !== "ADMIN") {
    throw new Error("Administrator access required.");
  }

  return {
    supabase,
    adminUser: activeUser,
    adminRole: resolvedRole,
  };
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
  supabase: SupabaseClient,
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
    const res = await supabase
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

async function safeSelectRows<T = Record<string, any>>(
  supabase: SupabaseClient,
  relation: string,
  columns: string,
  warnings: string[],
  fallbackRelation?: string
): Promise<T[]> {
  const { data, error } = await supabase.from(relation).select(columns);
  if (!error) {
    return (data || []) as T[];
  }
  if (fallbackRelation) {
    const fallbackRes = await supabase.from(fallbackRelation).select("user_id");
    if (!fallbackRes.error) {
      return (fallbackRes.data || []) as T[];
    }
  }
  warnings.push(`${relation}: ${error.message}`);
  return [];
}

async function countUserIdsFromRelation(
  supabase: SupabaseClient,
  viewName: string,
  fallbackTable: string,
  warnings: string[]
): Promise<Map<string, number>> {
  const rows = await safeSelectRows<{ user_id?: string }>(
    supabase,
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

async function writeSupabaseAdminAuditLog(
  supabase: SupabaseClient,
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
    const { error } = await supabase.from("admin_audit_logs").insert(payload);
    if (error) {
      if (error.code === "23514" || /check constraint/i.test(error.message || "")) {
        const { error: fallbackErr } = await supabase.from("admin_audit_logs").insert({
          ...payload,
          action: "MANUAL_MODIFICATION",
          details: {
            ...(entry.details || {}),
            original_action: entry.action,
          },
        });
        if (!fallbackErr) return;
      }
      console.warn("[AdminAuditLog] Supabase insert warning:", error.message);
    }
  } catch (err) {
    console.warn("[AdminAuditLog] Failed writing Supabase audit entry:", err);
  }
}

async function fetchTargetProfileOrRecover(
  supabase: SupabaseClient,
  userId: string
): Promise<Record<string, any>> {
  const { data: existing, error: fetchErr } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(fetchErr.message);
  }
  if (existing) {
    return existing as Record<string, any>;
  }

  // Attempt RPC recovery from auth.users if user exists only in auth.users
  const { data: rpcRes, error: rpcErr } = await supabase.rpc(
    "admin_recover_user_profile",
    { target_user_id: userId }
  );
  if (!rpcErr && rpcRes && typeof rpcRes === "object" && (rpcRes as any).profile) {
    return (rpcRes as any).profile as Record<string, any>;
  }

  throw new Error(
    "User profile was not found in public.profiles. Please ensure the Supabase static admin migration has been applied."
  );
}

/**
 * Fetches full Admin Portal overview directly from Supabase (no Express / Node backend required).
 */
export async function fetchAdminOverview(
  clientOverride?: SupabaseClient
): Promise<AdminOverviewResponse> {
  const { supabase, adminUser } = await requireSupabaseAdmin(clientOverride);
  const warnings: string[] = [];

  const [
    authRpcResult,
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
    (async (): Promise<AuthDirectoryEntry[]> => {
      try {
        const { data, error } = await supabase.rpc("admin_list_auth_users");
        if (error) {
          // Gracefully degrade if optional RPC hasn't been deployed yet
          return [];
        }
        return Array.isArray(data) ? (data as AuthDirectoryEntry[]) : [];
      } catch {
        return [];
      }
    })(),
    (async (): Promise<{ rows: Record<string, any>[]; loaded: boolean }> => {
      // Never request optional `profiles.updated_at` explicitly; select("*") reads only existing live columns.
      const primary = await supabase.from("profiles").select("*");
      if (!primary.error) {
        return {
          rows: (primary.data || []) as Record<string, any>[],
          loaded: true,
        };
      }
      const coreColumns = await supabase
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
      // Read existing columns dynamically so missing `usage_reset_date` or `updated_at` never fails overview load.
      const primary = await supabase.from("usage_stats").select("*");
      if (!primary.error) {
        return (primary.data || []) as Record<string, any>[];
      }
      const coreUsage = await supabase
        .from("usage_stats")
        .select("user_id, ocr_used, ai_requests_used");
      if (!coreUsage.error) {
        return (coreUsage.data || []) as Record<string, any>[];
      }
      warnings.push(`usage_stats: ${primary.error.message}`);
      return [];
    })(),
    safeSelectRows<Record<string, any>>(
      supabase,
      "upgrade_requests",
      "id, user_id, requested_plan, status, created_at",
      warnings
    ),
    (async (): Promise<Record<string, any>[]> => {
      // Read full rows so optional `status`, `request_id`, `usage_period`, and `metadata` are loaded when present.
      const primary = await supabase
        .from("feature_usage_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(5000);
      if (!primary.error) {
        return (primary.data || []) as Record<string, any>[];
      }
      const coreLogs = await supabase
        .from("feature_usage_logs")
        .select("id, user_id, feature_name, created_at");
      if (!coreLogs.error) {
        return (coreLogs.data || []) as Record<string, any>[];
      }
      warnings.push(`feature_usage_logs: ${primary.error.message}`);
      return [];
    })(),
    safeSelectRows<Record<string, any>>(
      supabase,
      "cloud_sync_metadata",
      "user_id, last_synced_at, last_device_id, records_synced, migrated_from_local_at, updated_at",
      warnings
    ),
    safeSelectRows<Record<string, any>>(
      supabase,
      "user_devices",
      "user_id, device_id, device_label, platform, browser_info, last_seen_at",
      warnings
    ),
    (async () => {
      const { data, error } = await supabase
        .from("admin_audit_logs")
        .select(
          "id, created_at, admin_user_id, admin_email, action, target_user_id, target_email, previous_value, new_value, details"
        )
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        warnings.push(`admin_audit_logs: ${error.message}`);
        return [];
      }
      return (data || []) as Record<string, any>[];
    })(),
    safeSelectRows<{ user_id?: string }>(
      supabase,
      "monthly_records_with_users",
      "user_id",
      warnings,
      "user_monthly_records"
    ),
    countUserIdsFromRelation(supabase, "expenses_with_users", "user_expenses", warnings),
    countUserIdsFromRelation(supabase, "income_with_users", "user_incomes", warnings),
    countUserIdsFromRelation(supabase, "inventory_with_users", "home_inventory", warnings),
    countUserIdsFromRelation(supabase, "budgets_with_users", "user_budgets", warnings),
    countUserIdsFromRelation(
      supabase,
      "shopping_checklists_with_users",
      "shopping_checklists",
      warnings
    ),
    countUserIdsFromRelation(
      supabase,
      "savings_goals_with_users",
      "savings_goals",
      warnings
    ),
    countUserIdsFromRelation(supabase, "savings_with_users", "user_savings", warnings),
    (async (): Promise<{
      monitoring: AdminRuntimeModeMonitoring;
      perUserCommunityMap: Map<
        string,
        {
          dailyUsed: number;
          monthlyUsed: number;
          earnedCredits?: number;
          availableCredits?: number;
          monthlyMaxCredits?: number;
        }
      >;
      perUserCommunityAiMap: Map<
        string,
        {
          dailyUsed: number;
          monthlyUsed: number;
          earnedCredits?: number;
          availableCredits?: number;
          monthlyMaxCredits?: number;
        }
      >;
    }> => {
      const makeUnavailableFallback = (errMessage: string) => ({
        monitoring: {
          runtimeConfigAvailable: false,
          telemetryUnavailable: true,
          errorMessage: errMessage,
          freeCommunityMode: false,
          communityOcrDailyLimit: null,
          communityOcrMonthlyLimit: null,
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
          communityAiDailyLimit: null,
          communityAiMonthlyLimit: null,
          communityAiGlobalDailyLimit: null,
          communityAiGlobalMonthlyLimit: null,
          aiEmergencyStop: true,
          globalDailyAiUsed: 0,
          globalMonthlyAiUsed: 0,
          globalDailyAiRemaining: null,
          globalMonthlyAiRemaining: null,
          aiBlockedDailyCount: 0,
          aiBlockedMonthlyCount: 0,
          aiBlockedDailyByReason: {},
          aiBlockedMonthlyByReason: {},
          utcDayKey: new Date().toISOString().slice(0, 10),
          utcMonthKey: new Date().toISOString().slice(0, 7),
          updatedAt: null,
        },
        perUserCommunityMap: new Map(),
        perUserCommunityAiMap: new Map(),
      });
      try {
        const { data, error } = await supabase.rpc("admin_get_runtime_ocr_monitoring");
        if (!error && data && typeof data === "object") {
          return mapRuntimeOcrMonitoringRpcRow(data as Record<string, unknown>);
        }
        const errMessage =
          error?.message || "Runtime OCR/AI monitoring telemetry RPC is unavailable.";
        warnings.push(`runtime_ocr_monitoring: ${errMessage}`);
        return makeUnavailableFallback(errMessage);
      } catch (err: any) {
        const errMessage =
          err?.message || "Runtime OCR/AI monitoring telemetry RPC failed.";
        warnings.push(`runtime_ocr_monitoring: ${errMessage}`);
        return makeUnavailableFallback(errMessage);
      }
    })(),
  ]);

  const runtimeModeMonitoring = runtimeMonitoringResult.monitoring;
  const perUserCommunityMap = runtimeMonitoringResult.perUserCommunityMap;
  const perUserCommunityAiMap = runtimeMonitoringResult.perUserCommunityAiMap;

  const profilesLoaded = profilesResult.loaded;
  const profilesRows = profilesResult.rows;

  const authMap = new Map<string, AuthDirectoryEntry>(
    authRpcResult.filter((u) => u?.id).map((u) => [normalizeUid(u.id), u])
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

  const devicesByUser = new Map<
    string,
    Array<{
      deviceId: string;
      deviceLabel: string;
      platform: string;
      browserInfo: string | null;
      lastSeenAt: string | null;
    }>
  >();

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

  const seenFeatureLogRequestKeys = new Set<string>();
  for (const logRow of featureLogsRows) {
    const rawStatus = String(logRow?.status || "completed").trim().toLowerCase();
    if (
      rawStatus === "refunded" ||
      rawStatus === "blocked" ||
      rawStatus === "failed"
    ) {
      continue;
    }

    const uid = normalizeUid(logRow?.user_id);
    const meta =
      logRow?.metadata && typeof logRow.metadata === "object"
        ? (logRow.metadata as Record<string, unknown>)
        : null;
    const rawRequestId =
      typeof logRow?.request_id === "string" && logRow.request_id.trim()
        ? logRow.request_id.trim()
        : typeof meta?.request_id === "string" && meta.request_id.trim()
        ? meta.request_id.trim()
        : "";
    if (uid && rawRequestId) {
      const dedupeKey = `${uid}:${rawRequestId}`;
      if (seenFeatureLogRequestKeys.has(dedupeKey)) {
        continue;
      }
      seenFeatureLogRequestKeys.add(dedupeKey);
    }

    const fname = normalizeAnalyticsFeatureName(logRow?.feature_name);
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
        else if (fname) bucket.aiRequests += 1;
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

  const extraAdminEmails = getExtraAdminAllowlist();

  const adminUidKey = normalizeUid(adminUser.id);
  const users: AdminUserRecord[] = Array.from(allUserIds).map((uidKey) => {
    const authEntry = authMap.get(uidKey) || null;
    const prof = profileMap.get(uidKey) || null;
    const usage = usageMap.get(uidKey) || null;
    const cloud = cloudMap.get(uidKey) || null;
    const canonicalUid = String(prof?.id || authEntry?.id || uidKey);

    // Only flag a missing profile when public.profiles actually loaded cleanly.
    const hasProfile = profilesLoaded ? Boolean(prof) : true;
    const isActuallyMissingProfile = profilesLoaded && !prof;

    const email =
      String(
        prof?.email ||
          authEntry?.email ||
          (uidKey === adminUidKey ? adminUser.email : "") ||
          ""
      ).trim() || "(no-email)";
    const displayName =
      String(prof?.display_name || "").trim() ||
      resolveDisplayNameFromMeta(email, authEntry?.display_name);
    const role = resolveUserRole({
      role: prof?.role,
      email: prof?.email || authEntry?.email,
      extraAllowlistRaw: extraAdminEmails,
    });
    const rawPlan = normalizePlan(prof?.plan);
    const trialEndIso = prof?.trial_end ? String(prof.trial_end) : null;
    const trialEndMs = trialEndIso ? Date.parse(trialEndIso) : NaN;
    const isExpiredTrial =
      rawPlan === "TRIAL" && Number.isFinite(trialEndMs) && trialEndMs <= nowMs;
    const plan: UserPlan = isExpiredTrial ? "BASIC" : rawPlan;
    const subscriptionStatus = (
      isExpiredTrial
        ? "EXPIRED"
        : String(prof?.subscription_status || "ACTIVE").toUpperCase()
    ) as SubscriptionStatus;
    const trialUsed = Boolean(
      prof?.trial_used ||
        rawPlan === "TRIAL" ||
        prof?.trial_start ||
        trialEndIso ||
        subscriptionStatus === "EXPIRED"
    );
    const createdAt =
      (authEntry?.created_at ? String(authEntry.created_at) : null) ||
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
    } else if (
      cloud &&
      (recordsSynced < 0 || (recordsSynced === 0 && totalCloudRecordsCalculated > 5))
    ) {
      storageHealthIssue =
        "cloud_sync_metadata records_synced counter is out of sync with stored rows.";
    }

    let cloudSyncStatus: AdminCloudSyncStatus = "never_synced";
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
    // Prefer authoritative usage_stats counters when a row exists (so admin resets -> 0 accurately)
    const ocrUsed = usage
      ? Math.max(0, Number(usage.ocr_used ?? 0) || 0)
      : ocrFromLogs;
    const aiRequestsUsed = usage
      ? Math.max(0, Number(usage.ai_requests_used ?? 0) || 0)
      : aiFromLogs;

    const lastLogin =
      (authEntry?.last_sign_in_at ? String(authEntry.last_sign_in_at) : null) ||
      (uidKey === adminUidKey && adminUser.last_sign_in_at
        ? String(adminUser.last_sign_in_at)
        : null);

    const lastActivityCandidates = [
      lastFeatureActivityByUser.get(uidKey),
      usage?.updated_at ? String(usage.updated_at) : null,
      lastSyncedAt,
      lastLogin,
    ].filter((v): v is string => Boolean(v));
    const lastFeatureActivityAt =
      lastActivityCandidates.sort((a, b) => b.localeCompare(a))[0] || null;

    const authProvider = String(
      authEntry?.auth_provider ||
        (uidKey === adminUidKey ? adminUser.app_metadata?.provider : null) ||
        "email"
    ).toLowerCase();

    const usageResetDate = usage?.usage_reset_date
      ? String(usage.usage_reset_date)
      : usage?.reset_date
      ? String(usage.reset_date)
      : usage?.reset_at
      ? String(usage.reset_at)
      : null;

    const communityEntry = perUserCommunityMap.get(uidKey);
    const communityDailyUsed = communityEntry?.dailyUsed ?? 0;
    const communityMonthlyUsed = communityEntry?.monthlyUsed ?? 0;
    const regCandidates = [
      authEntry?.created_at ? String(authEntry.created_at) : null,
      prof?.created_at ? String(prof.created_at) : null,
    ]
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    const fallbackCredits = computeAccumulatingOcrCredits({
      registeredAt: regCandidates[0] ?? now,
      now,
      usedThisMonth: communityMonthlyUsed,
    });
    const earnedCreditsResolved =
      role === "ADMIN"
        ? undefined
        : communityEntry?.earnedCredits ?? fallbackCredits.earnedCredits;
    const availableCreditsResolved =
      role === "ADMIN"
        ? undefined
        : communityEntry?.availableCredits ?? fallbackCredits.availableCredits;
    const monthlyMaxCreditsResolved =
      communityEntry?.monthlyMaxCredits ?? fallbackCredits.monthlyMaxCredits;

    const communityAiEntry = perUserCommunityAiMap.get(uidKey);
    const communityAiDailyUsed = communityAiEntry?.dailyUsed ?? 0;
    const communityAiMonthlyUsed = communityAiEntry?.monthlyUsed ?? 0;
    const fallbackAiCredits = computeAccumulatingAiCredits({
      registeredAt: regCandidates[0] ?? now,
      now,
      usedThisMonth: communityAiMonthlyUsed,
      dailyRate: runtimeModeMonitoring.aiDailyCreditRate ?? 2,
    });
    const aiEarnedCreditsResolved =
      role === "ADMIN"
        ? undefined
        : communityAiEntry?.earnedCredits ?? fallbackAiCredits.earnedCredits;
    const aiAvailableCreditsResolved =
      role === "ADMIN"
        ? undefined
        : communityAiEntry?.availableCredits ?? fallbackAiCredits.availableCredits;
    const aiMonthlyMaxCreditsResolved =
      communityAiEntry?.monthlyMaxCredits ?? fallbackAiCredits.monthlyMaxCredits;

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
      trialEnd: trialEndIso,
      lastLogin,
      authProvider,
      hasProfile,
      ocrUsed,
      aiRequestsUsed,
      communityOcrDailyUsed: communityDailyUsed,
      communityOcrMonthlyUsed: communityMonthlyUsed,
      ...(earnedCreditsResolved !== undefined
        ? { communityOcrEarnedCredits: earnedCreditsResolved }
        : {}),
      ...(availableCreditsResolved !== undefined
        ? { communityOcrAvailableCredits: availableCreditsResolved }
        : {}),
      communityOcrMonthlyMaxCredits: monthlyMaxCreditsResolved,
      communityAiDailyUsed,
      communityAiMonthlyUsed,
      ...(aiEarnedCreditsResolved !== undefined
        ? { communityAiEarnedCredits: aiEarnedCreditsResolved }
        : {}),
      ...(aiAvailableCreditsResolved !== undefined
        ? { communityAiAvailableCredits: aiAvailableCreditsResolved }
        : {}),
      communityAiMonthlyMaxCredits: aiMonthlyMaxCreditsResolved,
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
      googleDriveAccountIdentifier: prof?.google_drive_account_identifier
        ? String(prof.google_drive_account_identifier)
        : null,
      googleDriveEmail: prof?.google_drive_email
        ? String(prof.google_drive_email)
        : null,
      googleDriveConnectedAt: prof?.google_drive_connected_at
        ? String(prof.google_drive_connected_at)
        : null,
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
        status: String(r.status || "PENDING").toUpperCase() as
          | "PENDING"
          | "APPROVED"
          | "REJECTED",
        createdAt: String(r.created_at || new Date().toISOString()),
      };
    })
    .filter((r) => Boolean(r.id))
    .sort((a, b) => {
      if (a.status === "PENDING" && b.status !== "PENDING") return -1;
      if (a.status !== "PENDING" && b.status === "PENDING") return 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

  const totalOcrFromLogs = featureCounts.get("OCR_SCAN") || 0;
  const totalMonthlyReviews = featureCounts.get("AI_MONTHLY_REVIEW") || 0;
  const totalInventoryAiRequests = featureCounts.get("INVENTORY_AI") || 0;
  const totalAiChat = featureCounts.get("AI_CHAT") || 0;
  const totalAiAnalysis = featureCounts.get("AI_ANALYSIS") || 0;

  const totalOcrFromStats = Array.from(usageMap.values()).reduce(
    (sum, row) => sum + Math.max(0, Number(row?.ocr_used ?? 0) || 0),
    0
  );
  const totalAiFromStats = Array.from(usageMap.values()).reduce(
    (sum, row) => sum + Math.max(0, Number(row?.ai_requests_used ?? 0) || 0),
    0
  );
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
      sharePercent: totalEvents > 0 ? Math.round((item.count / totalEvents) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const dailyTrend = Array.from(dailyTrendMap.entries()).map(([date, vals]) => ({
    date,
    ocrScans: vals.ocrScans,
    aiRequests: vals.aiRequests,
    total: vals.ocrScans + vals.aiRequests,
  }));

  const mostActiveUsers = users
    .map((u) => {
      const uidKey = normalizeUid(u.id);
      const logCounts = perUserFeatureCounts.get(uidKey);
      const ocrUsage = Math.max(u.ocrUsed, logCounts?.ocr || 0);
      const aiUsage = Math.max(u.aiRequestsUsed, logCounts?.ai || 0);
      return {
        userId: u.id,
        email: u.email,
        displayName: u.displayName,
        plan: u.plan,
        ocrUsage,
        aiUsage,
        totalUsage: ocrUsage + aiUsage,
        lastActivity: u.lastFeatureActivityAt || u.lastLogin,
      };
    })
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
      ? Math.round(((users.length - storageErrorUsers.length) / users.length) * 100)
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

  return {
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
  };
}

export async function updateAdminUserPlan(
  userId: string,
  payload: {
    plan: UserPlan;
    subscriptionStatus?: SubscriptionStatus;
    note?: string;
    actionVariant?: string;
    resetUsage?: boolean;
  }
): Promise<{ ok: true; profile: Record<string, any> }> {
  const { supabase, adminUser } = await requireSupabaseAdmin();
  const existingProfile = await fetchTargetProfileOrRecover(supabase, userId);

  const nextPlan = normalizePlan(payload.plan);
  const previousPlan = normalizePlan(existingProfile.plan);
  const previousStatus = String(
    existingProfile.subscription_status || "ACTIVE"
  ).toUpperCase();
  const nextStatus = payload.subscriptionStatus || "ACTIVE";

  const updatePayload: Record<string, unknown> = {
    plan: nextPlan,
    subscription_status: nextStatus,
  };

  if (nextPlan === "TRIAL") {
    const now = new Date();
    updatePayload.trial_used = true;
    updatePayload.trial_start = now.toISOString();
    updatePayload.trial_end = new Date(now.getTime() + 7 * DAY_MS).toISOString();
  }

  let { data: updatedProfile, error: updateError } = await supabase
    .from("profiles")
    .update(updatePayload)
    .eq("id", userId)
    .select("*")
    .maybeSingle();

  if (updateError && isMissingColumnError(updateError) && "trial_used" in updatePayload) {
    const { trial_used: _omittedTrialUsed, ...fallbackPayload } = updatePayload;
    const retryRes = await supabase
      .from("profiles")
      .update(fallbackPayload)
      .eq("id", userId)
      .select("*")
      .maybeSingle();
    updatedProfile = retryRes.data;
    updateError = retryRes.error;
  }

  if (updateError) {
    throw new Error(updateError.message);
  }

  if (payload.resetUsage) {
    const nextResetDate =
      nextPlan === "TRIAL" && typeof updatePayload.trial_end === "string"
        ? updatePayload.trial_end
        : new Date(Date.now() + 30 * DAY_MS).toISOString();
    await upsertUsageStatsResilient(supabase, {
      user_id: userId,
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: nextResetDate,
      updated_at: new Date().toISOString(),
    });
  }

  const note = payload.note ? payload.note.trim().slice(0, 300) : "";
  const actionVariant = payload.actionVariant
    ? payload.actionVariant.trim().slice(0, 60)
    : "";
  const action =
    previousPlan !== nextPlan || actionVariant
      ? "PLAN_CHANGED"
      : previousStatus !== nextStatus
      ? "SUBSCRIPTION_STATUS_UPDATED"
      : "MANUAL_MODIFICATION";

  await writeSupabaseAdminAuditLog(supabase, {
    adminUserId: adminUser.id,
    adminEmail: adminUser.email || "admin",
    action,
    targetUserId: userId,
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
      ...(payload.resetUsage ? { usage_reset: true } : {}),
    },
  });

  return {
    ok: true,
    profile: (updatedProfile as Record<string, any>) || {
      ...existingProfile,
      ...updatePayload,
    },
  };
}

export async function expireAdminUserTrial(
  userId: string,
  note?: string
): Promise<{ ok: true; profile: Record<string, any> }> {
  const { supabase, adminUser } = await requireSupabaseAdmin();
  const existingProfile = await fetchTargetProfileOrRecover(supabase, userId);

  const previousPlan = normalizePlan(existingProfile.plan);
  const previousStatus = String(
    existingProfile.subscription_status || "ACTIVE"
  ).toUpperCase();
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

  let { data: updatedProfile, error: updateError } = await supabase
    .from("profiles")
    .update(updatePayload)
    .eq("id", userId)
    .select("*")
    .maybeSingle();

  if (updateError && isMissingColumnError(updateError)) {
    const { trial_used: _omittedTrialUsed, ...fallbackPayload } = updatePayload;
    const retryRes = await supabase
      .from("profiles")
      .update(fallbackPayload)
      .eq("id", userId)
      .select("*")
      .maybeSingle();
    updatedProfile = retryRes.data;
    updateError = retryRes.error;
  }

  if (updateError) {
    throw new Error(updateError.message);
  }

  await writeSupabaseAdminAuditLog(supabase, {
    adminUserId: adminUser.id,
    adminEmail: adminUser.email || "admin",
    action: "TRIAL_EXPIRED",
    targetUserId: userId,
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
    details: note ? { note } : { source: "supabase_admin_expire_trial" },
  });

  return {
    ok: true,
    profile: (updatedProfile as Record<string, any>) || {
      ...existingProfile,
      ...updatePayload,
    },
  };
}

export async function resetAdminUserUsage(
  userId: string,
  scope: "ocr" | "ai" | "all",
  note?: string
): Promise<{ ok: true; scope: string; usage: Record<string, any> }> {
  const { supabase, adminUser } = await requireSupabaseAdmin();
  const targetProfile = await fetchTargetProfileOrRecover(supabase, userId);

  const { data: existingUsage, error: usageFetchErr } = await supabase
    .from("usage_stats")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (usageFetchErr) {
    throw new Error(usageFetchErr.message);
  }

  const prevOcrUsed = Number(existingUsage?.ocr_used ?? 0) || 0;
  const prevAiUsed = Number(existingUsage?.ai_requests_used ?? 0) || 0;

  const nextOcrUsed = scope === "ocr" || scope === "all" ? 0 : prevOcrUsed;
  const nextAiUsed = scope === "ai" || scope === "all" ? 0 : prevAiUsed;
  const nowIso = new Date().toISOString();
  const isTargetTrial = normalizePlan(targetProfile.plan) === "TRIAL";
  const usageResetDate =
    isTargetTrial && targetProfile.trial_end
      ? String(targetProfile.trial_end)
      : existingUsage?.usage_reset_date ||
        new Date(Date.now() + 30 * DAY_MS).toISOString();

  const upsertPayload = {
    user_id: userId,
    ocr_used: nextOcrUsed,
    ai_requests_used: nextAiUsed,
    usage_reset_date: usageResetDate,
    updated_at: nowIso,
  };

  const { data: updatedUsage, error: upsertError } =
    await upsertUsageStatsResilient(supabase, upsertPayload);

  if (upsertError) {
    throw new Error(upsertError.message);
  }

  const action =
    scope === "ocr"
      ? "OCR_USAGE_RESET"
      : scope === "ai"
      ? "AI_USAGE_RESET"
      : "USAGE_RESET";

  await writeSupabaseAdminAuditLog(supabase, {
    adminUserId: adminUser.id,
    adminEmail: adminUser.email || "admin",
    action,
    targetUserId: userId,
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
      scope,
      ...(note ? { note } : {}),
    },
  });

  return {
    ok: true,
    scope,
    usage: (updatedUsage as Record<string, any>) || upsertPayload,
  };
}

export async function updateAdminUserRole(
  userId: string,
  role: UserRole,
  note?: string
): Promise<{ ok: true; profile: Record<string, any> }> {
  const { supabase, adminUser } = await requireSupabaseAdmin();

  if (userId === adminUser.id && role === "USER") {
    throw new Error("Safety guard: You cannot remove your own admin role.");
  }

  const existingProfile = await fetchTargetProfileOrRecover(supabase, userId);

  if (
    role === "USER" &&
    isAdminEmail(existingProfile.email, getExtraAdminAllowlist())
  ) {
    throw new Error("Primary bootstrap administrator account cannot be demoted.");
  }

  const previousRole = normalizeUserRole(existingProfile.role);

  const { data: updatedProfile, error: updateError } = await supabase
    .from("profiles")
    .update({ role })
    .eq("id", userId)
    .select("*")
    .maybeSingle();

  if (updateError) {
    throw new Error(updateError.message);
  }

  const action = role === "ADMIN" ? "PROMOTED_TO_ADMIN" : "DEMOTED_TO_USER";

  await writeSupabaseAdminAuditLog(supabase, {
    adminUserId: adminUser.id,
    adminEmail: adminUser.email || "admin",
    action,
    targetUserId: userId,
    targetEmail: existingProfile.email || null,
    previousValue: {
      role: previousRole,
      plan: normalizePlan(existingProfile.plan),
    },
    newValue: {
      role,
      plan: normalizePlan(existingProfile.plan),
    },
    details: note ? { note } : { source: "supabase_admin_role_management" },
  });

  return {
    ok: true,
    profile: {
      ...((updatedProfile as Record<string, any>) || existingProfile),
      role,
    },
  };
}

export async function recoverAdminUserProfile(
  userId: string
): Promise<{ ok: true; created: boolean; profile: Record<string, any> }> {
  const { supabase } = await requireSupabaseAdmin();

  const { data, error } = await supabase.rpc("admin_recover_user_profile", {
    target_user_id: userId,
  });

  if (error) {
    throw new Error(error.message || "Failed recovering user profile via Supabase RPC.");
  }

  const payload = (data || {}) as {
    created?: boolean;
    profile?: Record<string, any>;
  };
  return {
    ok: true,
    created: Boolean(payload.created),
    profile: payload.profile || {},
  };
}

export async function adminUnbindGoogleDriveAccount(
  userId: string,
  note?: string
): Promise<{
  ok: true;
  unboundIdentifier: string | null;
  profile: Record<string, any>;
}> {
  const { supabase } = await requireSupabaseAdmin();

  const { data, error } = await supabase.rpc("admin_unbind_google_drive_account", {
    target_user_id: userId,
    support_note: note?.trim() || null,
  });

  if (error) {
    throw new Error(
      error.message || "Failed unbinding Google Drive account via Supabase RPC."
    );
  }

  const payload = (data || {}) as {
    unbound_identifier?: string | null;
    profile?: Record<string, any>;
  };
  return {
    ok: true,
    unboundIdentifier: payload.unbound_identifier ?? null,
    profile: payload.profile || {},
  };
}

export async function decideAdminUpgradeRequest(
  requestId: string,
  decision: "APPROVE" | "REJECT"
): Promise<{ ok: true; decision: "APPROVED" | "REJECTED" }> {
  const { supabase, adminUser } = await requireSupabaseAdmin();

  const { data: reqRow, error: reqFetchErr } = await supabase
    .from("upgrade_requests")
    .select("*")
    .eq("id", requestId)
    .maybeSingle();

  if (reqFetchErr) {
    throw new Error(reqFetchErr.message);
  }
  if (!reqRow) {
    throw new Error("Upgrade request not found.");
  }

  const targetUserId = String(reqRow.user_id || "");
  const requestedPlan = normalizePlan(reqRow.requested_plan);
  const nextRequestStatus = decision === "APPROVE" ? "APPROVED" : "REJECTED";

  const targetProfile = await fetchTargetProfileOrRecover(supabase, targetUserId);
  const previousPlan = normalizePlan(targetProfile.plan);
  const previousSubStatus = String(
    targetProfile.subscription_status || "ACTIVE"
  ).toUpperCase();

  if (decision === "APPROVE") {
    const { error: planErr } = await supabase
      .from("profiles")
      .update({
        plan: requestedPlan,
        subscription_status: "ACTIVE",
      })
      .eq("id", targetUserId);

    if (planErr) {
      throw new Error(planErr.message);
    }
  }

  const { error: reqUpdateErr } = await supabase
    .from("upgrade_requests")
    .update({ status: nextRequestStatus })
    .eq("id", requestId);

  if (reqUpdateErr) {
    throw new Error(reqUpdateErr.message);
  }

  await writeSupabaseAdminAuditLog(supabase, {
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

  return {
    ok: true,
    decision: nextRequestStatus,
  };
}

export async function updateAdminRuntimeOcrConfig(payload: {
  freeCommunityMode: boolean;
  communityOcrDailyLimit: number;
  communityOcrMonthlyLimit: number;
  communityOcrGlobalDailyLimit: number;
  communityOcrGlobalMonthlyLimit: number;
  ocrEmergencyStop: boolean;
  note?: string;
}): Promise<{ ok: true; runtimeMode: AdminRuntimeModeMonitoring }> {
  const { supabase } = await requireSupabaseAdmin();

  const dailyLimit = Math.trunc(Number(payload.communityOcrDailyLimit));
  const monthlyLimit = Math.trunc(Number(payload.communityOcrMonthlyLimit));
  const globalDailyLimit = Math.trunc(Number(payload.communityOcrGlobalDailyLimit));
  const globalMonthlyLimit = Math.trunc(Number(payload.communityOcrGlobalMonthlyLimit));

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
    throw new Error("All OCR quota limits must be positive integers within valid bounds.");
  }

  const { data, error } = await supabase.rpc("admin_update_runtime_ocr_config", {
    p_free_community_mode: Boolean(payload.freeCommunityMode),
    p_daily_limit: dailyLimit,
    p_monthly_limit: monthlyLimit,
    p_global_daily_limit: globalDailyLimit,
    p_global_monthly_limit: globalMonthlyLimit,
    p_emergency_stop: Boolean(payload.ocrEmergencyStop),
    p_note: payload.note?.trim().slice(0, 300) || null,
  });

  if (error || !data || typeof data !== "object") {
    throw new Error(
      error?.message || "Failed updating runtime OCR configuration via Supabase RPC."
    );
  }

  return {
    ok: true,
    runtimeMode: mapRuntimeOcrMonitoringRpcRow(data as Record<string, unknown>).monitoring,
  };
}

/**
 * Updates runtime AI accumulating credit limits and AI emergency stop kill switch
 * via `admin_update_runtime_ai_config` SECURITY DEFINER RPC (audit-logged server-side).
 */
export async function updateAdminRuntimeAiConfig(
  payload: {
    freeCommunityMode: boolean;
    communityAiDailyLimit: number;
    communityAiMonthlyLimit: number;
    communityAiGlobalDailyLimit: number;
    communityAiGlobalMonthlyLimit: number;
    aiEmergencyStop: boolean;
    note?: string;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: true; runtimeMode: AdminRuntimeModeMonitoring }> {
  const { supabase } = await requireSupabaseAdmin(clientOverride);
  const dailyLimit = Math.trunc(Number(payload.communityAiDailyLimit));
  const monthlyLimit = Math.trunc(Number(payload.communityAiMonthlyLimit));
  const globalDailyLimit = Math.trunc(Number(payload.communityAiGlobalDailyLimit));
  const globalMonthlyLimit = Math.trunc(Number(payload.communityAiGlobalMonthlyLimit));

  if (
    !Number.isFinite(dailyLimit) ||
    dailyLimit < 1 ||
    dailyLimit > 1000 ||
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
    throw new Error("All AI quota limits must be positive integers within valid bounds.");
  }

  const { data, error } = await supabase.rpc("admin_update_runtime_ai_config", {
    p_free_community_mode: Boolean(payload.freeCommunityMode),
    p_ai_daily_limit: dailyLimit,
    p_ai_monthly_limit: monthlyLimit,
    p_ai_global_daily_limit: globalDailyLimit,
    p_ai_global_monthly_limit: globalMonthlyLimit,
    p_ai_emergency_stop: Boolean(payload.aiEmergencyStop),
    p_note: payload.note?.trim().slice(0, 300) || null,
  });

  if (error || !data || typeof data !== "object") {
    throw new Error(
      error?.message || "Failed updating runtime AI configuration via Supabase RPC."
    );
  }

  return {
    ok: true,
    runtimeMode: mapRuntimeOcrMonitoringRpcRow(data as Record<string, unknown>).monitoring,
  };
}

export const ADMIN_EMERGENCY_CONTROL_ACTIONS: readonly AdminEmergencyControlAction[] = [
  "STOP_ALL_AI",
  "RESUME_ALL_AI",
  "STOP_OCR",
  "RESUME_OCR",
  "STOP_AI",
  "RESUME_AI",
] as const;

export function isAdminEmergencyControlAction(
  value: unknown
): value is AdminEmergencyControlAction {
  return (
    typeof value === "string" &&
    (ADMIN_EMERGENCY_CONTROL_ACTIONS as readonly string[]).includes(
      value.trim().toUpperCase()
    )
  );
}

function isEmergencyStateObject(
  value: unknown
): value is { ocr_emergency_stop: boolean; ai_emergency_stop: boolean } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.ocr_emergency_stop === "boolean" &&
    typeof rec.ai_emergency_stop === "boolean"
  );
}

/**
 * Atomically updates emergency stop/resume flags via the Migration 026
 * `admin_set_ai_emergency_controls` SECURITY DEFINER RPC (server-side verified
 * admin role and mandatory transactional audit logging).
 * Never uses direct table UPDATE or service_role credentials.
 */
export async function setAdminAiEmergencyControl(
  action: AdminEmergencyControlAction,
  note?: string,
  clientOverride?: SupabaseClient
): Promise<AdminEmergencyControlResult> {
  const normalizedAction = String(action || "").trim().toUpperCase();
  if (!isAdminEmergencyControlAction(normalizedAction)) {
    throw new Error("Invalid emergency control action.");
  }

  const { supabase } = await requireSupabaseAdmin(clientOverride);
  const sanitizedNote =
    typeof note === "string" ? note.trim().slice(0, 300) || null : null;

  const { data, error } = await supabase.rpc("admin_set_ai_emergency_controls", {
    p_action: normalizedAction,
    p_note: sanitizedNote,
  });

  if (error) {
    throw new Error(
      error.message || "Failed updating emergency AI controls via Supabase RPC."
    );
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Unexpected response from emergency AI controls RPC.");
  }

  const record = data as Record<string, unknown>;
  if (
    record.ok !== true ||
    !isEmergencyStateObject(record.new_state) ||
    !isEmergencyStateObject(record.previous_state)
  ) {
    throw new Error("Emergency AI controls RPC did not return a valid committed state.");
  }

  const returnedAction =
    typeof record.action === "string" && isAdminEmergencyControlAction(record.action)
      ? (record.action.trim().toUpperCase() as AdminEmergencyControlAction)
      : normalizedAction;

  return {
    ok: true,
    action: returnedAction,
    changed: Boolean(record.changed),
    previous_state: {
      ocr_emergency_stop: record.previous_state.ocr_emergency_stop,
      ai_emergency_stop: record.previous_state.ai_emergency_stop,
    },
    new_state: {
      ocr_emergency_stop: record.new_state.ocr_emergency_stop,
      ai_emergency_stop: record.new_state.ai_emergency_stop,
    },
    updated_at:
      typeof record.updated_at === "string" ? record.updated_at : null,
    recorded_at:
      typeof record.recorded_at === "string" ? record.recorded_at : null,
  };
}

/**
 * Persists lightweight device heartbeat directly into `public.user_devices` via Supabase RLS
 * (works on GitHub Pages without any backend `/api/device/heartbeat` endpoint).
 */
export async function sendDeviceHeartbeat(
  userId: string,
  deviceId: string
): Promise<void> {
  const cleanUserId = String(userId || "").trim();
  const cleanDeviceId = String(deviceId || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 128);
  if (!cleanUserId || cleanDeviceId.length < 3) return;

  try {
    const supabase = await getSupabaseClientAsync();
    if (!supabase) return;

    const ua =
      typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
    const isMobileViewport =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 767px)").matches;
    const parsed = detectDeviceFromNavigator(ua, isMobileViewport);

    await supabase.from("user_devices").upsert(
      {
        user_id: cleanUserId,
        device_id: cleanDeviceId,
        device_label: parsed.deviceLabel,
        platform: parsed.platform,
        browser_info: parsed.browserInfo,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "user_id,device_id" }
    );
  } catch {
    // Non-blocking heartbeat must never fail user interaction
  }
}

const ADMIN_DELETE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidAdminDeleteEndpointUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isLikelyAdminJwtShape(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  const parts = trimmed.split(".");
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

/**
 * UI-only eligibility helper. Authoritative authorization and protection checks
 * are ALWAYS enforced server-side inside the `admin-delete-user` Edge Function.
 */
export function isAdminProtectedOrSelfAccount(
  target: Pick<AdminUserRecord, "id" | "role" | "email">,
  currentAdminUserId: string | null
): boolean {
  const cleanTargetId = String(target.id || "").trim().toLowerCase();
  const cleanSelfId = String(currentAdminUserId || "").trim().toLowerCase();
  if (cleanTargetId && cleanSelfId && cleanTargetId === cleanSelfId) {
    return true;
  }
  if (normalizeUserRole(target.role) === "ADMIN") {
    return true;
  }
  return isAdminEmail(target.email, getExtraAdminAllowlist());
}

export interface AdminDeleteUserEdgeResponse {
  ok: boolean;
  code: string;
  error?: string;
  deletedAt?: string;
  storageDeletedCount?: number;
  httpStatus?: number;
  uncertainOutcome: boolean;
}

/**
 * Invokes the dedicated `admin-delete-user` Supabase Edge Function.
 * Never logs JWTs or secrets and never auto-retries destructive requests.
 */
export async function invokeAdminDeleteUserEdgeFunction(params: {
  supabaseUrl: string;
  publishableKey: string;
  accessToken: string;
  targetUserId: string;
  confirmEmail: string;
  fetchImpl?: typeof fetch;
}): Promise<AdminDeleteUserEdgeResponse> {
  const cleanBaseUrl = String(params.supabaseUrl || "")
    .trim()
    .replace(/\/+$/, "");
  const cleanPublishableKey = String(params.publishableKey || "").trim();
  const cleanAccessToken = String(params.accessToken || "").trim();
  const cleanTargetUserId = String(params.targetUserId || "").trim();
  const cleanConfirmEmail = String(params.confirmEmail || "").trim();

  if (
    !cleanBaseUrl ||
    !cleanPublishableKey ||
    !isValidAdminDeleteEndpointUrl(cleanBaseUrl)
  ) {
    return {
      ok: false,
      code: "SERVER_NOT_CONFIGURED",
      error: "Admin user deletion endpoint is not configured properly.",
      uncertainOutcome: false,
    };
  }

  if (!isLikelyAdminJwtShape(cleanAccessToken)) {
    return {
      ok: false,
      code: "INVALID_SESSION",
      error: "Invalid or expired administrator session.",
      uncertainOutcome: false,
    };
  }

  if (!cleanTargetUserId || !ADMIN_DELETE_UUID_REGEX.test(cleanTargetUserId)) {
    return {
      ok: false,
      code: "INVALID_TARGET_USER_ID",
      error: "A valid target user ID is required.",
      uncertainOutcome: false,
    };
  }

  if (!cleanConfirmEmail) {
    return {
      ok: false,
      code: "CONFIRMATION_EMAIL_MISMATCH",
      error: "Target user email confirmation is required.",
      uncertainOutcome: false,
    };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      code: "OFFLINE_NETWORK_ERROR",
      error: "Device is offline.",
      uncertainOutcome: false,
    };
  }

  const endpoint = `${cleanBaseUrl}/functions/v1/admin-delete-user`;
  const doFetch = params.fetchImpl || fetch;

  try {
    const res = await doFetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${cleanAccessToken}`,
        apikey: cleanPublishableKey,
      },
      body: JSON.stringify({
        targetUserId: cleanTargetUserId,
        confirmEmail: cleanConfirmEmail,
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      error?: string;
      message?: string;
      deletedAt?: string;
      storageDeletedCount?: number;
    };

    if (!res.ok || !json?.ok) {
      const serverCode =
        typeof json?.code === "string" && json.code.trim()
          ? json.code.trim()
          : "";

      if (
        res.status === 401 ||
        serverCode === "INVALID_SESSION" ||
        serverCode === "AUTH_REQUIRED"
      ) {
        return {
          ok: false,
          code: serverCode || "INVALID_SESSION",
          error: json?.error || json?.message || "Invalid or expired session.",
          httpStatus: res.status,
          uncertainOutcome: false,
        };
      }

      if (res.status === 403 && serverCode === "CORS_ORIGIN_FORBIDDEN") {
        return {
          ok: false,
          code: "CORS_ORIGIN_FORBIDDEN",
          error: json?.error || "Origin not allowed.",
          httpStatus: res.status,
          uncertainOutcome: false,
        };
      }

      if (
        !serverCode &&
        (res.status === 502 || res.status === 504 || res.status === 524)
      ) {
        return {
          ok: false,
          code: "DELETION_OUTCOME_UNCERTAIN",
          error: "Gateway response lost before confirmation.",
          httpStatus: res.status,
          uncertainOutcome: true,
        };
      }

      if (res.status >= 500 && !serverCode) {
        return {
          ok: false,
          code: "SERVER_ERROR",
          error: "Admin user deletion request failed on the server.",
          httpStatus: res.status,
          uncertainOutcome: false,
        };
      }

      return {
        ok: false,
        code: serverCode || `HTTP_${res.status}`,
        error:
          json?.error ||
          json?.message ||
          `Admin user deletion request failed (${res.status}).`,
        httpStatus: res.status,
        uncertainOutcome: false,
      };
    }

    return {
      ok: true,
      code: json.code || "USER_DELETED",
      deletedAt: json.deletedAt,
      storageDeletedCount:
        typeof json.storageDeletedCount === "number"
          ? json.storageDeletedCount
          : undefined,
      httpStatus: res.status,
      uncertainOutcome: false,
    };
  } catch {
    return {
      ok: false,
      code: "DELETION_OUTCOME_UNCERTAIN",
      error: "Connection dropped before the server confirmed deletion.",
      uncertainOutcome: true,
    };
  }
}

/**
 * Loads public Supabase config and invokes `admin-delete-user` with a verified
 * caller JWT provided by the active authenticated admin session.
 */
export async function adminDeleteUserAccount(params: {
  accessToken: string;
  targetUserId: string;
  confirmEmail: string;
}): Promise<AdminDeleteUserEdgeResponse> {
  const config = await loadSupabaseConfigAsync();
  if (!config?.url || !config?.publishableKey) {
    return {
      ok: false,
      code: "SERVER_NOT_CONFIGURED",
      error: "Supabase configuration is missing.",
      uncertainOutcome: false,
    };
  }
  return invokeAdminDeleteUserEdgeFunction({
    supabaseUrl: config.url,
    publishableKey: config.publishableKey,
    accessToken: params.accessToken,
    targetUserId: params.targetUserId,
    confirmEmail: params.confirmEmail,
  });
}

