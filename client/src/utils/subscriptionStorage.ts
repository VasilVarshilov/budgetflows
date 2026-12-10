import {
  AdminUsageAnalyticsReport,
  AiFeatureCategory,
  BillingCheckoutResult,
  BillingEntitlementPayload,
  BillingProductSkuMap,
  BillingProvider,
  BillingProviderAdapter,
  FeatureAccessCheckResult,
  PlanEntitlements,
  SubscriptionFeatureKey,
  SubscriptionRecord,
  SubscriptionSnapshot,
  UserAnalyticsSummary,
  UserMonthlyUsageAnalytics,
  UserPlan,
} from "@/types/subscription";
import type {
  EffectivePlanState,
  SupabaseSubscriptionLimitRow,
  SupabaseUsageStatsRow,
} from "@/types/supabase";
import {
  sanitizeUid,
  STORAGE_BASE_SUBSCRIPTION,
  STORAGE_BASE_SUBSCRIPTION_ANALYTICS,
  userStorage,
} from "./userStorage";

export const TRIAL_DURATION_DAYS = 7;
export const SUBSCRIPTION_UPDATED_EVENT = "homebudget:subscription-updated";
export const FEATURE_USAGE_EVENT = "budgetflows:feature-usage";

/**
 * Phase 2 Policy: Enforce plan entitlements, trial expiration, and OCR/AI monthly limits before execution.
 */
export const ENFORCE_SUBSCRIPTION_LIMITS = true;
export const PHASE_1_ENFORCE_LIMITS = ENFORCE_SUBSCRIPTION_LIMITS;

const DAY_MS = 24 * 60 * 60 * 1000;

const ALL_BASIC_FEATURES: Record<
  Extract<
    SubscriptionFeatureKey,
    | "expenses"
    | "income"
    | "savings"
    | "budgets"
    | "calendar"
    | "reports"
    | "shoppingChecklist"
    | "homeInventory"
    | "archiveBackup"
    | "statistics"
  >,
  boolean
> = {
  expenses: true,
  income: true,
  savings: true,
  budgets: true,
  calendar: true,
  reports: true,
  shoppingChecklist: true,
  homeInventory: true,
  archiveBackup: true,
  statistics: true,
};

export const PLAN_DEFINITIONS: Record<UserPlan, PlanEntitlements> = {
  TRIAL: {
    plan: "TRIAL",
    ocrLimit: 10,
    aiLimit: 25,
    periodKind: "trial_7_days",
    features: {
      ...ALL_BASIC_FEATURES,
      ocrReceiptScanning: true,
      aiChat: true,
      aiAnalysis: true,
      monthlyReview: true,
      inventoryAi: true,
      futureAiFeatures: true,
    },
  },
  BASIC: {
    plan: "BASIC",
    ocrLimit: 0,
    aiLimit: 0,
    periodKind: "monthly",
    features: {
      ...ALL_BASIC_FEATURES,
      ocrReceiptScanning: false,
      aiChat: false,
      aiAnalysis: false,
      monthlyReview: false,
      inventoryAi: false,
      futureAiFeatures: false,
    },
  },
  PRO: {
    plan: "PRO",
    ocrLimit: 15,
    aiLimit: 50,
    periodKind: "monthly",
    features: {
      ...ALL_BASIC_FEATURES,
      ocrReceiptScanning: true,
      aiChat: true,
      aiAnalysis: true,
      monthlyReview: true,
      inventoryAi: true,
      futureAiFeatures: true,
    },
  },
  PREMIUM: {
    plan: "PREMIUM",
    ocrLimit: 100,
    aiLimit: 250,
    periodKind: "monthly",
    features: {
      ...ALL_BASIC_FEATURES,
      ocrReceiptScanning: true,
      aiChat: true,
      aiAnalysis: true,
      monthlyReview: true,
      inventoryAi: true,
      futureAiFeatures: true,
    },
  },
};

let dynamicLimitOverrides: Partial<
  Record<UserPlan, { ocrLimit: number; aiLimit: number }>
