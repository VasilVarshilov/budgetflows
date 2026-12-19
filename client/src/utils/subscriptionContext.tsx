import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  AiFeatureCategory,
  EffectiveEntitlement,
  FeatureAccessCheckResult,
  SubscriptionFeatureKey,
  SubscriptionSnapshot,
  UserAnalyticsSummary,
  UserPlan,
} from "@/types/subscription";
import {
  activateLocalTrial,
  canAddFromExpenseToInventory,
  canImportArchive,
  canUseAIAnalysis,
  canUseAIChat,
  canUseFeature,
  canUseGoogleDriveBackup,
  canUseGoogleDriveRestore,
  canUseHomeInventory,
  canUseInventoryAI,
  canUseMonthlyReview,
  canUseOCR,
  checkAiAccess,
  checkArchiveImportAccess,
  checkGoogleDriveAccess,
  checkHomeInventoryAccess,
  checkOcrAccess,
  consumeAiUsage,
  consumeOcrUsage,
  getSubscriptionSnapshot,
  getUserLifetimeAnalytics,
  mapAiCategoryToUsageFeatureName,
  PHASE_1_ENFORCE_LIMITS,
  refundFeatureUsageLocal,
  SUBSCRIPTION_UPDATED_EVENT,
} from "./subscriptionStorage";
import { useSupabaseAuth } from "./supabaseAuthContext";
import { userStorage } from "./userStorage";

interface SubscriptionContextValue {
  snapshot: SubscriptionSnapshot;
  analytics: UserAnalyticsSummary;
  effectiveEntitlement: EffectiveEntitlement;
  isAdminUnrestricted: boolean;
  freeCommunityMode: boolean;
  communityOcrDailyLimit: number | null;
  communityOcrLimit: number | null;
  communityOcrDailyUsed: number;
  communityOcrMonthlyUsed: number;
  communityOcrDailyRemaining: number | null;
  communityOcrMonthlyRemaining: number | null;
  communityOcrEarnedCredits: number | null;
  communityOcrUsedCredits: number;
  communityOcrAvailableCredits: number | null;
  communityOcrMonthlyMaxCredits: number | null;
  communityOcrDaysInMonth: number | null;
  communityOcrNextCreditAt: string | null;
  communityOcrMonthlyResetAt: string | null;
  ocrEmergencyStop: boolean;
  communityAiDailyLimit: number | null;
  communityAiLimit: number | null;
  communityAiDailyUsed: number;
  communityAiMonthlyUsed: number;
  communityAiDailyRemaining: number | null;
  communityAiMonthlyRemaining: number | null;
  communityAiEarnedCredits: number | null;
  communityAiUsedCredits: number;
  communityAiAvailableCredits: number | null;
  communityAiMonthlyMaxCredits: number | null;
  communityAiDaysInMonth: number | null;
  communityAiNextCreditAt: string | null;
  communityAiMonthlyResetAt: string | null;
  aiEmergencyStop: boolean;
  isEntitlementLoading: boolean;
  entitlementError: string | null;
  isSimulationActive: boolean;
  simulatedPlan: UserPlan | null;
  exitSimulation: () => void;
  refreshSubscription: () => void;
  canUse: (feature: SubscriptionFeatureKey) => boolean;
  canUseOCR: () => boolean;
  canUseAIChat: () => boolean;
  canUseAIAnalysis: () => boolean;
  canUseMonthlyReview: () => boolean;
  canUseInventoryAI: () => boolean;
  canUseHomeInventory: () => boolean;
  canAddFromExpenseToInventory: () => boolean;
  canImportArchive: () => boolean;
  canUseGoogleDriveBackup: () => boolean;
  canUseGoogleDriveRestore: () => boolean;
  checkOcr: () => FeatureAccessCheckResult;
  checkOcrAuthoritative: () => Promise<FeatureAccessCheckResult>;
  consumeOcr: () => ReturnType<typeof consumeOcrUsage>;
  checkAi: (feature?: AiFeatureCategory) => FeatureAccessCheckResult;
  consumeAi: (feature?: AiFeatureCategory) => ReturnType<typeof consumeAiUsage>;
  consumeAiAuthoritative: (
    feature?: AiFeatureCategory,
    metadata?: Record<string, unknown>
  ) => Promise<FeatureAccessCheckResult & { consumed: boolean; requestId?: string }>;
  refundAi: (
    requestId: string,
    feature?: AiFeatureCategory,
    reason?: string
  ) => Promise<boolean>;
  checkHomeInventory: () => FeatureAccessCheckResult;
  checkArchiveImport: () => FeatureAccessCheckResult;
  checkGoogleDrive: (mode?: "backup" | "restore") => FeatureAccessCheckResult;
  startLocalTrial: () => ReturnType<typeof activateLocalTrial>;
}

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

