import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Crown,
  FlaskConical,
  History,
  Loader2,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import type { UserRole } from "@shared/adminAccess";
import { useI18n } from "@/i18n";
import { getSupabaseClientAsync } from "@/utils/supabaseClient";
import {
  resolveValidDeleteAccountAccessToken,
  useSupabaseAuth,
} from "@/utils/supabaseAuthContext";
import {
  adminDeleteUserAccount,
  adminUnbindGoogleDriveAccount,
  decideAdminUpgradeRequest,
  expireAdminUserTrial,
  fetchAdminOverview,
  recoverAdminUserProfile,
  resetAdminUserUsage,
  setAdminAiEmergencyControl,
  updateAdminRuntimeOcrConfig,
  updateAdminRuntimeAiConfig,
  updateAdminUserPlan,
  updateAdminUserRole,
  type AdminDeleteUserEdgeResponse,
} from "@/utils/adminApi";
import type {
  AdminEmergencyControlAction,
  AdminOverviewResponse,
  AdminUserRecord,
} from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { SubscriptionStatus } from "@/types/supabase";
import { AdminUsersSection } from "./AdminUsersSection";
import { AdminUserDetailsModal } from "./AdminUserDetailsModal";
import { AdminDeleteUserModal } from "./AdminDeleteUserModal";
import { AdminUpgradeRequestsSection } from "./AdminUpgradeRequestsSection";
import { AdminAnalyticsHealthSection } from "./AdminAnalyticsHealthSection";
import { AdminAuditLogSection } from "./AdminAuditLogSection";
import { AdminSimulatorSection } from "./AdminSimulatorSection";
import {
  AdminEmergencyControlsCard,
  type EmergencyControlExecutionOutcome,
} from "./AdminEmergencyControlsCard";

type AdminSectionTab =
  | "overview"
  | "users"
  | "upgrade_requests"
  | "simulator"
  | "analytics_health"
  | "audit_log";