> = {};

export function getEffectivePlanEntitlements(plan: UserPlan): PlanEntitlements {
  const base = PLAN_DEFINITIONS[plan] || PLAN_DEFINITIONS.BASIC;
  const override = dynamicLimitOverrides[plan];
  if (!override) return base;
  return {
    ...base,
    ocrLimit: override.ocrLimit,
    aiLimit: override.aiLimit,
  };
}

export function syncSupabaseSubscriptionSnapshot(params: {
  uid?: string;
  effectivePlanState: EffectivePlanState;
  usageStats: SupabaseUsageStatsRow | null;
  limitsMap?: Record<UserPlan, SupabaseSubscriptionLimitRow> | null;
}): SubscriptionRecord {
  if (params.limitsMap) {
    const nextOverrides: Partial<
      Record<UserPlan, { ocrLimit: number; aiLimit: number }>
    > = {};
    (["TRIAL", "BASIC", "PRO", "PREMIUM"] as UserPlan[]).forEach((planKey) => {
      const row = params.limitsMap?.[planKey];
      if (row) {
        nextOverrides[planKey] = {
          ocrLimit: Number.isFinite(Number(row.ocr_limit))
            ? Math.max(0, Number(row.ocr_limit))
            : PLAN_DEFINITIONS[planKey].ocrLimit,
          aiLimit: Number.isFinite(Number(row.ai_limit))
            ? Math.max(0, Number(row.ai_limit))
            : PLAN_DEFINITIONS[planKey].aiLimit,
        };
      }
    });
    dynamicLimitOverrides = nextOverrides;
  }

  const targetUid = resolveTargetUid(params.uid);
  const existing = userStorage.getJSON<Partial<SubscriptionRecord> | null>(
    STORAGE_BASE_SUBSCRIPTION,
    null,
    targetUid
  );
  const nowIso = new Date().toISOString();

  const nextPlan = params.effectivePlanState.effectivePlan;
  const nextOcrUsed = params.usageStats
    ? Math.max(0, Math.floor(Number(params.usageStats.ocr_used) || 0))
    : Math.max(0, Math.floor(Number(existing?.ocr_used) || 0));
  const nextAiUsed = params.usageStats
    ? Math.max(0, Math.floor(Number(params.usageStats.ai_requests_used) || 0))
    : Math.max(0, Math.floor(Number(existing?.ai_requests_used) || 0));
  const nextTrialStart =
    params.effectivePlanState.trialStartDate ||
    existing?.trial_start_date ||
    nowIso;
  const nextTrialEnd =
    params.effectivePlanState.trialEndDate ||
    existing?.trial_end_date ||
    nowIso;
  const nextResetDate =
    params.usageStats?.usage_reset_date ||
    existing?.usage_reset_date ||
    nextTrialEnd;

  const baseRecord = ensureAndSyncSubscription(targetUid);
  const nextRecord: SubscriptionRecord = {
    ...baseRecord,
    user_plan: nextPlan,
    ocr_used: nextOcrUsed,
    ai_requests_used: nextAiUsed,
    trial_start_date: nextTrialStart,
    trial_end_date: nextTrialEnd,
    usage_reset_date: nextResetDate,
    updated_at: nowIso,
  };

  const hasDiff =
    !existing ||
    existing.user_plan !== nextRecord.user_plan ||
    existing.ocr_used !== nextRecord.ocr_used ||
    existing.ai_requests_used !== nextRecord.ai_requests_used ||
    existing.trial_start_date !== nextRecord.trial_start_date ||
    existing.trial_end_date !== nextRecord.trial_end_date ||
    existing.usage_reset_date !== nextRecord.usage_reset_date;

  if (hasDiff) {
    userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
    dispatchSubscriptionUpdated(targetUid, nextRecord);
  }

  return nextRecord;
}

export const BILLING_PRODUCT_CATALOG: Record<
  Extract<UserPlan, "PRO" | "PREMIUM">,
  BillingProductSkuMap
