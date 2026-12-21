import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  HardDrive,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { useI18n, getIntlLocale } from "@/i18n";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import { CURRENT_TERMS_VERSION, type LegalDocKind } from "@/components/legal/legalTypes";

const REAUTH_WINDOW_SECONDS = 600; // 10 minutes

interface DecodedJwtClaims {
  auth_time?: unknown;
  amr?: unknown;
}

function parseJwtClaims(token: string | null | undefined): DecodedJwtClaims | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded)) as DecodedJwtClaims;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Computes remaining interactive Google OAuth re-authentication seconds WITHOUT trusting JWT `iat`
 * (token refresh updates `iat` silently without interactive re-authentication).
 * Requires fresh `user.last_sign_in_at` and validates interactive `amr` `oauth` timestamp / `auth_time`.
 */
export function getInteractiveGoogleReauthRemainingSeconds(
  user: Pick<User, "last_sign_in_at"> | null | undefined,
  accessToken: string | null | undefined,
  nowSec: number
): number {
  if (!user) return 0;

  const lastSignInSec = user.last_sign_in_at
    ? Math.floor(Date.parse(user.last_sign_in_at) / 1000)
    : 0;
  if (!Number.isFinite(lastSignInSec) || lastSignInSec <= 0) {
    return 0;
  }

  const bounds: number[] = [lastSignInSec];
  const claims = parseJwtClaims(accessToken);

  if (claims) {
    if (typeof claims.auth_time === "number" && Number.isFinite(claims.auth_time) && claims.auth_time > 0) {
      bounds.push(Math.floor(claims.auth_time));
    }

    if (Array.isArray(claims.amr) && claims.amr.length > 0) {
      let hasInteractiveOAuthAmr = false;
      let latestOAuthAmrSec = 0;
      for (const entry of claims.amr) {
        if (entry && typeof entry === "object") {
          const method = String((entry as { method?: unknown }).method || "").toLowerCase();
          const ts = (entry as { timestamp?: unknown }).timestamp;
          if (method === "oauth" || method === "google") {
            hasInteractiveOAuthAmr = true;
            if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
              latestOAuthAmrSec = Math.max(latestOAuthAmrSec, Math.floor(ts));
            }
          }
        }
      }
      if (!hasInteractiveOAuthAmr || latestOAuthAmrSec <= 0) {
        return 0;
      }
      bounds.push(latestOAuthAmrSec);
    }
  }

  const effectiveAuthSec = Math.min(...bounds);
  if (!Number.isFinite(effectiveAuthSec) || effectiveAuthSec <= 0) {
    return 0;
  }
  const elapsed = Math.max(0, nowSec - effectiveAuthSec);
  return Math.max(0, REAUTH_WINDOW_SECONDS - elapsed);
}

interface AccountDeletionCardProps {
  onOpenLegal?: (doc: LegalDocKind) => void;
  hideConsentOverview?: boolean;
}