export const AdminPortalTab: React.FC = () => {
  const { t } = useI18n();
  const {
    user,
    isAdmin: isAuthorizedAdmin,
    userRole,
    effectivePlanState,
    effectiveEntitlement,
    freeCommunityMode,
    runtimeConfig,
    isSimulationActive,
    simulatedPlan,
    startPlanSimulation,
    exitPlanSimulation,
    refreshAccountState,
  } = useSupabaseAuth();

  const [activeSection, setActiveSection] = useState<AdminSectionTab>("overview");
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [deleteTargetUser, setDeleteTargetUser] = useState<AdminUserRecord | null>(null);
  const [deleteSuccessBanner, setDeleteSuccessBanner] = useState<string | null>(null);

  const [showRuntimeControls, setShowRuntimeControls] = useState(false);
  const [draftFreeCommunityMode, setDraftFreeCommunityMode] = useState(true);
  const [draftEmergencyStop, setDraftEmergencyStop] = useState(false);
  const [draftDailyLimit, setDraftDailyLimit] = useState("1");
  const [draftMonthlyLimit, setDraftMonthlyLimit] = useState("30");
  const [draftGlobalDailyLimit, setDraftGlobalDailyLimit] = useState("100");
  const [draftGlobalMonthlyLimit, setDraftGlobalMonthlyLimit] = useState("2000");
  const [draftRuntimeNote, setDraftRuntimeNote] = useState("");
  const [isSavingRuntimeConfig, setIsSavingRuntimeConfig] = useState(false);
  const [runtimeConfigFeedback, setRuntimeConfigFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [draftAiEmergencyStop, setDraftAiEmergencyStop] = useState(false);
  const [draftAiDailyLimit, setDraftAiDailyLimit] = useState("2");
  const [draftAiMonthlyLimit, setDraftAiMonthlyLimit] = useState("60");
  const [draftAiGlobalDailyLimit, setDraftAiGlobalDailyLimit] = useState("200");
  const [draftAiGlobalMonthlyLimit, setDraftAiGlobalMonthlyLimit] = useState("4000");
  const [draftAiRuntimeNote, setDraftAiRuntimeNote] = useState("");
  const [isSavingAiRuntimeConfig, setIsSavingAiRuntimeConfig] = useState(false);
  const [aiRuntimeConfigFeedback, setAiRuntimeConfigFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const overviewRequestSeqRef = useRef(0);

  const loadOverview = useCallback(
    async (opts?: { silent?: boolean }): Promise<AdminOverviewResponse | null> => {
      if (!isAuthorizedAdmin || !user?.id) {
        setIsLoading(false);
        return null;
      }
      const seq = ++overviewRequestSeqRef.current;
      if (opts?.silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMsg(null);
      try {
        const data = await fetchAdminOverview();
        // Prevent stale responses from overwriting newer authoritative state
        if (seq !== overviewRequestSeqRef.current) {
          return null;
        }
        setOverview(data);
        return data;
      } catch (err: any) {
        if (seq === overviewRequestSeqRef.current) {
          setErrorMsg(err?.message || "Failed loading Admin Portal telemetry.");
        }
        return null;
      } finally {
        if (seq === overviewRequestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [isAuthorizedAdmin, user?.id]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!isAuthorizedAdmin || !user?.id) return;
    const handleFocus = () => {
      void loadOverview({ silent: true });
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadOverview({ silent: true });
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isAuthorizedAdmin, user?.id, loadOverview]);

  const handleEmergencyControlAction = useCallback(
    async (
      action: AdminEmergencyControlAction,
      note?: string
    ): Promise<EmergencyControlExecutionOutcome> => {
      try {
        const result = await setAdminAiEmergencyControl(action, note);
        const [refreshedOverview] = await Promise.all([
          loadOverview({ silent: true }),
          refreshAccountState().catch(() => undefined),
        ]);
        const verified = Boolean(
          refreshedOverview?.runtimeMode &&
            !refreshedOverview.runtimeMode.telemetryUnavailable &&
            refreshedOverview.runtimeMode.runtimeConfigAvailable
        );
        if (!verified) {
          return {
            status: "unverified_after_success",
            result,
          };
        }
        return {
          status: "verified",
          result,
        };
      } catch (err: any) {
        const rawMessage = String(err?.message || "").trim();
        const isMissingRpc =
          /admin_set_ai_emergency_controls/i.test(rawMessage) &&
          /does not exist|schema cache|Could not find/i.test(rawMessage);
        return {
          status: "error",
          message: isMissingRpc
            ? t("adminEmergencyControls.feedback.migrationMissingNotice")
            : rawMessage || t("adminEmergencyControls.feedback.errorFallback"),
        };
      }
    },
    [loadOverview, refreshAccountState, t]
  );

  useEffect(() => {
    const monitoring = overview?.runtimeMode;
    if (!monitoring || monitoring.telemetryUnavailable) return;
    setDraftFreeCommunityMode(monitoring.freeCommunityMode);
    setDraftEmergencyStop(monitoring.ocrEmergencyStop);
    if (monitoring.communityOcrDailyLimit !== null) {
      setDraftDailyLimit(String(monitoring.communityOcrDailyLimit));
    }
    if (monitoring.communityOcrMonthlyLimit !== null) {
      setDraftMonthlyLimit(String(monitoring.communityOcrMonthlyLimit));
    }
    if (monitoring.communityOcrGlobalDailyLimit !== null) {
      setDraftGlobalDailyLimit(String(monitoring.communityOcrGlobalDailyLimit));
    }
    if (monitoring.communityOcrGlobalMonthlyLimit !== null) {
      setDraftGlobalMonthlyLimit(String(monitoring.communityOcrGlobalMonthlyLimit));
    }
    if (typeof monitoring.aiEmergencyStop === "boolean") {
      setDraftAiEmergencyStop(monitoring.aiEmergencyStop);
    }
    if (
      monitoring.communityAiDailyLimit !== null &&
      monitoring.communityAiDailyLimit !== undefined
    ) {
      setDraftAiDailyLimit(String(monitoring.communityAiDailyLimit));
    }
    if (
      monitoring.communityAiMonthlyLimit !== null &&
      monitoring.communityAiMonthlyLimit !== undefined
    ) {
      setDraftAiMonthlyLimit(String(monitoring.communityAiMonthlyLimit));
    }
    if (
      monitoring.communityAiGlobalDailyLimit !== null &&
      monitoring.communityAiGlobalDailyLimit !== undefined
    ) {
      setDraftAiGlobalDailyLimit(String(monitoring.communityAiGlobalDailyLimit));
    }
    if (
      monitoring.communityAiGlobalMonthlyLimit !== null &&
      monitoring.communityAiGlobalMonthlyLimit !== undefined
    ) {
      setDraftAiGlobalMonthlyLimit(String(monitoring.communityAiGlobalMonthlyLimit));
    }
  }, [overview?.runtimeMode]);

  const handleSaveRuntimeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setRuntimeConfigFeedback(null);

    const dailyLimit = Math.trunc(Number(draftDailyLimit));
    const monthlyLimit = Math.trunc(Number(draftMonthlyLimit));
    const globalDailyLimit = Math.trunc(Number(draftGlobalDailyLimit));
    const globalMonthlyLimit = Math.trunc(Number(draftGlobalMonthlyLimit));

    if (
      !Number.isFinite(dailyLimit) ||
      dailyLimit < 1 ||
      !Number.isFinite(monthlyLimit) ||
      monthlyLimit < 1 ||
      !Number.isFinite(globalDailyLimit) ||
      globalDailyLimit < 1 ||
      !Number.isFinite(globalMonthlyLimit) ||
      globalMonthlyLimit < 1
    ) {
      setRuntimeConfigFeedback({
        type: "error",
        text: "All daily and monthly OCR limits must be positive integers (>= 1).",
      });
      return;
    }

    setIsSavingRuntimeConfig(true);
    try {
      await updateAdminRuntimeOcrConfig({
        freeCommunityMode: draftFreeCommunityMode,
        ocrEmergencyStop: draftEmergencyStop,
        communityOcrDailyLimit: dailyLimit,
        communityOcrMonthlyLimit: monthlyLimit,
        communityOcrGlobalDailyLimit: globalDailyLimit,
        communityOcrGlobalMonthlyLimit: globalMonthlyLimit,
        note: draftRuntimeNote.trim() || undefined,
      });
      setDraftRuntimeNote("");
      await Promise.all([loadOverview({ silent: true }), refreshAccountState()]);
      setRuntimeConfigFeedback({
        type: "success",
        text: "Runtime OCR configuration updated and logged in Audit History.",
      });
    } catch (err: any) {
      setRuntimeConfigFeedback({
        type: "error",
        text: err?.message || "Failed updating runtime OCR configuration.",
      });
    } finally {
      setIsSavingRuntimeConfig(false);
    }
  };

  const handleSaveAiRuntimeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiRuntimeConfigFeedback(null);

    const dailyLimit = Math.trunc(Number(draftAiDailyLimit));
    const monthlyLimit = Math.trunc(Number(draftAiMonthlyLimit));
    const globalDailyLimit = Math.trunc(Number(draftAiGlobalDailyLimit));
    const globalMonthlyLimit = Math.trunc(Number(draftAiGlobalMonthlyLimit));

    if (
      !Number.isFinite(dailyLimit) ||
      dailyLimit < 1 ||
      !Number.isFinite(monthlyLimit) ||
      monthlyLimit < 1 ||
      !Number.isFinite(globalDailyLimit) ||
      globalDailyLimit < 1 ||
      !Number.isFinite(globalMonthlyLimit) ||
      globalMonthlyLimit < 1
    ) {
      setAiRuntimeConfigFeedback({
        type: "error",
        text: "All daily and monthly AI limits must be positive integers (>= 1).",
      });
      return;
    }

    setIsSavingAiRuntimeConfig(true);
    try {
      await updateAdminRuntimeAiConfig({
        freeCommunityMode: draftFreeCommunityMode,
        aiEmergencyStop: draftAiEmergencyStop,
        communityAiDailyLimit: dailyLimit,
        communityAiMonthlyLimit: monthlyLimit,
        communityAiGlobalDailyLimit: globalDailyLimit,
        communityAiGlobalMonthlyLimit: globalMonthlyLimit,
        note: draftAiRuntimeNote.trim() || undefined,
      });
      setDraftAiRuntimeNote("");
      await Promise.all([loadOverview({ silent: true }), refreshAccountState()]);
      setAiRuntimeConfigFeedback({
        type: "success",
        text: "Runtime AI configuration updated and logged in Audit History.",
      });
    } catch (err: any) {
      setAiRuntimeConfigFeedback({
        type: "error",
        text: err?.message || "Failed updating runtime AI configuration.",
      });
    } finally {
      setIsSavingAiRuntimeConfig(false);
    }
  };

  const selectedUser: AdminUserRecord | null = useMemo(() => {
    if (!selectedUserId || !overview) return null;
    return overview.users.find((u) => u.id === selectedUserId) || null;
  }, [selectedUserId, overview]);

  const syncSelfIfNeeded = async (targetUserId: string) => {
    if (user?.id && targetUserId === user.id) {
      await refreshAccountState();
    }
  };

  const handleUpdateUserPlan = async (
    userId: string,
    payload: {
      plan: UserPlan;
      subscriptionStatus: SubscriptionStatus;
      note: string;
      actionVariant?: string;
    }
  ) => {
    await updateAdminUserPlan(userId, payload);
    await Promise.all([loadOverview({ silent: true }), syncSelfIfNeeded(userId)]);
  };

  const handleExpireUserTrial = async (userId: string, note?: string) => {
    await expireAdminUserTrial(userId, note);
    await Promise.all([loadOverview({ silent: true }), syncSelfIfNeeded(userId)]);
  };

  const handleResetUserUsage = async (
    userId: string,
    scope: "ocr" | "ai" | "all",
    note?: string
  ) => {
    await resetAdminUserUsage(userId, scope, note);
    await Promise.all([loadOverview({ silent: true }), syncSelfIfNeeded(userId)]);
  };

  const handleUpdateUserRole = async (
    userId: string,
    role: UserRole,
    note?: string
  ) => {
    await updateAdminUserRole(userId, role, note);
    await Promise.all([loadOverview({ silent: true }), syncSelfIfNeeded(userId)]);
  };

  const handleRecoverUserProfile = async (userId: string) => {
    await recoverAdminUserProfile(userId);
    await Promise.all([loadOverview({ silent: true }), syncSelfIfNeeded(userId)]);
  };

  const handleUnbindGoogleDrive = async (userId: string, note?: string) => {
    await adminUnbindGoogleDriveAccount(userId, note);
    await Promise.all([loadOverview({ silent: true }), syncSelfIfNeeded(userId)]);
  };

  const handleUpgradeDecision = async (
    requestId: string,
    decision: "APPROVE" | "REJECT"
  ) => {
    await decideAdminUpgradeRequest(requestId, decision);
    await Promise.all([loadOverview({ silent: true }), refreshAccountState()]);
  };

  const handleConfirmDeleteUser = async (
    targetUser: AdminUserRecord,
    confirmEmail: string
  ): Promise<AdminDeleteUserEdgeResponse> => {
    if (!user?.id) {
      return {
        ok: false,
        code: "SESSION_EXPIRED",
        error: "Administrator session required.",
        uncertainOutcome: false,
      };
    }

    const activeClient = await getSupabaseClientAsync();
    if (!activeClient) {
      return {
        ok: false,
        code: "SERVER_NOT_CONFIGURED",
        error: "Supabase client is not configured.",
        uncertainOutcome: false,
      };
    }

    const tokenCheck = await resolveValidDeleteAccountAccessToken(
      activeClient,
      user.id
    );
    if (!tokenCheck.ok) {
      return {
        ok: false,
        code: tokenCheck.code,
        error: tokenCheck.error,
        uncertainOutcome: false,
      };
    }

    const result = await adminDeleteUserAccount({
      accessToken: tokenCheck.accessToken,
      targetUserId: targetUser.id,
      confirmEmail,
    });

    if (result.ok) {
      setDeleteTargetUser(null);
      if (selectedUserId === targetUser.id) {
        setSelectedUserId(null);
      }
      setDeleteSuccessBanner(
        t("adminDeleteUser.successMessage").replace("{email}", targetUser.email)
      );
      await loadOverview({ silent: true });
    }

    return result;
  };

  // Defense-in-depth: never render admin telemetry if user is not on allowlist
  if (!isAuthorizedAdmin) {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 p-6 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Admin Access Restricted
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          This area is restricted to authorized platform administrators.
        </p>
      </div>
    );
  }

  const sectionTabs: {
    id: AdminSectionTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: "overview", label: "Dashboard", icon: ShieldCheck },
    {
      id: "users",
      label: "Users",
      icon: Users,
      badge: overview?.summary.totalUsers,
    },
    {
      id: "upgrade_requests",
      label: "Upgrade Requests",
      icon: ArrowUpRight,
      badge: overview?.summary.pendingUpgradeRequests,
    },
    {
      id: "simulator",
      label: "Subscription Simulator",
      icon: FlaskConical,
    },
    {
      id: "analytics_health",
      label: "Analytics & Cloud Health",
      icon: Activity,
    },
    {
      id: "audit_log",
      label: "Audit Log",
      icon: History,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
              Admin Portal
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Signed in as {user?.email} · Role: {userRole} · Stored Plan: {effectivePlanState.storedPlan} · Effective:{" "}
            {isSimulationActive && simulatedPlan
              ? `Simulating ${simulatedPlan}`
              : effectiveEntitlement === "ADMIN_UNRESTRICTED"
              ? "ADMIN_UNRESTRICTED (Unlimited Access)"
              : effectivePlanState.effectivePlan}
            {overview?.generatedAt
              ? ` · Last refreshed ${new Date(overview.generatedAt).toLocaleTimeString()}`
              : ""}
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading || isRefreshing}
          onClick={() => loadOverview({ silent: true })}
          className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw
            className={`w-4 h-4 ${isRefreshing || isLoading ? "animate-spin" : ""}`}
          />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {deleteSuccessBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/35 px-4 py-3 flex items-center justify-between gap-3 text-xs font-medium text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate">{deleteSuccessBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setDeleteSuccessBanner(null)}
            aria-label={t("common.close")}
            className="p-1 rounded-lg text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Always-visible Emergency AI Controls (above quota configuration & outside collapsed panels) */}
      <AdminEmergencyControlsCard
        isAuthorizedAdmin={isAuthorizedAdmin}
        runtimeMode={overview?.runtimeMode}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        onRefresh={() => void loadOverview({ silent: true })}
        onExecuteAction={handleEmergencyControlAction}
      />

      {/* Community Mode & OCR Guardrail Status Banner */}
      {(() => {
        const monitoring = overview?.runtimeMode;
        const telemetryUnavailable = Boolean(monitoring?.telemetryUnavailable);
        const isCommunityActive = monitoring
          ? monitoring.freeCommunityMode
          : freeCommunityMode;
        const perUserDailyCap = monitoring
          ? monitoring.communityOcrDailyLimit
          : runtimeConfig.communityOcrDailyLimit;
        const perUserMonthlyCap = monitoring
          ? monitoring.communityOcrMonthlyLimit
          : runtimeConfig.communityOcrMonthlyLimit;
        const emergencyStopActive = monitoring
          ? monitoring.ocrEmergencyStop
          : runtimeConfig.ocrEmergencyStop;
        const aiEmergencyStopActive = Boolean(
          monitoring ? monitoring.aiEmergencyStop : runtimeConfig.aiEmergencyStop
        );
        const aiDailyCap = monitoring?.communityAiDailyLimit ?? runtimeConfig.communityAiDailyLimit;
        const aiMonthlyCap =
          monitoring?.communityAiMonthlyLimit ?? runtimeConfig.communityAiMonthlyLimit;
        const configAvailable = monitoring
          ? monitoring.runtimeConfigAvailable
          : runtimeConfig.runtimeConfigAvailable;

        const topBlockedReasons = monitoring
          ? Object.entries(monitoring.blockedMonthlyByReason || {})
              .filter(([, count]) => count > 0)
              .sort((a, b) => b[1] - a[1])
          : [];
        const topAiBlockedReasons = monitoring
          ? Object.entries(monitoring.aiBlockedMonthlyByReason || {})
              .filter(([, count]) => count > 0)
              .sort((a, b) => b[1] - a[1])
          : [];

        return (
          <div
            className={`rounded-2xl border p-4 space-y-4 ${
              telemetryUnavailable || emergencyStopActive || aiEmergencyStopActive || !configAvailable
                ? "bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/80 text-rose-950 dark:text-rose-100"
                : isCommunityActive
                ? "bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100"
                : "bg-indigo-50/90 dark:bg-indigo-950/35 border-indigo-200 dark:border-indigo-800/80 text-indigo-950 dark:text-indigo-100"
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                {telemetryUnavailable || emergencyStopActive || aiEmergencyStopActive || !configAvailable ? (
                  <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                ) : (
                  <ShieldCheck
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      isCommunityActive
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-indigo-600 dark:text-indigo-400"
                    }`}
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-extrabold tracking-wide uppercase">
                      {telemetryUnavailable
                        ? "OCR / AI TELEMETRY UNAVAILABLE"
                        : isCommunityActive
                        ? "COMMUNITY MODE ACTIVE"
                        : "COMMERCIAL MODE ACTIVE"}
                    </span>
                    {telemetryUnavailable && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
                        TELEMETRY UNAVAILABLE
                      </span>
                    )}
                    {emergencyStopActive && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
                        OCR EMERGENCY STOP
                      </span>
                    )}
                    {aiEmergencyStopActive && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
                        AI EMERGENCY STOP
                      </span>
                    )}
                    {!configAvailable && !telemetryUnavailable && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
                        CONFIG UNAVAILABLE (FAIL-CLOSED)
                      </span>
                    )}
                  </div>
                  <p className="text-xs opacity-90">
                    {telemetryUnavailable
                      ? monitoring?.errorMessage ||
                        "Runtime OCR/AI monitoring RPC is unavailable. Requests fail closed until configuration telemetry recovers."
                      : isCommunityActive
                      ? "All application features are free with accumulating daily OCR (1/UTC day) and AI (2/UTC day) credits, monthly UTC reset, and global capacity guardrails."
                      : "Standard commercial subscription plans (BASIC / PLUS / PREMIUM / TRIAL) are currently enforced."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowRuntimeControls((prev) => !prev)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300/80 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 hover:bg-white dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 self-start lg:self-auto"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{showRuntimeControls ? "Hide Controls" : "Configure Guardrails"}</span>
              </button>
            </div>

            {telemetryUnavailable ? (
              <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-900 dark:text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  Telemetry unavailable — apply Migration 014 / 015 or refresh after verifying RPC permissions (`admin_get_runtime_ocr_monitoring`).
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-slate-200/70 dark:border-slate-700/70">
                  <span className="block text-[11px] opacity-75">User OCR Credit Model</span>
                  <span className="font-bold tabular-nums">
                    {perUserDailyCap === null ||
                    perUserDailyCap < 1 ||
                    perUserMonthlyCap === null ||
                    perUserMonthlyCap < 1
                      ? "Blocked (Fail-Closed)"
                      : `+${perUserDailyCap} credit / UTC day · Max ${monitoring?.monthlyMaxCredits ?? monitoring?.utcMonthDays ?? perUserMonthlyCap}/mo`}
                  </span>
                  <span className="block text-[10px] opacity-70 mt-0.5">
                    Accumulates daily · Resets 1st UTC
                  </span>
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-slate-200/70 dark:border-slate-700/70">
                  <span className="block text-[11px] opacity-75">
                    Global OCR Today ({monitoring?.utcDayKey || "UTC"})
                  </span>
                  <span className="font-bold tabular-nums">
                    {monitoring
                      ? `${monitoring.globalDailyOcrUsed} / ${
                          monitoring.communityOcrGlobalDailyLimit ?? "Unavailable"
                        }${
                          monitoring.globalDailyOcrRemaining !== null
                            ? ` (${monitoring.globalDailyOcrRemaining} left)`
                            : ""
                        }`
                      : "Unavailable"}
                  </span>
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-slate-200/70 dark:border-slate-700/70">
                  <span className="block text-[11px] opacity-75">
                    Global OCR Month ({monitoring?.utcMonthKey || "UTC"})
                  </span>
                  <span className="font-bold tabular-nums">
                    {monitoring
                      ? `${monitoring.globalMonthlyOcrUsed} / ${
                          monitoring.communityOcrGlobalMonthlyLimit ?? "Unavailable"
                        }${
                          monitoring.globalMonthlyOcrRemaining !== null
                            ? ` (${monitoring.globalMonthlyOcrRemaining} left)`
                            : ""
                        }`
                      : "Unavailable"}
                  </span>
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-slate-200/70 dark:border-slate-700/70">
                  <span className="block text-[11px] opacity-75">
                    Blocked Attempts (Today / Month)
                  </span>
                  <span className="font-bold tabular-nums">
                    {monitoring
                      ? `${monitoring.blockedDailyCount} / ${monitoring.blockedMonthlyCount}`
                      : "Unavailable"}
                  </span>
                  {topBlockedReasons.length > 0 && (
                    <span className="block text-[10px] opacity-75 truncate mt-0.5">
                      {topBlockedReasons
                        .slice(0, 2)
                        .map(([reason, cnt]) => `${reason}: ${cnt}`)
                        .join(" · ")}
                    </span>
                  )}
                </div>

                {/* AI Resource Protection Monitoring Row */}
                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-indigo-200/70 dark:border-indigo-800/70">
                  <span className="block text-[11px] opacity-75">User AI Credit Model</span>
                  <span className="font-bold tabular-nums">
                    {aiDailyCap === null ||
                    aiDailyCap === undefined ||
                    aiDailyCap < 1 ||
                    aiMonthlyCap === null ||
                    aiMonthlyCap === undefined ||
                    aiMonthlyCap < 1
                      ? "Blocked (Fail-Closed)"
                      : `+${aiDailyCap} credits / UTC day · Max ${monitoring?.aiMonthlyMaxCredits ?? aiMonthlyCap}/mo`}
                  </span>
                  <span className="block text-[10px] opacity-70 mt-0.5">
                    Shared AI pool · Resets 1st UTC
                  </span>
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-indigo-200/70 dark:border-indigo-800/70">
                  <span className="block text-[11px] opacity-75">
                    Global AI Today ({monitoring?.utcDayKey || "UTC"})
                  </span>
                  <span className="font-bold tabular-nums">
                    {monitoring
                      ? `${monitoring.globalDailyAiUsed ?? 0} / ${
                          monitoring.communityAiGlobalDailyLimit ?? "Unavailable"
                        }${
                          monitoring.globalDailyAiRemaining !== null &&
                          monitoring.globalDailyAiRemaining !== undefined
                            ? ` (${monitoring.globalDailyAiRemaining} left)`
                            : ""
                        }`
                      : "Unavailable"}
                  </span>
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-indigo-200/70 dark:border-indigo-800/70">
                  <span className="block text-[11px] opacity-75">
                    Global AI Month ({monitoring?.utcMonthKey || "UTC"})
                  </span>
                  <span className="font-bold tabular-nums">
                    {monitoring
                      ? `${monitoring.globalMonthlyAiUsed ?? 0} / ${
                          monitoring.communityAiGlobalMonthlyLimit ?? "Unavailable"
                        }${
                          monitoring.globalMonthlyAiRemaining !== null &&
                          monitoring.globalMonthlyAiRemaining !== undefined
                            ? ` (${monitoring.globalMonthlyAiRemaining} left)`
                            : ""
                        }`
                      : "Unavailable"}
                  </span>
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-indigo-200/70 dark:border-indigo-800/70">
                  <span className="block text-[11px] opacity-75">
                    AI Blocked (Today / Month)
                  </span>
                  <span className="font-bold tabular-nums">
                    {monitoring
                      ? `${monitoring.aiBlockedDailyCount ?? 0} / ${monitoring.aiBlockedMonthlyCount ?? 0}`
                      : "Unavailable"}
                  </span>
                  {topAiBlockedReasons.length > 0 && (
                    <span className="block text-[10px] opacity-75 truncate mt-0.5">
                      {topAiBlockedReasons
                        .slice(0, 2)
                        .map(([reason, cnt]) => `${reason}: ${cnt}`)
                        .join(" · ")}
                    </span>
                  )}
                </div>
              </div>
            )}

            {showRuntimeControls && (
              <form
                onSubmit={handleSaveRuntimeConfig}
                className="p-4 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-bold">
                    Runtime OCR Guardrails & Mode Configuration
                  </h3>
                  {monitoring?.updatedAt && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Last updated {new Date(monitoring.updatedAt).toLocaleString()}
                    </span>
                  )}
                </div>

                {runtimeConfigFeedback && (
                  <div
                    className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                      runtimeConfigFeedback.type === "success"
                        ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
                        : "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200"
                    }`}
                  >
                    {runtimeConfigFeedback.type === "success" ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{runtimeConfigFeedback.text}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 cursor-pointer sm:col-span-1">
                    <input
                      type="checkbox"
                      checked={draftFreeCommunityMode}
                      onChange={(e) => setDraftFreeCommunityMode(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="font-semibold">Community Mode</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 cursor-pointer sm:col-span-1">
                    <input
                      type="checkbox"
                      checked={draftEmergencyStop}
                      onChange={(e) => setDraftEmergencyStop(e.target.checked)}
                      className="rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="font-semibold text-rose-800 dark:text-rose-200">
                      OCR Emergency Stop
                    </span>
                  </label>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      User Daily Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      required
                      value={draftDailyLimit}
                      onChange={(e) => setDraftDailyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      User Monthly Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      required
                      value={draftMonthlyLimit}
                      onChange={(e) => setDraftMonthlyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Global Daily Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      required
                      value={draftGlobalDailyLimit}
                      onChange={(e) => setDraftGlobalDailyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Global Monthly Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000000}
                      required
                      value={draftGlobalMonthlyLimit}
                      onChange={(e) => setDraftGlobalMonthlyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={draftRuntimeNote}
                    onChange={(e) => setDraftRuntimeNote(e.target.value)}
                    placeholder="Audit note (optional, e.g. Adjusted daily OCR guardrail)"
                    className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={isSavingRuntimeConfig}
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isSavingRuntimeConfig ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Save Runtime Config</span>
                  </button>
                </div>
              </form>
            )}

            {showRuntimeControls && (
              <form
                onSubmit={handleSaveAiRuntimeConfig}
                className="p-4 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-indigo-200 dark:border-indigo-800/80 text-slate-900 dark:text-slate-100 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-bold">
                    Runtime AI Credits & Global Protection Configuration
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Policy default: +2 / UTC day · 200/day global · 4000/mo global
                  </span>
                </div>

                {aiRuntimeConfigFeedback && (
                  <div
                    className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                      aiRuntimeConfigFeedback.type === "success"
                        ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
                        : "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200"
                    }`}
                  >
                    {aiRuntimeConfigFeedback.type === "success" ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{aiRuntimeConfigFeedback.text}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftAiEmergencyStop}
                      onChange={(e) => setDraftAiEmergencyStop(e.target.checked)}
                      className="rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="font-semibold text-rose-800 dark:text-rose-200">
                      AI Emergency Stop
                    </span>
                  </label>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      AI Credits / UTC Day
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      required
                      value={draftAiDailyLimit}
                      onChange={(e) => setDraftAiDailyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      AI Monthly Cap Hint
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      required
                      value={draftAiMonthlyLimit}
                      onChange={(e) => setDraftAiMonthlyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      AI Global Daily Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      required
                      value={draftAiGlobalDailyLimit}
                      onChange={(e) => setDraftAiGlobalDailyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      AI Global Monthly Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000000}
                      required
                      value={draftAiGlobalMonthlyLimit}
                      onChange={(e) => setDraftAiGlobalMonthlyLimit(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={draftAiRuntimeNote}
                    onChange={(e) => setDraftAiRuntimeNote(e.target.value)}
                    placeholder="Audit note (optional, e.g. Adjusted global AI protection cap)"
                    className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={isSavingAiRuntimeConfig}
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isSavingAiRuntimeConfig ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Save AI Config</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        );
      })()}

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {sectionTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold whitespace-nowrap inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 ${
                active
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.badge === "number" && (
                <span
                  className={`tabular-nums px-1.5 py-0.5 rounded-md text-[11px] ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Warnings / Errors */}
      {errorMsg && (
        <div className="p-4 rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {overview?.warnings && overview.warnings.length > 0 && (
        <div className="p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          {overview.warnings.map((w, idx) => (
            <p key={idx} className="flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* Initial Loading State */}
      {isLoading && !overview ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400 text-sm">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <span>Loading platform administration data...</span>
        </div>
      ) : overview ? (
        <>
          {activeSection === "overview" && (
            <div className="space-y-6">
              {/* Required 8 KPI Dashboard Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Total Users
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {overview.summary.totalUsers}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Trial Users
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                    {overview.summary.trialUsers}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Basic Users
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {overview.summary.basicUsers}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Plus Users
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                    {overview.summary.plusUsers}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Premium Users
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {overview.summary.premiumUsers}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Registered Today
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {overview.summary.registeredToday}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Registered This Month
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {overview.summary.registeredThisMonth}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveSection("upgrade_requests")}
                  className="text-left bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 p-4 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Pending Upgrade Requests</span>
                    <Crown className="w-4 h-4 text-indigo-500" />
                  </div>
                  <p className="mt-2 text-2xl sm:text-3xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                    {overview.summary.pendingUpgradeRequests}
                  </p>
                </button>
              </div>

              {/* Quick Operational Panels */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Cloud Sync & Usage Snapshot
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveSection("analytics_health")}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Open Analytics & Health
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        Sync Health
                      </span>
                      <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                        {overview.cloudHealth.syncHealthPercent}%
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        Missing Profiles
                      </span>
                      <span
                        className={`text-lg font-bold tabular-nums ${
                          overview.cloudHealth.usersMissingProfile > 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-900 dark:text-white"
                        }`}
                      >
                        {overview.cloudHealth.usersMissingProfile}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        Total OCR Scans
                      </span>
                      <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                        {overview.usageAnalytics.totalOcrScans.toLocaleString()}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        Total AI Requests
                      </span>
                      <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                        {overview.usageAnalytics.totalAiRequests.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-slate-400" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Recent Admin Actions
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection("audit_log")}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      View Full Log
                    </button>
                  </div>
                  {overview.auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                      No administrative changes logged yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {overview.auditLogs.slice(0, 4).map((entry) => (
                        <div
                          key={entry.id}
                          className="py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {entry.action}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {entry.targetEmail ||
                                entry.targetUserId ||
                                t("adminEmergencyControls.audit.targetGlobal")}{" "}
                              · by {entry.adminEmail}
                            </p>
                          </div>
                          <span className="text-[11px] tabular-nums text-slate-400 shrink-0">
                            {new Date(entry.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeSection === "users" && (
            <AdminUsersSection
              users={overview.users}
              currentAdminUserId={user?.id || null}
              freeCommunityMode={Boolean(overview.runtimeMode?.freeCommunityMode ?? freeCommunityMode)}
              onSelectUser={(u) => setSelectedUserId(u.id)}
              onRequestDeleteUser={(u) => {
                setDeleteSuccessBanner(null);
                setDeleteTargetUser(u);
              }}
            />
          )}

          {activeSection === "upgrade_requests" && (
            <AdminUpgradeRequestsSection
              requests={overview.upgradeRequests}
              onDecision={handleUpgradeDecision}
              onInspectUser={(uid) => setSelectedUserId(uid)}
            />
          )}

          {activeSection === "simulator" && (
            <AdminSimulatorSection
              users={overview.users}
              currentAdminUserId={user?.id || null}
              simulatedPlan={simulatedPlan}
              isSimulationActive={isSimulationActive}
              onStartSimulation={startPlanSimulation}
              onExitSimulation={exitPlanSimulation}
              onForcePlan={handleUpdateUserPlan}
              onExpireTrial={handleExpireUserTrial}
              onResetUsage={handleResetUserUsage}
            />
          )}

          {activeSection === "analytics_health" && (
            <AdminAnalyticsHealthSection
              analytics={overview.usageAnalytics}
              cloudHealth={overview.cloudHealth}
              onSelectUser={(u) => setSelectedUserId(u.id)}
              onRecoverProfile={handleRecoverUserProfile}
            />
          )}

          {activeSection === "audit_log" && (
            <AdminAuditLogSection logs={overview.auditLogs} />
          )}
        </>
      ) : null}

      {/* User Details Modal */}
      <AdminUserDetailsModal
        user={selectedUser}
        currentAdminUserId={user?.id || null}
        freeCommunityMode={Boolean(overview?.runtimeMode?.freeCommunityMode ?? freeCommunityMode)}
        onClose={() => setSelectedUserId(null)}
        onUpdatePlan={handleUpdateUserPlan}
        onExpireTrial={handleExpireUserTrial}
        onResetUsage={handleResetUserUsage}
        onUpdateRole={handleUpdateUserRole}
        onRecoverProfile={handleRecoverUserProfile}
        onUnbindGoogleDrive={handleUnbindGoogleDrive}
        onRequestDeleteUser={(u) => {
          setDeleteSuccessBanner(null);
          setDeleteTargetUser(u);
        }}
      />

      {/* Permanent User Deletion Confirmation Modal */}
      <AdminDeleteUserModal
        targetUser={deleteTargetUser}
        onClose={() => setDeleteTargetUser(null)}
        onConfirmDelete={handleConfirmDeleteUser}
        onRefreshUsers={async () => {
          await loadOverview({ silent: true });
        }}
      />
    </div>
  );
};
