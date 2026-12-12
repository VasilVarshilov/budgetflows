import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  LogOut,
  RotateCcw,
  ShieldCheck,
  TimerOff,
} from "lucide-react";
import type { AdminUserRecord } from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { SubscriptionStatus } from "@/types/supabase";
import {
  ADMIN_UNRESTRICTED_ENTITLEMENTS,
  PLAN_DEFINITIONS,
} from "@/utils/subscriptionStorage";

interface AdminSimulatorSectionProps {
  users: AdminUserRecord[];
  currentAdminUserId: string | null;
  simulatedPlan: UserPlan | null;
  isSimulationActive: boolean;
  onStartSimulation: (plan: UserPlan) => void;
  onExitSimulation: () => void;
  onForcePlan: (
    userId: string,
    payload: {
      plan: UserPlan;
      subscriptionStatus: SubscriptionStatus;
      note: string;
      actionVariant?: string;
    }
  ) => Promise<void>;
  onExpireTrial: (userId: string, note?: string) => Promise<void>;
  onResetUsage: (userId: string, scope: "ocr" | "ai" | "all", note?: string) => Promise<void>;
}

const PLAN_LIMIT_HINTS: Record<UserPlan, { ocr: number; ai: number }> = {
  TRIAL: { ocr: 10, ai: 25 },
  BASIC: { ocr: 0, ai: 0 },
  PLUS: { ocr: 15, ai: 50 },
  PREMIUM: { ocr: 100, ai: 250 },
};

