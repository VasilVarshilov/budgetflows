import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Crown,
  FlaskConical,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { UserRole } from "@shared/adminAccess";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import {
  adminUnbindGoogleDriveAccount,
  decideAdminUpgradeRequest,
  expireAdminUserTrial,
  fetchAdminOverview,
  recoverAdminUserProfile,
  resetAdminUserUsage,
  updateAdminUserPlan,
  updateAdminUserRole,
} from "@/utils/adminApi";
import type { AdminOverviewResponse, AdminUserRecord } from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { SubscriptionStatus } from "@/types/supabase";
import { AdminUsersSection } from "./AdminUsersSection";
import { AdminUserDetailsModal } from "./AdminUserDetailsModal";
import { AdminUpgradeRequestsSection } from "./AdminUpgradeRequestsSection";
import { AdminAnalyticsHealthSection } from "./AdminAnalyticsHealthSection";
import { AdminAuditLogSection } from "./AdminAuditLogSection";
import { AdminSimulatorSection } from "./AdminSimulatorSection";

type AdminSectionTab =
  | "overview"
  | "users"
  | "upgrade_requests"
  | "simulator"
  | "analytics_health"
  | "audit_log";

export const AdminPortalTab: React.FC = () => {
  const {
    user,
    isAdmin: isAuthorizedAdmin,
    userRole,
    effectivePlanState,
    effectiveEntitlement,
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

  const loadOverview = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!isAuthorizedAdmin || !user?.id) {
        setIsLoading(false);
        return;
      }
      if (opts?.silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMsg(null);
      try {
        const data = await fetchAdminOverview();
        setOverview(data);
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed loading Admin Portal telemetry.");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [isAuthorizedAdmin, user?.id]
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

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
                              {entry.targetEmail || entry.targetUserId} · by{" "}
                              {entry.adminEmail}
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
              onSelectUser={(u) => setSelectedUserId(u.id)}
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
        onClose={() => setSelectedUserId(null)}
        onUpdatePlan={handleUpdateUserPlan}
        onExpireTrial={handleExpireUserTrial}
        onResetUsage={handleResetUserUsage}
        onUpdateRole={handleUpdateUserRole}
        onRecoverProfile={handleRecoverUserProfile}
        onUnbindGoogleDrive={handleUnbindGoogleDrive}
      />
    </div>
  );
};