> = {
  PRO: {
    plan: "PRO",
    interval: "monthly",
    stripePriceId: "price_budgetforce365_pro_monthly",
    googlePlayProductId: "budgetforce365_pro_monthly",
    appleProductId: "com.budgetforce365.pro.monthly",
  },
  PREMIUM: {
    plan: "PREMIUM",
    interval: "monthly",
    stripePriceId: "price_budgetforce365_premium_monthly",
    googlePlayProductId: "budgetforce365_premium_monthly",
    appleProductId: "com.budgetforce365.premium.monthly",
  },
};

function createComingSoonAdapter(
  provider: Exclude<BillingProvider, "none">
): BillingProviderAdapter {
  return {
    provider,
    isConfigured: () => false,
    startCheckout: (targetPlan): BillingCheckoutResult => ({
      status: "coming_soon",
      provider,
      targetPlan,
      messageKey: "subscription.comingSoonDesc",
    }),
    restorePurchases: async () => ({
      restored: false,
      status: "coming_soon",
    }),
  };
}

export const BILLING_ADAPTERS: Record<
  Exclude<BillingProvider, "none">,
  BillingProviderAdapter
> = {
  stripe: createComingSoonAdapter("stripe"),
  google_play: createComingSoonAdapter("google_play"),
  apple_iap: createComingSoonAdapter("apple_iap"),
};

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * DAY_MS);
}

function addOneMonthClamped(base: Date): Date {
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const day = base.getUTCDate();
  const hours = base.getUTCHours();
  const minutes = base.getUTCMinutes();
  const seconds = base.getUTCSeconds();
  const ms = base.getUTCMilliseconds();

  const targetMonthIndex = month + 1;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = targetMonthIndex % 12;
  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);

  return new Date(
    Date.UTC(targetYear, normalizedMonth, clampedDay, hours, minutes, seconds, ms)
  );
}

function parseDateSafe(value: unknown, fallback: Date): Date {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function isValidPlan(value: unknown): value is UserPlan {
  return (
    value === "TRIAL" ||
    value === "BASIC" ||
    value === "PRO" ||
    value === "PREMIUM"
  );
}

function isValidBillingProvider(value: unknown): value is BillingProvider {
  return (
    value === "none" ||
    value === "stripe" ||
    value === "google_play" ||
    value === "apple_iap"
  );
}

function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function resolveTargetUid(specificUid?: string): string {
  return sanitizeUid(specificUid || userStorage.getActiveUid());
}

function dispatchSubscriptionUpdated(uid: string, record: SubscriptionRecord): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(SUBSCRIPTION_UPDATED_EVENT, {
      detail: { uid, record },
    })
  );
}

function mapAiCategoryToUsageFeatureName(
  feature: AiFeatureCategory
): "AI_CHAT" | "AI_MONTHLY_REVIEW" | "AI_ANALYSIS" | "INVENTORY_AI" {
  switch (feature) {
    case "monthly_review":
      return "AI_MONTHLY_REVIEW";
    case "ai_analysis":
      return "AI_ANALYSIS";
    case "inventory_ai":
    case "future_ai":
      return "INVENTORY_AI";
    case "ai_chat":
    default:
      return "AI_CHAT";
  }
}

function dispatchFeatureUsageEvent(
  featureName:
    | "OCR_SCAN"
    | "AI_CHAT"
    | "AI_MONTHLY_REVIEW"
    | "AI_ANALYSIS"
    | "INVENTORY_AI",
  metadata?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(FEATURE_USAGE_EVENT, {
      detail: {
        feature_name: featureName,
        metadata: metadata ?? null,
      },
    })
  );
}

export function createInitialTrialSubscription(now: Date = new Date()): SubscriptionRecord {
  const trialStartIso = now.toISOString();
  const trialEndIso = addDays(now, TRIAL_DURATION_DAYS).toISOString();
  return {
    user_plan: "TRIAL",
    ocr_used: 0,
    ai_requests_used: 0,
    usage_reset_date: trialEndIso,
    trial_start_date: trialStartIso,
    trial_end_date: trialEndIso,
    billing_provider: "none",
    billing_customer_id: null,
    billing_subscription_id: null,
    billing_product_id: null,
    billing_auto_renew: false,
    upgraded_at: null,
    updated_at: trialStartIso,
  };
}

