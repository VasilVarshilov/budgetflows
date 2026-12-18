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
  PHASE_1_ENFORCE_LIMITS,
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
  consumeOcr: () => ReturnType<typeof consumeOcrUsage>;
  checkAi: (feature?: AiFeatureCategory) => FeatureAccessCheckResult;
  consumeAi: (feature?: AiFeatureCategory) => ReturnType<typeof consumeAiUsage>;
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
        consumeOcr,
        checkAi,
        consumeAi,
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
    consumeOcr: () => consumeOcrUsage(),
    checkAi: (feature = "ai_chat") => checkAiAccess(feature),
    consumeAi: (feature = "ai_chat") => consumeAiUsage(feature),
    checkHomeInventory: () => checkHomeInventoryAccess(),
    checkArchiveImport: () => checkArchiveImportAccess(),
    checkGoogleDrive: (mode = "backup") => checkGoogleDriveAccess(mode),
    startLocalTrial: () => activateLocalTrial(),
  };
}
