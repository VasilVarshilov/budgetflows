import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useI18n } from "@/i18n";
import type {
  AdminEmergencyControlAction,
  AdminEmergencyControlResult,
  AdminRuntimeModeMonitoring,
} from "@/types/admin";

export type EmergencyControlExecutionOutcome =
  | {
      status: "verified";
      result: AdminEmergencyControlResult;
    }
  | {
      status: "unverified_after_success";
      result: AdminEmergencyControlResult;
    }
  | {
      status: "error";
      message: string;
    };

interface AdminEmergencyControlsCardProps {
  isAuthorizedAdmin: boolean;
  runtimeMode: AdminRuntimeModeMonitoring | undefined;
  isLoading: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onExecuteAction: (
    action: AdminEmergencyControlAction,
    note?: string
  ) => Promise<EmergencyControlExecutionOutcome>;
}

type GlobalEmergencyStatus =
  | "all_active"
  | "ocr_stopped"
  | "ai_stopped"
  | "all_stopped"
  | "unknown";

function isStopAction(action: AdminEmergencyControlAction): boolean {
  return (
    action === "STOP_ALL_AI" ||
    action === "STOP_OCR" ||
    action === "STOP_AI"
  );
}

export const AdminEmergencyControlsCard: React.FC<
  AdminEmergencyControlsCardProps
