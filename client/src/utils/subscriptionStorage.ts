import type { UserRole } from "@shared/adminAccess";
import {
  computeAccumulatingOcrCredits,
  getNextUtcMidnightIso,
  getNextUtcMonthResetIso,
  getUtcDaysInMonth,
} from "@shared/ocrCredits";
import {
  computeAccumulatingAiCredits,
  DAILY_AI_CREDIT_EARN_RATE,
  getNextAiUtcMidnightIso,
  getNextAiUtcMonthResetIso,
  getAiUtcDaysInMonth,
} from "@shared/aiCredits";
import {
  AdminUsageAnalyticsReport,
  AiFeatureCategory,
  BillingCheckoutResult,
  BillingEntitlementPayload,
  BillingProductSkuMap,
  BillingProvider,
  BillingProviderAdapter,
  EffectiveEntitlement,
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
  AppRuntimeConfig,
  CommunityOcrUsageSnapshot,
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
export const SERVER_USAGE_SYNCED_EVENT = "budgetflows:server-usage-synced";

/**
 * Enforce plan entitlements, trial expiration, and OCR/AI monthly limits before execution.
 * Verified ADMIN accounts in normal mode resolve to ADMIN_UNRESTRICTED.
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
  archiveBackup: true,
  statistics: true,
};

const ALL_FEATURES_ENABLED: Record<SubscriptionFeatureKey, boolean> = {
  ...ALL_BASIC_FEATURES,
  homeInventory: true,
  addFromExpense: true,
  archiveImport: true,
  googleDriveBackup: true,
  googleDriveRestore: true,
  ocrReceiptScanning: true,
  aiChat: true,
  aiAnalysis: true,
  monthlyReview: true,
  inventoryAi: true,
  futureAiFeatures: true,
};

export const PLAN_DEFINITIONS: Record<UserPlan, PlanEntitlements> = {
  TRIAL: {
    plan: "TRIAL",
    effectiveEntitlement: "TRIAL",
    isAdminUnrestricted: false,
    ocrLimit: 10,
    aiLimit: 25,
    periodKind: "trial_7_days",
    features: {
      ...ALL_FEATURES_ENABLED,
      archiveImport: false,
      googleDriveBackup: false,
      googleDriveRestore: false,
    },
  },
  BASIC: {
    plan: "BASIC",
    effectiveEntitlement: "BASIC",
    isAdminUnrestricted: false,
    ocrLimit: 0,
    aiLimit: 0,
    periodKind: "monthly",
    features: {
      ...ALL_BASIC_FEATURES,
      homeInventory: false,
      addFromExpense: false,
      archiveImport: false,
      googleDriveBackup: false,
      googleDriveRestore: false,
      ocrReceiptScanning: false,
      aiChat: false,
      aiAnalysis: false,
      monthlyReview: false,
      inventoryAi: false,
      futureAiFeatures: false,
    },
  },
  PLUS: {
    plan: "PLUS",
    effectiveEntitlement: "PLUS",
    isAdminUnrestricted: false,
    ocrLimit: 15,
    aiLimit: 50,
    periodKind: "monthly",
    features: {
      ...ALL_BASIC_FEATURES,
      homeInventory: false,
      addFromExpense: false,
      archiveImport: false,
      googleDriveBackup: false,
      googleDriveRestore: false,
      ocrReceiptScanning: true,
      aiChat: true,
      aiAnalysis: true,
      monthlyReview: true,
      inventoryAi: false,
      futureAiFeatures: true,
    },
  },
  PREMIUM: {
    plan: "PREMIUM",
    effectiveEntitlement: "PREMIUM",
    isAdminUnrestricted: false,
    ocrLimit: 100,
    aiLimit: 250,
    periodKind: "monthly",
    features: {
      ...ALL_FEATURES_ENABLED,
    },
  },
};

export const ADMIN_UNRESTRICTED_ENTITLEMENTS: PlanEntitlements = {
  plan: "PREMIUM",
  effectiveEntitlement: "ADMIN_UNRESTRICTED",
  isAdminUnrestricted: true,
  ocrLimit: Number.POSITIVE_INFINITY,
  aiLimit: Number.POSITIVE_INFINITY,
  periodKind: "unlimited",
  features: {
    ...ALL_FEATURES_ENABLED,
  },
};

let dynamicLimitOverrides: Partial<
  Record<UserPlan, { ocrLimit: number; aiLimit: number }>
> = {};

/**
 * Authoritative in-memory authenticated session state populated strictly from SupabaseAuthContext.
 * Never persisted as an admin trust flag in localStorage and never overridden by stale cross-UID caches.
 */
export const FEATURE_USAGE_REFUND_EVENT = "budgetflows:feature-usage-refund";

interface AuthenticatedEntitlementSession {
  supabaseUid: string;
  role: UserRole;
  effectivePlanState: EffectivePlanState;
  usageStats: SupabaseUsageStatsRow | null;
  record: SubscriptionRecord;
  isLoading: boolean;
  error: string | null;
  simulatedPlan: UserPlan | null;
  freeCommunityMode: boolean;
  communityOcrDailyLimit: number | null;
  communityOcrLimit: number | null;
  communityOcrDailyUsed: number;
  communityOcrMonthlyUsed: number;
  communityOcrEarnedCredits: number | null;
  communityOcrMonthlyMaxCredits: number | null;
  communityOcrNextCreditAt: string | null;
  communityOcrMonthlyResetAt: string | null;
  communityOcrRegistrationUtcDate: string | null;
  registeredAt: string | null;
  communityOcrUtcDayKey: string;
  communityOcrUtcMonthKey: string;
  communityOcrUsageLoaded?: boolean;
  communityOcrUsageError?: string | null;
  ocrEmergencyStop: boolean;
  runtimeConfigError: string | null;
  communityAiDailyLimit: number | null;
  communityAiLimit: number | null;
  communityAiDailyUsed: number;
  communityAiMonthlyUsed: number;
  communityAiEarnedCredits: number | null;
  communityAiMonthlyMaxCredits: number | null;
  communityAiNextCreditAt: string | null;
  communityAiMonthlyResetAt: string | null;
  communityAiUtcDayKey: string;
  communityAiUtcMonthKey: string;
  aiEmergencyStop: boolean;
  aiRuntimeConfigError: string | null;
  mirrorUids: string[];
  pendingOcrRequestIds: string[];
  pendingAiRequestIds: string[];
}

let authenticatedEntitlementSession: AuthenticatedEntitlementSession | null = null;
const processedLocalUsageRequestIds = new Set<string>();

function createUsageRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `req_${crypto.randomUUID()}`;
    }
  } catch {
    // ignore fallback
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function rememberLocalRequestId(reqId: string): void {
  if (processedLocalUsageRequestIds.size >= 500) {
    const oldest = processedLocalUsageRequestIds.values().next().value;
    if (oldest !== undefined) processedLocalUsageRequestIds.delete(oldest);
  }
  processedLocalUsageRequestIds.add(reqId);
}

export function markFeatureUsageCommitted(
  requestId: string | null | undefined,
  kind?: "ocr" | "ai"
): void {
  if (!requestId || !authenticatedEntitlementSession) return;
  authenticatedEntitlementSession = {
    ...authenticatedEntitlementSession,
    pendingOcrRequestIds:
      !kind || kind === "ocr"
        ? authenticatedEntitlementSession.pendingOcrRequestIds.filter(
            (id) => id !== requestId
          )
        : authenticatedEntitlementSession.pendingOcrRequestIds,
    pendingAiRequestIds:
      !kind || kind === "ai"
        ? authenticatedEntitlementSession.pendingAiRequestIds.filter(
            (id) => id !== requestId
          )
        : authenticatedEntitlementSession.pendingAiRequestIds,
  };
}

export function resolveEffectiveEntitlement(params: {
  role?: UserRole | string | null;
  effectivePlan?: UserPlan | string | null;
  simulatedPlan?: UserPlan | null;
}): {
  role: UserRole;
  effectivePlan: UserPlan;
  effectiveEntitlement: EffectiveEntitlement;
  isAdminUnrestricted: boolean;
  isSimulated: boolean;
  simulatedPlan: UserPlan | null;
} {
  const role: UserRole =
    String(params.role || "").trim().toUpperCase() === "ADMIN" ? "ADMIN" : "USER";
  const normalizedBasePlan = normalizePlanValue(params.effectivePlan);

  if (role === "ADMIN") {
    if (params.simulatedPlan) {
      const normalizedSim = normalizePlanValue(params.simulatedPlan);
      return {
        role: "ADMIN",
        effectivePlan: normalizedSim,
        effectiveEntitlement: normalizedSim,
        isAdminUnrestricted: false,
        isSimulated: true,
        simulatedPlan: normalizedSim,
      };
    }

    return {
      role: "ADMIN",
      effectivePlan: normalizedBasePlan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      isSimulated: false,
      simulatedPlan: null,
    };
  }

  return {
    role: "USER",
    effectivePlan: normalizedBasePlan,
    effectiveEntitlement: normalizedBasePlan,
    isAdminUnrestricted: false,
    isSimulated: false,
    simulatedPlan: null,
  };
}

export function getEffectivePlanEntitlements(
  planOrEntitlement: EffectiveEntitlement
): PlanEntitlements {
  if (planOrEntitlement === "ADMIN_UNRESTRICTED") {
    return {
      ...ADMIN_UNRESTRICTED_ENTITLEMENTS,
      features: { ...ADMIN_UNRESTRICTED_ENTITLEMENTS.features },
    };
  }
  const base = PLAN_DEFINITIONS[planOrEntitlement] || PLAN_DEFINITIONS.BASIC;
  const override = dynamicLimitOverrides[planOrEntitlement];
  if (!override) return base;
  return {
    ...base,
    ocrLimit: override.ocrLimit,
    aiLimit: override.aiLimit,
  };
}

export function clearAuthenticatedEntitlementSession(): void {
  const prevUid = authenticatedEntitlementSession?.supabaseUid;
  authenticatedEntitlementSession = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SUBSCRIPTION_UPDATED_EVENT, {
        detail: { uid: prevUid || "guest", cleared: true },
      })
    );
  }
}

export function getAdminSubscriptionSimulationState(): {
  isAdmin: boolean;
  isSimulated: boolean;
  simulatedPlan: UserPlan | null;
  effectiveEntitlement: EffectiveEntitlement;
} {
  if (!authenticatedEntitlementSession || authenticatedEntitlementSession.role !== "ADMIN") {
    return {
      isAdmin: false,
      isSimulated: false,
      simulatedPlan: null,
      effectiveEntitlement: "BASIC",
    };
  }
  const resolved = resolveEffectiveEntitlement({
    role: authenticatedEntitlementSession.role,
    effectivePlan: authenticatedEntitlementSession.effectivePlanState.effectivePlan,
    simulatedPlan: authenticatedEntitlementSession.simulatedPlan,
  });
  return {
    isAdmin: true,
    isSimulated: resolved.isSimulated,
    simulatedPlan: resolved.simulatedPlan,
    effectiveEntitlement: resolved.effectiveEntitlement,
  };
}

export function setAdminSubscriptionSimulation(
  plan: UserPlan | null,
  isVerifiedAdmin: boolean = false
): { active: boolean; simulatedPlan: UserPlan | null; effectiveEntitlement: EffectiveEntitlement } {
  if (!isVerifiedAdmin || !authenticatedEntitlementSession || authenticatedEntitlementSession.role !== "ADMIN") {
    if (authenticatedEntitlementSession) {
      authenticatedEntitlementSession.simulatedPlan = null;
    }
    return {
      active: false,
      simulatedPlan: null,
      effectiveEntitlement: authenticatedEntitlementSession
        ? authenticatedEntitlementSession.effectivePlanState.effectivePlan
        : "BASIC",
    };
  }

  authenticatedEntitlementSession = {
    ...authenticatedEntitlementSession,
    simulatedPlan: plan ? normalizePlanValue(plan) : null,
  };

  dispatchSubscriptionUpdated(
    authenticatedEntitlementSession.supabaseUid,
    authenticatedEntitlementSession.record
  );

  const resolved = resolveEffectiveEntitlement({
    role: "ADMIN",
    effectivePlan: authenticatedEntitlementSession.effectivePlanState.effectivePlan,
    simulatedPlan: authenticatedEntitlementSession.simulatedPlan,
  });

  return {
    active: resolved.isSimulated,
    simulatedPlan: resolved.simulatedPlan,
    effectiveEntitlement: resolved.effectiveEntitlement,
  };
}

export function exitAdminSubscriptionSimulation(isVerifiedAdmin: boolean = true): void {
  if (!authenticatedEntitlementSession) return;
  if (isVerifiedAdmin && authenticatedEntitlementSession.role === "ADMIN") {
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      simulatedPlan: null,
    };
    dispatchSubscriptionUpdated(
      authenticatedEntitlementSession.supabaseUid,
      authenticatedEntitlementSession.record
    );
  }
}

function getUtcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getUtcMonthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function syncSupabaseSubscriptionSnapshot(params: {
  uid?: string;
  role?: UserRole;
  effectivePlanState: EffectivePlanState;
  usageStats: SupabaseUsageStatsRow | null;
  limitsMap?: Record<UserPlan, SupabaseSubscriptionLimitRow> | null;
  isLoading?: boolean;
  error?: string | null;
  simulatedPlan?: UserPlan | null;
  runtimeConfig?: AppRuntimeConfig | null;
  communityOcrUsage?: CommunityOcrUsageSnapshot | null;
  communityOcrUsageLoaded?: boolean;
  communityOcrUsageError?: string | null;
  freeCommunityMode?: boolean;
  communityOcrDailyLimit?: number | null;
  communityOcrLimit?: number | null;
  ocrEmergencyStop?: boolean;
  runtimeConfigError?: string | null;
  communityAiDailyLimit?: number | null;
  communityAiLimit?: number | null;
  aiEmergencyStop?: boolean;
  aiRuntimeConfigError?: string | null;
  registeredAt?: string | null;
  mirrorUids?: string[];
  syncSource?: "hydration" | "usage_mutation" | "admin_reset" | "trial_start";
}): SubscriptionRecord {
  if (params.limitsMap) {
    const nextOverrides: Partial<
      Record<UserPlan, { ocrLimit: number; aiLimit: number }>
    > = {};
    (["TRIAL", "BASIC", "PLUS", "PREMIUM"] as UserPlan[]).forEach((planKey) => {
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
  const prevAuthSession =
    authenticatedEntitlementSession?.supabaseUid === targetUid
      ? authenticatedEntitlementSession
      : null;
  const now = new Date();
  const nowIso = now.toISOString();

  const nextPlan = normalizePlanValue(params.effectivePlanState.effectivePlan);
  const syncSource = params.syncSource || "hydration";
  const nextTrialUsed = Boolean(params.effectivePlanState.trialUsed);
  const nextTrialStart =
    params.effectivePlanState.trialStartDate ||
    (nextTrialUsed ? existing?.trial_start_date || "" : "");
  const nextTrialEnd =
    params.effectivePlanState.trialEndDate ||
    (nextTrialUsed ? existing?.trial_end_date || "" : "");
  const nextResetDate =
    nextPlan === "TRIAL" && nextTrialEnd
      ? nextTrialEnd
      : params.usageStats?.usage_reset_date ||
        existing?.usage_reset_date ||
        nextTrialEnd ||
        addOneMonthClamped(now).toISOString();

  const rawIncomingOcr = params.usageStats
    ? Math.max(0, Math.floor(Number(params.usageStats.ocr_used) || 0))
    : prevAuthSession
    ? prevAuthSession.record.ocr_used
    : Math.max(0, Math.floor(Number(existing?.ocr_used) || 0));
  const rawIncomingAi = params.usageStats
    ? Math.max(0, Math.floor(Number(params.usageStats.ai_requests_used) || 0))
    : prevAuthSession
    ? prevAuthSession.record.ai_requests_used
    : Math.max(0, Math.floor(Number(existing?.ai_requests_used) || 0));

  const sameIsoInstant = (a?: string | null, b?: string | null): boolean => {
    const cleanA = String(a || "").trim();
    const cleanB = String(b || "").trim();
    if (!cleanA && !cleanB) return true;
    if (cleanA === cleanB) return true;
    const msA = Date.parse(cleanA);
    const msB = Date.parse(cleanB);
    return Number.isFinite(msA) && Number.isFinite(msB) && msA === msB;
  };

  const samePeriodAsPrev =
    Boolean(prevAuthSession) &&
    prevAuthSession!.record.user_plan === nextPlan &&
    (nextPlan === "TRIAL"
      ? sameIsoInstant(prevAuthSession!.record.trial_start_date, nextTrialStart)
      : sameIsoInstant(prevAuthSession!.record.usage_reset_date, nextResetDate));

  // Protect in-flight optimistic increments against stale out-of-order hydration reads
  const shouldKeepPending = syncSource === "hydration" && samePeriodAsPrev;
  const pendingOcrIds =
    syncSource === "admin_reset" || syncSource === "trial_start"
      ? []
      : prevAuthSession?.pendingOcrRequestIds || [];
  const pendingAiIds =
    syncSource === "admin_reset" || syncSource === "trial_start"
      ? []
      : prevAuthSession?.pendingAiRequestIds || [];

  const nextOcrUsed =
    shouldKeepPending && pendingOcrIds.length > 0 && prevAuthSession
      ? Math.max(rawIncomingOcr, prevAuthSession.record.ocr_used)
      : rawIncomingOcr;
  const nextAiUsed =
    shouldKeepPending && pendingAiIds.length > 0 && prevAuthSession
      ? Math.max(rawIncomingAi, prevAuthSession.record.ai_requests_used)
      : rawIncomingAi;

  const baseRecord = ensureAndSyncSubscription(targetUid);
  const nextRecord: SubscriptionRecord = {
    ...baseRecord,
    user_plan: nextPlan,
    ocr_used: nextOcrUsed,
    ai_requests_used: nextAiUsed,
    trial_used: nextTrialUsed,
    trial_start_date: nextTrialStart,
    trial_end_date: nextTrialEnd,
    usage_reset_date: nextResetDate,
    updated_at: nowIso,
  };

  const verifiedRole: UserRole =
    params.role === "ADMIN" || params.effectivePlanState.role === "ADMIN"
      ? "ADMIN"
      : "USER";

  const candidateMirrors = new Set<string>([targetUid]);
  const currentActiveUid = userStorage.getActiveUid();
  if (currentActiveUid && currentActiveUid !== "guest") {
    candidateMirrors.add(sanitizeUid(currentActiveUid));
  }
  if (Array.isArray(params.mirrorUids)) {
    params.mirrorUids.forEach((m) => {
      if (m && m !== "guest") candidateMirrors.add(sanitizeUid(m));
    });
  }

  const normalizedSimPlan =
    verifiedRole === "ADMIN" && params.simulatedPlan
      ? normalizePlanValue(params.simulatedPlan)
      : verifiedRole === "ADMIN" && params.simulatedPlan === null
      ? null
      : verifiedRole === "ADMIN" && authenticatedEntitlementSession?.supabaseUid === targetUid
      ? authenticatedEntitlementSession.simulatedPlan
      : null;

  const parsePositiveIntOrNull = (val: unknown): number | null => {
    if (val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : null;
  };

  const resolvedFreeCommunityMode =
    typeof params.freeCommunityMode === "boolean"
      ? params.freeCommunityMode
      : params.runtimeConfig
      ? Boolean(
          params.runtimeConfig.runtimeConfigAvailable &&
            params.runtimeConfig.freeCommunityMode
        )
      : false;
  const resolvedCommunityOcrDailyLimit = parsePositiveIntOrNull(
    params.communityOcrDailyLimit !== undefined
      ? params.communityOcrDailyLimit
      : params.communityOcrUsage?.dailyLimit !== undefined &&
        params.communityOcrUsage?.dailyLimit !== null
      ? params.communityOcrUsage.dailyLimit
      : params.runtimeConfig
      ? params.runtimeConfig.communityOcrDailyLimit
      : null
  );
  const resolvedCommunityOcrLimit = parsePositiveIntOrNull(
    params.communityOcrLimit !== undefined
      ? params.communityOcrLimit
      : params.communityOcrUsage?.monthlyMaxCredits !== undefined &&
        params.communityOcrUsage?.monthlyMaxCredits !== null
      ? params.communityOcrUsage.monthlyMaxCredits
      : params.communityOcrUsage?.monthlyLimit !== undefined &&
        params.communityOcrUsage?.monthlyLimit !== null
      ? params.communityOcrUsage.monthlyLimit
      : params.runtimeConfig
      ? params.runtimeConfig.monthlyMaxCredits ?? params.runtimeConfig.communityOcrMonthlyLimit
      : null
  );
  const resolvedOcrEmergencyStop =
    typeof params.ocrEmergencyStop === "boolean"
      ? params.ocrEmergencyStop
      : params.runtimeConfig
      ? Boolean(params.runtimeConfig.ocrEmergencyStop)
      : false;
  const resolvedRuntimeConfigError =
    params.runtimeConfigError !== undefined
      ? params.runtimeConfigError
      : params.runtimeConfig && !params.runtimeConfig.runtimeConfigAvailable
      ? "Runtime configuration unavailable."
      : resolvedFreeCommunityMode &&
        (resolvedCommunityOcrDailyLimit === null || resolvedCommunityOcrLimit === null)
      ? "Community OCR limits are unavailable or invalid."
      : null;

  const resolvedCommunityAiDailyLimit = parsePositiveIntOrNull(
    params.communityAiDailyLimit !== undefined
      ? params.communityAiDailyLimit
      : params.communityOcrUsage?.aiDailyRate !== undefined &&
        params.communityOcrUsage?.aiDailyRate !== null
      ? params.communityOcrUsage.aiDailyRate
      : params.communityOcrUsage?.aiDailyLimit !== undefined &&
        params.communityOcrUsage?.aiDailyLimit !== null
      ? params.communityOcrUsage.aiDailyLimit
      : params.runtimeConfig?.communityAiDailyLimit !== undefined
      ? params.runtimeConfig.communityAiDailyLimit
      : null
  );
  const resolvedCommunityAiLimit = parsePositiveIntOrNull(
    params.communityAiLimit !== undefined
      ? params.communityAiLimit
      : params.communityOcrUsage?.aiMonthlyMaxCredits !== undefined &&
        params.communityOcrUsage?.aiMonthlyMaxCredits !== null
      ? params.communityOcrUsage.aiMonthlyMaxCredits
      : params.communityOcrUsage?.aiMonthlyLimit !== undefined &&
        params.communityOcrUsage?.aiMonthlyLimit !== null
      ? params.communityOcrUsage.aiMonthlyLimit
      : params.runtimeConfig?.aiMonthlyMaxCredits !== undefined &&
        params.runtimeConfig?.aiMonthlyMaxCredits !== null
      ? params.runtimeConfig.aiMonthlyMaxCredits
      : params.runtimeConfig?.communityAiMonthlyLimit !== undefined
      ? params.runtimeConfig.communityAiMonthlyLimit
      : null
  );
  const resolvedAiEmergencyStop =
    typeof params.aiEmergencyStop === "boolean"
      ? params.aiEmergencyStop
      : params.runtimeConfig
      ? Boolean(params.runtimeConfig.aiEmergencyStop)
      : false;
  const resolvedAiRuntimeConfigError =
    params.aiRuntimeConfigError !== undefined
      ? params.aiRuntimeConfigError
      : params.runtimeConfig && params.runtimeConfig.aiRuntimeConfigAvailable === false
      ? "AI runtime configuration unavailable."
      : resolvedFreeCommunityMode &&
        (resolvedCommunityAiDailyLimit === null || resolvedCommunityAiLimit === null)
      ? "Community AI limits are unavailable or invalid."
      : null;

  const currentUtcDayKey =
    params.communityOcrUsage?.utcDayKey || getUtcDayKey(now);
  const currentUtcMonthKey =
    params.communityOcrUsage?.utcMonthKey || getUtcMonthKey(now);
  const prevDayMatches =
    Boolean(prevAuthSession) &&
    prevAuthSession!.communityOcrUtcDayKey === currentUtcDayKey;
  const prevMonthMatches =
    Boolean(prevAuthSession) &&
    prevAuthSession!.communityOcrUtcMonthKey === currentUtcMonthKey;

  const incomingCommunityDailyUsed =
    params.communityOcrUsage !== undefined && params.communityOcrUsage !== null
      ? Math.max(0, Math.floor(Number(params.communityOcrUsage.dailyUsed) || 0))
      : prevDayMatches
      ? prevAuthSession!.communityOcrDailyUsed
      : 0;
  const incomingCommunityMonthlyUsed =
    params.communityOcrUsage !== undefined && params.communityOcrUsage !== null
      ? Math.max(
          0,
          Math.floor(
            Number(
              params.communityOcrUsage.usedCredits ?? params.communityOcrUsage.monthlyUsed
            ) || 0
          )
        )
      : prevMonthMatches
      ? prevAuthSession!.communityOcrMonthlyUsed
      : 0;

  const nextCommunityOcrDailyUsed =
    syncSource === "hydration" &&
    prevDayMatches &&
    pendingOcrIds.length > 0 &&
    prevAuthSession
      ? Math.max(incomingCommunityDailyUsed, prevAuthSession.communityOcrDailyUsed)
      : incomingCommunityDailyUsed;
  const nextCommunityOcrMonthlyUsed =
    syncSource === "hydration" &&
    prevMonthMatches &&
    pendingOcrIds.length > 0 &&
    prevAuthSession
      ? Math.max(incomingCommunityMonthlyUsed, prevAuthSession.communityOcrMonthlyUsed)
      : incomingCommunityMonthlyUsed;

  const parseNullableNonNeg = (val: unknown): number | null => {
    if (val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  };
  const resolvedRegisteredAt =
    (typeof params.registeredAt === "string" && params.registeredAt.trim()
      ? params.registeredAt.trim()
      : null) ||
    (typeof params.communityOcrUsage?.registeredAt === "string" &&
    params.communityOcrUsage.registeredAt.trim()
      ? params.communityOcrUsage.registeredAt.trim()
      : null) ||
    prevAuthSession?.registeredAt ||
    null;
  const resolvedRegUtcDate =
    (typeof params.communityOcrUsage?.registrationUtcDate === "string" &&
    params.communityOcrUsage.registrationUtcDate.trim()
      ? params.communityOcrUsage.registrationUtcDate.trim()
      : null) ||
    (resolvedRegisteredAt ? resolvedRegisteredAt.slice(0, 10) : null) ||
    prevAuthSession?.communityOcrRegistrationUtcDate ||
    null;
  const nextCommunityEarnedCredits =
    params.communityOcrUsage?.earnedCredits !== undefined
      ? parseNullableNonNeg(params.communityOcrUsage.earnedCredits)
      : prevDayMatches
      ? prevAuthSession?.communityOcrEarnedCredits ?? null
      : null;
  const nextCommunityMonthlyMaxCredits =
    params.communityOcrUsage?.monthlyMaxCredits !== undefined
      ? parsePositiveIntOrNull(params.communityOcrUsage.monthlyMaxCredits)
      : resolvedCommunityOcrLimit;
  const nextCommunityNextCreditAt =
    params.communityOcrUsage?.nextCreditAt ||
    params.runtimeConfig?.nextCreditAt ||
    (prevDayMatches ? prevAuthSession?.communityOcrNextCreditAt ?? null : null);
  const nextCommunityMonthlyResetAt =
    params.communityOcrUsage?.monthlyResetAt ||
    params.runtimeConfig?.monthlyResetAt ||
    (prevMonthMatches ? prevAuthSession?.communityOcrMonthlyResetAt ?? null : null);

  const prevAiDayMatches =
    Boolean(prevAuthSession) &&
    prevAuthSession!.communityAiUtcDayKey === currentUtcDayKey;
  const prevAiMonthMatches =
    Boolean(prevAuthSession) &&
    prevAuthSession!.communityAiUtcMonthKey === currentUtcMonthKey;

  const incomingCommunityAiDailyUsed =
    params.communityOcrUsage?.aiDailyUsed !== undefined
      ? Math.max(0, Math.floor(Number(params.communityOcrUsage.aiDailyUsed) || 0))
      : prevAiDayMatches
      ? prevAuthSession!.communityAiDailyUsed
      : 0;
  const incomingCommunityAiMonthlyUsed =
    params.communityOcrUsage?.aiUsedCredits !== undefined ||
    params.communityOcrUsage?.aiMonthlyUsed !== undefined
      ? Math.max(
          0,
          Math.floor(
            Number(
              params.communityOcrUsage?.aiUsedCredits ??
                params.communityOcrUsage?.aiMonthlyUsed
            ) || 0
          )
        )
      : prevAiMonthMatches
      ? prevAuthSession!.communityAiMonthlyUsed
      : 0;

  const nextCommunityAiDailyUsed =
    syncSource === "hydration" &&
    prevAiDayMatches &&
    pendingAiIds.length > 0 &&
    prevAuthSession
      ? Math.max(incomingCommunityAiDailyUsed, prevAuthSession.communityAiDailyUsed)
      : incomingCommunityAiDailyUsed;
  const nextCommunityAiMonthlyUsed =
    syncSource === "hydration" &&
    prevAiMonthMatches &&
    pendingAiIds.length > 0 &&
    prevAuthSession
      ? Math.max(incomingCommunityAiMonthlyUsed, prevAuthSession.communityAiMonthlyUsed)
      : incomingCommunityAiMonthlyUsed;
  const nextCommunityAiEarnedCredits =
    params.communityOcrUsage?.aiEarnedCredits !== undefined
      ? parseNullableNonNeg(params.communityOcrUsage.aiEarnedCredits)
      : prevAiDayMatches
      ? prevAuthSession?.communityAiEarnedCredits ?? null
      : null;
  const nextCommunityAiMonthlyMaxCredits =
    params.communityOcrUsage?.aiMonthlyMaxCredits !== undefined
      ? parsePositiveIntOrNull(params.communityOcrUsage.aiMonthlyMaxCredits)
      : resolvedCommunityAiLimit;
  const nextCommunityAiNextCreditAt =
    params.communityOcrUsage?.aiNextCreditAt ||
    params.runtimeConfig?.nextCreditAt ||
    (prevAiDayMatches ? prevAuthSession?.communityAiNextCreditAt ?? null : null);
  const nextCommunityAiMonthlyResetAt =
    params.communityOcrUsage?.aiMonthlyResetAt ||
    params.runtimeConfig?.monthlyResetAt ||
    (prevAiMonthMatches ? prevAuthSession?.communityAiMonthlyResetAt ?? null : null);

  const resolvedCommunityOcrUsageLoaded =
    params.communityOcrUsage !== undefined && params.communityOcrUsage !== null
      ? true
      : params.communityOcrUsageLoaded !== undefined
      ? Boolean(params.communityOcrUsageLoaded)
      : true;
  const resolvedCommunityOcrUsageError =
    params.communityOcrUsageError !== undefined
      ? params.communityOcrUsageError
      : null;

  const sessionChanged =
    !authenticatedEntitlementSession ||
    authenticatedEntitlementSession.supabaseUid !== targetUid ||
    authenticatedEntitlementSession.role !== verifiedRole ||
    authenticatedEntitlementSession.isLoading !== Boolean(params.isLoading) ||
    authenticatedEntitlementSession.error !== (params.error ?? null) ||
    authenticatedEntitlementSession.simulatedPlan !== normalizedSimPlan ||
    authenticatedEntitlementSession.freeCommunityMode !== resolvedFreeCommunityMode ||
    authenticatedEntitlementSession.communityOcrDailyLimit !== resolvedCommunityOcrDailyLimit ||
    authenticatedEntitlementSession.communityOcrLimit !== resolvedCommunityOcrLimit ||
    authenticatedEntitlementSession.communityOcrDailyUsed !== nextCommunityOcrDailyUsed ||
    authenticatedEntitlementSession.communityOcrMonthlyUsed !== nextCommunityOcrMonthlyUsed ||
    authenticatedEntitlementSession.communityOcrEarnedCredits !== nextCommunityEarnedCredits ||
    authenticatedEntitlementSession.communityOcrMonthlyMaxCredits !==
      nextCommunityMonthlyMaxCredits ||
    authenticatedEntitlementSession.communityOcrUtcDayKey !== currentUtcDayKey ||
    authenticatedEntitlementSession.communityOcrUtcMonthKey !== currentUtcMonthKey ||
    authenticatedEntitlementSession.communityOcrUsageLoaded !== resolvedCommunityOcrUsageLoaded ||
    authenticatedEntitlementSession.communityOcrUsageError !== resolvedCommunityOcrUsageError ||
    authenticatedEntitlementSession.ocrEmergencyStop !== resolvedOcrEmergencyStop ||
    authenticatedEntitlementSession.runtimeConfigError !== resolvedRuntimeConfigError ||
    authenticatedEntitlementSession.communityAiDailyLimit !== resolvedCommunityAiDailyLimit ||
    authenticatedEntitlementSession.communityAiLimit !== resolvedCommunityAiLimit ||
    authenticatedEntitlementSession.communityAiDailyUsed !== nextCommunityAiDailyUsed ||
    authenticatedEntitlementSession.communityAiMonthlyUsed !== nextCommunityAiMonthlyUsed ||
    authenticatedEntitlementSession.communityAiEarnedCredits !== nextCommunityAiEarnedCredits ||
    authenticatedEntitlementSession.communityAiMonthlyMaxCredits !==
      nextCommunityAiMonthlyMaxCredits ||
    authenticatedEntitlementSession.communityAiUtcDayKey !== currentUtcDayKey ||
    authenticatedEntitlementSession.communityAiUtcMonthKey !== currentUtcMonthKey ||
    authenticatedEntitlementSession.aiEmergencyStop !== resolvedAiEmergencyStop ||
    authenticatedEntitlementSession.aiRuntimeConfigError !== resolvedAiRuntimeConfigError ||
    authenticatedEntitlementSession.record.user_plan !== nextRecord.user_plan ||
    authenticatedEntitlementSession.record.ocr_used !== nextRecord.ocr_used ||
    authenticatedEntitlementSession.record.ai_requests_used !== nextRecord.ai_requests_used;

  authenticatedEntitlementSession = {
    supabaseUid: targetUid,
    role: verifiedRole,
    effectivePlanState: params.effectivePlanState,
    usageStats: params.usageStats
      ? {
          ...params.usageStats,
          ocr_used: nextOcrUsed,
          ai_requests_used: nextAiUsed,
          usage_reset_date: nextResetDate,
        }
      : prevAuthSession?.usageStats ?? null,
    record: nextRecord,
    isLoading: Boolean(params.isLoading),
    error: params.error ?? null,
    simulatedPlan: normalizedSimPlan,
    freeCommunityMode: resolvedFreeCommunityMode,
    communityOcrDailyLimit: resolvedCommunityOcrDailyLimit,
    communityOcrLimit: resolvedCommunityOcrLimit,
    communityOcrDailyUsed: nextCommunityOcrDailyUsed,
    communityOcrMonthlyUsed: nextCommunityOcrMonthlyUsed,
    communityOcrEarnedCredits: nextCommunityEarnedCredits,
    communityOcrMonthlyMaxCredits: nextCommunityMonthlyMaxCredits,
    communityOcrNextCreditAt: nextCommunityNextCreditAt,
    communityOcrMonthlyResetAt: nextCommunityMonthlyResetAt,
    communityOcrRegistrationUtcDate: resolvedRegUtcDate,
    registeredAt: resolvedRegisteredAt,
    communityOcrUtcDayKey: currentUtcDayKey,
    communityOcrUtcMonthKey: currentUtcMonthKey,
    communityOcrUsageLoaded: resolvedCommunityOcrUsageLoaded,
    communityOcrUsageError: resolvedCommunityOcrUsageError,
    ocrEmergencyStop: resolvedOcrEmergencyStop,
    runtimeConfigError: resolvedRuntimeConfigError,
    communityAiDailyLimit: resolvedCommunityAiDailyLimit,
    communityAiLimit: resolvedCommunityAiLimit,
    communityAiDailyUsed: nextCommunityAiDailyUsed,
    communityAiMonthlyUsed: nextCommunityAiMonthlyUsed,
    communityAiEarnedCredits: nextCommunityAiEarnedCredits,
    communityAiMonthlyMaxCredits: nextCommunityAiMonthlyMaxCredits,
    communityAiNextCreditAt: nextCommunityAiNextCreditAt,
    communityAiMonthlyResetAt: nextCommunityAiMonthlyResetAt,
    communityAiUtcDayKey: currentUtcDayKey,
    communityAiUtcMonthKey: currentUtcMonthKey,
    aiEmergencyStop: resolvedAiEmergencyStop,
    aiRuntimeConfigError: resolvedAiRuntimeConfigError,
    mirrorUids: Array.from(candidateMirrors),
    pendingOcrRequestIds: pendingOcrIds,
    pendingAiRequestIds: pendingAiIds,
  };

  // Skip persisting temporary synthetic BASIC during loading or error states
  let wroteStorage = false;
  const skipPersistForPendingCommunityUsage =
    resolvedFreeCommunityMode &&
    (!resolvedCommunityOcrUsageLoaded || Boolean(resolvedCommunityOcrUsageError));
  if (!params.isLoading && !params.error && !skipPersistForPendingCommunityUsage) {
    candidateMirrors.forEach((uidToSync) => {
      const prev = userStorage.getJSON<Partial<SubscriptionRecord> | null>(
        STORAGE_BASE_SUBSCRIPTION,
        null,
        uidToSync
      );
      const diff =
        !prev ||
        prev.user_plan !== nextRecord.user_plan ||
        prev.ocr_used !== nextRecord.ocr_used ||
        prev.ai_requests_used !== nextRecord.ai_requests_used ||
        Boolean(prev.trial_used) !== Boolean(nextRecord.trial_used) ||
        prev.trial_start_date !== nextRecord.trial_start_date ||
        prev.trial_end_date !== nextRecord.trial_end_date ||
        prev.usage_reset_date !== nextRecord.usage_reset_date;
      if (diff) {
        userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, uidToSync);
        wroteStorage = true;
      }
    });
  }

  if (wroteStorage || sessionChanged) {
    dispatchSubscriptionUpdated(targetUid, nextRecord);
  }

  return nextRecord;
}

export const BILLING_PRODUCT_CATALOG: Record<
  Extract<UserPlan, "PLUS" | "PREMIUM">,
  BillingProductSkuMap
> = {
  PLUS: {
    plan: "PLUS",
    interval: "monthly",
    stripePriceId: "price_budgetforce365_plus_monthly",
    googlePlayProductId: "budgetforce365_plus_monthly",
    appleProductId: "com.budgetforce365.plus.monthly",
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

function normalizePlanValue(value: unknown): UserPlan {
  const upper = String(value || "").trim().toUpperCase();
  if (upper === "PRO" || upper === "PLUS") return "PLUS";
  if (upper === "TRIAL" || upper === "BASIC" || upper === "PREMIUM") return upper;
  return "BASIC";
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

function doesUidUseAuthSession(specificUid?: string): boolean {
  if (!authenticatedEntitlementSession) return false;
  if (!specificUid) return true;
  const sanitized = sanitizeUid(specificUid);
  if (
    sanitized === authenticatedEntitlementSession.supabaseUid ||
    authenticatedEntitlementSession.mirrorUids.includes(sanitized)
  ) {
    return true;
  }
  const active = sanitizeUid(userStorage.getActiveUid());
  return sanitized === active;
}

function dispatchSubscriptionUpdated(uid: string, record: SubscriptionRecord): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(SUBSCRIPTION_UPDATED_EVENT, {
      detail: { uid, record },
    })
  );
}

export function mapAiCategoryToUsageFeatureName(
  feature: AiFeatureCategory
): "AI_CHAT" | "AI_MONTHLY_REVIEW" | "AI_ANALYSIS" | "INVENTORY_AI" | "FUTURE_AI" {
  switch (feature) {
    case "monthly_review":
      return "AI_MONTHLY_REVIEW";
    case "ai_analysis":
      return "AI_ANALYSIS";
    case "inventory_ai":
      return "INVENTORY_AI";
    case "future_ai":
      return "FUTURE_AI";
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
    | "INVENTORY_AI"
    | "FUTURE_AI",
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

export function createInitialBasicSubscription(now: Date = new Date()): SubscriptionRecord {
  const nowIso = now.toISOString();
  const nextResetIso = addOneMonthClamped(now).toISOString();
  return {
    user_plan: "BASIC",
    ocr_used: 0,
    ai_requests_used: 0,
    usage_reset_date: nextResetIso,
    trial_used: false,
    trial_start_date: "",
    trial_end_date: "",
    billing_provider: "none",
    billing_customer_id: null,
    billing_subscription_id: null,
    billing_product_id: null,
    billing_auto_renew: false,
    upgraded_at: null,
    updated_at: nowIso,
  };
}

/**
 * Pure lifecycle transition engine:
 * - Normalizes partial/legacy records safely (including legacy "PRO" -> "PLUS")
 * - Defaults new accounts to BASIC with `trial_used = false`
 * - Automatically downgrades expired 7-day TRIAL to BASIC (preserving `trial_used = true`)
 * - Automatically resets monthly counters (ocr_used = 0, ai_requests_used = 0) when usage_reset_date is reached
 */
export function reconcileSubscriptionLifecycle(
  raw: Partial<SubscriptionRecord> | null | undefined,
  now: Date = new Date()
): { record: SubscriptionRecord; changed: boolean } {
  if (!raw || typeof raw !== "object") {
    return {
      record: createInitialBasicSubscription(now),
      changed: true,
    };
  }

  let changed = false;

  const user_plan: UserPlan = normalizePlanValue(raw.user_plan);
  if (user_plan !== raw.user_plan) changed = true;

  let trial_used = Boolean(
    raw.trial_used ||
      user_plan === "TRIAL" ||
      (typeof raw.trial_start_date === "string" && raw.trial_start_date.trim() !== "") ||
      (typeof raw.trial_end_date === "string" && raw.trial_end_date.trim() !== "")
  );
  if (trial_used !== Boolean(raw.trial_used)) changed = true;

  let trial_start_date = "";
  let trial_end_date = "";
  let trialEndDate: Date | null = null;

  if (trial_used || user_plan === "TRIAL") {
    const trialStartDate = parseDateSafe(raw.trial_start_date, now);
    trial_start_date = trialStartDate.toISOString();
    if (trial_start_date !== raw.trial_start_date) changed = true;

    const defaultTrialEnd = addDays(trialStartDate, TRIAL_DURATION_DAYS);
    trialEndDate = parseDateSafe(raw.trial_end_date, defaultTrialEnd);
    trial_end_date = trialEndDate.toISOString();
    if (trial_end_date !== raw.trial_end_date) changed = true;
  } else {
    if (raw.trial_start_date !== "") changed = true;
    if (raw.trial_end_date !== "") changed = true;
  }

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
    user_plan === "TRIAL" && trialEndDate ? trialEndDate : addOneMonthClamped(now);
  let resetDate = parseDateSafe(raw.usage_reset_date, defaultResetDate);
  if (resetDate.toISOString() !== raw.usage_reset_date) changed = true;

  let nextPlan: UserPlan = user_plan;

  // 1. Check 7-day Trial expiration (downgrades to BASIC automatically unless upgraded)
  //    While active on TRIAL, usage quota spans the full 7-day window and MUST NEVER reset at calendar month boundaries.
  if (nextPlan === "TRIAL" && trialEndDate && now.getTime() >= trialEndDate.getTime()) {
    nextPlan = "BASIC";
    trial_used = true;
    ocr_used = 0;
    ai_requests_used = 0;
    resetDate = addOneMonthClamped(trialEndDate);
    while (resetDate.getTime() <= now.getTime()) {
      resetDate = addOneMonthClamped(resetDate);
    }
    changed = true;
  } else if (nextPlan === "TRIAL" && trialEndDate) {
    if (resetDate.getTime() !== trialEndDate.getTime()) {
      resetDate = trialEndDate;
      changed = true;
    }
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
    trial_used,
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
 * Ensures subscription state exists for the active or specified user, defaulting
 * new users to BASIC with opt-in trial eligibility, enforcing expiration -> BASIC,
 * and resetting monthly usage counters when usage_reset_date is reached.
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

export function activateLocalTrial(
  specificUid?: string,
  now: Date = new Date()
): { success: boolean; record: SubscriptionRecord; error?: string } {
  const targetUid = resolveTargetUid(specificUid);
  const current = ensureAndSyncSubscription(targetUid, now);

  if (current.user_plan !== "BASIC") {
    return {
      success: false,
      record: current,
      error: "Free trial can only be started from the Basic plan.",
    };
  }

  if (Boolean(current.trial_used || current.trial_end_date)) {
    return {
      success: false,
      record: current,
      error: "Free 7-day trial has already been used for this account.",
    };
  }

  const trialStartIso = now.toISOString();
  const trialEndIso = addDays(now, TRIAL_DURATION_DAYS).toISOString();
  const nextRecord: SubscriptionRecord = {
    ...current,
    user_plan: "TRIAL",
    trial_used: true,
    trial_start_date: trialStartIso,
    trial_end_date: trialEndIso,
    usage_reset_date: trialEndIso,
    ocr_used: 0,
    ai_requests_used: 0,
    updated_at: trialStartIso,
  };

  userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  dispatchSubscriptionUpdated(targetUid, nextRecord);
  return { success: true, record: nextRecord };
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
  if (doesUidUseAuthSession(specificUid) && authenticatedEntitlementSession) {
    const authSess = authenticatedEntitlementSession;
    const baseRecord: SubscriptionRecord = authSess.record;
    const resolved = resolveEffectiveEntitlement({
      role: authSess.role,
      effectivePlan: baseRecord.user_plan,
      simulatedPlan: authSess.simulatedPlan,
    });

    const record: SubscriptionRecord = resolved.isSimulated
      ? {
          ...baseRecord,
          user_plan: resolved.effectivePlan,
        }
      : baseRecord;

    const baseEntitlements = getEffectivePlanEntitlements(resolved.effectiveEntitlement);
    const freeCommunityMode = Boolean(
      authSess.freeCommunityMode && !resolved.isSimulated
    );
    const currentUtcDay = getUtcDayKey(now);
    const currentUtcMonth = getUtcMonthKey(now);
    const daysInCurrentUtcMonth = getUtcDaysInMonth(now);
    const communityOcrDailyLimit = freeCommunityMode ? authSess.communityOcrDailyLimit : null;
    const communityOcrDailyUsed =
      freeCommunityMode && authSess.communityOcrUtcDayKey === currentUtcDay
        ? authSess.communityOcrDailyUsed
        : 0;
    const communityOcrMonthlyUsed =
      freeCommunityMode && authSess.communityOcrUtcMonthKey === currentUtcMonth
        ? authSess.communityOcrMonthlyUsed
        : 0;
    const ocrEmergencyStop =
      !resolved.isSimulated && Boolean(authSess.ocrEmergencyStop);
    const hasRuntimeFailure =
      !resolved.isSimulated && Boolean(authSess.runtimeConfigError);
    const hasValidCommunityDailyLimit =
      communityOcrDailyLimit !== null &&
      Number.isFinite(communityOcrDailyLimit) &&
      communityOcrDailyLimit >= 1;
    const rawMonthlyMaxFromSession =
      authSess.communityOcrUtcMonthKey === currentUtcMonth &&
      authSess.communityOcrMonthlyMaxCredits !== null
        ? authSess.communityOcrMonthlyMaxCredits
        : authSess.communityOcrLimit;
    const hasValidCommunityMonthlyLimit =
      rawMonthlyMaxFromSession !== null &&
      Number.isFinite(rawMonthlyMaxFromSession) &&
      rawMonthlyMaxFromSession >= 1;
    const hasValidCommunityLimits =
      hasValidCommunityDailyLimit && hasValidCommunityMonthlyLimit;

    const regForCreditCalc =
      authSess.registeredAt || authSess.communityOcrRegistrationUtcDate || now;
    const creditCalc = computeAccumulatingOcrCredits({
      registeredAt: regForCreditCalc,
      now,
      usedThisMonth: communityOcrMonthlyUsed,
    });

    const sameServerDay =
      authSess.communityOcrUtcDayKey === currentUtcDay &&
      authSess.communityOcrUtcMonthKey === currentUtcMonth;
    const communityOcrDaysInMonth =
      sameServerDay &&
      authSess.communityOcrMonthlyMaxCredits !== null &&
      authSess.communityOcrMonthlyMaxCredits >= 28 &&
      authSess.communityOcrMonthlyMaxCredits <= 31
        ? authSess.communityOcrMonthlyMaxCredits
        : daysInCurrentUtcMonth;

    const computedEarnedCredits =
      sameServerDay && authSess.communityOcrEarnedCredits !== null
        ? Math.min(communityOcrDaysInMonth, Math.max(0, authSess.communityOcrEarnedCredits))
        : creditCalc.earnedCredits;

    const communityOcrLimit = freeCommunityMode ? communityOcrDaysInMonth : null;

    const communityOcrUsageLoaded = authSess.communityOcrUsageLoaded !== false;
    const communityOcrUsageError = authSess.communityOcrUsageError ?? null;
    const isCommunityUsageUnresolved =
      freeCommunityMode &&
      !resolved.isSimulated &&
      !resolved.isAdminUnrestricted &&
      !communityOcrUsageLoaded;
    const isCommunityUsagePending =
      isCommunityUsageUnresolved && !communityOcrUsageError;

    const resolvedEarnedCredits =
      ocrEmergencyStop ||
      hasRuntimeFailure ||
      !hasValidCommunityLimits ||
      isCommunityUsageUnresolved
        ? 0
        : computedEarnedCredits;

    const resolvedCommunityDailyLimitNum =
      ocrEmergencyStop || hasRuntimeFailure || !hasValidCommunityLimits
        ? 0
        : Math.floor(communityOcrDailyLimit!);
    const resolvedCommunityMonthlyLimitNum = resolved.isAdminUnrestricted
      ? ocrEmergencyStop || hasRuntimeFailure
        ? 0
        : Number.POSITIVE_INFINITY
      : ocrEmergencyStop || hasRuntimeFailure || !hasValidCommunityLimits
      ? 0
      : communityOcrDaysInMonth;

    // Shared Community AI Accumulating Credit Calculation
    const communityAiDailyLimit = freeCommunityMode ? authSess.communityAiDailyLimit : null;
    const communityAiDailyUsed =
      freeCommunityMode && authSess.communityAiUtcDayKey === currentUtcDay
        ? authSess.communityAiDailyUsed
        : 0;
    const communityAiMonthlyUsed =
      freeCommunityMode && authSess.communityAiUtcMonthKey === currentUtcMonth
        ? authSess.communityAiMonthlyUsed
        : 0;
    const aiEmergencyStop =
      !resolved.isSimulated && Boolean(authSess.aiEmergencyStop);
    const aiRuntimeConfigError =
      !resolved.isSimulated ? authSess.aiRuntimeConfigError : null;
    const hasAiRuntimeFailure = Boolean(aiRuntimeConfigError);
    const hasValidCommunityAiDailyLimit =
      communityAiDailyLimit !== null &&
      Number.isFinite(communityAiDailyLimit) &&
      communityAiDailyLimit >= 1;
    const effectiveAiDailyRate = hasValidCommunityAiDailyLimit
      ? Math.floor(communityAiDailyLimit!)
      : DAILY_AI_CREDIT_EARN_RATE;
    const expectedAiMonthlyMax = daysInCurrentUtcMonth * effectiveAiDailyRate;
    const rawAiMonthlyMaxFromSession =
      authSess.communityAiUtcMonthKey === currentUtcMonth &&
      authSess.communityAiMonthlyMaxCredits !== null
        ? authSess.communityAiMonthlyMaxCredits
        : authSess.communityAiLimit;
    const hasValidCommunityAiMonthlyLimit =
      rawAiMonthlyMaxFromSession !== null &&
      Number.isFinite(rawAiMonthlyMaxFromSession) &&
      rawAiMonthlyMaxFromSession >= 1;
    const hasValidCommunityAiLimits =
      hasValidCommunityAiDailyLimit && hasValidCommunityAiMonthlyLimit;

    const aiCreditCalc = computeAccumulatingAiCredits({
      registeredAt: regForCreditCalc,
      now,
      usedThisMonth: communityAiMonthlyUsed,
      dailyRate: effectiveAiDailyRate,
    });
    const sameAiServerDay =
      authSess.communityAiUtcDayKey === currentUtcDay &&
      authSess.communityAiUtcMonthKey === currentUtcMonth;
    const communityAiMonthlyMaxCredits =
      hasValidCommunityAiLimits && rawAiMonthlyMaxFromSession !== null
        ? expectedAiMonthlyMax
        : aiCreditCalc.monthlyMaxCredits;
    const computedAiEarnedCredits =
      sameAiServerDay && authSess.communityAiEarnedCredits !== null
        ? Math.min(
            communityAiMonthlyMaxCredits,
            Math.max(0, authSess.communityAiEarnedCredits)
          )
        : aiCreditCalc.earnedCredits;
    const resolvedAiEarnedCredits =
      aiEmergencyStop || hasAiRuntimeFailure || !hasValidCommunityAiLimits
        ? 0
        : computedAiEarnedCredits;
    const resolvedCommunityAiDailyLimitNum =
      aiEmergencyStop || hasAiRuntimeFailure || !hasValidCommunityAiLimits
        ? 0
        : effectiveAiDailyRate;
    const resolvedCommunityAiMonthlyLimitNum = resolved.isAdminUnrestricted
      ? aiEmergencyStop || hasAiRuntimeFailure
        ? 0
        : Number.POSITIVE_INFINITY
      : aiEmergencyStop || hasAiRuntimeFailure || !hasValidCommunityAiLimits
      ? 0
      : communityAiMonthlyMaxCredits;
    const aiAvailableAccumulatingCredits = freeCommunityMode
      ? resolved.isAdminUnrestricted
        ? null
        : aiEmergencyStop || hasAiRuntimeFailure || !hasValidCommunityAiLimits
        ? 0
        : Math.max(0, resolvedAiEarnedCredits - communityAiMonthlyUsed)
      : null;
    const aiFeaturesAllowed =
      !aiEmergencyStop &&
      !hasAiRuntimeFailure &&
      (resolved.isAdminUnrestricted || hasValidCommunityAiLimits);

    const entitlements: PlanEntitlements = freeCommunityMode
      ? {
          plan: baseEntitlements.plan,
          effectiveEntitlement: resolved.effectiveEntitlement,
          isAdminUnrestricted: resolved.isAdminUnrestricted,
          ocrLimit: resolved.isAdminUnrestricted
            ? resolvedCommunityMonthlyLimitNum
            : resolvedEarnedCredits,
          aiLimit: resolved.isAdminUnrestricted
            ? resolvedCommunityAiMonthlyLimitNum
            : resolvedAiEarnedCredits,
          periodKind: resolved.isAdminUnrestricted ? "unlimited" : "monthly",
          features: {
            ...ALL_FEATURES_ENABLED,
            ocrReceiptScanning:
              !ocrEmergencyStop &&
              !hasRuntimeFailure &&
              (resolved.isAdminUnrestricted || hasValidCommunityLimits),
            aiChat: aiFeaturesAllowed,
            aiAnalysis: aiFeaturesAllowed,
            monthlyReview: aiFeaturesAllowed,
            inventoryAi: aiFeaturesAllowed,
            futureAiFeatures: aiFeaturesAllowed,
          },
        }
      : baseEntitlements;

    const trialDaysRemaining = resolved.isSimulated
      ? resolved.effectivePlan === "TRIAL"
        ? TRIAL_DURATION_DAYS
        : 0
      : authSess.effectivePlanState.trialDaysRemaining;
    const trialUsed = resolved.isSimulated
      ? resolved.effectivePlan === "TRIAL"
      : authSess.effectivePlanState.trialUsed;
    const isTrialActive = resolved.isSimulated
      ? resolved.effectivePlan === "TRIAL"
      : authSess.effectivePlanState.isTrialActive;
    const isTrialExpired = resolved.isSimulated
      ? false
      : authSess.effectivePlanState.isTrialExpired;
    const canStartTrial = resolved.isSimulated
      ? resolved.effectivePlan === "BASIC"
      : freeCommunityMode || resolved.isAdminUnrestricted
      ? false
      : authSess.effectivePlanState.canStartTrial;

    const availableAccumulatingCredits = freeCommunityMode
      ? resolved.isAdminUnrestricted
        ? null
        : isCommunityUsageUnresolved
        ? null
        : ocrEmergencyStop || hasRuntimeFailure || !hasValidCommunityLimits
        ? 0
        : Math.max(0, resolvedEarnedCredits - communityOcrMonthlyUsed)
      : null;

    const communityOcrDailyRemaining = freeCommunityMode
      ? availableAccumulatingCredits
      : null;
    const communityOcrMonthlyRemaining = freeCommunityMode
      ? availableAccumulatingCredits
      : null;

    const communityOcrNextCreditAt =
      (sameServerDay && authSess.communityOcrNextCreditAt) ||
      creditCalc.nextCreditAt;
    const communityOcrMonthlyResetAt =
      (authSess.communityOcrUtcMonthKey === currentUtcMonth &&
        authSess.communityOcrMonthlyResetAt) ||
      creditCalc.monthlyResetAt;

    const communityAiNextCreditAt =
      (sameAiServerDay && authSess.communityAiNextCreditAt) ||
      aiCreditCalc.nextCreditAt;
    const communityAiMonthlyResetAt =
      (authSess.communityAiUtcMonthKey === currentUtcMonth &&
        authSess.communityAiMonthlyResetAt) ||
      aiCreditCalc.monthlyResetAt;

    const isUnlimited = resolved.isAdminUnrestricted;
    const ocrRemaining =
      entitlements.ocrLimit === Number.POSITIVE_INFINITY
        ? Number.POSITIVE_INFINITY
        : freeCommunityMode
        ? availableAccumulatingCredits ?? 0
        : Math.max(0, entitlements.ocrLimit - record.ocr_used);
    const aiRemaining =
      entitlements.aiLimit === Number.POSITIVE_INFINITY
        ? Number.POSITIVE_INFINITY
        : freeCommunityMode
        ? aiAvailableAccumulatingCredits ?? 0
        : Math.max(0, entitlements.aiLimit - record.ai_requests_used);

    return {
      record,
      entitlements,
      role: resolved.role,
      effectiveEntitlement: resolved.effectiveEntitlement,
      isAdminUnrestricted: resolved.isAdminUnrestricted,
      isUnlimited,
      freeCommunityMode,
      communityOcrDailyLimit: freeCommunityMode ? resolvedCommunityDailyLimitNum : null,
      communityOcrLimit,
      communityOcrDailyUsed,
      communityOcrMonthlyUsed,
      communityOcrDailyRemaining,
      communityOcrMonthlyRemaining,
      communityOcrEarnedCredits: freeCommunityMode
        ? resolved.isAdminUnrestricted
          ? null
          : isCommunityUsageUnresolved
          ? null
          : resolvedEarnedCredits
        : null,
      communityOcrUsedCredits: communityOcrMonthlyUsed,
      communityOcrAvailableCredits: availableAccumulatingCredits,
      communityOcrMonthlyMaxCredits: freeCommunityMode
        ? ocrEmergencyStop || hasRuntimeFailure || !hasValidCommunityLimits
          ? 0
          : communityOcrDaysInMonth
        : null,
      communityOcrDaysInMonth,
      communityOcrNextCreditAt,
      communityOcrMonthlyResetAt,
      communityOcrRegistrationUtcDate:
        authSess.communityOcrRegistrationUtcDate ||
        (authSess.registeredAt ? authSess.registeredAt.slice(0, 10) : null),
      communityOcrUtcDayKey: currentUtcDay,
      communityOcrUtcMonthKey: currentUtcMonth,
      ocrEmergencyStop,
      communityAiDailyLimit: freeCommunityMode ? resolvedCommunityAiDailyLimitNum : null,
      communityAiLimit: freeCommunityMode ? communityAiMonthlyMaxCredits : null,
      communityAiDailyUsed,
      communityAiMonthlyUsed,
      communityAiDailyRemaining: freeCommunityMode ? aiAvailableAccumulatingCredits : null,
      communityAiMonthlyRemaining: freeCommunityMode ? aiAvailableAccumulatingCredits : null,
      communityAiEarnedCredits: freeCommunityMode
        ? resolved.isAdminUnrestricted
          ? null
          : resolvedAiEarnedCredits
        : null,
      communityAiUsedCredits: communityAiMonthlyUsed,
      communityAiAvailableCredits: aiAvailableAccumulatingCredits,
      communityAiMonthlyMaxCredits: freeCommunityMode
        ? aiEmergencyStop || hasAiRuntimeFailure || !hasValidCommunityAiLimits
          ? 0
          : communityAiMonthlyMaxCredits
        : null,
      communityAiDaysInMonth: daysInCurrentUtcMonth,
      communityAiNextCreditAt,
      communityAiMonthlyResetAt,
      communityAiUtcDayKey: currentUtcDay,
      communityAiUtcMonthKey: currentUtcMonth,
      aiEmergencyStop,
      aiRuntimeConfigError,
      isSimulated: resolved.isSimulated,
      simulatedPlan: resolved.simulatedPlan,
      isEntitlementLoading: resolved.isAdminUnrestricted
        ? false
        : authSess.isLoading || isCommunityUsagePending,
      entitlementError: resolved.isAdminUnrestricted
        ? null
        : authSess.error ||
          (isCommunityUsageUnresolved ? communityOcrUsageError : null),
      trialDaysRemaining,
      trialUsed,
      canStartTrial,
      isTrialActive,
      isTrialExpired,
      ocrLimit: entitlements.ocrLimit,
      aiLimit: entitlements.aiLimit,
      ocrRemaining,
      aiRemaining,
    };
  }

  const record = ensureAndSyncSubscription(specificUid, now);
  const entitlements = getEffectivePlanEntitlements(record.user_plan);
  const trialDaysRemaining = getTrialDaysRemaining(record, now);
  const trialUsed = Boolean(
    record.trial_used ||
      record.user_plan === "TRIAL" ||
      (typeof record.trial_end_date === "string" && record.trial_end_date.trim() !== "")
  );
  const isTrialActive = record.user_plan === "TRIAL" && trialDaysRemaining > 0;
  const isTrialExpired =
    record.user_plan === "BASIC" &&
    trialUsed &&
    typeof record.trial_end_date === "string" &&
    record.trial_end_date.trim() !== "" &&
    now.getTime() >= parseDateSafe(record.trial_end_date, now).getTime();
  const canStartTrial = record.user_plan === "BASIC" && !trialUsed;

  return {
    record,
    entitlements,
    role: "USER",
    effectiveEntitlement: record.user_plan,
    isAdminUnrestricted: false,
    isUnlimited: false,
    freeCommunityMode: false,
    communityOcrDailyLimit: null,
    communityOcrLimit: null,
    communityOcrDailyUsed: 0,
    communityOcrMonthlyUsed: 0,
    communityOcrDailyRemaining: null,
    communityOcrMonthlyRemaining: null,
    communityOcrEarnedCredits: null,
    communityOcrUsedCredits: 0,
    communityOcrAvailableCredits: null,
    communityOcrMonthlyMaxCredits: null,
    communityOcrDaysInMonth: getUtcDaysInMonth(now),
    communityOcrNextCreditAt: getNextUtcMidnightIso(now),
    communityOcrMonthlyResetAt: getNextUtcMonthResetIso(now),
    communityOcrRegistrationUtcDate: null,
    communityOcrUtcDayKey: getUtcDayKey(now),
    communityOcrUtcMonthKey: getUtcMonthKey(now),
    ocrEmergencyStop: false,
    communityAiDailyLimit: null,
    communityAiLimit: null,
    communityAiDailyUsed: 0,
    communityAiMonthlyUsed: 0,
    communityAiDailyRemaining: null,
    communityAiMonthlyRemaining: null,
    communityAiEarnedCredits: null,
    communityAiUsedCredits: 0,
    communityAiAvailableCredits: null,
    communityAiMonthlyMaxCredits: null,
    communityAiDaysInMonth: getAiUtcDaysInMonth(now),
    communityAiNextCreditAt: getNextAiUtcMidnightIso(now),
    communityAiMonthlyResetAt: getNextAiUtcMonthResetIso(now),
    communityAiUtcDayKey: getUtcDayKey(now),
    communityAiUtcMonthKey: getUtcMonthKey(now),
    aiEmergencyStop: false,
    aiRuntimeConfigError: null,
    isSimulated: false,
    simulatedPlan: null,
    isEntitlementLoading: false,
    entitlementError: null,
    trialDaysRemaining,
    trialUsed,
    canStartTrial,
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
  if (snapshot.isAdminUnrestricted) return true;
  if (!enforceLimits) return true;
  if (snapshot.isEntitlementLoading || snapshot.entitlementError) return false;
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
  const { record, entitlements, effectiveEntitlement, isAdminUnrestricted } = snapshot;
  const useSession = doesUidUseAuthSession(specificUid) && authenticatedEntitlementSession;
  const runtimeConfigError = useSession
    ? authenticatedEntitlementSession!.runtimeConfigError
    : null;
  const isLoadingAuthSession = useSession ? authenticatedEntitlementSession!.isLoading : false;

  if (snapshot.isEntitlementLoading || isLoadingAuthSession) {
    if (!isAdminUnrestricted) {
      return {
        allowed: false,
        reason: "entitlement_loading",
        messageKey: "subscription.loadingEntitlementDesc",
        plan: record.user_plan,
        effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: snapshot.freeCommunityMode,
        isLoading: true,
        used: record.ocr_used,
        limit: entitlements.ocrLimit,
        remaining: 0,
      };
    }
  }

  if (!snapshot.isSimulated && (snapshot.ocrEmergencyStop || runtimeConfigError)) {
    return {
      allowed: false,
      reason: "service_unavailable",
      denialCode: snapshot.ocrEmergencyStop
        ? "ocr_emergency_stop"
        : "ocr_config_unavailable",
      messageKey: "ocr.serviceTemporarilyDisabledErr",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted,
      freeCommunityMode: snapshot.freeCommunityMode,
      error: runtimeConfigError || "ocr_emergency_stop",
      used: snapshot.freeCommunityMode
        ? snapshot.communityOcrMonthlyUsed
        : record.ocr_used,
      limit: 0,
      remaining: 0,
    };
  }

  if (isAdminUnrestricted) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      freeCommunityMode: snapshot.freeCommunityMode,
      used: snapshot.freeCommunityMode
        ? snapshot.communityOcrMonthlyUsed
        : record.ocr_used,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
      dailyUsed: snapshot.communityOcrDailyUsed,
      monthlyUsed: snapshot.communityOcrMonthlyUsed,
    };
  }

  if (snapshot.entitlementError) {
    return {
      allowed: false,
      reason: "entitlement_error",
      messageKey: "subscription.errorEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: snapshot.freeCommunityMode,
      error: snapshot.entitlementError,
      used: snapshot.freeCommunityMode
        ? snapshot.communityOcrMonthlyUsed
        : record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: 0,
    };
  }

  if (!enforceLimits) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: snapshot.freeCommunityMode,
      used: snapshot.freeCommunityMode
        ? snapshot.communityOcrMonthlyUsed
        : record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: snapshot.ocrRemaining,
    };
  }

  if (snapshot.freeCommunityMode && !snapshot.isSimulated) {
    const dailyLimit = snapshot.communityOcrDailyLimit ?? 0;
    const monthlyMaxCredits = snapshot.communityOcrMonthlyMaxCredits ?? 0;
    const dailyUsed = snapshot.communityOcrDailyUsed;
    const usedCredits = snapshot.communityOcrUsedCredits;
    const earnedCredits = snapshot.communityOcrEarnedCredits ?? 0;
    const availableCredits = snapshot.communityOcrAvailableCredits ?? 0;

    if (dailyLimit <= 0 || monthlyMaxCredits <= 0 || !entitlements.features.ocrReceiptScanning) {
      return {
        allowed: false,
        reason: "service_unavailable",
        denialCode: "ocr_config_unavailable",
        messageKey: "ocr.serviceTemporarilyDisabledErr",
        plan: record.user_plan,
        effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: true,
        used: usedCredits,
        limit: 0,
        remaining: 0,
        earnedCredits: 0,
        usedCredits,
        availableCredits: 0,
        monthlyMaxCredits: Math.max(0, monthlyMaxCredits),
        daysInMonth: snapshot.communityOcrDaysInMonth,
        nextCreditAt: snapshot.communityOcrNextCreditAt,
        monthlyResetAt: snapshot.communityOcrMonthlyResetAt,
        dailyUsed,
        dailyLimit: Math.max(0, dailyLimit),
        dailyRemaining: 0,
        monthlyUsed: usedCredits,
        monthlyLimit: Math.max(0, monthlyMaxCredits),
        monthlyRemaining: 0,
      };
    }

    if (availableCredits <= 0) {
      return {
        allowed: false,
        reason: "limit_reached",
        denialCode: "no_credits_remaining",
        messageKey: "ocr.noCreditsRemainingErr",
        plan: record.user_plan,
        effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: true,
        used: usedCredits,
        limit: earnedCredits,
        remaining: 0,
        earnedCredits,
        usedCredits,
        availableCredits: 0,
        monthlyMaxCredits,
        daysInMonth: snapshot.communityOcrDaysInMonth,
        nextCreditAt: snapshot.communityOcrNextCreditAt,
        monthlyResetAt: snapshot.communityOcrMonthlyResetAt,
        dailyUsed,
        dailyLimit,
        dailyRemaining: 0,
        monthlyUsed: usedCredits,
        monthlyLimit: monthlyMaxCredits,
        monthlyRemaining: 0,
      };
    }

    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: true,
      used: usedCredits,
      limit: earnedCredits,
      remaining: availableCredits,
      earnedCredits,
      usedCredits,
      availableCredits,
      monthlyMaxCredits,
      daysInMonth: snapshot.communityOcrDaysInMonth,
      nextCreditAt: snapshot.communityOcrNextCreditAt,
      monthlyResetAt: snapshot.communityOcrMonthlyResetAt,
      dailyUsed,
      dailyLimit,
      dailyRemaining: availableCredits,
      monthlyUsed: usedCredits,
      monthlyLimit: monthlyMaxCredits,
      monthlyRemaining: availableCredits,
    };
  }

  if (!entitlements.features.ocrReceiptScanning || entitlements.ocrLimit <= 0) {
    return {
      allowed: false,
      reason: "plan_restricted",
      denialCode: "plan_restricted",
      messageKey: "subscription.errors.ocrRequiresPlus",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: false,
      used: record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: 0,
    };
  }

  if (record.ocr_used >= entitlements.ocrLimit) {
    return {
      allowed: false,
      reason: "limit_reached",
      denialCode: "monthly_limit_reached",
      messageKey: "subscription.errors.monthlyLimitReached",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: false,
      used: record.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: 0,
    };
  }

  return {
    allowed: true,
    plan: record.user_plan,
    effectiveEntitlement,
    isAdminUnrestricted: false,
    freeCommunityMode: false,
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
  const { record, entitlements, effectiveEntitlement, isAdminUnrestricted } = snapshot;
  const entitlementKey = mapAiFeatureToEntitlement(feature);
  const useSession = doesUidUseAuthSession(specificUid) && authenticatedEntitlementSession;
  const aiRuntimeConfigError = useSession
    ? authenticatedEntitlementSession!.aiRuntimeConfigError
    : null;
  const isLoadingAuthSession = useSession ? authenticatedEntitlementSession!.isLoading : false;

  if (snapshot.isEntitlementLoading || isLoadingAuthSession) {
    if (!isAdminUnrestricted) {
      return {
        allowed: false,
        reason: "entitlement_loading",
        messageKey: "subscription.loadingEntitlementDesc",
        plan: record.user_plan,
        effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: snapshot.freeCommunityMode,
        isLoading: true,
        used: snapshot.freeCommunityMode
          ? snapshot.communityAiMonthlyUsed
          : record.ai_requests_used,
        limit: entitlements.aiLimit,
        remaining: 0,
      };
    }
  }

  // Fail-closed AI emergency stop & runtime config guard — applies to ALL users including ADMIN_UNRESTRICTED
  if (!snapshot.isSimulated && (snapshot.aiEmergencyStop || aiRuntimeConfigError)) {
    return {
      allowed: false,
      reason: "service_unavailable",
      denialCode: snapshot.aiEmergencyStop
        ? "ai_emergency_stop"
        : "ai_config_unavailable",
      messageKey: "ai.credits.serviceTemporarilyDisabledErr",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted,
      freeCommunityMode: snapshot.freeCommunityMode,
      error: aiRuntimeConfigError || "ai_emergency_stop",
      used: snapshot.freeCommunityMode
        ? snapshot.communityAiMonthlyUsed
        : record.ai_requests_used,
      limit: 0,
      remaining: 0,
    };
  }

  if (isAdminUnrestricted) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      freeCommunityMode: snapshot.freeCommunityMode,
      used: snapshot.freeCommunityMode
        ? snapshot.communityAiMonthlyUsed
        : record.ai_requests_used,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
      dailyUsed: snapshot.communityAiDailyUsed,
      monthlyUsed: snapshot.communityAiMonthlyUsed,
    };
  }

  if (snapshot.entitlementError) {
    return {
      allowed: false,
      reason: "entitlement_error",
      messageKey: "subscription.errorEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: snapshot.freeCommunityMode,
      error: snapshot.entitlementError,
      used: snapshot.freeCommunityMode
        ? snapshot.communityAiMonthlyUsed
        : record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: 0,
    };
  }

  if (!enforceLimits) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: snapshot.freeCommunityMode,
      used: snapshot.freeCommunityMode
        ? snapshot.communityAiMonthlyUsed
        : record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: snapshot.aiRemaining,
    };
  }

  if (snapshot.freeCommunityMode && !snapshot.isSimulated) {
    const dailyLimit = snapshot.communityAiDailyLimit ?? 0;
    const monthlyMaxCredits = snapshot.communityAiMonthlyMaxCredits ?? 0;
    const dailyUsed = snapshot.communityAiDailyUsed;
    const usedCredits = snapshot.communityAiUsedCredits;
    const earnedCredits = snapshot.communityAiEarnedCredits ?? 0;
    const availableCredits = snapshot.communityAiAvailableCredits ?? 0;

    if (dailyLimit <= 0 || monthlyMaxCredits <= 0 || !entitlements.features[entitlementKey]) {
      return {
        allowed: false,
        reason: "service_unavailable",
        denialCode: "ai_config_unavailable",
        messageKey: "ai.credits.serviceTemporarilyDisabledErr",
        plan: record.user_plan,
        effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: true,
        used: usedCredits,
        limit: 0,
        remaining: 0,
        earnedCredits: 0,
        usedCredits,
        availableCredits: 0,
        monthlyMaxCredits: Math.max(0, monthlyMaxCredits),
        daysInMonth: snapshot.communityAiDaysInMonth,
        dailyCreditRate: Math.max(0, dailyLimit),
        nextCreditAt: snapshot.communityAiNextCreditAt,
        monthlyResetAt: snapshot.communityAiMonthlyResetAt,
        dailyUsed,
        dailyLimit: Math.max(0, dailyLimit),
        dailyRemaining: 0,
        monthlyUsed: usedCredits,
        monthlyLimit: Math.max(0, monthlyMaxCredits),
        monthlyRemaining: 0,
      };
    }

    if (availableCredits <= 0) {
      return {
        allowed: false,
        reason: "limit_reached",
        denialCode: "no_credits_remaining",
        messageKey: "ai.credits.noCreditsRemainingErr",
        plan: record.user_plan,
        effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: true,
        used: usedCredits,
        limit: earnedCredits,
        remaining: 0,
        earnedCredits,
        usedCredits,
        availableCredits: 0,
        monthlyMaxCredits,
        daysInMonth: snapshot.communityAiDaysInMonth,
        dailyCreditRate: dailyLimit,
        nextCreditAt: snapshot.communityAiNextCreditAt,
        monthlyResetAt: snapshot.communityAiMonthlyResetAt,
        dailyUsed,
        dailyLimit,
        dailyRemaining: 0,
        monthlyUsed: usedCredits,
        monthlyLimit: monthlyMaxCredits,
        monthlyRemaining: 0,
      };
    }

    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: true,
      used: usedCredits,
      limit: earnedCredits,
      remaining: availableCredits,
      earnedCredits,
      usedCredits,
      availableCredits,
      monthlyMaxCredits,
      daysInMonth: snapshot.communityAiDaysInMonth,
      dailyCreditRate: dailyLimit,
      nextCreditAt: snapshot.communityAiNextCreditAt,
      monthlyResetAt: snapshot.communityAiMonthlyResetAt,
      dailyUsed,
      dailyLimit,
      dailyRemaining: availableCredits,
      monthlyUsed: usedCredits,
      monthlyLimit: monthlyMaxCredits,
      monthlyRemaining: availableCredits,
    };
  }

  if (!entitlements.features[entitlementKey] || entitlements.aiLimit <= 0) {
    return {
      allowed: false,
      reason: "plan_restricted",
      denialCode: "plan_restricted",
      messageKey:
        feature === "inventory_ai"
          ? "subscription.errors.inventoryRequiresPremium"
          : "subscription.errors.aiRequiresPlus",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: false,
      used: record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: 0,
    };
  }

  if (record.ai_requests_used >= entitlements.aiLimit) {
    return {
      allowed: false,
      reason: "limit_reached",
      denialCode: "monthly_limit_reached",
      messageKey: "subscription.errors.monthlyLimitReached",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: false,
      used: record.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining: 0,
    };
  }

  return {
    allowed: true,
    plan: record.user_plan,
    effectiveEntitlement,
    isAdminUnrestricted: false,
    freeCommunityMode: false,
    used: record.ai_requests_used,
    limit: entitlements.aiLimit,
    remaining: Math.max(0, entitlements.aiLimit - record.ai_requests_used),
  };
}

export function checkHomeInventoryAccess(
  specificUid?: string,
  now: Date = new Date(),
  enforceLimits: boolean = PHASE_1_ENFORCE_LIMITS
): FeatureAccessCheckResult {
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const { record, entitlements, effectiveEntitlement, isAdminUnrestricted } = snapshot;

  if (isAdminUnrestricted) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      used: 0,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
    };
  }

  if (snapshot.isEntitlementLoading) {
    return {
      allowed: false,
      reason: "entitlement_loading",
      messageKey: "subscription.loadingEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      isLoading: true,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  if (snapshot.entitlementError) {
    return {
      allowed: false,
      reason: "entitlement_error",
      messageKey: "subscription.errorEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      error: snapshot.entitlementError,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  if (!enforceLimits || entitlements.features.homeInventory) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  return {
    allowed: false,
    reason: "plan_restricted",
    messageKey: "subscription.errors.inventoryRequiresPremium",
    plan: record.user_plan,
    effectiveEntitlement,
    isAdminUnrestricted: false,
    used: 0,
    limit: 0,
    remaining: 0,
  };
}

export function checkArchiveImportAccess(
  specificUid?: string,
  now: Date = new Date(),
  enforceLimits: boolean = PHASE_1_ENFORCE_LIMITS
): FeatureAccessCheckResult {
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const { record, entitlements, effectiveEntitlement, isAdminUnrestricted } = snapshot;

  if (isAdminUnrestricted) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      used: 0,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
    };
  }

  if (snapshot.isEntitlementLoading) {
    return {
      allowed: false,
      reason: "entitlement_loading",
      messageKey: "subscription.loadingEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      isLoading: true,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  if (snapshot.entitlementError) {
    return {
      allowed: false,
      reason: "entitlement_error",
      messageKey: "subscription.errorEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      error: snapshot.entitlementError,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  if (!enforceLimits || entitlements.features.archiveImport) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  return {
    allowed: false,
    reason: "plan_restricted",
    messageKey: "subscription.errors.archiveImportRequiresPremium",
    plan: record.user_plan,
    effectiveEntitlement,
    isAdminUnrestricted: false,
    used: 0,
    limit: 0,
    remaining: 0,
  };
}

export function checkGoogleDriveAccess(
  mode: "backup" | "restore" = "backup",
  specificUid?: string,
  now: Date = new Date(),
  enforceLimits: boolean = PHASE_1_ENFORCE_LIMITS
): FeatureAccessCheckResult {
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const { record, entitlements, effectiveEntitlement, isAdminUnrestricted } = snapshot;
  const featureKey =
    mode === "restore" ? "googleDriveRestore" : "googleDriveBackup";

  if (isAdminUnrestricted) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      used: 0,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
    };
  }

  if (snapshot.isEntitlementLoading) {
    return {
      allowed: false,
      reason: "entitlement_loading",
      messageKey: "subscription.loadingEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      isLoading: true,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  if (snapshot.entitlementError) {
    return {
      allowed: false,
      reason: "entitlement_error",
      messageKey: "subscription.errorEntitlementDesc",
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      error: snapshot.entitlementError,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  if (!enforceLimits || entitlements.features[featureKey]) {
    return {
      allowed: true,
      plan: record.user_plan,
      effectiveEntitlement,
      isAdminUnrestricted: false,
      used: 0,
      limit: 0,
      remaining: 0,
    };
  }

  return {
    allowed: false,
    reason: "plan_restricted",
    messageKey: "subscription.errors.googleDriveRequiresPremium",
    plan: record.user_plan,
    effectiveEntitlement,
    isAdminUnrestricted: false,
    used: 0,
    limit: 0,
    remaining: 0,
  };
}

// Ergonomic centralized entitlement helper aliases required across UI & business logic
export function canUseOCR(specificUid?: string, now: Date = new Date()): boolean {
  return checkOcrAccess(specificUid, now).allowed;
}

export function canUseAIChat(specificUid?: string, now: Date = new Date()): boolean {
  return checkAiAccess("ai_chat", specificUid, now).allowed;
}

export function canUseAIAnalysis(specificUid?: string, now: Date = new Date()): boolean {
  return checkAiAccess("ai_analysis", specificUid, now).allowed;
}

export function canUseMonthlyReview(specificUid?: string, now: Date = new Date()): boolean {
  return checkAiAccess("monthly_review", specificUid, now).allowed;
}

export function canUseInventoryAI(specificUid?: string, now: Date = new Date()): boolean {
  return checkAiAccess("inventory_ai", specificUid, now).allowed;
}

export function canUseHomeInventory(specificUid?: string, now: Date = new Date()): boolean {
  return checkHomeInventoryAccess(specificUid, now).allowed;
}

export function canAddFromExpenseToInventory(
  specificUid?: string,
  now: Date = new Date()
): boolean {
  return canUseFeature("addFromExpense", specificUid, now);
}

export function canImportArchive(specificUid?: string, now: Date = new Date()): boolean {
  return checkArchiveImportAccess(specificUid, now).allowed;
}

export function canUseGoogleDriveBackup(
  specificUid?: string,
  now: Date = new Date()
): boolean {
  return checkGoogleDriveAccess("backup", specificUid, now).allowed;
}

export function canUseGoogleDriveRestore(
  specificUid?: string,
  now: Date = new Date()
): boolean {
  return checkGoogleDriveAccess("restore", specificUid, now).allowed;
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
  now: Date = new Date(),
  options?: { requestId?: string; metadata?: Record<string, unknown> }
): FeatureAccessCheckResult & {
  consumed: boolean;
  record: SubscriptionRecord;
  requestId?: string;
} {
  const useSession = doesUidUseAuthSession(specificUid) && authenticatedEntitlementSession;
  const targetUid = useSession
    ? authenticatedEntitlementSession!.supabaseUid
    : resolveTargetUid(specificUid);
  const access = checkOcrAccess(specificUid, now);
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const current = snapshot.record;

  if (PHASE_1_ENFORCE_LIMITS && !access.allowed) {
    return { ...access, consumed: false, record: current };
  }

  const requestId =
    options?.requestId && options.requestId.trim()
      ? options.requestId.trim()
      : createUsageRequestId();

  // Idempotent guard: duplicate invocation with same requestId never increments twice
  if (processedLocalUsageRequestIds.has(`${targetUid}:${requestId}`)) {
    const entitlements = snapshot.entitlements;
    if (snapshot.isAdminUnrestricted) {
      return {
        allowed: true,
        consumed: true,
        plan: current.user_plan,
        effectiveEntitlement: "ADMIN_UNRESTRICTED",
        isAdminUnrestricted: true,
        freeCommunityMode: snapshot.freeCommunityMode,
        used: current.ocr_used,
        limit: Number.POSITIVE_INFINITY,
        remaining: Number.POSITIVE_INFINITY,
        record: current,
        requestId,
      };
    }
    return {
      allowed: true,
      consumed: true,
      plan: current.user_plan,
      effectiveEntitlement: snapshot.effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: snapshot.freeCommunityMode,
      used: current.ocr_used,
      limit: entitlements.ocrLimit,
      remaining: Math.max(0, entitlements.ocrLimit - current.ocr_used),
      record: current,
      requestId,
    };
  }

  rememberLocalRequestId(`${targetUid}:${requestId}`);

  const isCommunityActive = Boolean(
    snapshot.freeCommunityMode && !snapshot.isSimulated
  );

  // Single-counter increment ONLY:
  // - In Free Community Mode, increment daily & monthly community counters WITHOUT touching commercial usage_stats.ocr_used
  // - In commercial mode, increment record.ocr_used ONLY (never ai_requests_used)
  const nextRecord: SubscriptionRecord = isCommunityActive
    ? current
    : {
        ...current,
        ocr_used: current.ocr_used + 1,
        updated_at: now.toISOString(),
      };

  const nextCommunityDailyUsed = isCommunityActive
    ? snapshot.communityOcrDailyUsed + 1
    : snapshot.communityOcrDailyUsed;
  const nextCommunityMonthlyUsed = isCommunityActive
    ? snapshot.communityOcrMonthlyUsed + 1
    : snapshot.communityOcrMonthlyUsed;

  if (useSession && authenticatedEntitlementSession) {
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      record: isCommunityActive
        ? authenticatedEntitlementSession.record
        : {
            ...authenticatedEntitlementSession.record,
            ocr_used: nextRecord.ocr_used,
            updated_at: nextRecord.updated_at,
          },
      usageStats:
        isCommunityActive || !authenticatedEntitlementSession.usageStats
          ? authenticatedEntitlementSession.usageStats
          : {
              ...authenticatedEntitlementSession.usageStats,
              ocr_used: nextRecord.ocr_used,
            },
      communityOcrDailyUsed: nextCommunityDailyUsed,
      communityOcrMonthlyUsed: nextCommunityMonthlyUsed,
      communityOcrUtcDayKey: getUtcDayKey(now),
      communityOcrUtcMonthKey: getUtcMonthKey(now),
      pendingOcrRequestIds: [
        ...authenticatedEntitlementSession.pendingOcrRequestIds,
        requestId,
      ],
    };
    if (!isCommunityActive) {
      authenticatedEntitlementSession.mirrorUids.forEach((u) => {
        userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, authenticatedEntitlementSession!.record, u);
      });
    }
  } else {
    userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  }

  recordMonthlyUsageAnalytics(targetUid, "ocr", "ocr_scan", now);
  dispatchSubscriptionUpdated(targetUid, nextRecord);
  dispatchFeatureUsageEvent("OCR_SCAN", {
    ...(options?.metadata || {}),
    source: "ocr_scan",
    request_id: requestId,
    plan: nextRecord.user_plan,
    effectiveEntitlement: snapshot.effectiveEntitlement,
    isAdminUnrestricted: snapshot.isAdminUnrestricted,
  });

  if (snapshot.isAdminUnrestricted) {
    return {
      allowed: true,
      consumed: true,
      plan: nextRecord.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      freeCommunityMode: isCommunityActive,
      used: isCommunityActive ? nextCommunityMonthlyUsed : nextRecord.ocr_used,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
      dailyUsed: nextCommunityDailyUsed,
      monthlyUsed: nextCommunityMonthlyUsed,
      record: nextRecord,
      requestId,
    };
  }

  const entitlements = snapshot.entitlements;
  const dailyLim = snapshot.communityOcrDailyLimit ?? 0;
  const monthlyLim = snapshot.communityOcrMonthlyMaxCredits ?? snapshot.communityOcrLimit ?? 0;
  const earnedCredits = snapshot.communityOcrEarnedCredits ?? 0;
  const nextAvailableCredits = isCommunityActive
    ? Math.max(0, earnedCredits - nextCommunityMonthlyUsed)
    : Math.max(0, entitlements.ocrLimit - nextRecord.ocr_used);
  return {
    allowed: true,
    consumed: true,
    plan: nextRecord.user_plan,
    effectiveEntitlement: snapshot.effectiveEntitlement,
    isAdminUnrestricted: false,
    freeCommunityMode: isCommunityActive,
    used: isCommunityActive ? nextCommunityMonthlyUsed : nextRecord.ocr_used,
    limit: isCommunityActive ? earnedCredits : entitlements.ocrLimit,
    remaining: nextAvailableCredits,
    ...(isCommunityActive
      ? {
          earnedCredits,
          usedCredits: nextCommunityMonthlyUsed,
          availableCredits: nextAvailableCredits,
          monthlyMaxCredits: monthlyLim,
          daysInMonth: snapshot.communityOcrDaysInMonth,
          nextCreditAt: snapshot.communityOcrNextCreditAt,
          monthlyResetAt: snapshot.communityOcrMonthlyResetAt,
          dailyUsed: nextCommunityDailyUsed,
          dailyLimit: dailyLim,
          dailyRemaining: nextAvailableCredits,
          monthlyUsed: nextCommunityMonthlyUsed,
          monthlyLimit: monthlyLim,
          monthlyRemaining: nextAvailableCredits,
        }
      : {}),
    record: nextRecord,
    requestId,
  };
}

