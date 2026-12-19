import React, { useState } from "react";
import { AlertCircle, ArrowUpRight, Check, Loader2, Lock, Sparkles } from "lucide-react";
import { FeatureAccessCheckResult } from "@/types/subscription";
import { useI18n, getIntlLocale } from "@/i18n";
import { useSubscription } from "@/utils/subscriptionContext";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import {
  resolveOcrNextAvailabilityMessage,
  resolveAiNextAvailabilityMessage,
  resolveAuthoritativeOcrAvailabilityDate,
} from "@/utils/ocrAvailabilityMessage";

interface FeatureGateNoticeProps {
  check: FeatureAccessCheckResult;
  onOpenSubscriptionUsage?: () => void;
  onDismiss?: () => void;
  onTrialStarted?: () => void;
  onScanWithoutAi?: () => void;
  onRetry?: () => void | Promise<void>;
  compact?: boolean;
  className?: string;
}

export const FeatureGateNotice: React.FC<FeatureGateNoticeProps> = ({
  check,
  onOpenSubscriptionUsage,
  onDismiss,
  onTrialStarted,
  onScanWithoutAi,
  onRetry,
  compact = false,
  className = "",
}) => {
  const { t, language } = useI18n();
  const locale = getIntlLocale(language);
  const { snapshot, startLocalTrial, refreshSubscription } = useSubscription();
  const {
    user: supabaseUser,
    effectivePlanState,
    startFreeTrial,
    refreshAccountState,
  } = useSupabaseAuth();

  const [activatingTrial, setActivatingTrial] = useState(false);
  const [trialError, setTrialError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  if (check.reason === "entitlement_loading") {
    return (
      <div
        role="status"
        className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#16181d] p-4 sm:p-5 flex items-center justify-center gap-3 text-slate-600 dark:text-slate-300 text-xs sm:text-sm ${className}`}
      >
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span>{t("subscription.loadingEntitlementDesc")}</span>
      </div>
    );
  }

  if (check.reason === "entitlement_error") {
    const localizedDesc = check.messageKey
      ? t(check.messageKey)
      : t("subscription.errorEntitlementDesc");
    const handleRetry = async () => {
      if (isRetrying) return;
      setIsRetrying(true);
      try {
        if (onRetry) {
          await onRetry();
        } else {
          await refreshAccountState();
        }
      } finally {
        setIsRetrying(false);
      }
    };
    return (
      <div
        role="alert"
        className={`rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/90 dark:bg-rose-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-900 dark:text-rose-200 ${className}`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0 text-left">
            <p className="text-xs sm:text-sm font-bold">
              {t("subscription.errorEntitlementTitle")}
            </p>
            <p className="text-[11px] opacity-85 mt-0.5 break-words">
              {localizedDesc}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            disabled={isRetrying}
            onClick={() => void handleRetry()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            {isRetrying && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span>{t("subscription.retryBtn")}</span>
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              {t("common.close")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const isCommunity = snapshot.freeCommunityMode && !snapshot.isSimulated;
  const isServiceUnavailable = check.reason === "service_unavailable";
  const isLimitReached = check.reason === "limit_reached";

  const isAiContext =
    check.denialCode === "ai_emergency_stop" ||
    check.denialCode === "ai_config_unavailable" ||
    Boolean(check.messageKey && check.messageKey.startsWith("ai.")) ||
    check.messageKey === "subscription.errors.aiRequiresPlus";

  if (isServiceUnavailable) {
    return (
      <div
        role="alert"
        className={`rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/90 dark:bg-rose-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-900 dark:text-rose-200 ${className}`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0 text-left">
            <p className="text-xs sm:text-sm font-bold">
              {isAiContext
                ? t("ai.credits.serviceTemporarilyDisabledErr")
                : t("ocr.serviceTemporarilyDisabledErr")}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            {t("common.close")}
          </button>
        )}
      </div>
    );
  }

  const isPremiumOnlyInventory =
    !isLimitReached &&
    check.messageKey === "subscription.errors.inventoryRequiresPremium";
  const isPremiumOnlyGoogleDrive =
    !isLimitReached &&
    check.messageKey === "subscription.errors.googleDriveRequiresPremium";
  const isPremiumOnlyFeature = isPremiumOnlyInventory || isPremiumOnlyGoogleDrive;
  const isAuthenticated = Boolean(supabaseUser);
  const trialUsed = isAuthenticated
    ? effectivePlanState.trialUsed
    : snapshot.trialUsed;
  const canStartTrial =
    !isCommunity &&
    !isLimitReached &&
    (isAuthenticated ? effectivePlanState.canStartTrial : snapshot.canStartTrial);

  const isGlobalLimitDenied =
    isLimitReached &&
    (check.denialCode === "global_daily_limit_reached" ||
      check.denialCode === "global_monthly_limit_reached" ||
      check.messageKey === "ocr.globalLimitReachedErr" ||
      check.messageKey === "ocr.globalDailyLimitReachedErr" ||
      check.messageKey === "ocr.globalMonthlyLimitReachedErr" ||
      check.messageKey === "ai.credits.globalLimitReachedErr" ||
      check.messageKey === "ai.credits.globalDailyLimitReachedErr" ||
      check.messageKey === "ai.credits.globalMonthlyLimitReachedErr");

  const isNoCreditsDenied =
    isLimitReached &&
    !isGlobalLimitDenied &&
    (check.denialCode === "no_credits_remaining" ||
      check.denialCode === "daily_limit_reached" ||
      check.denialCode === "monthly_limit_reached" ||
      isCommunity);

  const message =
    isGlobalLimitDenied
      ? isAiContext
        ? t("ai.credits.globalLimitReachedErr")
        : t("ocr.globalLimitReachedErr")
      : isNoCreditsDenied
      ? isAiContext
        ? resolveAiNextAvailabilityMessage({
            nextCreditAt: check.nextCreditAt,
            monthlyResetAt: check.monthlyResetAt,
            usedCredits: check.usedCredits ?? check.used,
            monthlyMaxCredits: check.monthlyMaxCredits,
            locale,
            t,
          })
        : resolveOcrNextAvailabilityMessage({
            nextCreditAt: check.nextCreditAt,
            monthlyResetAt: check.monthlyResetAt,
            usedCredits: check.usedCredits ?? check.used,
            monthlyMaxCredits: check.monthlyMaxCredits,
            locale,
            t,
          })
      : check.messageKey
      ? t(check.messageKey)
      : isLimitReached
      ? t("subscription.errors.monthlyLimitReached")
      : t("subscription.errors.aiRequiresPlus");

  const availableLabel = isAiContext
    ? t("ai.credits.availableLabel")
    : t("subscription.scansAvailableLabel");

  const checklistItems = isPremiumOnlyInventory
    ? [
        t("subscription.premiumInventoryGate.itemHomeInventory"),
        t("subscription.premiumInventoryGate.itemInventoryTracking"),
        t("subscription.premiumInventoryGate.itemInventoryInsights"),
        t("subscription.premiumInventoryGate.itemInventoryAi"),
        t("subscription.premiumInventoryGate.itemInventoryAnalytics"),
        t("subscription.premiumInventoryGate.itemAddFromExpenses"),
      ]
    : isPremiumOnlyGoogleDrive
    ? [
        t("subscription.premiumGoogleDriveGate.itemGoogleDriveBackup"),
        t("subscription.premiumGoogleDriveGate.itemGoogleDriveRestore"),
        t("subscription.premiumGoogleDriveGate.itemBackupRecovery"),
        t("subscription.premiumGoogleDriveGate.itemExtraProtection"),
      ]
    : [
        t("subscription.trialPrompt.itemOcr"),
        t("subscription.trialPrompt.itemAiChat"),
        t("subscription.trialPrompt.itemAiAnalysis"),
        t("subscription.trialPrompt.itemMonthlyReviews"),
        t("subscription.trialPrompt.itemHomeInventory"),
      ];

  const handleStartTrial = async () => {
    setTrialError(null);
    setActivatingTrial(true);
    try {
      if (isAuthenticated) {
        const res = await startFreeTrial();
        if (!res.success) {
          setTrialError(res.error || t("subscription.trialPrompt.alreadyUsedNotice"));
          return;
        }
        refreshSubscription();
      } else {
        const res = startLocalTrial();
        if (!res.success) {
          setTrialError(res.error || t("subscription.trialPrompt.alreadyUsedNotice"));
          return;
        }
      }
      onTrialStarted?.();
    } finally {
      setActivatingTrial(false);
    }
  };

  if (compact) {
    return (
      <div
        role="alert"
        className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isLimitReached
            ? "bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200"
            : "bg-indigo-50/80 dark:bg-indigo-950/35 border-indigo-200/90 dark:border-indigo-800/70 text-indigo-950 dark:text-indigo-100"
        } ${className}`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              isLimitReached
                ? "bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300"
                : "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300"
            }`}
          >
            {isLimitReached ? (
              <AlertCircle className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold leading-snug break-words">
              {message}
            </p>
            {(isCommunity
              ? Number.isFinite(check.limit) && check.limit > 0
              : true) && (
              <p className="text-[11px] opacity-80 mt-0.5 tabular-nums">
                {isCommunity ? (
                  <>
                    {availableLabel}:{" "}
                    <span className="font-semibold">
                      {check.availableCredits ?? 0}
                    </span>
                  </>
                ) : (
                  <>
                    {t("subscription.planLabel")}:{" "}
                    <span className="font-semibold">
                      {t(`subscription.plans.${check.plan}.name`)}
                    </span>
                    {Number.isFinite(check.limit) &&
                      check.limit > 0 &&
                      ` · ${check.used} / ${check.limit}`}
                  </>
                )}
              </p>
            )}
            {trialError && (
              <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300 mt-1">
                {trialError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-center">
          {!isCommunity && canStartTrial && !trialUsed && (
            <button
              type="button"
              disabled={activatingTrial}
              onClick={handleStartTrial}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {activatingTrial ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {activatingTrial
                  ? t("subscription.trialPrompt.activatingBtn")
                  : t("subscription.trialPrompt.startTrialBtn")}
              </span>
            </button>
          )}
          {!isCommunity && onOpenSubscriptionUsage && (
            <button
              type="button"
              onClick={onOpenSubscriptionUsage}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                canStartTrial && !trialUsed
                  ? "bg-white/85 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-200 border border-indigo-200/80 dark:border-indigo-700"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white"
              }`}
            >
              <span>{t("subscription.managePlanBtn")}</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              {t("common.close")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const showLocalOcrFallback = Boolean(onScanWithoutAi && !isAiContext && isNoCreditsDenied);
  const authoritativeOcrDate = showLocalOcrFallback
    ? resolveAuthoritativeOcrAvailabilityDate({
        nextCreditAt: check.nextCreditAt,
        monthlyResetAt: check.monthlyResetAt,
        usedCredits: check.usedCredits ?? check.used,
        monthlyMaxCredits: check.monthlyMaxCredits,
        locale,
      })
    : null;

  if (showLocalOcrFallback && !compact) {
    return (
      <div
        role="region"
        aria-label={t("ocr.quotaDialogTitle")}
        className={`rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-6 sm:p-8 text-center shadow-xs space-y-5 ${className}`}
      >
        <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400">
          <AlertCircle className="w-6 h-6" />
        </div>

        <div className="space-y-2 max-w-md mx-auto">
          {Number.isFinite(check.limit) && check.limit > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                {availableLabel}: {check.availableCredits ?? 0}
              </span>
            </span>
          )}
          <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {t("ocr.quotaDialogTitle")}
          </h3>
          {typeof check.earnedCredits === "number" && check.earnedCredits > 0 && (
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {t("subscription.scansUsedThisMonthSummary", {
                used: check.usedCredits ?? check.used,
                earned: check.earnedCredits,
                max: check.monthlyMaxCredits ?? check.daysInMonth ?? check.earnedCredits,
              })}
            </p>
          )}
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {authoritativeOcrDate
              ? t("ocr.quotaDialogDescWithDate", { date: authoritativeOcrDate })
              : t("ocr.quotaDialogDesc")}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onScanWithoutAi}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
          >
            <span>{t("ocr.scanWithoutAiBtn")}</span>
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {t("common.close")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={message}
      className={`rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-6 sm:p-8 text-center shadow-xs space-y-5 ${className}`}
    >
      <div
        className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border ${
          isLimitReached
            ? "bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400"
            : "bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-400"
        }`}
      >
        {isLimitReached ? (
          <AlertCircle className="w-6 h-6" />
        ) : (
          <Lock className="w-6 h-6" />
        )}
      </div>

      <div className="space-y-1.5 max-w-md mx-auto">
        {(!isCommunity || (Number.isFinite(check.limit) && check.limit > 0)) && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
            {isCommunity ? (
              <span>
                {availableLabel}: {check.availableCredits ?? 0}
              </span>
            ) : (
              <>
                <Sparkles className="w-3 h-3 text-indigo-500" />
                <span>{t(`subscription.plans.${check.plan}.name`)}</span>
                {Number.isFinite(check.limit) && check.limit > 0 && (
                  <span>
                    · {check.used} / {check.limit}
                  </span>
                )}
              </>
            )}
          </span>
        )}
        <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          {isCommunity
            ? message
            : isPremiumOnlyInventory
            ? t("subscription.premiumInventoryGate.title")
            : isPremiumOnlyGoogleDrive
            ? t("subscription.premiumGoogleDriveGate.title")
            : !isLimitReached
            ? t("subscription.trialPrompt.title")
            : message}
        </h3>
        {isNoCreditsDenied && typeof check.earnedCredits === "number" && check.earnedCredits > 0 && (
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            {isAiContext
              ? t("ai.credits.usedThisMonthSummary", {
                  used: check.usedCredits ?? check.used,
                  earned: check.earnedCredits,
                  max: check.monthlyMaxCredits ?? check.daysInMonth ?? check.earnedCredits,
                })
              : t("subscription.scansUsedThisMonthSummary", {
                  used: check.usedCredits ?? check.used,
                  earned: check.earnedCredits,
                  max: check.monthlyMaxCredits ?? check.daysInMonth ?? check.earnedCredits,
                })}
          </p>
        )}
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
          {isGlobalLimitDenied
            ? isAiContext
              ? t("ai.credits.globalCapacityHint")
              : t("subscription.globalOcrCapacityHint")
            : isNoCreditsDenied
            ? isAiContext
              ? t("ai.credits.accumulatingHint", {
                  daily: check.dailyCreditRate ?? snapshot.communityAiDailyLimit ?? 2,
                  max: check.monthlyMaxCredits ?? check.daysInMonth ?? 60,
                })
              : t("subscription.accumulatingOcrCreditsHint", {
                  daily: check.dailyCreditRate ?? snapshot.communityOcrDailyLimit ?? 1,
                  max: check.monthlyMaxCredits ?? check.daysInMonth ?? 30,
                })
            : isLimitReached
            ? t("subscription.errors.limitReachedHint")
            : isPremiumOnlyInventory
            ? t("subscription.premiumInventoryGate.subtitle")
            : isPremiumOnlyGoogleDrive
            ? t("subscription.premiumGoogleDriveGate.subtitle")
            : canStartTrial && !trialUsed
            ? t("subscription.trialPrompt.subtitle")
            : trialUsed
            ? t("subscription.trialPrompt.alreadyUsedNotice")
            : t("subscription.errors.upgradeHint")}
        </p>
      </div>

      {!isLimitReached && (
        <div className="max-w-sm mx-auto rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-4 text-left">
          <ul className="space-y-2">
            {checklistItems.map((item) => (
              <li
                key={item}
                className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {trialError && (
        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
          {trialError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        {!isCommunity && canStartTrial && !trialUsed && (
          <button
            type="button"
            disabled={activatingTrial}
            onClick={handleStartTrial}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            {activatingTrial ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" />
            )}
            <span>
              {activatingTrial
                ? t("subscription.trialPrompt.activatingBtn")
                : t("subscription.trialPrompt.startTrialBtn")}
            </span>
          </button>
        )}
        {!isCommunity && onOpenSubscriptionUsage && (
          <button
            type="button"
            onClick={onOpenSubscriptionUsage}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              canStartTrial && !trialUsed
                ? "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                : isPremiumOnlyFeature
                ? "bg-purple-600 hover:bg-purple-700 text-white shadow-xs"
                : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs"
            }`}
          >
            <span>
              {isPremiumOnlyFeature
                ? t("subscription.upgradeToPremiumBtn")
                : t("subscription.openSubscriptionUsageBtn")}
            </span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            {isCommunity || isLimitReached
              ? t("common.close")
              : t("subscription.trialPrompt.notNowBtn")}
          </button>
        )}
      </div>
    </div>
  );
};
