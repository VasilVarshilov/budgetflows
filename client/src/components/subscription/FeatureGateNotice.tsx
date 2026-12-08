import React from "react";
import { AlertCircle, ArrowUpRight, Lock, Sparkles } from "lucide-react";
import { FeatureAccessCheckResult } from "@/types/subscription";
import { useI18n } from "@/i18n";

interface FeatureGateNoticeProps {
  check: FeatureAccessCheckResult;
  onOpenSubscriptionUsage?: () => void;
  onDismiss?: () => void;
  compact?: boolean;
  className?: string;
}

export const FeatureGateNotice: React.FC<FeatureGateNoticeProps> = ({
  check,
  onOpenSubscriptionUsage,
  onDismiss,
  compact = false,
  className = "",
}) => {
  const { t } = useI18n();
  const isLimitReached = check.reason === "limit_reached";

  const message = check.messageKey
    ? t(check.messageKey)
    : isLimitReached
    ? t("subscription.errors.monthlyLimitReached")
    : t("subscription.errors.aiRequiresPro");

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
            <p className="text-[11px] opacity-80 mt-0.5 tabular-nums">
              {t("subscription.planLabel")}:{" "}
              <span className="font-semibold">
                {t(`subscription.plans.${check.plan}.name`)}
              </span>
              {check.limit > 0 && ` · ${check.used} / ${check.limit}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {onOpenSubscriptionUsage && (
            <button
              type="button"
              onClick={onOpenSubscriptionUsage}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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

  return (
    <div
      role="region"
      aria-label={message}
      className={`rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-6 sm:p-8 text-center shadow-xs space-y-4 ${className}`}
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
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          <Sparkles className="w-3 h-3 text-indigo-500" />
          <span>{t(`subscription.plans.${check.plan}.name`)}</span>
          {check.limit > 0 && (
            <span className="tabular-nums">
              · {check.used} / {check.limit}
            </span>
          )}
        </span>
        <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          {message}
        </h3>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
          {isLimitReached
            ? t("subscription.errors.limitReachedHint")
            : t("subscription.errors.upgradeHint")}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        {onOpenSubscriptionUsage && (
          <button
            type="button"
            onClick={onOpenSubscriptionUsage}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <span>{t("subscription.openSubscriptionUsageBtn")}</span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            {t("common.close")}
          </button>
        )}
      </div>
    </div>
  );
};