/**
 * Pure lifecycle transition engine:
 * - Normalizes partial/legacy records safely
 * - Automatically downgrades expired 7-day TRIAL to BASIC (unless upgraded to PRO/PREMIUM)
 * - Automatically resets monthly counters (ocr_used = 0, ai_requests_used = 0) when usage_reset_date is reached
 */
export function reconcileSubscriptionLifecycle(
  raw: Partial<SubscriptionRecord> | null | undefined,
  now: Date = new Date()
): { record: SubscriptionRecord; changed: boolean } {
  if (!raw || typeof raw !== "object") {
    return {
      record: createInitialTrialSubscription(now),
      changed: true,
    };
  }

  let changed = false;

  const user_plan: UserPlan = isValidPlan(raw.user_plan) ? raw.user_plan : "TRIAL";
  if (user_plan !== raw.user_plan) changed = true;

  const trialStartDate = parseDateSafe(raw.trial_start_date, now);
  const trial_start_date = trialStartDate.toISOString();
  if (trial_start_date !== raw.trial_start_date) changed = true;

  const defaultTrialEnd = addDays(trialStartDate, TRIAL_DURATION_DAYS);
  const trialEndDate = parseDateSafe(raw.trial_end_date, defaultTrialEnd);
  const trial_end_date = trialEndDate.toISOString();
  if (trial_end_date !== raw.trial_end_date) changed = true;

  let ocr_used =
    typeof raw.ocr_used === "number" && Number.isFinite(raw.ocr_used) && raw.ocr_used >= 0
      ? Math.floor(raw.ocr_used)
      : 0;
  if (ocr_used !== raw.ocr_used) changed = true;

  let ai_requests_used =
    typeof raw.ai_requests_used === "number" &&
    Number.isFinite(raw.ai_requests_used) &&
    raw.ai_requests_used >= 0
      ? Math.floor(raw.ai_requests_used)
      : 0;
  if (ai_requests_used !== raw.ai_requests_used) changed = true;

  const defaultResetDate =
    user_plan === "TRIAL" ? trialEndDate : addOneMonthClamped(now);
  let resetDate = parseDateSafe(raw.usage_reset_date, defaultResetDate);
  if (resetDate.toISOString() !== raw.usage_reset_date) changed = true;

  let nextPlan: UserPlan = user_plan;

  // 1. Check 7-day Trial expiration (downgrades to BASIC automatically unless upgraded)
  if (nextPlan === "TRIAL" && now.getTime() >= trialEndDate.getTime()) {
    nextPlan = "BASIC";
    ocr_used = 0;
    ai_requests_used = 0;
    resetDate = addOneMonthClamped(trialEndDate);
    while (resetDate.getTime() <= now.getTime()) {
      resetDate = addOneMonthClamped(resetDate);
    }
    changed = true;
  } else if (nextPlan !== "TRIAL" && now.getTime() >= resetDate.getTime()) {
    // 2. Automatic monthly usage reset when usage_reset_date is reached
    while (resetDate.getTime() <= now.getTime()) {
      resetDate = addOneMonthClamped(resetDate);
    }
    ocr_used = 0;
    ai_requests_used = 0;
    changed = true;
  }

  const billing_provider: BillingProvider = isValidBillingProvider(raw.billing_provider)
    ? raw.billing_provider
    : "none";

  const record: SubscriptionRecord = {
    user_plan: nextPlan,
    ocr_used,
    ai_requests_used,
    usage_reset_date: resetDate.toISOString(),
    trial_start_date,
    trial_end_date,
    billing_provider,
    billing_customer_id: raw.billing_customer_id ?? null,
    billing_subscription_id: raw.billing_subscription_id ?? null,
    billing_product_id: raw.billing_product_id ?? null,
    billing_auto_renew: Boolean(raw.billing_auto_renew),
    upgraded_at: raw.upgraded_at ?? null,
    updated_at: changed
      ? now.toISOString()
      : typeof raw.updated_at === "string" && raw.updated_at
      ? raw.updated_at
      : now.toISOString(),
  };

  return { record, changed };
}

