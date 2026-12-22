import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type { AdminUserRecord } from "@/types/admin";
import { useI18n } from "@/i18n";
import type { AdminDeleteUserEdgeResponse } from "@/utils/adminApi";

interface AdminDeleteUserModalProps {
  targetUser: AdminUserRecord | null;
  onClose: () => void;
  onConfirmDelete: (
    targetUser: AdminUserRecord,
    confirmEmail: string
  ) => Promise<AdminDeleteUserEdgeResponse>;
  onRefreshUsers: () => Promise<void>;
}

function resolveLocalizedDeleteError(
  result: AdminDeleteUserEdgeResponse,
  t: (key: string) => string
): string {
  if (result.uncertainOutcome || result.code === "DELETION_OUTCOME_UNCERTAIN") {
    return t("adminDeleteUser.errors.uncertainOutcome");
  }
  switch (result.code) {
    case "INVALID_SESSION":
    case "AUTH_REQUIRED":
    case "SESSION_EXPIRED":
      return t("adminDeleteUser.errors.sessionExpired");
    case "FORBIDDEN_ADMIN_REQUIRED":
      return t("adminDeleteUser.errors.forbidden");
    case "SELF_DELETION_FORBIDDEN":
      return t("adminDeleteUser.errors.selfDeletion");
    case "ADMIN_ACCOUNT_PROTECTED":
      return t("adminDeleteUser.errors.adminProtected");
    case "USER_NOT_FOUND":
      return t("adminDeleteUser.errors.userNotFound");
    case "INVALID_TARGET_USER_ID":
      return t("adminDeleteUser.errors.invalidUserId");
    case "CONFIRMATION_EMAIL_MISMATCH":
      return t("adminDeleteUser.errors.emailMismatch");
    case "OFFLINE_NETWORK_ERROR":
    case "NETWORK_ERROR":
      return t("adminDeleteUser.errors.networkError");
    case "DELETION_INIT_FAILED":
    case "STORAGE_DELETION_FAILED":
    case "DATA_DELETION_FAILED":
    case "AUTH_DELETION_FAILED":
      return t("adminDeleteUser.errors.partialDeletion");
    case "FINALIZATION_FAILED":
      return t("adminDeleteUser.errors.finalizationFailed");
    case "CORS_ORIGIN_FORBIDDEN":
      return t("adminDeleteUser.errors.corsForbidden");
    case "SERVER_NOT_CONFIGURED":
      return t("adminDeleteUser.errors.notConfigured");
    default:
      return t("adminDeleteUser.errors.serverError");
  }
}

export const AdminDeleteUserModal: React.FC<AdminDeleteUserModalProps> = ({
  targetUser,
  onClose,
  onConfirmDelete,
  onRefreshUsers,
}) => {
  const { t } = useI18n();
  const [confirmEmail, setConfirmEmail] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isUncertainOutcome, setIsUncertainOutcome] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    setConfirmEmail("");
    setIsDeleting(false);
    setIsRefreshing(false);
    setErrorMsg(null);
    setIsUncertainOutcome(false);
    inFlightRef.current = false;
  }, [targetUser?.id]);

  useEffect(() => {
    if (!targetUser) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isDeleting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [targetUser, isDeleting, onClose]);

  if (!targetUser) return null;

  const targetEmail = String(targetUser.email || "").trim();
  const isEmailValid =
    Boolean(targetEmail) &&
    targetEmail !== "(no-email)" &&
    confirmEmail.trim() === targetEmail;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmailValid || isDeleting || inFlightRef.current || isUncertainOutcome) {
      return;
    }

    inFlightRef.current = true;
    setIsDeleting(true);
    setErrorMsg(null);
    setIsUncertainOutcome(false);

    try {
      const result = await onConfirmDelete(targetUser, confirmEmail.trim());
      if (!result.ok) {
        setIsUncertainOutcome(
          Boolean(result.uncertainOutcome) || result.code === "FINALIZATION_FAILED"
        );
        setErrorMsg(resolveLocalizedDeleteError(result, t));
      }
    } catch {
      setIsUncertainOutcome(true);
      setErrorMsg(t("adminDeleteUser.errors.uncertainOutcome"));
    } finally {
      inFlightRef.current = false;
      setIsDeleting(false);
    }
  };

  const handleSafeRefresh = async () => {
    if (isRefreshing || isDeleting) return;
    setIsRefreshing(true);
    try {
      await onRefreshUsers();
      onClose();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-delete-user-modal-title"
      onClick={() => {
        if (!isDeleting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-rose-200 dark:border-rose-800/80 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" />
            </div>
            <h3
              id="admin-delete-user-modal-title"
              className="text-base font-bold text-slate-900 dark:text-white leading-snug"
            >
              {t("adminDeleteUser.modalTitle")}
            </h3>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            aria-label={t("adminDeleteUser.cancelBtn")}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {t("adminDeleteUser.targetEmailLabel")}
            </p>
            <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white break-all mt-0.5 select-all">
              {targetEmail}
            </p>
          </div>

          <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/25 p-3.5 space-y-2 text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <p className="font-medium">{t("adminDeleteUser.permanentWarning")}</p>
            </div>
            <p className="text-[11px] text-rose-800/90 dark:text-rose-300/90 pl-6">
              {t("adminDeleteUser.googleDriveNote")}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-delete-confirm-email"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200 leading-snug"
            >
              {t("adminDeleteUser.emailConfirmInstruction")}
            </label>
            <input
              id="admin-delete-confirm-email"
              type="email"
              autoComplete="off"
              spellCheck={false}
              disabled={isDeleting || isUncertainOutcome}
              value={confirmEmail}
              onChange={(e) => {
                setConfirmEmail(e.target.value);
                if (errorMsg && !isUncertainOutcome) setErrorMsg(null);
              }}
              placeholder={t("adminDeleteUser.emailInputPlaceholder")}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>

          {errorMsg && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 leading-relaxed ${
                isUncertainOutcome
                  ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200"
                  : "border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200"
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1 min-w-0">
                <p>{errorMsg}</p>
                {isUncertainOutcome && (
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={handleSafeRefresh}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100/70 dark:hover:bg-amber-900/40 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                    />
                    <span>{t("adminDeleteUser.refreshUsersBtn")}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={isDeleting}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t("adminDeleteUser.cancelBtn")}
            </button>

            <button
              type="submit"
              disabled={!isEmailValid || isDeleting || isUncertainOutcome}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("adminDeleteUser.deletingBtn")}</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>{t("adminDeleteUser.confirmDeleteBtn")}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