> = ({
  isAuthorizedAdmin,
  runtimeMode,
  isLoading,
  isRefreshing,
  onRefresh,
  onExecuteAction,
}) => {
  const { t } = useI18n();
  const [pendingDialogAction, setPendingDialogAction] =
    useState<AdminEmergencyControlAction | null>(null);
  const [auditNote, setAuditNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeAction, setActiveAction] =
    useState<AdminEmergencyControlAction | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning" | "error";
    text: string;
  } | null>(null);

  const isStateVerified = Boolean(
    runtimeMode &&
      !runtimeMode.telemetryUnavailable &&
      runtimeMode.runtimeConfigAvailable &&
      typeof runtimeMode.ocrEmergencyStop === "boolean" &&
      typeof runtimeMode.aiEmergencyStop === "boolean"
  );

  const ocrStopped = isStateVerified ? Boolean(runtimeMode?.ocrEmergencyStop) : null;
  const aiStopped = isStateVerified ? Boolean(runtimeMode?.aiEmergencyStop) : null;

  const globalStatus: GlobalEmergencyStatus = useMemo(() => {
    if (!isStateVerified || ocrStopped === null || aiStopped === null) {
      return "unknown";
    }
    if (ocrStopped && aiStopped) return "all_stopped";
    if (ocrStopped) return "ocr_stopped";
    if (aiStopped) return "ai_stopped";
    return "all_active";
  }, [isStateVerified, ocrStopped, aiStopped]);

  const statusMeta = useMemo(() => {
    switch (globalStatus) {
      case "all_active":
        return {
          label: t("adminEmergencyControls.status.allActive"),
          containerClass:
            "bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-800/80",
          badgeClass:
            "bg-emerald-600 text-white",
          icon: (
            <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ),
        };
      case "ocr_stopped":
        return {
          label: t("adminEmergencyControls.status.ocrStopped"),
          containerClass:
            "bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/80",
          badgeClass: "bg-amber-600 text-white",
          icon: (
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" />
          ),
        };
      case "ai_stopped":
        return {
          label: t("adminEmergencyControls.status.aiStopped"),
          containerClass:
            "bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/80",
          badgeClass: "bg-amber-600 text-white",
          icon: (
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" />
          ),
        };
      case "all_stopped":
        return {
          label: t("adminEmergencyControls.status.allStopped"),
          containerClass:
            "bg-rose-50/90 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800",
          badgeClass: "bg-rose-600 text-white",
          icon: (
            <ShieldAlert className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400" />
          ),
        };
      default:
        return {
          label: t("adminEmergencyControls.status.unknown"),
          containerClass:
            "bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700",
          badgeClass: "bg-slate-600 text-white",
          icon: (
            <AlertTriangle className="w-5 h-5 shrink-0 text-slate-500 dark:text-slate-400" />
          ),
        };
    }
  }, [globalStatus, t]);

  const dialogCopy = useMemo(() => {
    switch (pendingDialogAction) {
      case "STOP_ALL_AI":
        return {
          title: t("adminEmergencyControls.confirm.stopAllTitle"),
          message: t("adminEmergencyControls.confirm.stopAllMessage"),
          confirmLabel: t("adminEmergencyControls.confirm.confirmStopBtn"),
          destructive: true,
        };
      case "RESUME_ALL_AI":
        return {
          title: t("adminEmergencyControls.confirm.resumeAllTitle"),
          message: t("adminEmergencyControls.confirm.resumeAllMessage"),
          confirmLabel: t("adminEmergencyControls.confirm.confirmResumeBtn"),
          destructive: false,
        };
      case "STOP_OCR":
        return {
          title: t("adminEmergencyControls.confirm.stopOcrTitle"),
          message: t("adminEmergencyControls.confirm.stopOcrMessage"),
          confirmLabel: t("adminEmergencyControls.confirm.confirmStopBtn"),
          destructive: true,
        };
      case "RESUME_OCR":
        return {
          title: t("adminEmergencyControls.confirm.resumeOcrTitle"),
          message: t("adminEmergencyControls.confirm.resumeOcrMessage"),
          confirmLabel: t("adminEmergencyControls.confirm.confirmResumeBtn"),
          destructive: false,
        };
      case "STOP_AI":
        return {
          title: t("adminEmergencyControls.confirm.stopAiTitle"),
          message: t("adminEmergencyControls.confirm.stopAiMessage"),
          confirmLabel: t("adminEmergencyControls.confirm.confirmStopBtn"),
          destructive: true,
        };
      case "RESUME_AI":
        return {
          title: t("adminEmergencyControls.confirm.resumeAiTitle"),
          message: t("adminEmergencyControls.confirm.resumeAiMessage"),
          confirmLabel: t("adminEmergencyControls.confirm.confirmResumeBtn"),
          destructive: false,
        };
      default:
        return null;
    }
  }, [pendingDialogAction, t]);

  const openConfirmation = (action: AdminEmergencyControlAction) => {
    if (!isAuthorizedAdmin || isSubmitting) return;
    if (!isStopAction(action) && !isStateVerified) return;
    setAuditNote("");
    setPendingDialogAction(action);
  };

  const closeConfirmation = () => {
    if (isSubmitting) return;
    setPendingDialogAction(null);
    setAuditNote("");
  };

  const handleConfirmAction = async () => {
    const action = pendingDialogAction;
    if (!action || !isAuthorizedAdmin || isSubmitting) return;
    if (!isStopAction(action) && !isStateVerified) {
      setPendingDialogAction(null);
      return;
    }

    const noteToSend = auditNote.trim().slice(0, 300) || undefined;
    setIsSubmitting(true);
    setActiveAction(action);
    setFeedback(null);

    try {
      const outcome = await onExecuteAction(action, noteToSend);
      setPendingDialogAction(null);
      setAuditNote("");

      if (outcome.status === "verified") {
        const actionLabel = t(`adminEmergencyControls.actions.${action}`);
        setFeedback({
          tone: "success",
          text: outcome.result.changed
            ? t("adminEmergencyControls.feedback.successChanged").replace(
                "{action}",
                actionLabel
              )
            : t("adminEmergencyControls.feedback.successNoChange").replace(
                "{action}",
                actionLabel
              ),
        });
      } else if (outcome.status === "unverified_after_success") {
        setFeedback({
          tone: "warning",
          text: t("adminEmergencyControls.feedback.statusUnverifiedAfterSuccess"),
        });
      } else {
        setFeedback({
          tone: "error",
          text: outcome.message || t("adminEmergencyControls.feedback.errorFallback"),
        });
      }
    } catch (err: any) {
      setPendingDialogAction(null);
      setAuditNote("");
      setFeedback({
        tone: "error",
        text: err?.message || t("adminEmergencyControls.feedback.errorFallback"),
      });
    } finally {
      setIsSubmitting(false);
      setActiveAction(null);
    }
  };

  const stopDisabled = !isAuthorizedAdmin || isSubmitting;
  const resumeDisabled = !isAuthorizedAdmin || isSubmitting || !isStateVerified;

  const renderFlagBadge = (stopped: boolean | null) => {
    if (stopped === null) {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">
          {t("adminEmergencyControls.status.unavailableBadge")}
        </span>
      );
    }
    if (stopped) {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
          {t("adminEmergencyControls.status.stoppedBadge")}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-600 text-white">
        {t("adminEmergencyControls.status.activeBadge")}
      </span>
    );
  };

  return (
    <section
      aria-labelledby="emergency-ai-controls-heading"
      className={`rounded-2xl border p-4 sm:p-5 space-y-4 overflow-hidden min-w-0 ${statusMeta.containerClass}`}
    >
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          {statusMeta.icon}
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="emergency-ai-controls-heading"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                {t("adminEmergencyControls.title")}
              </h2>
              <span
                role="status"
                aria-live="polite"
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide uppercase ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {t("adminEmergencyControls.description")}
            </p>
            {runtimeMode?.updatedAt && isStateVerified && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {t("adminEmergencyControls.lastUpdatedLabel")}:{" "}
                {new Date(runtimeMode.updatedAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={isLoading || isRefreshing || isSubmitting}
          onClick={onRefresh}
          aria-label={t("adminEmergencyControls.refreshBtn")}
          className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shrink-0 self-start"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isLoading || isRefreshing ? "animate-spin" : ""}`}
          />
          <span>
            {isLoading || isRefreshing
              ? t("adminEmergencyControls.refreshingBtn")
              : t("adminEmergencyControls.refreshBtn")}
          </span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.tone === "success" ? "status" : "alert"}
          className={`p-3 rounded-xl border text-xs font-medium flex items-start gap-2.5 ${
            feedback.tone === "success"
              ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200"
              : feedback.tone === "warning"
              ? "border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100"
              : "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200"
          }`}
        >
          {feedback.tone === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                feedback.tone === "warning"
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      {/* Unknown State Notice */}
      {!isStateVerified && !isLoading && (
        <div
          role="alert"
          className="p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/70 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{t("adminEmergencyControls.feedback.unknownStateNotice")}</span>
        </div>
      )}

      {/* 3 Control Groups */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Global Control */}
        <div className="p-3.5 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100">
              {t("adminEmergencyControls.globalControlsLabel")}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            <button
              type="button"
              disabled={stopDisabled}
              onClick={() => openConfirmation("STOP_ALL_AI")}
              aria-label={t("adminEmergencyControls.actions.STOP_ALL_AI")}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              {isSubmitting && activeAction === "STOP_ALL_AI" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span>{t("adminEmergencyControls.actions.STOP_ALL_AI")}</span>
            </button>
            <button
              type="button"
              disabled={resumeDisabled}
              onClick={() => openConfirmation("RESUME_ALL_AI")}
              aria-label={t("adminEmergencyControls.actions.RESUME_ALL_AI")}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {isSubmitting && activeAction === "RESUME_ALL_AI" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span>{t("adminEmergencyControls.actions.RESUME_ALL_AI")}</span>
            </button>
          </div>
        </div>

        {/* OCR Independent Control */}
        <div className="p-3.5 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 space-y-3 min-w-0">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {t("adminEmergencyControls.ocrControlsLabel")}
              </span>
              {renderFlagBadge(ocrStopped)}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t("adminEmergencyControls.ocrControlsHint")}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            <button
              type="button"
              disabled={stopDisabled}
              onClick={() => openConfirmation("STOP_OCR")}
              aria-label={t("adminEmergencyControls.actions.STOP_OCR")}
              className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              {isSubmitting && activeAction === "STOP_OCR" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span>{t("adminEmergencyControls.actions.STOP_OCR")}</span>
            </button>
            <button
              type="button"
              disabled={resumeDisabled}
              onClick={() => openConfirmation("RESUME_OCR")}
              aria-label={t("adminEmergencyControls.actions.RESUME_OCR")}
              className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {isSubmitting && activeAction === "RESUME_OCR" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span>{t("adminEmergencyControls.actions.RESUME_OCR")}</span>
            </button>
          </div>
        </div>

        {/* AI Independent Control */}
        <div className="p-3.5 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 space-y-3 min-w-0">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {t("adminEmergencyControls.aiControlsLabel")}
              </span>
              {renderFlagBadge(aiStopped)}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t("adminEmergencyControls.aiControlsHint")}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            <button
              type="button"
              disabled={stopDisabled}
              onClick={() => openConfirmation("STOP_AI")}
              aria-label={t("adminEmergencyControls.actions.STOP_AI")}
              className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              {isSubmitting && activeAction === "STOP_AI" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span>{t("adminEmergencyControls.actions.STOP_AI")}</span>
            </button>
            <button
              type="button"
              disabled={resumeDisabled}
              onClick={() => openConfirmation("RESUME_AI")}
              aria-label={t("adminEmergencyControls.actions.RESUME_AI")}
              className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {isSubmitting && activeAction === "RESUME_AI" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span>{t("adminEmergencyControls.actions.RESUME_AI")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* In-flight request limitation & preservation disclosure */}
      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300 border-t border-slate-200/70 dark:border-slate-700/70 pt-3">
        {t("adminEmergencyControls.inFlightNotice")}
      </p>

      {/* Reusable AlertDialog confirmation */}
      <AlertDialog
        open={Boolean(pendingDialogAction)}
        onOpenChange={(open) => {
          if (!open) closeConfirmation();
        }}
      >
        <AlertDialogContent className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-[calc(100%-2rem)]">
          <AlertDialogHeader className="space-y-2 text-left">
            <AlertDialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              {dialogCopy?.destructive ? (
                <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span>{dialogCopy?.title}</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
              {dialogCopy?.message}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-1.5 pt-1">
            <label
              htmlFor="emergency-control-audit-note"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {t("adminEmergencyControls.confirm.noteLabel")}
            </label>
            <input
              id="emergency-control-audit-note"
              type="text"
              maxLength={300}
              disabled={isSubmitting}
              value={auditNote}
              onChange={(e) => setAuditNote(e.target.value)}
              placeholder={t("adminEmergencyControls.confirm.notePlaceholder")}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            />
          </div>

          <AlertDialogFooter className="gap-2 sm:gap-2 pt-2">
            <AlertDialogCancel
              disabled={isSubmitting}
              onClick={closeConfirmation}
              className="min-h-[42px] rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold mt-0 cursor-pointer"
            >
              {t("adminEmergencyControls.confirm.cancelBtn")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isSubmitting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmAction();
              }}
              className={`min-h-[42px] rounded-xl text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                dialogCopy?.destructive
                  ? "bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-500"
                  : "bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-500"
              }`}
            >
              {isSubmitting && (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              )}
              <span>
                {isSubmitting
                  ? t("adminEmergencyControls.confirm.submittingBtn")
                  : dialogCopy?.confirmLabel}
              </span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