/**
 * Ensures subscription state exists for the active or specified user, automatically
 * activating the 7-day Trial for new users, enforcing expiration -> Basic, and
 * resetting monthly usage counters when usage_reset_date is reached.
 */
export function ensureAndSyncSubscription(
  specificUid?: string,
  now: Date = new Date()
): SubscriptionRecord {
  const targetUid = resolveTargetUid(specificUid);
  const existing = userStorage.getJSON<Partial<SubscriptionRecord> | null>(
    STORAGE_BASE_SUBSCRIPTION,
    null,
    targetUid
  );
  const { record, changed } = reconcileSubscriptionLifecycle(existing, now);
  if (changed || !existing) {
    userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, record, targetUid);
  }
  return record;
}

export function getTrialDaysRemaining(
  record: SubscriptionRecord,
  now: Date = new Date()
): number {
  if (record.user_plan !== "TRIAL") return 0;
  const endMs = parseDateSafe(record.trial_end_date, now).getTime();
  const diffMs = endMs - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.min(TRIAL_DURATION_DAYS, Math.max(1, Math.ceil(diffMs / DAY_MS)));
}

export function getSubscriptionSnapshot(
  specificUid?: string,
  now: Date = new Date()
): SubscriptionSnapshot {
  const record = ensureAndSyncSubscription(specificUid, now);
  const entitlements = getEffectivePlanEntitlements(record.user_plan);
  const trialDaysRemaining = getTrialDaysRemaining(record, now);
  const isTrialActive = record.user_plan === "TRIAL" && trialDaysRemaining > 0;
  const isTrialExpired =
    record.user_plan === "BASIC" &&
    now.getTime() >= parseDateSafe(record.trial_end_date, now).getTime();

  return {
    record,
    entitlements,
    trialDaysRemaining,
    isTrialActive,
    isTrialExpired,
    ocrLimit: entitlements.ocrLimit,
    aiLimit: entitlements.aiLimit,
    ocrRemaining: Math.max(0, entitlements.ocrLimit - record.ocr_used),
    aiRemaining: Math.max(0, entitlements.aiLimit - record.ai_requests_used),
  };
}

export function canUseFeature(
  feature: SubscriptionFeatureKey,
  specificUid?: string,
  now: Date = new Date(),
  enforceLimits: boolean = PHASE_1_ENFORCE_LIMITS
): boolean {
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  if (!enforceLimits) return true;
  return Boolean(snapshot.entitlements.features[feature]);
}

function mapAiFeatureToEntitlement(
  feature: AiFeatureCategory
): SubscriptionFeatureKey {
  switch (feature) {
    case "ai_chat":
      return "aiChat";
    case "ai_analysis":
      return "aiAnalysis";
    case "monthly_review":
      return "monthlyReview";
    case "inventory_ai":
      return "inventoryAi";
    case "future_ai":
    default:
      return "futureAiFeatures";
  }
}

export function checkOcrAccess(
  specificUid?: string,
  now: Date = new Date(),
  enforceLimits: boolean = PHASE_1_ENFORCE_LIMITS
): FeatureAccessCheckResult {
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const { record, entitlements } = snapshot;

  if (!enforceLimits) {
    return {
      allowed: true,
      plan: record.user_plan,
      used: record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: Math.max(0, entitlements.ocrLimit - record.ocr_used),
    };
  }

  if (!entitlements.features.ocrReceiptScanning || entitlements.ocrLimit <= 0) {
    return {
      allowed: false,
      reason: "plan_restricted",
      messageKey: "subscription.errors.ocrRequiresPro",
      plan: record.user_plan,
      used: record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: 0,
    };
  }

  if (record.ocr_used >= entitlements.ocrLimit) {
    return {
      allowed: false,
      reason: "limit_reached",
      messageKey: "subscription.errors.monthlyLimitReached",
      plan: record.user_plan,
      used: record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: 0,
    };
  }

  return {
    allowed: true,
    plan: record.user_plan,
    used: record.ocr_used,
    limit: entitlements.ocrLimit,
    remaining: Math.max(0, entitlements.ocrLimit - record.ocr_used),
  };
}