export const SubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const {
    user,
    isLoading: isAuthLoading,
    isProfileLoading,
    profile,
    profileError,
    isAdmin,
    effectiveEntitlement,
    isAdminUnrestricted,
    isSimulationActive,
    simulatedPlan,
    usageStats,
    communityOcrUsage,
    limitsMap,
    runtimeConfig,
    runtimeConfigError,
    exitPlanSimulation,
    consumeFeatureUsageAuthoritative,
    refundFeatureUsageAuthoritative,
    refreshCommunityOcrUsage,
  } = useSupabaseAuth();

  const [snapshot, setSnapshot] = useState<SubscriptionSnapshot>(() =>
    getSubscriptionSnapshot()
  );
  const [analytics, setAnalytics] = useState<UserAnalyticsSummary>(() =>
    getUserLifetimeAnalytics()
  );

  const refreshSubscription = useCallback(() => {
    const uid = userStorage.getActiveUid();
    setSnapshot(getSubscriptionSnapshot(uid));
    setAnalytics(getUserLifetimeAnalytics(uid));
  }, []);

  // Re-sync snapshot immediately whenever authoritative Supabase auth/profile/role/simulation changes
  useEffect(() => {
    refreshSubscription();
  }, [
    user?.id,
    isAuthLoading,
    isProfileLoading,
    profile?.role,
    profile?.plan,
    profile?.subscription_status,
    profileError,
    isAdmin,
    effectiveEntitlement,
    isAdminUnrestricted,
    isSimulationActive,
    simulatedPlan,
    usageStats?.ocr_used,
    usageStats?.ai_requests_used,
    communityOcrUsage,
    limitsMap,
    runtimeConfig.freeCommunityMode,
    runtimeConfig.communityOcrDailyLimit,
    runtimeConfig.communityOcrMonthlyLimit,
    runtimeConfig.ocrEmergencyStop,
    runtimeConfig.communityAiDailyLimit,
    runtimeConfig.communityAiMonthlyLimit,
    runtimeConfig.aiEmergencyStop,
    runtimeConfig.aiRuntimeConfigAvailable,
    runtimeConfig.runtimeConfigAvailable,
    runtimeConfigError,
    refreshSubscription,
  ]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshSubscription();
      }
    };

    window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, refreshSubscription);
    window.addEventListener("budgetflows:account-changed", refreshSubscription);
    window.addEventListener("budgetflows:supabase-logged-out", refreshSubscription);
    window.addEventListener("budgetflows:supabase-usage-updated", refreshSubscription);
    window.addEventListener("homebudget:data-restored", refreshSubscription);
    window.addEventListener("storage", refreshSubscription);
    window.addEventListener("focus", refreshSubscription);
    document.addEventListener("visibilitychange", handleVisibility);

    const intervalId = window.setInterval(refreshSubscription, 60_000);

    return () => {
      window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, refreshSubscription);
      window.removeEventListener("budgetflows:account-changed", refreshSubscription);
      window.removeEventListener("budgetflows:supabase-logged-out", refreshSubscription);
      window.removeEventListener("budgetflows:supabase-usage-updated", refreshSubscription);
      window.removeEventListener("homebudget:data-restored", refreshSubscription);
      window.removeEventListener("storage", refreshSubscription);
      window.removeEventListener("focus", refreshSubscription);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [refreshSubscription]);

  const canUse = useCallback(
    (feature: SubscriptionFeatureKey) => {
      if (snapshot.isAdminUnrestricted) return true;
      if (!PHASE_1_ENFORCE_LIMITS) return true;
      if (snapshot.isEntitlementLoading || snapshot.entitlementError) return false;
      return Boolean(snapshot.entitlements.features[feature]);
    },
    [snapshot]
  );

  const checkOcr = useCallback(() => checkOcrAccess(), []);

  const checkOcrAuthoritative = useCallback(async (): Promise<FeatureAccessCheckResult> => {
    if (!user?.id || isAdminUnrestricted || isSimulationActive) {
      return checkOcrAccess();
    }

    const outcome = await refreshCommunityOcrUsage();
    refreshSubscription();

    if (outcome.error) {
      const current = getSubscriptionSnapshot(userStorage.getActiveUid());
      if (current.isAdminUnrestricted) {
        return checkOcrAccess();
      }
      return {
        allowed: false,
        reason: "entitlement_error",
        messageKey: "subscription.errorEntitlementDesc",
        error: outcome.error,
        plan: current.record.user_plan,
        effectiveEntitlement: current.effectiveEntitlement,
        isAdminUnrestricted: false,
        freeCommunityMode: current.freeCommunityMode,
        used: current.freeCommunityMode
          ? current.communityOcrMonthlyUsed
          : current.record.ocr_used,
        limit: current.entitlements.ocrLimit,
        remaining: 0,
      };
    }

    return checkOcrAccess();
  }, [isAdminUnrestricted, isSimulationActive, refreshCommunityOcrUsage, refreshSubscription, user?.id]);

  const consumeOcr = useCallback(() => {
    const res = consumeOcrUsage();
    refreshSubscription();
    return res;
  }, [refreshSubscription]);

  const checkAi = useCallback(
    (feature: AiFeatureCategory = "ai_chat") => checkAiAccess(feature),
    []
  );

  const consumeAi = useCallback(
    (feature: AiFeatureCategory = "ai_chat") => {
      const res = consumeAiUsage(feature);
      refreshSubscription();
      return res;
    },
    [refreshSubscription]
  );

  const consumeAiAuthoritative = useCallback(
    async (
      feature: AiFeatureCategory = "ai_chat",
      metadata?: Record<string, unknown>
    ): Promise<FeatureAccessCheckResult & { consumed: boolean; requestId?: string }> => {
      const localAccess = checkAiAccess(feature);
      if (!localAccess.allowed) {
        return { ...localAccess, consumed: false };
      }

      if (!user?.id) {
        const res = consumeAiUsage(feature, undefined, new Date(), { metadata });
        refreshSubscription();
        return res;
      }

      const featureName = mapAiCategoryToUsageFeatureName(feature);
      const serverRes = await consumeFeatureUsageAuthoritative(featureName, {
        ...(metadata || {}),
        category: feature,
      });

      refreshSubscription();

      if (!serverRes.enforced) {
        const res = consumeAiUsage(feature, undefined, new Date(), {
          requestId: serverRes.requestId,
          metadata,
        });
        refreshSubscription();
        return res;
      }

      if (!serverRes.allowed) {
        const denialCode = serverRes.denialCode as FeatureAccessCheckResult["denialCode"];
        const isServiceUnavailable = serverRes.reason === "service_unavailable";
        const isGlobal =
          denialCode === "global_daily_limit_reached" ||
          denialCode === "global_monthly_limit_reached";
        return {
          ...localAccess,
          allowed: false,
          consumed: false,
          reason: serverRes.reason || "limit_reached",
          denialCode: denialCode || (isServiceUnavailable ? "ai_config_unavailable" : "no_credits_remaining"),
          messageKey: isServiceUnavailable
            ? "ai.credits.serviceTemporarilyDisabledErr"
            : isGlobal
            ? "ai.credits.globalLimitReachedErr"
            : "ai.credits.noCreditsRemainingErr",
          used: serverRes.usedCredits ?? serverRes.monthlyUsed ?? localAccess.used,
          limit: serverRes.earnedCredits ?? localAccess.limit,
          remaining: 0,
          earnedCredits: serverRes.earnedCredits ?? localAccess.earnedCredits,
          usedCredits: serverRes.usedCredits ?? localAccess.usedCredits,
          availableCredits: 0,
          monthlyMaxCredits: serverRes.monthlyMaxCredits ?? localAccess.monthlyMaxCredits,
          daysInMonth: serverRes.daysInMonth ?? localAccess.daysInMonth,
          dailyCreditRate: serverRes.dailyCreditRate ?? localAccess.dailyCreditRate,
          nextCreditAt: serverRes.nextCreditAt ?? localAccess.nextCreditAt,
          monthlyResetAt: serverRes.monthlyResetAt ?? localAccess.monthlyResetAt,
          dailyUsed: serverRes.dailyUsed ?? localAccess.dailyUsed,
          dailyLimit: serverRes.dailyLimit ?? localAccess.dailyLimit,
          dailyRemaining: 0,
          monthlyUsed: serverRes.monthlyUsed ?? localAccess.monthlyUsed,
          monthlyLimit: serverRes.monthlyLimit ?? localAccess.monthlyLimit,
          monthlyRemaining: 0,
          requestId: serverRes.requestId,
          error: serverRes.error,
        };
      }

      const fresh = checkAiAccess(feature);
      return {
        ...fresh,
        allowed: true,
        consumed: serverRes.consumed,
        requestId: serverRes.requestId,
        earnedCredits: serverRes.earnedCredits ?? fresh.earnedCredits,
        usedCredits: serverRes.usedCredits ?? fresh.usedCredits,
        availableCredits: serverRes.availableCredits ?? fresh.availableCredits,
        monthlyMaxCredits: serverRes.monthlyMaxCredits ?? fresh.monthlyMaxCredits,
        dailyCreditRate: serverRes.dailyCreditRate ?? fresh.dailyCreditRate,
        nextCreditAt: serverRes.nextCreditAt ?? fresh.nextCreditAt,
        monthlyResetAt: serverRes.monthlyResetAt ?? fresh.monthlyResetAt,
        dailyUsed: serverRes.dailyUsed ?? fresh.dailyUsed,
        monthlyUsed: serverRes.monthlyUsed ?? fresh.monthlyUsed,
      };
    },
    [consumeFeatureUsageAuthoritative, refreshSubscription, user?.id]
  );

  const refundAi = useCallback(
    async (
      requestId: string,
      feature: AiFeatureCategory = "ai_chat",
      reason: string = "execution_failed"
    ): Promise<boolean> => {
      if (!requestId) return false;
      if (!user?.id) {
        const res = refundFeatureUsageLocal("ai", requestId, { feature, reason });
        refreshSubscription();
        return res.refunded;
      }
      const featureName = mapAiCategoryToUsageFeatureName(feature);
      const ok = await refundFeatureUsageAuthoritative(featureName, requestId, reason);
      refreshSubscription();
      return ok;
    },
    [refundFeatureUsageAuthoritative, refreshSubscription, user?.id]
  );

  const checkHomeInventory = useCallback(() => checkHomeInventoryAccess(), []);

  const checkArchiveImport = useCallback(() => checkArchiveImportAccess(), []);

  const checkGoogleDrive = useCallback(
    (mode: "backup" | "restore" = "backup") => checkGoogleDriveAccess(mode),
    []
  );

  const startLocalTrial = useCallback(() => {
    const res = activateLocalTrial();
    refreshSubscription();
    return res;
  }, [refreshSubscription]);

  const exitSimulation = useCallback(() => {
    exitPlanSimulation();
    refreshSubscription();
  }, [exitPlanSimulation, refreshSubscription]);

  return (
    <SubscriptionContext.Provider
      value={{
        snapshot,
        analytics,
        effectiveEntitlement: snapshot.effectiveEntitlement,
        isAdminUnrestricted: snapshot.isAdminUnrestricted,
        freeCommunityMode: snapshot.freeCommunityMode,
        communityOcrDailyLimit: snapshot.communityOcrDailyLimit,
        communityOcrLimit: snapshot.communityOcrLimit,
        communityOcrDailyUsed: snapshot.communityOcrDailyUsed,
        communityOcrMonthlyUsed: snapshot.communityOcrMonthlyUsed,
        communityOcrDailyRemaining: snapshot.communityOcrDailyRemaining,
        communityOcrMonthlyRemaining: snapshot.communityOcrMonthlyRemaining,
        communityOcrEarnedCredits: snapshot.communityOcrEarnedCredits,
        communityOcrUsedCredits: snapshot.communityOcrUsedCredits,
        communityOcrAvailableCredits: snapshot.communityOcrAvailableCredits,
        communityOcrMonthlyMaxCredits: snapshot.communityOcrMonthlyMaxCredits,
        communityOcrDaysInMonth: snapshot.communityOcrDaysInMonth,
        communityOcrNextCreditAt: snapshot.communityOcrNextCreditAt,
        communityOcrMonthlyResetAt: snapshot.communityOcrMonthlyResetAt,
        ocrEmergencyStop: snapshot.ocrEmergencyStop,
        communityAiDailyLimit: snapshot.communityAiDailyLimit,
        communityAiLimit: snapshot.communityAiLimit,
        communityAiDailyUsed: snapshot.communityAiDailyUsed,
        communityAiMonthlyUsed: snapshot.communityAiMonthlyUsed,
        communityAiDailyRemaining: snapshot.communityAiDailyRemaining,
        communityAiMonthlyRemaining: snapshot.communityAiMonthlyRemaining,
        communityAiEarnedCredits: snapshot.communityAiEarnedCredits,
        communityAiUsedCredits: snapshot.communityAiUsedCredits,
        communityAiAvailableCredits: snapshot.communityAiAvailableCredits,
        communityAiMonthlyMaxCredits: snapshot.communityAiMonthlyMaxCredits,
        communityAiDaysInMonth: snapshot.communityAiDaysInMonth,
        communityAiNextCreditAt: snapshot.communityAiNextCreditAt,
        communityAiMonthlyResetAt: snapshot.communityAiMonthlyResetAt,
        aiEmergencyStop: snapshot.aiEmergencyStop,
        isEntitlementLoading: snapshot.isEntitlementLoading,
        entitlementError: snapshot.entitlementError,
        isSimulationActive: snapshot.isSimulated,
        simulatedPlan: snapshot.simulatedPlan,
        exitSimulation,
        refreshSubscription,
        canUse,
        canUseOCR: () => canUseOCR(),
        canUseAIChat: () => canUseAIChat(),
        canUseAIAnalysis: () => canUseAIAnalysis(),
        canUseMonthlyReview: () => canUseMonthlyReview(),
        canUseInventoryAI: () => canUseInventoryAI(),
        canUseHomeInventory: () => canUseHomeInventory(),
        canAddFromExpenseToInventory: () => canAddFromExpenseToInventory(),
        canImportArchive: () => canImportArchive(),
        canUseGoogleDriveBackup: () => canUseGoogleDriveBackup(),
        canUseGoogleDriveRestore: () => canUseGoogleDriveRestore(),
        checkOcr,
        checkOcrAuthoritative,
        consumeOcr,
        checkAi,
        consumeAi,
        consumeAiAuthoritative,
        refundAi,
        checkHomeInventory,
        checkArchiveImport,
        checkGoogleDrive,
        startLocalTrial,
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
};

export function useSubscription(): SubscriptionContextValue {
  const ctx = useContext(SubscriptionContext);
  if (ctx) return ctx;

  // Fallback for standalone unit usage without provider
  const snapshot = getSubscriptionSnapshot();
  return {
    snapshot,
    analytics: getUserLifetimeAnalytics(),
    effectiveEntitlement: snapshot.effectiveEntitlement,
    isAdminUnrestricted: snapshot.isAdminUnrestricted,
    freeCommunityMode: snapshot.freeCommunityMode,
    communityOcrDailyLimit: snapshot.communityOcrDailyLimit,
    communityOcrLimit: snapshot.communityOcrLimit,
    communityOcrDailyUsed: snapshot.communityOcrDailyUsed,
    communityOcrMonthlyUsed: snapshot.communityOcrMonthlyUsed,
    communityOcrDailyRemaining: snapshot.communityOcrDailyRemaining,
    communityOcrMonthlyRemaining: snapshot.communityOcrMonthlyRemaining,
    communityOcrEarnedCredits: snapshot.communityOcrEarnedCredits,
    communityOcrUsedCredits: snapshot.communityOcrUsedCredits,
    communityOcrAvailableCredits: snapshot.communityOcrAvailableCredits,
    communityOcrMonthlyMaxCredits: snapshot.communityOcrMonthlyMaxCredits,
    communityOcrDaysInMonth: snapshot.communityOcrDaysInMonth,
    communityOcrNextCreditAt: snapshot.communityOcrNextCreditAt,
    communityOcrMonthlyResetAt: snapshot.communityOcrMonthlyResetAt,
    ocrEmergencyStop: snapshot.ocrEmergencyStop,
    communityAiDailyLimit: snapshot.communityAiDailyLimit,
    communityAiLimit: snapshot.communityAiLimit,
    communityAiDailyUsed: snapshot.communityAiDailyUsed,
    communityAiMonthlyUsed: snapshot.communityAiMonthlyUsed,
    communityAiDailyRemaining: snapshot.communityAiDailyRemaining,
    communityAiMonthlyRemaining: snapshot.communityAiMonthlyRemaining,
    communityAiEarnedCredits: snapshot.communityAiEarnedCredits,
    communityAiUsedCredits: snapshot.communityAiUsedCredits,
    communityAiAvailableCredits: snapshot.communityAiAvailableCredits,
    communityAiMonthlyMaxCredits: snapshot.communityAiMonthlyMaxCredits,
    communityAiDaysInMonth: snapshot.communityAiDaysInMonth,
    communityAiNextCreditAt: snapshot.communityAiNextCreditAt,
    communityAiMonthlyResetAt: snapshot.communityAiMonthlyResetAt,
    aiEmergencyStop: snapshot.aiEmergencyStop,
    isEntitlementLoading: snapshot.isEntitlementLoading,
    entitlementError: snapshot.entitlementError,
    isSimulationActive: snapshot.isSimulated,
    simulatedPlan: snapshot.simulatedPlan,
    exitSimulation: () => {},
    refreshSubscription: () => {},
    canUse: (feature) => canUseFeature(feature),
    canUseOCR: () => canUseOCR(),
    canUseAIChat: () => canUseAIChat(),
    canUseAIAnalysis: () => canUseAIAnalysis(),
    canUseMonthlyReview: () => canUseMonthlyReview(),
    canUseInventoryAI: () => canUseInventoryAI(),
    canUseHomeInventory: () => canUseHomeInventory(),
    canAddFromExpenseToInventory: () => canAddFromExpenseToInventory(),
    canImportArchive: () => canImportArchive(),
    canUseGoogleDriveBackup: () => canUseGoogleDriveBackup(),
    canUseGoogleDriveRestore: () => canUseGoogleDriveRestore(),
    checkOcr: () => checkOcrAccess(),
    checkOcrAuthoritative: async () => checkOcrAccess(),
    consumeOcr: () => consumeOcrUsage(),
    checkAi: (feature = "ai_chat") => checkAiAccess(feature),
    consumeAi: (feature = "ai_chat") => consumeAiUsage(feature),
    consumeAiAuthoritative: async (feature = "ai_chat", metadata) =>
      consumeAiUsage(feature, undefined, new Date(), { metadata }),
    refundAi: async (requestId, feature = "ai_chat", reason) =>
      refundFeatureUsageLocal("ai", requestId, { feature, reason }).refunded,
    checkHomeInventory: () => checkHomeInventoryAccess(),
    checkArchiveImport: () => checkArchiveImportAccess(),
    checkGoogleDrive: (mode = "backup") => checkGoogleDriveAccess(mode),
    startLocalTrial: () => activateLocalTrial(),
  };
}
