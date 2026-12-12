import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Loader2,
  Lock,
  Sparkles,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { useSubscription } from "@/utils/subscriptionContext";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";

interface TrialUpgradeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onTrialStarted?: () => void;
  onOpenSubscriptionUsage?: () => void;
}

export const TrialUpgradeDialog: React.FC<TrialUpgradeDialogProps> = ({
  isOpen,
  onClose,
  onTrialStarted,
  onOpenSubscriptionUsage,
}) => {
  const { t } = useI18n();
  const { snapshot, startLocalTrial, refreshSubscription } = useSubscription();
  const {
    user: supabaseUser,
    effectivePlanState,
    startFreeTrial,
  } = useSupabaseAuth();

  const [activating, setActivating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isAuthenticated = Boolean(supabaseUser);
  const trialUsed = isAuthenticated
    ? effectivePlanState.trialUsed
    : snapshot.trialUsed;
  const canStartTrial = isAuthenticated
    ? effectivePlanState.canStartTrial
    : snapshot.canStartTrial;

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !activating) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, activating, onClose]);

  if (!isOpen) return null;

  const checklistItems = [
    t("subscription.trialPrompt.itemOcr"),
    t("subscription.trialPrompt.itemAiChat"),
    t("subscription.trialPrompt.itemAiAnalysis"),
    t("subscription.trialPrompt.itemMonthlyReviews"),
    t("subscription.trialPrompt.itemHomeInventory"),
    t("subscription.trialPrompt.itemGoogleDriveBackup"),
  ];

  const handleStartTrial = async () => {
    setErrorMessage(null);
    setActivating(true);
    try {
      if (isAuthenticated) {
        const res = await startFreeTrial();
        if (!res.success) {
          setErrorMessage(res.error || t("subscription.trialPrompt.alreadyUsedNotice"));
          return;
        }
        refreshSubscription();
      } else {
        const res = startLocalTrial();
        if (!res.success) {
          setErrorMessage(res.error || t("subscription.trialPrompt.alreadyUsedNotice"));
          return;
        }
      }
      onClose();
      onTrialStarted?.();
    } finally {
      setActivating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={t("subscription.trialPrompt.title")}
      onClick={() => {
        if (!activating) onClose();
      }}
    >
      <div
        className="max-w-md w-full modal-panel-safe bg-white dark:bg-[#16181d] rounded-3xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xl p-5 sm:p-6 space-y-5 animate-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              {canStartTrial ? (
                <Sparkles className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                {t("subscription.plans.PLUS.name")} · {t("subscription.plans.PREMIUM.name")}
              </span>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                {t("subscription.trialPrompt.title")}
              </h3>
            </div>
          </div>

          <button
            type="button"
            disabled={activating}
            onClick={onClose}
            aria-label={t("common.close")}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
            {canStartTrial
              ? t("subscription.trialPrompt.subtitle")
              : t("subscription.trialPrompt.alreadyUsedNotice")}
          </p>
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

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row-reverse items-stretch sm:items-center gap-2.5 pt-1">
          {canStartTrial && !trialUsed ? (
            <button
              type="button"
              disabled={activating}
              onClick={handleStartTrial}
              className="min-h-[46px] flex-1 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {activating ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" />
              )}
              <span>
                {activating
                  ? t("subscription.trialPrompt.activatingBtn")
                  : t("subscription.trialPrompt.startTrialBtn")}
              </span>
            </button>
          ) : (
            onOpenSubscriptionUsage && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSubscriptionUsage();
                }}
                className="min-h-[46px] flex-1 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t("subscription.openSubscriptionUsageBtn")}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>
            )
          )}

          <button
            type="button"
            disabled={activating}
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {t("subscription.trialPrompt.notNowBtn")}
          </button>
        </div>
      </div>
    </div>
  );
};