export function checkAiAccess(
  feature: AiFeatureCategory = "ai_chat",
  specificUid?: string,
  now: Date = new Date(),
  enforceLimits: boolean = PHASE_1_ENFORCE_LIMITS
): FeatureAccessCheckResult {
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const { record, entitlements } = snapshot;
  const entitlementKey = mapAiFeatureToEntitlement(feature);

  if (!enforceLimits) {
    return {
      allowed: true,
      plan: record.user_plan,
      used: record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: Math.max(0, entitlements.aiLimit - record.ai_requests_used),
    };
  }

  if (!entitlements.features[entitlementKey] || entitlements.aiLimit <= 0) {
    return {
      allowed: false,
      reason: "plan_restricted",
      messageKey: "subscription.errors.aiRequiresPro",
      plan: record.user_plan,
      used: record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: 0,
    };
  }

  if (record.ai_requests_used >= entitlements.aiLimit) {
    return {
      allowed: false,
      reason: "limit_reached",
      messageKey: "subscription.errors.monthlyLimitReached",
      plan: record.user_plan,
      used: record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: 0,
    };
  }

  return {
    allowed: true,
    plan: record.user_plan,
    used: record.ai_requests_used,
    limit: entitlements.aiLimit,
    remaining: Math.max(0, entitlements.aiLimit - record.ai_requests_used),
  };
}

function recordMonthlyUsageAnalytics(
  uid: string,
  kind: "ocr" | "ai",
  featureKey: "ocr_scan" | AiFeatureCategory,
  now: Date
): void {
  const month = formatMonthKey(now);
  const currentMap = userStorage.getJSON<Record<string, UserMonthlyUsageAnalytics>>(
    STORAGE_BASE_SUBSCRIPTION_ANALYTICS,
    {},
    uid
  );
  const existing = currentMap[month] || {
    user_id: uid,
    month,
    total_ocr_usage: 0,
    total_ai_requests: 0,
    by_feature: {
      ocr_scan: 0,
      ai_chat: 0,
      ai_analysis: 0,
      monthly_review: 0,
      inventory_ai: 0,
      future_ai: 0,
    },
    updated_at: now.toISOString(),
  };

  const nextEntry: UserMonthlyUsageAnalytics = {
    ...existing,
    user_id: uid,
    month,
    total_ocr_usage: existing.total_ocr_usage + (kind === "ocr" ? 1 : 0),
    total_ai_requests: existing.total_ai_requests + (kind === "ai" ? 1 : 0),
    by_feature: {
      ...existing.by_feature,
      [featureKey]: (existing.by_feature?.[featureKey] || 0) + 1,
    },
    updated_at: now.toISOString(),
  };

  userStorage.setJSON(
    STORAGE_BASE_SUBSCRIPTION_ANALYTICS,
    {
      ...currentMap,
      [month]: nextEntry,
    },
    uid
  );
}

export function consumeOcrUsage(
  specificUid?: string,
  now: Date = new Date()
): FeatureAccessCheckResult & { consumed: boolean; record: SubscriptionRecord } {
  const targetUid = resolveTargetUid(specificUid);
  const access = checkOcrAccess(targetUid, now);
  const current = ensureAndSyncSubscription(targetUid, now);

  if (PHASE_1_ENFORCE_LIMITS && !access.allowed) {
    return { ...access, consumed: false, record: current };
  }

  const nextRecord: SubscriptionRecord = {
    ...current,
    ocr_used: current.ocr_used + 1,
    updated_at: now.toISOString(),
  };

  userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  recordMonthlyUsageAnalytics(targetUid, "ocr", "ocr_scan", now);
  dispatchSubscriptionUpdated(targetUid, nextRecord);
  dispatchFeatureUsageEvent("OCR_SCAN", {
    source: "ocr_scan",
    plan: nextRecord.user_plan,
  });

  const entitlements = getEffectivePlanEntitlements(nextRecord.user_plan);
  return {
    allowed: true,
    consumed: true,
    plan: nextRecord.user_plan,
    used: nextRecord.ocr_used,
    limit: entitlements.ocrLimit,
    remaining: Math.max(0, entitlements.ocrLimit - nextRecord.ocr_used),
    record: nextRecord,
  };
}

