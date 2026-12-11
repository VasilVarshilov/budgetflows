import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  AiFeatureCategory,
  FeatureAccessCheckResult,
  SubscriptionFeatureKey,
  SubscriptionSnapshot,
  UserAnalyticsSummary,
} from "@/types/subscription";
import {
  activateLocalTrial,
  checkAiAccess,
  checkArchiveImportAccess,
  checkHomeInventoryAccess,
  checkOcrAccess,
  consumeAiUsage,
  consumeOcrUsage,
  getSubscriptionSnapshot,
  getUserLifetimeAnalytics,
  PHASE_1_ENFORCE_LIMITS,
  SUBSCRIPTION_UPDATED_EVENT,
} from "./subscriptionStorage";
import { userStorage } from "./userStorage";

interface SubscriptionContextValue {
  snapshot: SubscriptionSnapshot;
  analytics: UserAnalyticsSummary;
  refreshSubscription: () => void;
  canUse: (feature: SubscriptionFeatureKey) => boolean;
  checkOcr: () => FeatureAccessCheckResult;
  consumeOcr: () => ReturnType<typeof consumeOcrUsage>;
  checkAi: (feature?: AiFeatureCategory) => FeatureAccessCheckResult;
  consumeAi: (feature?: AiFeatureCategory) => ReturnType<typeof consumeAiUsage>;
  checkHomeInventory: () => FeatureAccessCheckResult;
  checkArchiveImport: () => FeatureAccessCheckResult;
  startLocalTrial: () => ReturnType<typeof activateLocalTrial>;
}

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

export const SubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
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
      if (!PHASE_1_ENFORCE_LIMITS) return true;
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

  const startLocalTrial = useCallback(() => {
    const res = activateLocalTrial();
    refreshSubscription();
    return res;
  }, [refreshSubscription]);

  return (
    <SubscriptionContext.Provider
      value={{
        snapshot,
        analytics,
        refreshSubscription,
        canUse,
        checkOcr,
        consumeOcr,
        checkAi,
        consumeAi,
        checkHomeInventory,
        checkArchiveImport,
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
    refreshSubscription: () => {},
    canUse: (feature) =>
      !PHASE_1_ENFORCE_LIMITS ||
      Boolean(getSubscriptionSnapshot().entitlements.features[feature]),
    checkOcr: () => checkOcrAccess(),
    consumeOcr: () => consumeOcrUsage(),
    checkAi: (feature = "ai_chat") => checkAiAccess(feature),
    consumeAi: (feature = "ai_chat") => consumeAiUsage(feature),
    checkHomeInventory: () => checkHomeInventoryAccess(),
    checkArchiveImport: () => checkArchiveImportAccess(),
    startLocalTrial: () => activateLocalTrial(),
  };
}
