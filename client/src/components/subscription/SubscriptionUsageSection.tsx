import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  FileText,
  Gauge,
  Globe,
  History,
  Loader2,
  ScanLine,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  UserCog,
  Zap,
} from "lucide-react";
import { useI18n, getIntlLocale, type SupportedLanguage } from "@/i18n";
import { useSubscription } from "@/utils/subscriptionContext";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import { UserPlan } from "@/types/subscription";
import { AccountDeletionCard } from "./AccountDeletionCard";
import {
  CURRENT_TERMS_VERSION,
  LEGAL_LAST_UPDATED_DATE,
  type LegalDocKind,
} from "@/components/legal/legalTypes";

export type SettingsSubTab = "subscription" | "account" | "legal";

interface SubscriptionUsageSectionProps {
  initialSection?: SettingsSubTab;
  onSectionChange?: (section: SettingsSubTab) => void;
  onOpenLegal?: (doc: LegalDocKind) => void;
}

function formatShortLocaleDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function getProgressPercent(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

function getProgressBarColor(used: number, limit: number, defaultColor: string): string {
  if (limit <= 0) return "bg-slate-300 dark:bg-slate-700";
  const ratio = used / limit;
  if (ratio >= 1) return "bg-amber-500 dark:bg-amber-400";
  if (ratio >= 0.8) return "bg-amber-500 dark:bg-amber-400";
  return defaultColor;
}

export const SubscriptionUsageSection: React.FC<SubscriptionUsageSectionProps> = ({
  initialSection = "subscription",
  onSectionChange,
  onOpenLegal,
}) => {
  const { t, language, setLanguage, options } = useI18n();
  const [activeSection, setActiveSection] = useState<SettingsSubTab>(initialSection);
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Record<SettingsSubTab, HTMLButtonElement | null>>({
    subscription: null,
    account: null,
    legal: null,
  });

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    const container = tablistRef.current;
    const activeBtn = tabButtonRefs.current[activeSection];
    if (!container || !activeBtn || container.scrollWidth <= container.clientWidth) {
      return;
    }
    const btnLeft = activeBtn.offsetLeft;
    const btnRight = btnLeft + activeBtn.offsetWidth;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;
    if (btnLeft < viewLeft) {
      container.scrollLeft = Math.max(0, btnLeft - 4);
    } else if (btnRight > viewRight) {
      container.scrollLeft = btnRight - container.clientWidth + 4;
    }
  }, [activeSection]);

  const handleSwitchSection = (next: SettingsSubTab) => {
    setActiveSection(next);
    onSectionChange?.(next);
  };

  const handleOpenLegalDoc = (doc: LegalDocKind) => {
    if (onOpenLegal) {
      onOpenLegal(doc);
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("budgetflows:open-legal", { detail: { doc } })
      );
    }
  };
  const {
    snapshot,
    analytics,
    isAdminUnrestricted,
    freeCommunityMode,
    communityOcrDailyLimit,
    communityOcrLimit,
    communityOcrDailyUsed,
    communityOcrMonthlyUsed,
    communityOcrEarnedCredits,
    communityOcrUsedCredits,
    communityOcrAvailableCredits,
    communityOcrMonthlyMaxCredits,
    communityOcrDaysInMonth,
    communityOcrNextCreditAt,
    communityOcrMonthlyResetAt,
    ocrEmergencyStop,
    communityAiDailyLimit,
    communityAiLimit,
    communityAiDailyUsed,
    communityAiMonthlyUsed,
    communityAiEarnedCredits,
    communityAiUsedCredits,
    communityAiAvailableCredits,
    communityAiMonthlyMaxCredits,
    communityAiDaysInMonth,
    communityAiNextCreditAt,
    communityAiMonthlyResetAt,
    aiEmergencyStop,
    isEntitlementLoading,
    entitlementError,
    isSimulationActive,
    simulatedPlan,
    exitSimulation,
    startLocalTrial,
    refreshSubscription,
  } = useSubscription();
  const {
    user: supabaseUser,
    usageStats,
    limitsMap,
    effectivePlanState,
    upgradeRequests,
    requestPlanUpgrade,
    startFreeTrial,
    refreshAccountState,
  } = useSupabaseAuth();

  const [submittingUpgradePlan, setSubmittingUpgradePlan] = useState<
    "PLUS" | "PREMIUM" | null
  >(null);
  const [startingTrial, setStartingTrial] = useState(false);
  const [isRetryingEntitlement, setIsRetryingEntitlement] = useState(false);
  const [upgradeBanner, setUpgradeBanner] = useState<{
    type: "success" | "error";
    message: string;
    plan?: "PLUS" | "PREMIUM";
  } | null>(null);

  const locale = getIntlLocale(language);

  // Use authoritative snapshot plan/entitlements (which reflects live Supabase + Admin Simulation cleanly)
  const isAuthenticated = Boolean(supabaseUser);
  const isCommunityEdition = freeCommunityMode && !isSimulationActive;
  const currentPlan: UserPlan = snapshot.record.user_plan;

  const activeLimitRow = limitsMap[currentPlan];
  const ocrDailyLimit = isAdminUnrestricted
    ? Number.POSITIVE_INFINITY
    : isCommunityEdition
    ? (communityOcrDailyLimit !== null && communityOcrDailyLimit >= 1 ? communityOcrDailyLimit : 0)
    : Number.POSITIVE_INFINITY;
  const ocrDailyUsed = isCommunityEdition ? communityOcrDailyUsed : 0;
  const ocrMonthlyMaxCredits = isCommunityEdition
    ? communityOcrMonthlyMaxCredits ??
      communityOcrDaysInMonth ??
      (communityOcrLimit !== null && communityOcrLimit >= 1 ? communityOcrLimit : 0)
    : 0;
  const ocrEarnedCredits = isCommunityEdition
    ? Math.max(0, communityOcrEarnedCredits ?? 0)
    : 0;
  const ocrLimit = isAdminUnrestricted
    ? Number.POSITIVE_INFINITY
    : isCommunityEdition
    ? ocrMonthlyMaxCredits
    : activeLimitRow?.ocr_limit ?? snapshot.ocrLimit;
  const aiDailyLimit = isAdminUnrestricted
    ? Number.POSITIVE_INFINITY
    : isCommunityEdition
    ? communityAiDailyLimit !== null && communityAiDailyLimit >= 1
      ? communityAiDailyLimit
      : 0
    : Number.POSITIVE_INFINITY;
  const aiDailyUsed = isCommunityEdition ? communityAiDailyUsed : 0;
  const aiMonthlyMaxCredits = isCommunityEdition
    ? communityAiMonthlyMaxCredits ??
      (communityAiDaysInMonth !== null && Number.isFinite(aiDailyLimit) && aiDailyLimit > 0
        ? communityAiDaysInMonth * aiDailyLimit
        : null) ??
      (communityAiLimit !== null && communityAiLimit >= 1 ? communityAiLimit : 0)
    : 0;
  const aiEarnedCredits = isCommunityEdition
    ? Math.max(0, communityAiEarnedCredits ?? 0)
    : 0;
  const aiLimit = isAdminUnrestricted
    ? Number.POSITIVE_INFINITY
    : isCommunityEdition
    ? aiMonthlyMaxCredits
    : activeLimitRow?.ai_limit ?? snapshot.aiLimit;

  const ocrUsed = isCommunityEdition
    ? Math.max(communityOcrUsedCredits, communityOcrMonthlyUsed)
    : isAuthenticated
    ? usageStats?.ocr_used ?? snapshot.record.ocr_used
    : snapshot.record.ocr_used;
  const ocrAvailableCredits = isCommunityEdition
    ? Math.max(
        0,
        communityOcrAvailableCredits ?? Math.max(0, ocrEarnedCredits - ocrUsed)
      )
    : Math.max(0, ocrLimit - ocrUsed);
  const isOcrBalanceLoading =
    isCommunityEdition &&
    !isAdminUnrestricted &&
    (isEntitlementLoading || (!entitlementError && communityOcrEarnedCredits === null));
  const showOcrBalanceUnavailable =
    isCommunityEdition &&
    !isAdminUnrestricted &&
    Boolean(entitlementError) &&
    communityOcrEarnedCredits === null;
  const aiUsed = isCommunityEdition
    ? Math.max(communityAiUsedCredits, communityAiMonthlyUsed)
    : isAuthenticated
    ? usageStats?.ai_requests_used ?? snapshot.record.ai_requests_used
    : snapshot.record.ai_requests_used;
  const aiAvailableCredits = isCommunityEdition
    ? Math.max(
        0,
        communityAiAvailableCredits ?? Math.max(0, aiEarnedCredits - aiUsed)
      )
    : Math.max(0, aiLimit - aiUsed);

  const trialDaysRemaining = snapshot.trialDaysRemaining;
  const trialUsed = snapshot.trialUsed;
  const canStartTrial = !isAdminUnrestricted && !isCommunityEdition && snapshot.canStartTrial;
  const isTrialActive = !isAdminUnrestricted && !isCommunityEdition && snapshot.isTrialActive;
  const isTrialExpired = !isAdminUnrestricted && !isCommunityEdition && snapshot.isTrialExpired;

  const trialEndDateIso = isAuthenticated
    ? effectivePlanState.trialEndDate
    : snapshot.record.trial_end_date;
  const usageResetDateIso = isAuthenticated
    ? usageStats?.usage_reset_date || trialEndDateIso
    : snapshot.record.usage_reset_date;

  const formattedResetDate = formatShortLocaleDate(usageResetDateIso, locale);
  const formattedTrialEndDate = formatShortLocaleDate(trialEndDateIso, locale);
  const formattedNextCreditDate = formatShortLocaleDate(
    communityOcrNextCreditAt || communityAiNextCreditAt,
    locale
  );
  const formattedMonthlyResetDate = formatShortLocaleDate(
    communityOcrMonthlyResetAt || communityAiMonthlyResetAt,
    locale
  );

  const ocrPercent = isAdminUnrestricted
    ? 100
    : isCommunityEdition
    ? getProgressPercent(ocrUsed, ocrEarnedCredits)
    : getProgressPercent(ocrUsed, ocrLimit);
  const aiPercent = isAdminUnrestricted
    ? 100
    : isCommunityEdition
    ? getProgressPercent(aiUsed, aiEarnedCredits)
    : getProgressPercent(aiUsed, aiLimit);

  const pendingPlusRequest = upgradeRequests.some(
    (req) =>
      (String(req.requested_plan).toUpperCase() === "PLUS" ||
        String(req.requested_plan).toUpperCase() === "PRO") &&
      req.status === "PENDING"
  );
  const pendingPremiumRequest = upgradeRequests.some(
    (req) => String(req.requested_plan).toUpperCase() === "PREMIUM" && req.status === "PENDING"
  );

  const handleRequestUpgrade = async (targetPlan: "PLUS" | "PREMIUM") => {
    setUpgradeBanner(null);
    setSubmittingUpgradePlan(targetPlan);
    try {
      const result = await requestPlanUpgrade(targetPlan);
      if (result.success) {
        setUpgradeBanner({
          type: "success",
          plan: targetPlan,
          message: t("subscription.requestSubmittedDesc", {
            plan: t(`subscription.plans.${targetPlan}.name`),
          }),
        });
      } else if (result.error !== "AUTH_REQUIRED") {
        setUpgradeBanner({
          type: "error",
          message: result.error || t("auth.genericError"),
        });
      }
    } finally {
      setSubmittingUpgradePlan(null);
    }
  };

  const handleActivateTrial = async () => {
    setUpgradeBanner(null);
    setStartingTrial(true);
    try {
      if (isAuthenticated) {
        const res = await startFreeTrial();
        if (res.success) {
          refreshSubscription();
          setUpgradeBanner({
            type: "success",
            message: t("subscription.trialActiveTitle"),
          });
        } else if (res.error !== "AUTH_REQUIRED") {
          setUpgradeBanner({
            type: "error",
            message: res.error || t("subscription.trialPrompt.alreadyUsedNotice"),
          });
        }
      } else {
        const res = startLocalTrial();
        if (res.success) {
          setUpgradeBanner({
            type: "success",
            message: t("subscription.trialActiveTitle"),
          });
        } else {
          setUpgradeBanner({
            type: "error",
            message: res.error || t("subscription.trialPrompt.alreadyUsedNotice"),
          });
        }
      }
    } finally {
      setStartingTrial(false);
    }
  };

  const planBadgeStyles: Record<UserPlan, string> = {
    TRIAL:
      "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/70",
    BASIC:
      "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700",
    PLUS:
      "bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800/70",
    PREMIUM:
      "bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 border-purple-200 dark:border-purple-800/70",
  };

  const basicEnabledFeatures = [
    t("subscription.features.expensesIncome"),
    t("subscription.features.savingsBudgets"),
    t("subscription.features.calendarReports"),
    t("subscription.features.shoppingChecklist"),
    t("subscription.features.supabaseCloudSync"),
    t("subscription.features.archiveBackupStats"),
  ];

  const paidFeatureList = (ocrCap: number, aiCap: number, isPremium: boolean) => [
    t("subscription.features.everythingInBasic"),
    t("subscription.features.ocrMonthlyQuota", { count: ocrCap }),
    t("subscription.features.aiMonthlyQuota", { count: aiCap }),
    t("subscription.features.aiChatAnalysisReview"),
    ...(isPremium
      ? [
          t("subscription.features.homeInventory"),
          t("subscription.features.inventoryTracking"),
          t("subscription.features.addItemsFromExpenses"),
          t("subscription.features.inventoryAiFeature"),
          t("subscription.features.inventoryInsights"),
          t("subscription.features.inventoryAnalytics"),
          t("subscription.features.googleDriveBackupRestore"),
          t("subscription.features.backupRecovery"),
          t("subscription.features.archiveImport"),
          t("subscription.features.futureAiPriority"),
        ]
      : []),
  ];

  const plusLimits = limitsMap.PLUS;
  const premiumLimits = limitsMap.PREMIUM;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Settings & Plan Header */}
      <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Settings className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t("subscription.settingsBreadcrumb")}
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {t("subscription.screenTitle")}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {isCommunityEdition
                  ? t("subscription.freeCommunitySubtitle")
                  : t("subscription.screenSubtitle")}
              </p>
            </div>
          </div>

          {isAdminUnrestricted ? (
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl border border-violet-200 dark:border-violet-800/80 bg-violet-50 dark:bg-violet-950/50 text-violet-900 dark:text-violet-200 text-xs font-bold whitespace-nowrap">
                <ShieldCheck className="w-4 h-4 shrink-0 text-violet-600 dark:text-violet-300" />
                <span>
                  {t("subscription.adminUnrestrictedBadge")} · {t("subscription.unlimitedAccess")}
                </span>
              </div>
            </div>
          ) : isEntitlementLoading ? (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 self-start sm:self-center shrink-0 whitespace-nowrap">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{t("subscription.loadingEntitlementTitle")}</span>
            </div>
          ) : isCommunityEdition ? null : (
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl border text-xs font-bold self-start sm:self-center shrink-0 whitespace-nowrap ${planBadgeStyles[currentPlan]}`}
            >
              {currentPlan === "PREMIUM" || currentPlan === "PLUS" ? (
                <Crown className="w-4 h-4 shrink-0" />
              ) : currentPlan === "TRIAL" ? (
                <Clock className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span>
                {t("subscription.currentPlanLabel")}: {t(`subscription.plans.${currentPlan}.name`)}
                {isSimulationActive && simulatedPlan ? ` (${t("subscription.simulationBannerTitle")})` : ""}
              </span>
            </div>
          )}
        </div>

        {/* Profile Hydration Error Notice */}
        {!isAdminUnrestricted && entitlementError && (
          <div
            role="alert"
            className="mt-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-100">
                  {t("subscription.errorEntitlementTitle")}
                </p>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5 break-words">
                  {t("subscription.errorEntitlementDesc")}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isRetryingEntitlement}
              onClick={async () => {
                if (isRetryingEntitlement) return;
                setIsRetryingEntitlement(true);
                try {
                  await refreshAccountState();
                } finally {
                  setIsRetryingEntitlement(false);
                }
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {isRetryingEntitlement && (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              )}
              <span>{t("subscription.retryBtn")}</span>
            </button>
          </div>
        )}

        {/* Active Admin Unrestricted Access Callout */}
        {isAdminUnrestricted && (
          <div className="mt-4 rounded-2xl bg-violet-50/80 dark:bg-violet-950/35 border border-violet-200/90 dark:border-violet-800/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-violet-950 dark:text-violet-100">
                  {t("subscription.adminUnrestrictedBadge")} — {t("subscription.unlimitedAccess")}
                </p>
                <p className="text-xs text-violet-800 dark:text-violet-300 mt-0.5">
                  {t("subscription.adminUnrestrictedDesc")} ({t("subscription.planLabel")}:{" "}
                  {t(`subscription.plans.${currentPlan}.name`)})
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Active Simulation Notice */}
        {isSimulationActive && simulatedPlan && (
          <div className="mt-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100">
                {t("subscription.simulationBannerTitle")}
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                {t("subscription.simulationBannerDesc", { plan: simulatedPlan })}
              </p>
            </div>
            <button
              type="button"
              onClick={exitSimulation}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              {t("subscription.exitSimulationBtn")}
            </button>
          </div>
        )}

        {/* Emergency OCR / AI Notices */}
        {isCommunityEdition && ocrEmergencyStop && (
          <div className="mt-4">
            <div
              role="alert"
              className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3.5 sm:p-4 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                {t("ocr.serviceTemporarilyDisabledErr")}
              </p>
            </div>
          </div>
        )}
        {aiEmergencyStop && (
          <div className="mt-4">
            <div
              role="alert"
              className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3.5 sm:p-4 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                {t("ai.credits.serviceTemporarilyDisabledErr")}
              </p>
            </div>
          </div>
        )}

        {/* Active Trial / Opt-In Trial CTA / Expired Trial Notice & Summary Pills (hidden in Community Mode unless Admin Simulation is active) */}
        {(!freeCommunityMode || isSimulationActive) && (
          <>
            {isTrialActive && (
              <div className="mt-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100">
                      {t("subscription.trialActiveTitle")}
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                      {t("subscription.trialEndDateLabel")}: {formattedTrialEndDate}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums shrink-0 self-start sm:self-center whitespace-nowrap">
                  <Clock className="w-3.5 h-3.5" />
                  {trialDaysRemaining === 1
                    ? t("subscription.daysRemainingSingular", { count: trialDaysRemaining })
                    : t("subscription.daysRemainingPlural", { count: trialDaysRemaining })}
                </span>
              </div>
            )}

            {!isTrialActive && currentPlan === "BASIC" && canStartTrial && !trialUsed && (
              <div className="mt-4 rounded-2xl bg-indigo-50/90 dark:bg-indigo-950/35 border border-indigo-200/90 dark:border-indigo-800/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-indigo-950 dark:text-indigo-100">
                      {t("subscription.trialPrompt.subtitle")}
                    </p>
                    <p className="text-xs text-indigo-800/90 dark:text-indigo-300 mt-0.5">
                      {t("subscription.trialPrompt.itemOcr")} · {t("subscription.trialPrompt.itemAiChat")} ·{" "}
                      {t("subscription.trialPrompt.itemAiAnalysis")} ·{" "}
                      {t("subscription.trialPrompt.itemHomeInventory")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={startingTrial}
                  onClick={handleActivateTrial}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-60"
                >
                  {startingTrial ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {startingTrial
                      ? t("subscription.trialPrompt.activatingBtn")
                      : t("subscription.trialPrompt.startTrialBtn")}
                  </span>
                </button>
              </div>
            )}

            {!isTrialActive && currentPlan === "BASIC" && (isTrialExpired || trialUsed) && (
              <div className="mt-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 sm:p-4 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t("subscription.trialEndedNotice")}
                </p>
              </div>
            )}

            <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
              {t("subscription.analyticsTrackedNotice")}
            </p>

            {/* Subscription Status & 7-Day Trial Eligibility Summary Pills */}
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t("subscription.statusLabel")}
                </span>
                <span className="font-extrabold text-slate-900 dark:text-white">
                  {isAdminUnrestricted
                    ? t("subscription.adminUnrestrictedBadge")
                    : String(effectivePlanState.subscriptionStatus || "ACTIVE").toUpperCase()}
                </span>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t("subscription.trialEligibilityLabel")}
                </span>
                <span className="font-extrabold text-slate-900 dark:text-white">
                  {isAdminUnrestricted
                    ? t("subscription.unlimitedAccess")
                    : isTrialActive
                    ? t("subscription.trialActiveBadge")
                    : canStartTrial && !trialUsed
                    ? t("subscription.trialEligibleValue")
                    : t("subscription.trialUsedValue")}
                </span>
              </div>
            </div>
          </>
        )}

        {/* Settings Sub-Navigation Tabs */}
        <div
          ref={tablistRef}
          role="tablist"
          aria-label={t("subscription.screenTitle")}
          className="mt-4 flex items-stretch gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 overflow-x-auto overscroll-x-contain max-w-full sm:grid sm:grid-cols-3"
        >
          <button
            ref={(el) => {
              tabButtonRefs.current.subscription = el;
            }}
            type="button"
            role="tab"
            aria-selected={activeSection === "subscription"}
            onClick={() => handleSwitchSection("subscription")}
            className={`flex-1 min-w-[108px] sm:min-w-0 min-h-[44px] sm:min-h-[40px] px-2 sm:px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold leading-tight inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center transition-all cursor-pointer ${
              activeSection === "subscription"
                ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300 shadow-2xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            {isCommunityEdition ? (
              <Gauge className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Crown className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="whitespace-normal break-words">{t("subscription.tabSubscription")}</span>
          </button>

          <button
            ref={(el) => {
              tabButtonRefs.current.account = el;
            }}
            type="button"
            role="tab"
            aria-selected={activeSection === "account"}
            onClick={() => handleSwitchSection("account")}
            className={`flex-1 min-w-[108px] sm:min-w-0 min-h-[44px] sm:min-h-[40px] px-2 sm:px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold leading-tight inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center transition-all cursor-pointer ${
              activeSection === "account"
                ? "bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-300 shadow-2xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <UserCog className="w-3.5 h-3.5 shrink-0" />
            <span className="whitespace-normal break-words">{t("subscription.tabAccount")}</span>
          </button>

          <button
            ref={(el) => {
              tabButtonRefs.current.legal = el;
            }}
            type="button"
            role="tab"
            aria-selected={activeSection === "legal"}
            onClick={() => handleSwitchSection("legal")}
            className={`flex-1 min-w-[108px] sm:min-w-0 min-h-[44px] sm:min-h-[40px] px-2 sm:px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold leading-tight inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center transition-all cursor-pointer ${
              activeSection === "legal"
                ? "bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-300 shadow-2xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span className="whitespace-normal break-words">{t("subscription.tabLegal")}</span>
          </button>
        </div>
      </div>

      {activeSection === "account" ? (
        <AccountDeletionCard onOpenLegal={handleOpenLegalDoc} />
      ) : activeSection === "legal" ? (
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 sm:p-6 shadow-xs space-y-4 animate-in fade-in duration-200">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {t("legal.settingsSectionTitle")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t("legal.settingsSectionSubtitle")}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => handleOpenLegalDoc("privacy")}
              className="text-left p-4 rounded-2xl bg-slate-50 hover:bg-slate-100/90 dark:bg-slate-800/50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>{t("legal.privacyPolicy")}</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-400">
                  {LEGAL_LAST_UPDATED_DATE}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t("legal.privacyCardDesc")}
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleOpenLegalDoc("terms")}
              className="text-left p-4 rounded-2xl bg-slate-50 hover:bg-slate-100/90 dark:bg-slate-800/50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-indigo-700 dark:text-indigo-300">
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>{t("legal.termsOfService")}</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-400">
                  {CURRENT_TERMS_VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t("legal.termsCardDesc")}
              </p>
            </button>
          </div>
        </div>
      ) : (
        <>

      {/* Upgrade Request Confirmation / Error */}
      {upgradeBanner && (
        <div
          role={upgradeBanner.type === "error" ? "alert" : "status"}
          className={`rounded-2xl border p-4 flex items-start gap-3 ${
            upgradeBanner.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-100"
              : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-100"
          }`}
        >
          {upgradeBanner.type === "success" ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            {upgradeBanner.type === "success" && (
              <p className="text-sm font-extrabold">{t("subscription.requestSubmittedTitle")}</p>
            )}
            <p className="text-xs mt-0.5 leading-relaxed">{upgradeBanner.message}</p>
          </div>
        </div>
      )}

      {/* Language Selection Setting */}
      <div
        id="settings-language-card"
        className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-100 dark:border-sky-900/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
            <Globe className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <label
              htmlFor="settings-language-select"
              className="block text-sm font-bold text-slate-900 dark:text-white"
            >
              {t("language.label")}
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t("language.settingsDesc")}
            </p>
          </div>
        </div>
        <select
          id="settings-language-select"
          value={language}
          onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
          aria-label={t("language.label")}
          className="min-h-[44px] w-full sm:w-auto sm:min-w-[210px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 cursor-pointer shrink-0"
        >
          {options.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.code.toUpperCase()} — {opt.nativeName}
            </option>
          ))}
        </select>
      </div>

      {/* Live Usage Meters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* OCR Usage Card */}
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <ScanLine className="w-4 h-4" />
              </div>
              <span className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 truncate">
                {t("subscription.ocrUsedLabel")}
              </span>
            </div>
            {isAdminUnrestricted ? (
              <span className="text-xs sm:text-sm font-extrabold text-violet-700 dark:text-violet-300 shrink-0">
                {t("subscription.unlimitedAccess")}
              </span>
            ) : !isCommunityEdition ? (
              <span className="text-base sm:text-lg font-black text-slate-900 dark:text-white tabular-nums shrink-0">
                {ocrUsed} / {ocrLimit}
              </span>
            ) : isOcrBalanceLoading ? (
              <Loader2
                className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0"
                aria-label={t("subscription.loadingEntitlementDesc")}
              />
            ) : showOcrBalanceUnavailable ? (
              <span className="text-sm sm:text-base font-black text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                —
              </span>
            ) : (
              <span className="text-sm sm:text-base font-black text-blue-700 dark:text-blue-300 tabular-nums shrink-0">
                {ocrAvailableCredits} {t("subscription.creditsAvailableShort")}
              </span>
            )}
          </div>

          {isCommunityEdition && !isAdminUnrestricted ? (
            <div className="space-y-2.5">
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                    ocrUsed,
                    ocrEarnedCredits,
                    "bg-blue-600 dark:bg-blue-500"
                  )}`}
                  style={{
                    width: `${
                      !isOcrBalanceLoading &&
                      !showOcrBalanceUnavailable &&
                      ocrEarnedCredits > 0
                        ? ocrPercent
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="space-y-1.5 text-[11px] pt-0.5">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{t("subscription.creditsEarnedThisMonth")}</span>
                  <span className="tabular-nums font-extrabold text-slate-900 dark:text-white">
                    {isOcrBalanceLoading || showOcrBalanceUnavailable
                      ? "—"
                      : `${ocrEarnedCredits} / ${ocrMonthlyMaxCredits}`}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{t("subscription.creditsUsedThisMonth")}</span>
                  <span className="tabular-nums font-extrabold text-slate-900 dark:text-white">
                    {isOcrBalanceLoading || showOcrBalanceUnavailable ? "—" : ocrUsed}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{t("subscription.creditsAvailableNow")}</span>
                  <span
                    className={`tabular-nums font-extrabold ${
                      isOcrBalanceLoading || showOcrBalanceUnavailable
                        ? "text-slate-400 dark:text-slate-500"
                        : ocrAvailableCredits > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {isOcrBalanceLoading || showOcrBalanceUnavailable
                      ? "—"
                      : ocrAvailableCredits}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isAdminUnrestricted
                    ? "bg-violet-600 dark:bg-violet-500"
                    : getProgressBarColor(ocrUsed, ocrLimit, "bg-blue-600 dark:bg-blue-500")
                }`}
                style={{ width: `${isAdminUnrestricted || ocrLimit > 0 ? ocrPercent : 0}%` }}
              />
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isAdminUnrestricted
              ? t("subscription.recordedUsageLabel", { count: ocrUsed })
              : isCommunityEdition
              ? t("subscription.accumulatingOcrCreditsHint", {
                  daily: Number.isFinite(ocrDailyLimit) && ocrDailyLimit > 0 ? ocrDailyLimit : 1,
                  max: ocrMonthlyMaxCredits,
                })
              : currentPlan === "TRIAL"
              ? t("subscription.trialQuotaWindow")
              : t("subscription.monthlyQuotaWindow")}
          </p>
        </div>

        {/* AI Requests Card */}
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <span className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 truncate">
                {t("subscription.aiRequestsLabel")}
              </span>
            </div>
            {isAdminUnrestricted ? (
              <span className="text-xs sm:text-sm font-extrabold text-violet-700 dark:text-violet-300 shrink-0">
                {t("subscription.unlimitedAccess")}
              </span>
            ) : !isCommunityEdition ? (
              <span className="text-base sm:text-lg font-black text-slate-900 dark:text-white tabular-nums shrink-0">
                {aiUsed} / {aiLimit}
              </span>
            ) : (
              <span
                className={`text-sm sm:text-base font-black tabular-nums shrink-0 ${
                  aiAvailableCredits > 0
                    ? "text-indigo-700 dark:text-indigo-300"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {aiAvailableCredits} {t("subscription.creditsAvailableShort")}
              </span>
            )}
          </div>

          {isCommunityEdition && !isAdminUnrestricted ? (
            <div className="space-y-2.5">
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                    aiUsed,
                    aiEarnedCredits,
                    "bg-indigo-600 dark:bg-indigo-500"
                  )}`}
                  style={{ width: `${aiEarnedCredits > 0 ? aiPercent : 0}%` }}
                />
              </div>
              <div className="space-y-1.5 text-[11px] pt-0.5">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{t("subscription.creditsEarnedThisMonth")}</span>
                  <span className="tabular-nums font-extrabold text-slate-900 dark:text-white">
                    {aiEarnedCredits} / {aiMonthlyMaxCredits}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{t("subscription.creditsUsedThisMonth")}</span>
                  <span className="tabular-nums font-extrabold text-slate-900 dark:text-white">
                    {aiUsed}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{t("subscription.creditsAvailableNow")}</span>
                  <span
                    className={`tabular-nums font-extrabold ${
                      aiAvailableCredits > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {aiAvailableCredits}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isAdminUnrestricted
                    ? "bg-violet-600 dark:bg-violet-500"
                    : getProgressBarColor(aiUsed, aiLimit, "bg-indigo-600 dark:bg-indigo-500")
                }`}
                style={{
                  width: `${isAdminUnrestricted || aiLimit > 0 ? aiPercent : 0}%`,
                }}
              />
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isAdminUnrestricted
              ? t("subscription.recordedUsageLabel", { count: aiUsed })
              : isCommunityEdition
              ? `${t("ai.credits.accumulatingHint", {
                  daily: Number.isFinite(aiDailyLimit) && aiDailyLimit > 0 ? aiDailyLimit : 2,
                  max: aiMonthlyMaxCredits,
                })} ${t("ai.credits.sharedPoolHint")}`
              : currentPlan === "TRIAL"
              ? t("subscription.trialQuotaWindow")
              : t("subscription.monthlyQuotaWindow")}
          </p>
        </div>

        {/* Usage Reset & Schedule Dates Card */}
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 shadow-xs flex flex-col justify-between space-y-3">
          {isCommunityEdition ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <span className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 truncate">
                  {t("subscription.creditScheduleTitle")}
                </span>
              </div>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                  <span className="truncate">{t("subscription.nextCreditAvailability")}</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {formattedNextCreditDate} · 00:00 UTC
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                  <span className="truncate">{t("subscription.monthlyResetDate")}</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {formattedMonthlyResetDate} · 00:00 UTC
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <span className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 truncate">
                  {t("subscription.usageResetLabel")}
                </span>
              </div>
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0 text-right">
                {formattedResetDate}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
            <div className="min-w-0">
              <span className="text-slate-400 dark:text-slate-500 block truncate">
                {isCommunityEdition
                  ? t("subscription.scansTodayUtcLabel")
                  : t("subscription.lifetimeOcrLabel")}
              </span>
              <span className="font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                {isCommunityEdition
                  ? ocrDailyUsed
                  : isAuthenticated
                  ? usageStats?.ocr_used ?? 0
                  : analytics.total_ocr_usage}
              </span>
            </div>
            <div className="min-w-0 text-right">
              <span className="text-slate-400 dark:text-slate-500 block truncate">
                {isCommunityEdition
                  ? t("ai.credits.usedTodayUtcLabel")
                  : t("subscription.lifetimeAiLabel")}
              </span>
              <span className="font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                {isCommunityEdition
                  ? aiDailyUsed
                  : isAuthenticated
                  ? usageStats?.ai_requests_used ?? 0
                  : analytics.total_ai_requests}
              </span>
            </div>
          </div>

          {isTrialActive && (
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
              {t("subscription.trialRemainingLabel")}:{" "}
              {trialDaysRemaining === 1
                ? t("subscription.daysRemainingSingular", { count: trialDaysRemaining })
                : t("subscription.daysRemainingPlural", { count: trialDaysRemaining })}
            </p>
          )}
        </div>
      </div>

      {/* Plans & Upgrade Requests (hidden during Free Community Mode unless Admin Simulation is active) */}
      {(!freeCommunityMode || isSimulationActive) && (
        <>
      <div className="space-y-3">
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
            {t("subscription.plansSectionTitle")}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("subscription.plansSectionSubtitle")}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* BASIC */}
          <div
            className={`rounded-3xl bg-white dark:bg-[#16181d] border p-5 shadow-xs flex flex-col justify-between space-y-5 ${
              currentPlan === "BASIC"
                ? "border-slate-900 dark:border-slate-300 ring-1 ring-slate-900/10 dark:ring-slate-300/20"
                : "border-slate-200/90 dark:border-slate-800/90"
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {t("subscription.plans.BASIC.name")}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {t("subscription.plans.BASIC.tagline")}
                  </p>
                </div>
                {currentPlan === "BASIC" && (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 shrink-0">
                    {t("subscription.activeBadge")}
                  </span>
                )}
              </div>

              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 tabular-nums">
                {limitsMap.BASIC.ocr_limit} OCR · {limitsMap.BASIC.ai_limit} AI /{" "}
                {t("subscription.perMonthShort")}
              </div>

              <ul className="space-y-2 text-xs">
                {basicEnabledFeatures.map((feat) => (
                  <li key={feat} className="flex items-start gap-2 text-slate-700 dark:text-slate-200">
                    <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs font-semibold text-slate-500 dark:text-slate-400 text-center">
              {currentPlan === "BASIC"
                ? t("subscription.currentPlanBadge")
                : t("subscription.includedFreeLabel")}
            </div>
          </div>

          {/* PLUS */}
          <div
            className={`rounded-3xl bg-white dark:bg-[#16181d] border p-5 shadow-xs flex flex-col justify-between space-y-5 ${
              currentPlan === "PLUS"
                ? "border-indigo-600 dark:border-indigo-400 ring-1 ring-indigo-600/20"
                : "border-indigo-200/90 dark:border-indigo-900/60"
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-base font-extrabold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                    <Zap className="w-4 h-4 shrink-0" />
                    <span>{t("subscription.plans.PLUS.name")}</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {t("subscription.plans.PLUS.tagline")}
                  </p>
                </div>
                {currentPlan === "PLUS" ? (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-600 text-white shrink-0">
                    {t("subscription.activeBadge")}
                  </span>
                ) : pendingPlusRequest ? (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 shrink-0">
                    {t("subscription.pendingRequestBadge")}
                  </span>
                ) : null}
              </div>

              <div className="text-xs font-bold text-indigo-800 dark:text-indigo-200 px-3 py-2 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/40 tabular-nums">
                {plusLimits.ocr_limit} OCR · {plusLimits.ai_limit} AI / {t("subscription.perMonthShort")}
              </div>

              <ul className="space-y-2 text-xs">
                {paidFeatureList(plusLimits.ocr_limit, plusLimits.ai_limit, false).map(
                  (feat) => (
                    <li
                      key={feat}
                      className="flex items-start gap-2 text-slate-700 dark:text-slate-200"
                    >
                      <Check className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  )
                )}
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handleRequestUpgrade("PLUS")}
              disabled={
                currentPlan === "PLUS" ||
                pendingPlusRequest ||
                submittingUpgradePlan === "PLUS"
              }
              className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                currentPlan === "PLUS" || pendingPlusRequest
                  ? "bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 cursor-default"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer"
              }`}
            >
              {submittingUpgradePlan === "PLUS" ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : pendingPlusRequest ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <Zap className="w-4 h-4 shrink-0" />
              )}
              <span>
                {currentPlan === "PLUS"
                  ? t("subscription.currentPlanBadge")
                  : pendingPlusRequest
                  ? t("subscription.requestSubmittedTitle")
                  : t("subscription.upgradeToPlusBtn")}
              </span>
            </button>
          </div>

          {/* PREMIUM */}
          <div
            className={`rounded-3xl bg-gradient-to-b from-purple-50/60 via-white to-white dark:from-purple-950/25 dark:via-[#16181d] dark:to-[#16181d] border p-5 shadow-xs flex flex-col justify-between space-y-5 ${
              currentPlan === "PREMIUM"
                ? "border-purple-600 dark:border-purple-400 ring-1 ring-purple-600/20"
                : "border-purple-200/90 dark:border-purple-900/60"
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-base font-extrabold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                    <Crown className="w-4 h-4 shrink-0" />
                    <span>{t("subscription.plans.PREMIUM.name")}</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {t("subscription.plans.PREMIUM.tagline")}
                  </p>
                </div>
                {currentPlan === "PREMIUM" ? (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-purple-600 text-white shrink-0">
                    {t("subscription.activeBadge")}
                  </span>
                ) : pendingPremiumRequest ? (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 shrink-0">
                    {t("subscription.pendingRequestBadge")}
                  </span>
                ) : null}
              </div>

              <div className="text-xs font-bold text-purple-800 dark:text-purple-200 px-3 py-2 rounded-xl bg-purple-50/90 dark:bg-purple-950/40 tabular-nums">
                {premiumLimits.ocr_limit} OCR · {premiumLimits.ai_limit} AI /{" "}
                {t("subscription.perMonthShort")}
              </div>

              <ul className="space-y-2 text-xs">
                {paidFeatureList(
                  premiumLimits.ocr_limit,
                  premiumLimits.ai_limit,
                  true
                ).map((feat) => (
                  <li
                    key={feat}
                    className="flex items-start gap-2 text-slate-700 dark:text-slate-200"
                  >
                    <Check className="w-4 h-4 text-purple-500 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handleRequestUpgrade("PREMIUM")}
              disabled={
                currentPlan === "PREMIUM" ||
                pendingPremiumRequest ||
                submittingUpgradePlan === "PREMIUM"
              }
              className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                currentPlan === "PREMIUM" || pendingPremiumRequest
                  ? "bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 cursor-default"
                  : "bg-purple-600 hover:bg-purple-700 text-white shadow-xs cursor-pointer"
              }`}
            >
              {submittingUpgradePlan === "PREMIUM" ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : pendingPremiumRequest ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <Crown className="w-4 h-4 shrink-0" />
              )}
              <span>
                {currentPlan === "PREMIUM"
                  ? t("subscription.currentPlanBadge")
                  : pendingPremiumRequest
                  ? t("subscription.requestSubmittedTitle")
                  : t("subscription.upgradeToPremiumBtn")}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Plan Upgrade Requests History */}
      <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 sm:p-6 shadow-xs space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {t("subscription.upgradeHistoryTitle")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("subscription.upgradeHistorySubtitle")}
            </p>
          </div>
        </div>

        {upgradeRequests.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            {t("subscription.upgradeHistoryEmpty")}
          </p>
        ) : (
          <div className="space-y-2">
            {upgradeRequests.map((req, idx) => {
              const statusUpper = String(req.status || "PENDING").toUpperCase();
              const statusClass =
                statusUpper === "APPROVED"
                  ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                  : statusUpper === "REJECTED"
                  ? "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                  : "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200";
              return (
                <div
                  key={req.id || `${req.requested_plan}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-extrabold text-slate-800 dark:text-slate-100">
                      {t(`subscription.plans.${req.requested_plan}.name`)}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {formatShortLocaleDate(req.created_at, locale)}
                    </span>
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusClass}`}>
                    {statusUpper}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}
        </>
      )}
    </div>
  );
};