export const AccountDeletionCard: React.FC<AccountDeletionCardProps> = ({
  onOpenLegal,
  hideConsentOverview = false,
}) => {
  const { t, language } = useI18n();
  const locale = getIntlLocale(language);
  const {
    user,
    session,
    profile,
    hasGoogleIdentity,
    hasEmailIdentity,
    deletionStatus,
    isDeletionLocked,
    isAdmin,
    recordTermsAcceptance,
    reauthenticateWithGoogle,
    deleteUserAccount,
  } = useSupabaseAuth();

  const canChooseMethod = hasGoogleIdentity && hasEmailIdentity;
  const [selectedReauthMethod, setSelectedReauthMethod] = useState<"google" | "password">(
    hasGoogleIdentity ? "google" : "password"
  );

  useEffect(() => {
    if (!canChooseMethod) {
      setSelectedReauthMethod(hasGoogleIdentity ? "google" : "password");
    }
  }, [canChooseMethod, hasGoogleIdentity]);

  const activeReauthMethod: "google" | "password" = canChooseMethod
    ? selectedReauthMethod
    : hasGoogleIdentity
    ? "google"
    : "password";

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [currentPassword, setCurrentPassword] = useState("");
  const [ackChecked, setAckChecked] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const [showFinalConfirmModal, setShowFinalConfirmModal] = useState(false);
  const [isReauthingGoogle, setIsReauthingGoogle] = useState(false);
  const [isRecordingTerms, setIsRecordingTerms] = useState(false);
  const [termsBanner, setTermsBanner] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const googleReauthSecondsRemaining = useMemo(() => {
    if (activeReauthMethod !== "google" || !user) return 0;
    return getInteractiveGoogleReauthRemainingSeconds(
      user,
      session?.access_token,
      Math.floor(nowMs / 1000)
    );
  }, [activeReauthMethod, user, session?.access_token, nowMs]);

  const isGoogleReauthFresh = googleReauthSecondsRemaining > 0;
  const formattedRemainingWindow = `${Math.floor(googleReauthSecondsRemaining / 60)}:${String(
    googleReauthSecondsRemaining % 60
  ).padStart(2, "0")}`;

  const acceptedVersion = profile?.terms_version || null;
  const acceptedAtFormatted = useMemo(() => {
    const raw = profile?.terms_accepted_at;
    if (!raw) return null;
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw;
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(dt);
  }, [profile?.terms_accepted_at, locale]);

  const isCurrentTermsAccepted = acceptedVersion === CURRENT_TERMS_VERSION;

  const canProceedToModal =
    !isAdmin &&
    ackChecked &&
    confirmInput.trim() === "DELETE" &&
    (activeReauthMethod === "google" ? isGoogleReauthFresh : currentPassword.length > 0);

  const handleOpenLegalDoc = (doc: LegalDocKind) => {
    if (onOpenLegal) {
      onOpenLegal(doc);
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("budgetflows:open-legal", { detail: { doc } })
      );
    }
  };

  const handleAcceptCurrentTerms = async () => {
    setTermsBanner(null);
    setIsRecordingTerms(true);
    try {
      const res = await recordTermsAcceptance(CURRENT_TERMS_VERSION);
      if (res.success) {
        setTermsBanner({
          type: "success",
          message: t("accountDeletion.termsRecordedSuccess"),
        });
      } else {
        setTermsBanner({
          type: "error",
          message: res.error || t("accountDeletion.genericDeleteError"),
        });
      }
    } finally {
      setIsRecordingTerms(false);
    }
  };

  const handleGoogleReauth = async () => {
    setErrorMessage(null);
    setIsReauthingGoogle(true);
    try {
      const res = await reauthenticateWithGoogle();
      if (!res.success) {
        setErrorMessage(res.error || t("accountDeletion.reauthFailed"));
      }
    } finally {
      setIsReauthingGoogle(false);
    }
  };

  const handleConfirmDelete = async () => {
    setErrorMessage(null);
    setIsDeleting(true);
    try {
      const res = await deleteUserAccount({
        confirmationText: confirmInput.trim(),
        acknowledgedIrreversible: ackChecked,
        reauthMethod: activeReauthMethod,
        currentPassword: activeReauthMethod === "password" ? currentPassword : undefined,
      });

      if (!res.success) {
        setShowFinalConfirmModal(false);
        if (res.code === "ADMIN_ACCOUNT_PROTECTED") {
          setErrorMessage(t("accountDeletion.adminProtectedNotice"));
        } else if (res.code === "REAUTH_REQUIRED") {
          setErrorMessage(t("accountDeletion.reauthRequiredError"));
        } else if (res.code === "REAUTH_RATE_LIMITED") {
          const minutes = Math.max(1, Math.ceil((res.retryAfterSeconds ?? 900) / 60));
          setErrorMessage(t("accountDeletion.rateLimitedError", { minutes }));
        } else if (res.code === "INVALID_PASSWORD" || res.code === "PASSWORD_REQUIRED") {
          setErrorMessage(t("accountDeletion.invalidPasswordError"));
        } else if (
          res.code === "SESSION_EXPIRED" ||
          res.code === "INVALID_SESSION" ||
          res.code === "AUTH_REQUIRED" ||
          res.code === "CONFIG_OR_SESSION_MISSING"
        ) {
          setErrorMessage(t("accountDeletion.sessionExpiredError"));
        } else if (res.code === "DELETION_OUTCOME_UNCERTAIN") {
          setErrorMessage(t("accountDeletion.uncertainOutcomeError"));
        } else if (
          res.code === "NETWORK_ERROR" ||
          res.code === "OFFLINE_NETWORK_ERROR" ||
          res.code === "CORS_ORIGIN_FORBIDDEN"
        ) {
          setErrorMessage(t("accountDeletion.networkError"));
        } else if (
          res.code === "STORAGE_DELETION_FAILED" ||
          res.code === "DATA_DELETION_FAILED" ||
          res.code === "AUTH_DELETION_FAILED"
        ) {
          setErrorMessage(t("accountDeletion.storageDeleteFailedError"));
        } else if (
          res.code === "SERVER_ERROR" ||
          res.code === "SERVER_NOT_CONFIGURED" ||
          res.code === "DELETION_INIT_FAILED" ||
          res.code === "REAUTH_CHECK_FAILED" ||
          (typeof res.code === "string" && /^HTTP_5\d\d$/.test(res.code))
        ) {
          setErrorMessage(t("accountDeletion.serverError"));
        } else {
          setErrorMessage(t("accountDeletion.genericDeleteError"));
        }
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Account & Legal Consent Overview Card */}
      {!hideConsentOverview && (
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{t("accountDeletion.accountOverviewTitle")}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t("accountDeletion.accountOverviewSubtitle")}
              </p>
            </div>
            {acceptedVersion && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold self-start ${
                  isCurrentTermsAccepted
                    ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70"
                    : "bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {acceptedVersion}
                  {acceptedAtFormatted ? ` · ${acceptedAtFormatted}` : ""}
                </span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                {t("auth.emailLabel")}
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100 break-all mt-1 block">
                {profile?.email || user?.email || "—"}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                {t("auth.profileAuthMethodLabel")}
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100 mt-1 block">
                {hasGoogleIdentity && hasEmailIdentity
                  ? `Google OAuth + ${t("auth.emailLabel")}`
                  : hasGoogleIdentity
                  ? "Google OAuth"
                  : t("auth.emailLabel")}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                {t("accountDeletion.termsStatusLabel")}
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100 mt-1 block">
                {acceptedVersion
                  ? `${acceptedVersion}${acceptedAtFormatted ? ` (${acceptedAtFormatted})` : ""}`
                  : t("auth.termsGatePendingLabel")}
              </span>
            </div>
          </div>

          {termsBanner && (
            <div
              role={termsBanner.type === "error" ? "alert" : "status"}
              className={`rounded-xl p-3 text-xs font-medium flex items-center gap-2 ${
                termsBanner.type === "success"
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200"
                  : "bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200"
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{termsBanner.message}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {!isCurrentTermsAccepted && !isDeletionLocked && (
              <button
                type="button"
                disabled={isRecordingTerms}
                onClick={handleAcceptCurrentTerms}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isRecordingTerms ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{t("accountDeletion.acceptCurrentTermsBtn", { version: CURRENT_TERMS_VERSION })}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenLegalDoc("privacy")}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>{t("legal.privacyPolicy")}</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenLegalDoc("terms")}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>{t("legal.termsOfService")}</span>
            </button>
          </div>
        </div>
      )}

      {/* Permanent Account Deletion Section */}
      <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-rose-200/90 dark:border-rose-900/60 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-300">
              {t("accountDeletion.title")}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {t("accountDeletion.subtitle")}
            </p>
          </div>
        </div>

        {isDeletionLocked && (
          <div
            role="alert"
            className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/80 p-4 text-xs text-amber-900 dark:text-amber-100 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-extrabold">{t("accountDeletion.deletionLockedTitle")}</p>
              <p className="leading-relaxed">
                {t("accountDeletion.retryDeletionNotice", { status: deletionStatus })}
              </p>
            </div>
          </div>
        )}

        {/* Scope breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
          <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/80 dark:border-rose-900/50 p-4 space-y-2">
            <p className="font-extrabold text-rose-900 dark:text-rose-200">
              {t("accountDeletion.whatIsDeletedTitle")}
            </p>
            <ul className="list-disc pl-4 space-y-1 text-rose-800 dark:text-rose-300 leading-relaxed">
              <li>{t("accountDeletion.deletedItemProfile")}</li>
              <li>{t("accountDeletion.deletedItemFinancial")}</li>
              <li>{t("accountDeletion.deletedItemInventory")}</li>
              <li>{t("accountDeletion.deletedItemUsageRequests")}</li>
              <li>{t("accountDeletion.deletedItemAuthLocal")}</li>
            </ul>
          </div>

          <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 p-4 space-y-2">
            <p className="font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 shrink-0" />
              <span>{t("accountDeletion.whatRemainsTitle")}</span>
            </p>
            <p className="text-amber-900/90 dark:text-amber-200 leading-relaxed">
              {t("accountDeletion.googleDriveWarning")}
            </p>
            <ul className="list-disc pl-4 space-y-1 text-amber-800 dark:text-amber-300 leading-relaxed">
              <li>{t("accountDeletion.retainedAuditNotice")}</li>
              <li>{t("accountDeletion.retainedTombstoneNotice")}</li>
            </ul>
          </div>
        </div>

        {/* Admin Account Safeguard */}
        {isAdmin ? (
          <div className="rounded-2xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800/70 p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-extrabold text-violet-900 dark:text-violet-100">
                {t("accountDeletion.adminProtectedTitle")}
              </p>
              <p className="text-xs text-violet-800 dark:text-violet-300 mt-1 leading-relaxed">
                {t("accountDeletion.adminProtectedNotice")}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-start gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Recent Reauthentication Verification Step */}
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>{t("accountDeletion.reauthStepTitle")}</span>
                </span>
                {activeReauthMethod === "google" && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                      isGoogleReauthFresh
                        ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    {isGoogleReauthFresh
                      ? t("accountDeletion.googleReauthFreshBadge", {
                          time: formattedRemainingWindow,
                        })
                      : t("accountDeletion.googleReauthRequiredBadge")}
                  </span>
                )}
              </div>

              {canChooseMethod && (
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t("accountDeletion.reauthMethodLabel")}
                  </span>
                  <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedReauthMethod("google");
                        setErrorMessage(null);
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        activeReauthMethod === "google"
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {t("accountDeletion.reauthOptionGoogle")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedReauthMethod("password");
                        setErrorMessage(null);
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        activeReauthMethod === "password"
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {t("accountDeletion.reauthOptionPassword")}
                    </button>
                  </div>
                </div>
              )}

              {activeReauthMethod === "google" ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t("accountDeletion.googleReauthHint")}
                  </p>
                  <button
                    type="button"
                    disabled={isReauthingGoogle}
                    onClick={handleGoogleReauth}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {isReauthingGoogle ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{t("accountDeletion.reverifyGoogleBtn")}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="delete-account-current-password"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {t("accountDeletion.currentPasswordLabel")}
                  </label>
                  <input
                    id="delete-account-current-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="••••••••"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/70"
                  />
                </div>
              )}
            </div>

            {/* Irreversible Acknowledgement Checkbox */}
            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ackChecked}
                onChange={(e) => setAckChecked(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-rose-300 dark:border-rose-700 text-rose-600 focus:ring-rose-500 shrink-0 cursor-pointer"
              />
              <span className="leading-relaxed font-medium">
                {t("accountDeletion.ackCheckboxLabel")}
              </span>
            </label>

            {/* Typed "DELETE" Confirmation */}
            <div className="space-y-1.5">
              <label
                htmlFor="delete-account-confirm-input"
                className="block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {t("accountDeletion.typeDeleteLabel")}
              </label>
              <input
                id="delete-account-confirm-input"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="DELETE"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/70"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!canProceedToModal || isDeleting}
                onClick={() => setShowFinalConfirmModal(true)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{t("accountDeletion.deleteActionBtn")}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Final Confirmation Modal */}
      {showFinalConfirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 dark:bg-black/80 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="final-delete-confirm-title"
          onClick={() => {
            if (!isDeleting) setShowFinalConfirmModal(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4
                  id="final-delete-confirm-title"
                  className="text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {t("accountDeletion.finalConfirmTitle")}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {t("accountDeletion.finalConfirmBody")}
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowFinalConfirmModal(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{t("accountDeletion.deletingBtn")}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>{t("accountDeletion.finalConfirmBtn")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