export function consumeAiUsage(
  feature: AiFeatureCategory = "ai_chat",
  specificUid?: string,
  now: Date = new Date()
): FeatureAccessCheckResult & { consumed: boolean; record: SubscriptionRecord } {
  const targetUid = resolveTargetUid(specificUid);
  const access = checkAiAccess(feature, targetUid, now);
  const current = ensureAndSyncSubscription(targetUid, now);

  if (PHASE_1_ENFORCE_LIMITS && !access.allowed) {
    return { ...access, consumed: false, record: current };
  }

  const nextRecord: SubscriptionRecord = {
    ...current,
    ai_requests_used: current.ai_requests_used + 1,
    updated_at: now.toISOString(),
  };

  userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  recordMonthlyUsageAnalytics(targetUid, "ai", feature, now);
  dispatchSubscriptionUpdated(targetUid, nextRecord);
  dispatchFeatureUsageEvent(mapAiCategoryToUsageFeatureName(feature), {
    category: feature,
    plan: nextRecord.user_plan,
  });

  const entitlements = getEffectivePlanEntitlements(nextRecord.user_plan);
  return {
    allowed: true,
    consumed: true,
    plan: nextRecord.user_plan,
    used: nextRecord.ai_requests_used,
    limit: entitlements.aiLimit,
    remaining: Math.max(0, entitlements.aiLimit - nextRecord.ai_requests_used),
    record: nextRecord,
  };
}

/**
 * Future billing webhook / receipt-verification hook.
 * Transitions user_plan cleanly across TRIAL / BASIC / PRO / PREMIUM while preserving
 * billing provider linkage and scheduling the monthly reset boundary.
 */
export function applyExternalPlanTransition(
  targetPlan: UserPlan,
  options?: {
    uid?: string;
    resetCounters?: boolean;
    billingPayload?: Partial<BillingEntitlementPayload>;
    now?: Date;
  }
): SubscriptionRecord {
  const now = options?.now ?? new Date();
  const targetUid = resolveTargetUid(options?.uid);
  const current = ensureAndSyncSubscription(targetUid, now);
  const shouldResetCounters = options?.resetCounters ?? targetPlan !== current.user_plan;
  const payload = options?.billingPayload;

  const nextResetDate =
    payload?.currentPeriodEnd &&
    !Number.isNaN(new Date(payload.currentPeriodEnd).getTime())
      ? new Date(payload.currentPeriodEnd).toISOString()
      : targetPlan === "TRIAL"
      ? current.trial_end_date
      : addOneMonthClamped(now).toISOString();

  const nextRecord: SubscriptionRecord = {
    ...current,
    user_plan: targetPlan,
    ocr_used: shouldResetCounters ? 0 : current.ocr_used,
    ai_requests_used: shouldResetCounters ? 0 : current.ai_requests_used,
    usage_reset_date: nextResetDate,
    billing_provider: payload?.provider ?? current.billing_provider ?? "none",
    billing_customer_id:
      payload?.externalCustomerId !== undefined
        ? payload.externalCustomerId
        : current.billing_customer_id ?? null,
    billing_subscription_id:
      payload?.externalSubscriptionId !== undefined
        ? payload.externalSubscriptionId
        : current.billing_subscription_id ?? null,
    billing_product_id:
      payload?.productId !== undefined
        ? payload.productId
        : targetPlan === "PRO" || targetPlan === "PREMIUM"
        ? BILLING_PRODUCT_CATALOG[targetPlan].stripePriceId
        : null,
    billing_auto_renew:
      payload?.autoRenew !== undefined
        ? payload.autoRenew
        : targetPlan === "PRO" || targetPlan === "PREMIUM",
    upgraded_at:
      targetPlan === "PRO" || targetPlan === "PREMIUM"
        ? now.toISOString()
        : current.upgraded_at ?? null,
    updated_at: now.toISOString(),
  };

  userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  dispatchSubscriptionUpdated(targetUid, nextRecord);
  return nextRecord;
}