export function syncServerConsumedOcrUsage(params: {
  ocrUsed?: number;
  freeCommunityMode?: boolean;
  dailyUsed?: number;
  dailyLimit?: number;
  dailyRemaining?: number;
  monthlyUsed?: number;
  monthlyLimit?: number;
  monthlyRemaining?: number;
  earnedCredits?: number;
  usedCredits?: number;
  availableCredits?: number;
  monthlyMaxCredits?: number;
  daysInMonth?: number;
  registrationUtcDate?: string;
  nextCreditAt?: string;
  monthlyResetAt?: string;
  usageStats?: {
    ocr_used?: number;
    ai_requests_used?: number;
    usage_reset_date?: string | null;
  } | null;
  requestId?: string | null;
  refunded?: boolean;
  recordAnalytics?: boolean;
  specificUid?: string;
  now?: Date;
}): SubscriptionRecord {
  const now = params.now ?? new Date();
  const useSession =
    doesUidUseAuthSession(params.specificUid) && authenticatedEntitlementSession;
  const targetUid = useSession
    ? authenticatedEntitlementSession!.supabaseUid
    : resolveTargetUid(params.specificUid);
  const current = useSession
    ? authenticatedEntitlementSession!.record
    : ensureAndSyncSubscription(targetUid, now);

  const isCommunityServer =
    typeof params.freeCommunityMode === "boolean"
      ? params.freeCommunityMode
      : Boolean(
          useSession &&
            authenticatedEntitlementSession!.freeCommunityMode &&
            !authenticatedEntitlementSession!.simulatedPlan
        );

  const cleanReqId =
    typeof params.requestId === "string" ? params.requestId.trim() : "";

  if (isCommunityServer) {
    const parseOptNonNeg = (val: unknown, fallback: number): number => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
    };
    const parseOptPos = (val: unknown, fallback: number | null): number | null => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
    };

    const utcDayKey = getUtcDayKey(now);
    const utcMonthKey = getUtcMonthKey(now);
    const nextDailyUsed = parseOptNonNeg(
      params.dailyUsed,
      useSession ? authenticatedEntitlementSession!.communityOcrDailyUsed : 0
    );
    const nextMonthlyUsed = parseOptNonNeg(
      params.usedCredits ?? params.monthlyUsed ?? params.ocrUsed,
      useSession ? authenticatedEntitlementSession!.communityOcrMonthlyUsed : 0
    );
    const nextDailyLimit = parseOptPos(
      params.dailyLimit,
      useSession ? authenticatedEntitlementSession!.communityOcrDailyLimit : null
    );
    const nextMonthlyMax = parseOptPos(
      params.monthlyMaxCredits ?? params.daysInMonth ?? params.monthlyLimit,
      useSession
        ? authenticatedEntitlementSession!.communityOcrMonthlyMaxCredits ??
            authenticatedEntitlementSession!.communityOcrLimit
        : getUtcDaysInMonth(now)
    );
    const nextEarnedCredits =
      params.earnedCredits !== undefined && params.earnedCredits !== null
        ? parseOptNonNeg(params.earnedCredits, 0)
        : useSession
        ? authenticatedEntitlementSession!.communityOcrEarnedCredits
        : null;
    const nextAvailableCredits =
      params.availableCredits !== undefined && params.availableCredits !== null
        ? parseOptNonNeg(params.availableCredits, 0)
        : nextEarnedCredits !== null
        ? Math.max(0, nextEarnedCredits - nextMonthlyUsed)
        : null;
    const nextCreditAt =
      params.nextCreditAt ||
      (useSession ? authenticatedEntitlementSession!.communityOcrNextCreditAt : null) ||
      getNextUtcMidnightIso(now);
    const monthlyResetAt =
      params.monthlyResetAt ||
      (useSession ? authenticatedEntitlementSession!.communityOcrMonthlyResetAt : null) ||
      getNextUtcMonthResetIso(now);

    if (useSession && authenticatedEntitlementSession) {
      authenticatedEntitlementSession = {
        ...authenticatedEntitlementSession,
        communityOcrDailyUsed: nextDailyUsed,
        communityOcrMonthlyUsed: nextMonthlyUsed,
        communityOcrDailyLimit: nextDailyLimit,
        communityOcrLimit: nextMonthlyMax,
        communityOcrMonthlyMaxCredits: nextMonthlyMax,
        ...(nextEarnedCredits !== null
          ? { communityOcrEarnedCredits: nextEarnedCredits }
          : {}),
        communityOcrNextCreditAt: nextCreditAt,
        communityOcrMonthlyResetAt: monthlyResetAt,
        ...(params.registrationUtcDate
          ? { communityOcrRegistrationUtcDate: params.registrationUtcDate }
          : {}),
        communityOcrUtcDayKey: utcDayKey,
        communityOcrUtcMonthKey: utcMonthKey,
        pendingOcrRequestIds: cleanReqId
          ? authenticatedEntitlementSession.pendingOcrRequestIds.filter(
              (id) => id !== cleanReqId
            )
          : authenticatedEntitlementSession.pendingOcrRequestIds,
      };
    }

    if (params.recordAnalytics && !params.refunded) {
      const analyticsDedupKey = cleanReqId
        ? `${targetUid}:server_ocr:${cleanReqId}`
        : null;
      if (!analyticsDedupKey || !processedLocalUsageRequestIds.has(analyticsDedupKey)) {
        if (analyticsDedupKey) {
          rememberLocalRequestId(analyticsDedupKey);
        }
        recordMonthlyUsageAnalytics(targetUid, "ocr", "ocr_scan", now);
      }
    }

    dispatchSubscriptionUpdated(targetUid, current);

    if (typeof window !== "undefined") {
      const communitySnapshot: CommunityOcrUsageSnapshot = {
        freeCommunityMode: true,
        creditModel: "accumulating_daily_utc",
        dailyUsed: nextDailyUsed,
        dailyLimit: nextDailyLimit,
        dailyRemaining: nextAvailableCredits,
        monthlyUsed: nextMonthlyUsed,
        monthlyLimit: nextMonthlyMax,
        monthlyRemaining: nextAvailableCredits,
        earnedCredits: nextEarnedCredits,
        usedCredits: nextMonthlyUsed,
        availableCredits: nextAvailableCredits,
        monthlyMaxCredits: nextMonthlyMax,
        daysInMonth: nextMonthlyMax,
        nextCreditAt,
        monthlyResetAt,
        utcDayKey,
        utcMonthKey,
      };
      window.dispatchEvent(
        new CustomEvent(SERVER_USAGE_SYNCED_EVENT, {
          detail: {
            targetUid,
            communityOcrUsage: communitySnapshot,
          },
        })
      );
    }

    return current;
  }

  const rawOcr =
    params.usageStats?.ocr_used !== undefined
      ? Number(params.usageStats.ocr_used)
      : params.ocrUsed !== undefined
      ? Number(params.ocrUsed)
      : current.ocr_used;
  const nextOcrUsed =
    Number.isFinite(rawOcr) && rawOcr >= 0 ? Math.floor(rawOcr) : current.ocr_used;

  const rawAi =
    params.usageStats?.ai_requests_used !== undefined
      ? Number(params.usageStats.ai_requests_used)
      : current.ai_requests_used;
  const nextAiUsed =
    Number.isFinite(rawAi) && rawAi >= 0
      ? Math.floor(rawAi)
      : current.ai_requests_used;

  const nextResetDate =
    typeof params.usageStats?.usage_reset_date === "string" &&
    params.usageStats.usage_reset_date.trim()
      ? params.usageStats.usage_reset_date.trim()
      : current.usage_reset_date;

  const nextRecord: SubscriptionRecord = {
    ...current,
    ocr_used: nextOcrUsed,
    ai_requests_used: nextAiUsed,
    usage_reset_date: nextResetDate,
    updated_at: now.toISOString(),
  };

  let nextStatsPayload: SupabaseUsageStatsRow | null = null;

  if (useSession && authenticatedEntitlementSession) {
    nextStatsPayload = {
      ...(authenticatedEntitlementSession.usageStats || {}),
      user_id: targetUid,
      ocr_used: nextOcrUsed,
      ai_requests_used: nextAiUsed,
      usage_reset_date: nextResetDate,
      updated_at: now.toISOString(),
    };
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      record: nextRecord,
      usageStats: nextStatsPayload,
      pendingOcrRequestIds: cleanReqId
        ? authenticatedEntitlementSession.pendingOcrRequestIds.filter(
            (id) => id !== cleanReqId
          )
        : authenticatedEntitlementSession.pendingOcrRequestIds,
    };
    authenticatedEntitlementSession.mirrorUids.forEach((u) => {
      userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, u);
    });
  } else {
    userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  }

  if (params.recordAnalytics && !params.refunded) {
    const analyticsDedupKey = cleanReqId
      ? `${targetUid}:server_ocr:${cleanReqId}`
      : null;
    if (!analyticsDedupKey || !processedLocalUsageRequestIds.has(analyticsDedupKey)) {
      if (analyticsDedupKey) {
        rememberLocalRequestId(analyticsDedupKey);
      }
      recordMonthlyUsageAnalytics(targetUid, "ocr", "ocr_scan", now);
    }
  }

  dispatchSubscriptionUpdated(targetUid, nextRecord);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SERVER_USAGE_SYNCED_EVENT, {
        detail: {
          targetUid,
          usageStats: nextStatsPayload ?? {
            user_id: targetUid,
            ocr_used: nextOcrUsed,
            ai_requests_used: nextAiUsed,
            usage_reset_date: nextResetDate,
            updated_at: now.toISOString(),
          },
        },
      })
    );
  }

  return nextRecord;
}

