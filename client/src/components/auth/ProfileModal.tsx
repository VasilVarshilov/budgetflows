import React, { useEffect, useState } from "react";
import {
  Crown,
  Loader2,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import { useCloudSync } from "@/utils/cloudSyncContext";

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSubscription: () => void;
  onOpenAccount?: () => void;
  onLogout: () => Promise<void>;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  onOpenSubscription,
  onOpenAccount,
  onLogout,
}) => {
  const { t } = useI18n();
  const {
    user: supabaseUser,
    profile,
    authMethod,
    effectivePlanState,
    freeCommunityMode,
    isSimulationActive,
  } = useSupabaseAuth();
  const isCommunityEdition = freeCommunityMode && !isSimulationActive;
  const { user: cloudUser, storedProfile } = useCloudSync();
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen || !supabaseUser) return null;

  const displayName =
    profile?.display_name ||
    supabaseUser.user_metadata?.display_name ||
    supabaseUser.user_metadata?.full_name ||
    cloudUser?.displayName ||
    storedProfile?.displayName ||
    supabaseUser.email ||
    "User";

  const emailAddress = profile?.email || supabaseUser.email || "";
  const avatarUrl = cloudUser?.photoURL || storedProfile?.photoURL || null;
  const userInitial =
    (displayName || emailAddress || "U").trim().charAt(0).toUpperCase() || "U";

  const handleSignOut = async () => {
    setLoggingOut(true);
    try {
      await onLogout();
      onClose();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/65 dark:bg-black/75 backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={t("auth.profileModalTitle")}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden modal-panel-safe flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              {t("auth.profileModalTitle")}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto pb-safe">
          {/* Primary Account Identity */}
          <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-indigo-600 text-white font-extrabold text-lg flex items-center justify-center shrink-0">
                {userInitial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                {displayName}
              </div>
              {emailAddress && (
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{emailAddress}</span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                {t("auth.profilePlanLabel")}
              </span>
              {isCommunityEdition ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{t("subscription.freeCommunityEdition")}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-indigo-600 dark:text-indigo-400">
                  <Crown className="w-4 h-4 shrink-0" />
                  <span>{t(`subscription.plans.${effectivePlanState.effectivePlan}.name`)}</span>
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                {t("auth.profileAuthMethodLabel")}
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-slate-100">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{authMethod === "google" ? "Google" : t("auth.emailLabel")}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            {onOpenAccount && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAccount();
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-sm transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t("accountDeletion.manageAccountBtn")}</span>
              </button>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSubscription();
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition-colors cursor-pointer"
              >
                <Crown className="w-4 h-4 shrink-0" />
                <span>
                  {isCommunityEdition
                    ? t("subscription.freeCommunityEdition")
                    : t("auth.subscriptionMenu")}
                </span>
              </button>

              <button
                type="button"
                disabled={loggingOut}
                onClick={handleSignOut}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 font-bold text-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {loggingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <LogOut className="w-4 h-4 shrink-0" />
                )}
                <span>{t("auth.logoutBtn")}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
