import React, { useState } from "react";
import {
  AlertTriangle,
  FileCheck2,
  FileText,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { AccountDeletionStatus } from "@/types/supabase";
import { CURRENT_TERMS_VERSION, type LegalDocKind } from "@/components/legal/legalTypes";
import { useI18n } from "@/i18n";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import { BrandHeaderLockup } from "@/components/brand/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { AccountDeletionCard } from "@/components/subscription/AccountDeletionCard";

interface TermsAcceptanceGateProps {
  mode: "deletion_locked" | "terms_required";
  deletionStatus: AccountDeletionStatus;
  acceptedVersion: string | null;
  profileError: string | null;
  onOpenLegal: (doc: LegalDocKind) => void;
  onRetryProfile?: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const TermsAcceptanceGate: React.FC<TermsAcceptanceGateProps> = ({
  mode,
  deletionStatus,
  acceptedVersion,
  profileError,
  onOpenLegal,
  onRetryProfile,
  onSignOut,
}) => {
  const { t } = useI18n();
  const { user, recordTermsAcceptance } = useSupabaseAuth();

  // Strictly unchecked by default — explicit user affirmative opt-in required.
  const [termsChecked, setTermsChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingProfile, setRetryingProfile] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleAcceptTerms = async () => {
    if (!termsChecked || submitting) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await recordTermsAcceptance(CURRENT_TERMS_VERSION);
      if (!res.success) {
        setErrorMessage(res.error || t("auth.termsGateError"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryProfile = async () => {
    if (!onRetryProfile || retryingProfile) return;
    setErrorMessage(null);
    setRetryingProfile(true);
    try {
      await onRetryProfile();
    } finally {
      setRetryingProfile(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      <header className="bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 backdrop-blur-md">
        <div className="max-w-4xl mx-auto header-safe-x">
          <div className="flex items-center justify-between h-14 sm:h-15 gap-2">
            <div className="min-w-0 shrink">
              <BrandHeaderLockup />
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <ThemeToggle />
              <LanguageSwitcher />
              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {signingOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{t("auth.termsGateSignOutBtn")}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-2xl space-y-6 animate-in fade-in duration-200">
          {mode === "deletion_locked" ? (
            <>
              <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-rose-200 dark:border-rose-900/70 shadow-lg p-6 sm:p-8 space-y-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                      {t("accountDeletion.deletionLockedTitle")}
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {t("accountDeletion.deletionLockedSubtitle", {
                        status: deletionStatus,
                      })}
                    </p>
                    {user?.email && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 pt-1">
                        {user.email}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <AccountDeletionCard
                onOpenLegal={onOpenLegal}
                hideConsentOverview
              />
            </>
          ) : (
            <>
              <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 shadow-lg p-6 sm:p-8 space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <FileCheck2 className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                      {t("auth.termsGateTitle")}
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {t("auth.termsGateSubtitle")}
                    </p>
                    {user?.email && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 break-all pt-0.5">
                        {user.email}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                      {t("auth.termsGateVersionLabel")}
                    </span>
                    <span className="font-extrabold text-indigo-700 dark:text-indigo-300 mt-1 block">
                      {CURRENT_TERMS_VERSION}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                      {t("accountDeletion.termsStatusLabel")}
                    </span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 mt-1 block">
                      {acceptedVersion || t("auth.termsGatePendingLabel")}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenLegal("privacy")}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>{t("legal.privacyPolicy")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLegal("terms")}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>{t("legal.termsOfService")}</span>
                  </button>
                </div>

                {profileError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3"
                  >
                    <span>{profileError}</span>
                    {onRetryProfile && (
                      <button
                        type="button"
                        disabled={retryingProfile}
                        onClick={handleRetryProfile}
                        className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${retryingProfile ? "animate-spin" : ""}`} />
                        <span>{t("auth.termsGateRetryBtn")}</span>
                      </button>
                    )}
                  </div>
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3.5 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-start gap-2"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <label className="flex items-start gap-3 p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-900/50 text-xs sm:text-sm text-slate-800 dark:text-slate-100 cursor-pointer select-none">
                  <input
                    id="terms-gate-consent-checkbox"
                    type="checkbox"
                    checked={termsChecked}
                    onChange={(e) => {
                      setTermsChecked(e.target.checked);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    className="mt-0.5 w-4 h-4 rounded border-indigo-300 dark:border-indigo-700 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                  />
                  <span className="leading-relaxed font-medium">
                    {t("auth.termsGateCheckbox")}
                  </span>
                </label>

                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowDeleteAccount((prev) => !prev)}
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>{t("auth.termsGateDeleteToggle")}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!termsChecked || submitting}
                    onClick={handleAcceptTerms}
                    className="min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>{t("auth.termsGateSavingBtn")}</span>
                      </>
                    ) : (
                      <>
                        <FileCheck2 className="w-4 h-4 shrink-0" />
                        <span>{t("auth.termsGateAcceptBtn")}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {showDeleteAccount && (
                <AccountDeletionCard
                  onOpenLegal={onOpenLegal}
                  hideConsentOverview
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