export function consumeAiUsage(
  feature: AiFeatureCategory = "ai_chat",
  specificUid?: string,
  now: Date = new Date(),
  options?: { requestId?: string; metadata?: Record<string, unknown> }
): FeatureAccessCheckResult & {
  consumed: boolean;
  record: SubscriptionRecord;
  requestId?: string;
} {
  const useSession = doesUidUseAuthSession(specificUid) && authenticatedEntitlementSession;
  const targetUid = useSession
    ? authenticatedEntitlementSession!.supabaseUid
    : resolveTargetUid(specificUid);
  const access = checkAiAccess(feature, specificUid, now);
  const snapshot = getSubscriptionSnapshot(specificUid, now);
  const current = snapshot.record;

  if (PHASE_1_ENFORCE_LIMITS && !access.allowed) {
    return { ...access, consumed: false, record: current };
  }

  const requestId =
    options?.requestId && options.requestId.trim()
      ? options.requestId.trim()
      : createUsageRequestId();

  const isCommunityAi = Boolean(
    useSession &&
      authenticatedEntitlementSession &&
      snapshot.freeCommunityMode &&
      !snapshot.isSimulated
  );

  // Idempotent guard: duplicate invocation with same requestId never increments twice
  if (processedLocalUsageRequestIds.has(`${targetUid}:${requestId}`)) {
    if (snapshot.isAdminUnrestricted) {
      return {
        allowed: true,
        consumed: true,
        plan: current.user_plan,
        effectiveEntitlement: "ADMIN_UNRESTRICTED",
        isAdminUnrestricted: true,
        freeCommunityMode: snapshot.freeCommunityMode,
        used: isCommunityAi ? snapshot.communityAiMonthlyUsed : current.ai_requests_used,
        limit: Number.POSITIVE_INFINITY,
        remaining: Number.POSITIVE_INFINITY,
        dailyUsed: snapshot.communityAiDailyUsed,
        monthlyUsed: snapshot.communityAiMonthlyUsed,
        record: current,
        requestId,
      };
    }
    if (isCommunityAi) {
      return {
        allowed: true,
        consumed: true,
        plan: current.user_plan,
        effectiveEntitlement: snapshot.effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: true,
        used: snapshot.communityAiUsedCredits,
        limit: snapshot.communityAiEarnedCredits ?? 0,
        remaining: snapshot.communityAiAvailableCredits ?? 0,
        earnedCredits: snapshot.communityAiEarnedCredits ?? 0,
        usedCredits: snapshot.communityAiUsedCredits,
        availableCredits: snapshot.communityAiAvailableCredits ?? 0,
        monthlyMaxCredits: snapshot.communityAiMonthlyMaxCredits,
        daysInMonth: snapshot.communityAiDaysInMonth,
        dailyCreditRate: snapshot.communityAiDailyLimit,
        nextCreditAt: snapshot.communityAiNextCreditAt,
        monthlyResetAt: snapshot.communityAiMonthlyResetAt,
        dailyUsed: snapshot.communityAiDailyUsed,
        dailyLimit: snapshot.communityAiDailyLimit ?? 0,
        dailyRemaining: snapshot.communityAiAvailableCredits ?? 0,
        monthlyUsed: snapshot.communityAiUsedCredits,
        monthlyLimit: snapshot.communityAiMonthlyMaxCredits ?? 0,
        monthlyRemaining: snapshot.communityAiAvailableCredits ?? 0,
        record: current,
        requestId,
      };
    }
    const entitlements = snapshot.entitlements;
    return {
      allowed: true,
      consumed: true,
      plan: current.user_plan,
      effectiveEntitlement: snapshot.effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: snapshot.freeCommunityMode,
      used: current.ai_requests_used,
      limit: entitlements.aiLimit,
      remaining:
        entitlements.aiLimit === Number.POSITIVE_INFINITY
          ? Number.POSITIVE_INFINITY
          : Math.max(0, entitlements.aiLimit - current.ai_requests_used),
      record: current,
      requestId,
    };
  }

  rememberLocalRequestId(`${targetUid}:${requestId}`);

  // In FREE_COMMUNITY_MODE, update ONLY dedicated Community AI daily/monthly counters.
  // NEVER modify commercial `ai_requests_used` or sibling OCR counters!
  if (isCommunityAi && authenticatedEntitlementSession) {
    const currentDayKey = getUtcDayKey(now);
    const currentMonthKey = getUtcMonthKey(now);
    const nextDailyUsed =
      (authenticatedEntitlementSession.communityAiUtcDayKey === currentDayKey
        ? authenticatedEntitlementSession.communityAiDailyUsed
        : 0) + 1;
    const nextMonthlyUsed =
      (authenticatedEntitlementSession.communityAiUtcMonthKey === currentMonthKey
        ? authenticatedEntitlementSession.communityAiMonthlyUsed
        : 0) + 1;

    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      communityAiDailyUsed: nextDailyUsed,
      communityAiMonthlyUsed: nextMonthlyUsed,
      communityAiUtcDayKey: currentDayKey,
      communityAiUtcMonthKey: currentMonthKey,
      pendingAiRequestIds: [
        ...authenticatedEntitlementSession.pendingAiRequestIds,
        requestId,
      ],
    };

    const earnedCredits = snapshot.communityAiEarnedCredits ?? 0;
    const nextAvailableCredits = snapshot.isAdminUnrestricted
      ? Number.POSITIVE_INFINITY
      : Math.max(0, earnedCredits - nextMonthlyUsed);

    recordMonthlyUsageAnalytics(targetUid, "ai", feature, now);
    dispatchSubscriptionUpdated(targetUid, current);
    dispatchFeatureUsageEvent(mapAiCategoryToUsageFeatureName(feature), {
      ...(options?.metadata || {}),
      category: feature,
      request_id: requestId,
      plan: current.user_plan,
      effectiveEntitlement: snapshot.effectiveEntitlement,
      isAdminUnrestricted: snapshot.isAdminUnrestricted,
      free_community_mode: true,
    });

    if (snapshot.isAdminUnrestricted) {
      return {
        allowed: true,
        consumed: true,
        plan: current.user_plan,
        effectiveEntitlement: "ADMIN_UNRESTRICTED",
        isAdminUnrestricted: true,
        freeCommunityMode: true,
        used: nextMonthlyUsed,
        limit: Number.POSITIVE_INFINITY,
        remaining: Number.POSITIVE_INFINITY,
        dailyUsed: nextDailyUsed,
        monthlyUsed: nextMonthlyUsed,
        record: current,
        requestId,
      };
    }

    return {
      allowed: true,
      consumed: true,
      plan: current.user_plan,
      effectiveEntitlement: snapshot.effectiveEntitlement,
      isAdminUnrestricted: false,
      freeCommunityMode: true,
      used: nextMonthlyUsed,
      limit: earnedCredits,
      remaining: nextAvailableCredits,
      earnedCredits,
      usedCredits: nextMonthlyUsed,
      availableCredits: nextAvailableCredits,
      monthlyMaxCredits: snapshot.communityAiMonthlyMaxCredits,
      daysInMonth: snapshot.communityAiDaysInMonth,
      dailyCreditRate: snapshot.communityAiDailyLimit,
      nextCreditAt: snapshot.communityAiNextCreditAt,
      monthlyResetAt: snapshot.communityAiMonthlyResetAt,
      dailyUsed: nextDailyUsed,
      dailyLimit: snapshot.communityAiDailyLimit ?? 0,
      dailyRemaining: nextAvailableCredits,
      monthlyUsed: nextMonthlyUsed,
      monthlyLimit: snapshot.communityAiMonthlyMaxCredits ?? 0,
      monthlyRemaining: nextAvailableCredits,
      record: current,
      requestId,
    };
  }

  // Commercial plan mode: single-counter increment ONLY (never modify ocr_used)
  const nextRecord: SubscriptionRecord = {
    ...current,
    ai_requests_used: current.ai_requests_used + 1,
    updated_at: now.toISOString(),
  };

  if (useSession && authenticatedEntitlementSession) {
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      record: {
        ...authenticatedEntitlementSession.record,
        ai_requests_used: nextRecord.ai_requests_used,
        updated_at: nextRecord.updated_at,
      },
      usageStats: authenticatedEntitlementSession.usageStats
        ? {
            ...authenticatedEntitlementSession.usageStats,
            ai_requests_used: nextRecord.ai_requests_used,
          }
        : null,
      pendingAiRequestIds: [
        ...authenticatedEntitlementSession.pendingAiRequestIds,
        requestId,
      ],
    };
    authenticatedEntitlementSession.mirrorUids.forEach((u) => {
      userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, authenticatedEntitlementSession!.record, u);
    });
  } else {
    userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  }

  recordMonthlyUsageAnalytics(targetUid, "ai", feature, now);
  dispatchSubscriptionUpdated(targetUid, nextRecord);
  dispatchFeatureUsageEvent(mapAiCategoryToUsageFeatureName(feature), {
    ...(options?.metadata || {}),
    category: feature,
    request_id: requestId,
    plan: nextRecord.user_plan,
    effectiveEntitlement: snapshot.effectiveEntitlement,
    isAdminUnrestricted: snapshot.isAdminUnrestricted,
  });

  if (snapshot.isAdminUnrestricted) {
    return {
      allowed: true,
      consumed: true,
      plan: nextRecord.user_plan,
      effectiveEntitlement: "ADMIN_UNRESTRICTED",
      isAdminUnrestricted: true,
      used: nextRecord.ai_requests_used,
      limit: Number.POSITIVE_INFINITY,
      remaining: Number.POSITIVE_INFINITY,
      record: nextRecord,
      requestId,
    };
  }

  const entitlements = snapshot.entitlements;
  return {
    allowed: true,
    consumed: true,
    plan: nextRecord.user_plan,
    effectiveEntitlement: snapshot.effectiveEntitlement,
    isAdminUnrestricted: false,
    freeCommunityMode: snapshot.freeCommunityMode,
    used: nextRecord.ai_requests_used,
    limit: entitlements.aiLimit,
    remaining:
      entitlements.aiLimit === Number.POSITIVE_INFINITY
        ? Number.POSITIVE_INFINITY
        : Math.max(0, entitlements.aiLimit - nextRecord.ai_requests_used),
    record: nextRecord,
    requestId,
  };
}