export function getUserMonthlyAnalytics(
  specificUid?: string,
  monthKey?: string
): UserMonthlyUsageAnalytics | null {
  const targetUid = resolveTargetUid(specificUid);
  const targetMonth = monthKey || formatMonthKey(new Date());
  const map = userStorage.getJSON<Record<string, UserMonthlyUsageAnalytics>>(
    STORAGE_BASE_SUBSCRIPTION_ANALYTICS,
    {},
    targetUid
  );
  return map[targetMonth] || null;
}

export function getUserLifetimeAnalytics(specificUid?: string): UserAnalyticsSummary {
  const targetUid = resolveTargetUid(specificUid);
  const map = userStorage.getJSON<Record<string, UserMonthlyUsageAnalytics>>(
    STORAGE_BASE_SUBSCRIPTION_ANALYTICS,
    {},
    targetUid
  );
  const months = Object.values(map || {}).sort((a, b) =>
    b.month.localeCompare(a.month)
  );
  const total_ocr_usage = months.reduce(
    (sum, m) => sum + (Number(m.total_ocr_usage) || 0),
    0
  );
  const total_ai_requests = months.reduce(
    (sum, m) => sum + (Number(m.total_ai_requests) || 0),
    0
  );
  return {
    user_id: targetUid,
    total_ocr_usage,
    total_ai_requests,
    months,
  };
}

export function getAdminUsageAnalyticsReport(): AdminUsageAnalyticsReport {
  const perUser: UserAnalyticsSummary[] = [];
  const monthBuckets = new Map<
    string,
    { total_ocr_usage: number; total_ai_requests: number; users: Set<string> }
  >();

  if (typeof window !== "undefined" && window.localStorage) {
    const suffix = `_${STORAGE_BASE_SUBSCRIPTION_ANALYTICS}`;
    const prefix = "budgetflows_user_";
    const discoveredUids = new Set<string>();

    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix) && k.endsWith(suffix)) {
        const uid = k.slice(prefix.length, k.length - suffix.length);
        if (uid) discoveredUids.add(uid);
      }
    }

    if (discoveredUids.size === 0) {
      discoveredUids.add(resolveTargetUid());
    }

    discoveredUids.forEach((uid) => {
      const summary = getUserLifetimeAnalytics(uid);
      perUser.push(summary);
      summary.months.forEach((entry) => {
        const bucket = monthBuckets.get(entry.month) || {
          total_ocr_usage: 0,
          total_ai_requests: 0,
          users: new Set<string>(),
        };
        bucket.total_ocr_usage += entry.total_ocr_usage;
        bucket.total_ai_requests += entry.total_ai_requests;
        bucket.users.add(uid);
        monthBuckets.set(entry.month, bucket);
      });
    });
  }

  const per_month = Array.from(monthBuckets.entries())
    .map(([month, data]) => ({
      month,
      total_ocr_usage: data.total_ocr_usage,
      total_ai_requests: data.total_ai_requests,
      active_users: data.users.size,
    }))
    .sort((a, b) => b.month.localeCompare(a.month));

  return {
    generated_at: new Date().toISOString(),
    per_user: perUser,
    per_month,
    totals: {
      total_ocr_usage: perUser.reduce((s, u) => s + u.total_ocr_usage, 0),
      total_ai_requests: perUser.reduce((s, u) => s + u.total_ai_requests, 0),
      total_users: perUser.length,
    },
  };
}