export const AdminSimulatorSection: React.FC<AdminSimulatorSectionProps> = ({
  users,
  currentAdminUserId,
  simulatedPlan,
  isSimulationActive,
  onStartSimulation,
  onExitSimulation,
  onForcePlan,
  onExpireTrial,
  onResetUsage,
}) => {
  const defaultTargetId = useMemo(() => {
    if (currentAdminUserId && users.some((u) => u.id === currentAdminUserId)) {
      return currentAdminUserId;
    }
    return users[0]?.id || "";
  }, [currentAdminUserId, users]);

  const [selectedUserId, setSelectedUserId] = useState<string>(defaultTargetId);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const activeTargetId =
    users.some((u) => u.id === selectedUserId) ? selectedUserId : defaultTargetId;

  const targetUser = useMemo(
    () => users.find((u) => u.id === activeTargetId) || null,
    [users, activeTargetId]
  );

  const isTargetCurrentAdminSession = Boolean(
    targetUser && currentAdminUserId && targetUser.id === currentAdminUserId
  );

  const effectivePreviewPlan: UserPlan | "ADMIN_UNRESTRICTED" = useMemo(() => {
    if (!targetUser) return "BASIC";
    if (isTargetCurrentAdminSession) {
      return isSimulationActive && simulatedPlan ? simulatedPlan : "ADMIN_UNRESTRICTED";
    }
    if (targetUser.role === "ADMIN") {
      return "ADMIN_UNRESTRICTED";
    }
    return targetUser.plan;
  }, [isSimulationActive, isTargetCurrentAdminSession, simulatedPlan, targetUser]);

  const targetLimits =
    effectivePreviewPlan === "ADMIN_UNRESTRICTED"
      ? null
      : PLAN_LIMIT_HINTS[effectivePreviewPlan];

  const targetEntitlements =
    effectivePreviewPlan === "ADMIN_UNRESTRICTED"
      ? ADMIN_UNRESTRICTED_ENTITLEMENTS.features
      : PLAN_DEFINITIONS[effectivePreviewPlan].features;

  const runAction = async (
    actionKey: string,
    successMessage: string,
    fn: () => Promise<void>
  ) => {
    setBusyAction(actionKey);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: "success", text: successMessage });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Simulator action failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePlanButtonClick = (
    plan: UserPlan,
    actionKey: string,
    sessionSuccessText: string,
    dbSuccessText: string,
    note: string,
    actionVariant: string
  ) => {
    if (!targetUser) return;
    if (isTargetCurrentAdminSession) {
      onStartSimulation(plan);
      setFeedback({ type: "success", text: sessionSuccessText });
      return;
    }
    void runAction(actionKey, dbSuccessText, () =>
      onForcePlan(targetUser.id, {
        plan,
        subscriptionStatus: "ACTIVE",
        note,
        actionVariant,
      })
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-2.5">
            <FlaskConical className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Subscription Simulator
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Current Admin Session simulations run strictly in-memory/session without modifying your stored Supabase plan. Admin Portal access remains unlocked at all times.
              </p>
            </div>
          </div>
          {targetUser && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-950/40 text-xs font-semibold text-violet-800 dark:text-violet-300 shrink-0">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Role: {targetUser.role}
                {effectivePreviewPlan === "ADMIN_UNRESTRICTED" ? " · Unrestricted" : ""}
              </span>
            </div>
          )}
        </div>

        {/* Active Session Simulation Banner inside Simulator */}
        {isTargetCurrentAdminSession && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isSimulationActive && simulatedPlan
                ? "border-amber-200 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100"
                : "border-violet-200 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-950/30 text-violet-900 dark:text-violet-100"
            }`}
          >
            <div className="space-y-0.5">
              <p className="font-bold">
                {isSimulationActive && simulatedPlan
                  ? `In-Session Simulation Active: ${simulatedPlan}`
                  : "Normal Admin Session: ADMIN_UNRESTRICTED Active"}
              </p>
              <p className="opacity-85">
                {isSimulationActive && simulatedPlan
                  ? `Your stored Supabase plan (${targetUser?.plan}) is untouched. Exiting simulation immediately restores Unlimited Access.`
                  : "OCR, AI Chat, Home Inventory, Add From Expense, Archive Import, and Google Drive are unrestricted."}
              </p>
            </div>
            {isSimulationActive && simulatedPlan && (
              <button
                type="button"
                onClick={() => {
                  onExitSimulation();
                  setFeedback({
                    type: "success",
                    text: "Exited Simulation Mode. ADMIN_UNRESTRICTED (Unlimited Access) restored immediately.",
                  });
                }}
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Exit Simulation</span>
              </button>
            )}
          </div>
        )}

        {/* Target account selector */}
        <div className="space-y-1.5">
          <label
            htmlFor="simulator-target-user"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Target Account
          </label>
          <select
            id="simulator-target-user"
            value={activeTargetId}
            onChange={(e) => {
              setSelectedUserId(e.target.value);
              setFeedback(null);
            }}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.email} ({u.role} · Stored {u.plan} · {u.subscriptionStatus})
                {u.id === currentAdminUserId ? " [Current Admin Session - Isolated]" : ""}
              </option>
            ))}
          </select>
        </div>

        {/* Live status overview */}
        {targetUser && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">
                  Effective Entitlement
                </span>
                <span className="mt-1 inline-block font-bold text-sm text-slate-900 dark:text-white">
                  {effectivePreviewPlan}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">
                  Stored Plan / Status
                </span>
                <span className="mt-1 inline-block font-bold text-sm text-slate-900 dark:text-white">
                  {targetUser.plan} · {targetUser.subscriptionStatus}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">OCR Usage</span>
                <span className="mt-1 inline-block font-bold text-sm tabular-nums text-slate-900 dark:text-white">
                  {targetLimits === null
                    ? `${targetUser.ocrUsed} · Unlimited Access`
                    : `${targetUser.ocrUsed} / ${targetLimits.ocr}`}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">AI Requests</span>
                <span className="mt-1 inline-block font-bold text-sm tabular-nums text-slate-900 dark:text-white">
                  {targetLimits === null
                    ? `${targetUser.aiRequestsUsed} · Unlimited Access`
                    : `${targetUser.aiRequestsUsed} / ${targetLimits.ai}`}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Effective Feature Entitlements ({effectivePreviewPlan})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {[
                  {
                    label: "Supabase Cloud Storage & Sync",
                    allowed: true,
                    gateLabel: "All Plans",
                  },
                  {
                    label: "Home Inventory & Tracking",
                    allowed: targetEntitlements.homeInventory,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Add From Expense",
                    allowed: targetEntitlements.addFromExpense,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Inventory AI & Analytics",
                    allowed: targetEntitlements.inventoryAi,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Google Drive Backup / Restore",
                    allowed:
                      targetEntitlements.googleDriveBackup &&
                      targetEntitlements.googleDriveRestore,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Archive Import (JSON/XLSX)",
                    allowed: targetEntitlements.archiveImport,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Archive Export (JSON/XLSX)",
                    allowed: targetEntitlements.archiveBackup,
                    gateLabel: "Restricted",
                  },
                  {
                    label: "OCR & General AI",
                    allowed: targetEntitlements.ocrReceiptScanning && targetEntitlements.aiChat,
                    gateLabel: "Restricted",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
                  >
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      {item.label}
                    </span>
                    <span
                      className={`font-semibold shrink-0 ${
                        item.allowed
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {item.allowed ? "Allowed" : item.gateLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.type === "success"
                ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
                : "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Simulator Action Buttons */}
        {targetUser && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  handlePlanButtonClick(
                    "TRIAL",
                    "trial",
                    "In-session simulation switched to TRIAL (10 OCR / 25 AI; stored Supabase profile unchanged).",
                    `Updated ${targetUser.email} to active 7-day TRIAL.`,
                    "Subscription Simulator: Set User To Trial",
                    "simulator_set_trial"
                  )
                }
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors ${
                  isTargetCurrentAdminSession && isSimulationActive && simulatedPlan === "TRIAL"
                    ? "border-amber-500 bg-amber-100 dark:bg-amber-900/60 text-amber-950 dark:text-amber-100 ring-2 ring-amber-400/50"
                    : "border-amber-200 dark:border-amber-800 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200"
                }`}
              >
                {busyAction === "trial" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isTargetCurrentAdminSession ? "Simulate Trial" : "Set User To Trial"}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  handlePlanButtonClick(
                    "BASIC",
                    "basic",
                    "In-session simulation switched to BASIC (OCR/AI, Home Inventory, Archive Import & Google Drive locked; stored Supabase profile unchanged).",
                    `Updated ${targetUser.email} to BASIC plan.`,
                    "Subscription Simulator: Set User To Basic",
                    "simulator_set_basic"
                  )
                }
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors ${
                  isTargetCurrentAdminSession && isSimulationActive && simulatedPlan === "BASIC"
                    ? "border-slate-500 bg-slate-200 dark:bg-slate-700 text-slate-950 dark:text-white ring-2 ring-slate-400/50"
                    : "border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100"
                }`}
              >
                {busyAction === "basic" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isTargetCurrentAdminSession ? "Simulate Basic" : "Set User To Basic"}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  handlePlanButtonClick(
                    "PLUS",
                    "plus",
                    "In-session simulation switched to PLUS (15 OCR / 50 AI; Inventory, Archive Import & Google Drive locked; stored Supabase profile unchanged).",
                    `Updated ${targetUser.email} to PLUS plan.`,
                    "Subscription Simulator: Set User To Plus",
                    "simulator_set_plus"
                  )
                }
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors ${
                  isTargetCurrentAdminSession && isSimulationActive && simulatedPlan === "PLUS"
                    ? "border-indigo-500 bg-indigo-100 dark:bg-indigo-900/60 text-indigo-950 dark:text-indigo-100 ring-2 ring-indigo-400/50"
                    : "border-indigo-200 dark:border-indigo-800 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200"
                }`}
              >
                {busyAction === "plus" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isTargetCurrentAdminSession ? "Simulate Plus" : "Set User To Plus"}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  handlePlanButtonClick(
                    "PREMIUM",
                    "premium",
                    "In-session simulation switched to PREMIUM (100 OCR / 250 AI; all Premium features unlocked; stored Supabase profile unchanged).",
                    `Updated ${targetUser.email} to PREMIUM plan.`,
                    "Subscription Simulator: Set User To Premium",
                    "simulator_set_premium"
                  )
                }
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors ${
                  isTargetCurrentAdminSession && isSimulationActive && simulatedPlan === "PREMIUM"
                    ? "border-emerald-500 bg-emerald-100 dark:bg-emerald-900/60 text-emerald-950 dark:text-emerald-100 ring-2 ring-emerald-400/50"
                    : "border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200"
                }`}
              >
                {busyAction === "premium" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isTargetCurrentAdminSession ? "Simulate Premium" : "Set User To Premium"}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {isSimulationActive && (
                <button
                  type="button"
                  onClick={() => {
                    onExitSimulation();
                    setFeedback({
                      type: "success",
                      text: "Exited Simulation Mode. ADMIN_UNRESTRICTED (Unlimited Access) restored immediately.",
                    });
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Exit Simulation (Restore Admin Unrestricted)</span>
                </button>
              )}

              {!isTargetCurrentAdminSession && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    runAction(
                      "expire",
                      `Expired trial for ${targetUser.email} (trial_end = yesterday, BASIC enforced).`,
                      () =>
                        onExpireTrial(
                          targetUser.id,
                          "Subscription Simulator: Expire Trial"
                        )
                    )
                  }
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-800 dark:text-rose-200 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  {busyAction === "expire" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <TimerOff className="w-3.5 h-3.5" />
                  )}
                  <span>Expire Trial (DB)</span>
                </button>
              )}

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  runAction(
                    "reset",
                    `Reset OCR & AI monthly usage counters to 0 for ${targetUser.email}.`,
                    () =>
                      onResetUsage(
                        targetUser.id,
                        "all",
                        "Subscription Simulator: Reset Usage"
                      )
                  )
                }
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
              >
                {busyAction === "reset" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>Reset Usage</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