export function refundFeatureUsageLocal(
  kind: "ocr" | "ai",
  requestId: string,
  options?: {
    feature?: AiFeatureCategory;
    specificUid?: string;
    reason?: string;
    now?: Date;
  }
): { refunded: boolean; record: SubscriptionRecord } {
  const now = options?.now ?? new Date();
  const useSession =
    doesUidUseAuthSession(options?.specificUid) && authenticatedEntitlementSession;
  const targetUid = useSession
    ? authenticatedEntitlementSession!.supabaseUid
    : resolveTargetUid(options?.specificUid);
  const current = useSession
    ? authenticatedEntitlementSession!.record
    : ensureAndSyncSubscription(targetUid, now);

  const cleanReqId = String(requestId || "").trim();
  if (!cleanReqId) {
    return { refunded: false, record: current };
  }

  processedLocalUsageRequestIds.delete(`${targetUid}:${cleanReqId}`);

  const isCommunityOcr = Boolean(
    kind === "ocr" &&
      useSession &&
      authenticatedEntitlementSession &&
      authenticatedEntitlementSession.freeCommunityMode &&
      !authenticatedEntitlementSession.simulatedPlan
  );

  if (isCommunityOcr && useSession && authenticatedEntitlementSession) {
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      communityOcrDailyUsed: Math.max(
        0,
        authenticatedEntitlementSession.communityOcrDailyUsed - 1
      ),
      communityOcrMonthlyUsed: Math.max(
        0,
        authenticatedEntitlementSession.communityOcrMonthlyUsed - 1
      ),
      pendingOcrRequestIds: authenticatedEntitlementSession.pendingOcrRequestIds.filter(
        (id) => id !== cleanReqId
      ),
    };

    dispatchSubscriptionUpdated(targetUid, current);

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(FEATURE_USAGE_REFUND_EVENT, {
          detail: {
            feature_name: "OCR_SCAN",
            request_id: cleanReqId,
            reason: options?.reason || "execution_failed",
          },
        })
      );
    }

    return { refunded: true, record: current };
  }

  const isCommunityAi = Boolean(
    kind === "ai" &&
      useSession &&
      authenticatedEntitlementSession &&
      authenticatedEntitlementSession.freeCommunityMode &&
      !authenticatedEntitlementSession.simulatedPlan
  );

  if (isCommunityAi && useSession && authenticatedEntitlementSession) {
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      communityAiDailyUsed: Math.max(
        0,
        authenticatedEntitlementSession.communityAiDailyUsed - 1
      ),
      communityAiMonthlyUsed: Math.max(
        0,
        authenticatedEntitlementSession.communityAiMonthlyUsed - 1
      ),
      pendingAiRequestIds: authenticatedEntitlementSession.pendingAiRequestIds.filter(
        (id) => id !== cleanReqId
      ),
    };

    dispatchSubscriptionUpdated(targetUid, current);

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(FEATURE_USAGE_REFUND_EVENT, {
          detail: {
            feature_name: mapAiCategoryToUsageFeatureName(options?.feature || "ai_chat"),
            request_id: cleanReqId,
            reason: options?.reason || "execution_failed",
          },
        })
      );
    }

    return { refunded: true, record: current };
  }

  const nextRecord: SubscriptionRecord = {
    ...current,
    ...(kind === "ocr"
      ? { ocr_used: Math.max(0, current.ocr_used - 1) }
      : { ai_requests_used: Math.max(0, current.ai_requests_used - 1) }),
    updated_at: now.toISOString(),
  };

  if (useSession && authenticatedEntitlementSession) {
    authenticatedEntitlementSession = {
      ...authenticatedEntitlementSession,
      record: nextRecord,
      usageStats: authenticatedEntitlementSession.usageStats
        ? {
            ...authenticatedEntitlementSession.usageStats,
            ...(kind === "ocr"
              ? { ocr_used: nextRecord.ocr_used }
              : { ai_requests_used: nextRecord.ai_requests_used }),
          }
        : null,
      pendingOcrRequestIds:
        kind === "ocr"
          ? authenticatedEntitlementSession.pendingOcrRequestIds.filter(
              (id) => id !== cleanReqId
            )
          : authenticatedEntitlementSession.pendingOcrRequestIds,
      pendingAiRequestIds:
        kind === "ai"
          ? authenticatedEntitlementSession.pendingAiRequestIds.filter(
              (id) => id !== cleanReqId
            )
          : authenticatedEntitlementSession.pendingAiRequestIds,
    };
    authenticatedEntitlementSession.mirrorUids.forEach((u) => {
      userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, u);
    });
  } else {
    userStorage.setJSON(STORAGE_BASE_SUBSCRIPTION, nextRecord, targetUid);
  }

  dispatchSubscriptionUpdated(targetUid, nextRecord);

  if (typeof window !== "undefined") {
    const featureName =
      kind === "ocr"
        ? "OCR_SCAN"
        : mapAiCategoryToUsageFeatureName(options?.feature || "ai_chat");
    window.dispatchEvent(
      new CustomEvent(FEATURE_USAGE_REFUND_EVENT, {
        detail: {
          feature_name: featureName,
          request_id: cleanReqId,
          reason: options?.reason || "execution_failed",
        },
      })
    );
  }

  return { refunded: true, record: nextRecord };
}

/**
 * Future billing webhook / receipt-verification hook.
 * Transitions user_plan cleanly across TRIAL / BASIC / PLUS / PREMIUM while preserving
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
  const normalizedTarget = normalizePlanValue(targetPlan);
  const targetUid = resolveTargetUid(options?.uid);
  const current = ensureAndSyncSubscription(targetUid, now);
  const shouldResetCounters = options?.resetCounters ?? normalizedTarget !== current.user_plan;
  const payload = options?.billingPayload;

  const nextResetDate =
    payload?.currentPeriodEnd &&
    !Number.isNaN(new Date(payload.currentPeriodEnd).getTime())
      ? new Date(payload.currentPeriodEnd).toISOString()
      : normalizedTarget === "TRIAL"
      ? current.trial_end_date || addDays(now, TRIAL_DURATION_DAYS).toISOString()
      : addOneMonthClamped(now).toISOString();

  const nextRecord: SubscriptionRecord = {
    ...current,
    user_plan: normalizedTarget,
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
        : normalizedTarget === "PLUS" || normalizedTarget === "PREMIUM"
        ? BILLING_PRODUCT_CATALOG[normalizedTarget].stripePriceId
        : null,
    billing_auto_renew:
      payload?.autoRenew !== undefined
        ? payload.autoRenew
        : normalizedTarget === "PLUS" || normalizedTarget === "PREMIUM",
    upgraded_at:
      normalizedTarget === "PLUS" || normalizedTarget === "PREMIUM"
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
