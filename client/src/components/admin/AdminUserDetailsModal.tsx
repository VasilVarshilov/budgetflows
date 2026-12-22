import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Laptop,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  TimerOff,
  Trash2,
  Unlink,
  UserCheck,
  X,
} from "lucide-react";
import type { AdminUserRecord } from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { SubscriptionStatus } from "@/types/supabase";
import type { UserRole } from "@shared/adminAccess";
import { useI18n } from "@/i18n";
import { isAdminProtectedOrSelfAccount } from "@/utils/adminApi";
import {
  ADMIN_UNRESTRICTED_ENTITLEMENTS,
  PLAN_DEFINITIONS,
} from "@/utils/subscriptionStorage";

interface AdminUserDetailsModalProps {
  user: AdminUserRecord | null;
  currentAdminUserId: string | null;
  freeCommunityMode?: boolean;
  onClose: () => void;
  onUpdatePlan: (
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
  onUpdateRole: (userId: string, role: UserRole, note?: string) => Promise<void>;
  onRecoverProfile: (userId: string) => Promise<void>;
  onUnbindGoogleDrive: (userId: string, note?: string) => Promise<void>;
  onRequestDeleteUser?: (user: AdminUserRecord) => void;
}

const PLAN_OPTIONS: UserPlan[] = ["TRIAL", "BASIC", "PLUS", "PREMIUM"];
const STATUS_OPTIONS: SubscriptionStatus[] = ["ACTIVE", "EXPIRED", "CANCELED", "PAST_DUE"];

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

function formatSyncStatusLabel(status: AdminUserRecord["cloudSyncStatus"]): string {
  switch (status) {
    case "healthy":
      return "Synced & Healthy";
    case "stale_7d":
      return "Inactive 7+ days";
    case "stale_30d":
      return "Inactive 30+ days";
    case "missing_profile":
      return "Missing Profile";
    case "error":
      return "Storage Warning";
    default:
      return "Not Synced Yet";
  }
}

function renderDeviceIcon(label: string) {
  const lower = label.toLowerCase();
  if (lower.includes("iphone") || lower.includes("android") || lower.includes("mobile")) {
    return <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />;
  }
  if (lower.includes("ipad") || lower.includes("tablet")) {
    return <Tablet className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />;
  }
  return <Laptop className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />;
}

export const AdminUserDetailsModal: React.FC<AdminUserDetailsModalProps> = ({
  user,
  currentAdminUserId,
  freeCommunityMode = false,
  onClose,
  onUpdatePlan,
  onExpireTrial,
  onResetUsage,
  onUpdateRole,
  onRecoverProfile,
  onUnbindGoogleDrive,
  onRequestDeleteUser,
}) => {
  const { t } = useI18n();
  const [selectedPlan, setSelectedPlan] = useState<UserPlan>("BASIC");
  const [selectedStatus, setSelectedStatus] = useState<SubscriptionStatus>("ACTIVE");
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    setSelectedPlan(user.plan);
    setSelectedStatus(user.subscriptionStatus || "ACTIVE");
    setNote("");
    setFeedback(null);
  }, [user]);

  if (!user) return null;

  const isSelf = Boolean(currentAdminUserId && user.id === currentAdminUserId);
  const isAdminAccount = user.role === "ADMIN";
  const isActionBusy = busyAction !== null;
  const effectiveEntitlements = isAdminAccount
    ? ADMIN_UNRESTRICTED_ENTITLEMENTS.features
    : (PLAN_DEFINITIONS[user.plan] || PLAN_DEFINITIONS.BASIC).features;

  const hasChanges =
    selectedPlan !== user.plan ||
    selectedStatus !== (user.subscriptionStatus || "ACTIVE") ||
    note.trim().length > 0;

  const runAction = async (
    key: string,
    successText: string,
    fn: () => Promise<void>
  ) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: "success", text: successText });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Action failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      "save_plan",
      `Updated user plan to ${selectedPlan} (${selectedStatus}) and logged in Audit History.`,
      async () => {
        await onUpdatePlan(user.id, {
          plan: selectedPlan,
          subscriptionStatus: selectedStatus,
          note: note.trim(),
        });
        setNote("");
      }
    );
  };

  const handleQuickPlan = (
    plan: UserPlan,
    status: SubscriptionStatus,
    actionNote: string,
    actionVariant: string
  ) =>
    runAction(
      actionVariant,
      `Set plan to ${plan} (${status}) and recorded in Audit Log.`,
      () =>
        onUpdatePlan(user.id, {
          plan,
          subscriptionStatus: status,
          note: actionNote,
          actionVariant,
        })
    );

  const handleExpireTrial = () =>
    runAction(
      "expire_trial",
      "Trial expired immediately (trial_end = yesterday, BASIC enforced).",
      () => onExpireTrial(user.id, "Admin forced trial expiration")
    );

  const handleResetUsage = (scope: "ocr" | "ai") =>
    runAction(
      `reset_${scope}`,
      `${scope === "ocr" ? "OCR" : "AI"} monthly usage counter reset to 0 and logged.`,
      () => onResetUsage(user.id, scope, `Admin reset ${scope.toUpperCase()} usage`)
    );

  const handleRoleChange = (nextRole: UserRole) =>
    runAction(
      `role_${nextRole}`,
      `Updated admin role to ${nextRole} and logged in Audit Log.`,
      () =>
        onUpdateRole(
          user.id,
          nextRole,
          nextRole === "ADMIN" ? "Promoted to Admin" : "Demoted to User"
        )
    );

  const handleRecover = () =>
    runAction("recover", "Profile row recovered in public.profiles.", () =>
      onRecoverProfile(user.id)
    );

  const handleUnbindDrive = () =>
    runAction(
      "unbind_drive",
      "Google Drive backup binding cleared and logged in Audit Log.",
      () =>
        onUnbindGoogleDrive(
          user.id,
          note.trim() || "Admin support recovery: unbound Google Drive backup account"
        )
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-user-details-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <h3
              id="admin-user-details-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
            >
              {user.displayName}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {user.email} <span aria-hidden="true">·</span>{" "}
              <span className="font-mono text-[11px]">{user.id}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user details"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6">
          {!user.hasProfile && (
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  This account exists in Supabase Authentication but is missing a row in{" "}
                  <span className="font-mono">public.profiles</span>.
                </span>
              </div>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={handleRecover}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5"
              >
                {busyAction === "recover" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5" />
                )}
                <span>Recover Profile</span>
              </button>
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

          {/* Profile Section */}
          <section className="space-y-3">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
              Profile
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Email</p>
                <p className="font-medium text-slate-900 dark:text-slate-100 break-all mt-0.5">
                  {user.email}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Display Name</p>
                <p className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  {user.displayName}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Role & Plan</p>
                <p className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  <span
                    className={
                      isAdminAccount
                        ? "font-bold text-violet-700 dark:text-violet-300"
                        : ""
                    }
                  >
                    {user.role || "USER"}
                  </span>{" "}
                  <span aria-hidden="true">·</span> {user.plan} <span aria-hidden="true">·</span>{" "}
                  {user.subscriptionStatus}
                  {isAdminAccount ? " · Effective: ADMIN_UNRESTRICTED" : ""}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Created Date</p>
                <p className="font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatDateTime(user.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Trial Used / End</p>
                <p className="font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {user.trialUsed ? "Yes" : "No"}
                  {user.trialEnd ? ` · ${formatDateTime(user.trialEnd)}` : ""}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Last Login</p>
                <p className="font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatDateTime(user.lastLogin)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Current Device Count</p>
                <p className="font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {user.currentDeviceCount}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Cloud Sync Status</p>
                <p className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatSyncStatusLabel(user.cloudSyncStatus)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Auth Provider</p>
                <p className="font-medium capitalize text-slate-900 dark:text-slate-100 mt-0.5">
                  {user.authProvider}
                </p>
              </div>
            </div>
          </section>

          {/* Plan Management & Quick Admin Actions */}
          <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Plan Management & Admin Actions
                </h4>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Role stays {user.role || "USER"}
              </span>
            </div>

            {/* Force Plan 1-click buttons */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Force Plan
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PLAN_OPTIONS.map((plan) => (
                  <button
                    key={plan}
                    type="button"
                    disabled={isActionBusy}
                    onClick={() =>
                      handleQuickPlan(
                        plan,
                        "ACTIVE",
                        `Admin forced plan to ${plan}`,
                        `force_${plan.toLowerCase()}`
                      )
                    }
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                      user.plan === plan && user.subscriptionStatus === "ACTIVE"
                        ? "border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    {busyAction === `force_${plan.toLowerCase()}` && (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    )}
                    <span>{plan}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Grant / Revoke Plans & Expire Trial */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Grant / Revoke & Trial Control
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isActionBusy}
                  onClick={() =>
                    handleQuickPlan("PLUS", "ACTIVE", "Admin granted PLUS plan", "grant_plus")
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Grant Plus
                </button>
                <button
                  type="button"
                  disabled={isActionBusy}
                  onClick={() =>
                    handleQuickPlan(
                      "PREMIUM",
                      "ACTIVE",
                      "Admin granted PREMIUM plan",
                      "grant_premium"
                    )
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Grant Premium
                </button>
                <button
                  type="button"
                  disabled={isActionBusy}
                  onClick={() =>
                    handleQuickPlan("BASIC", "ACTIVE", "Admin revoked PLUS plan", "revoke_plus")
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Revoke Plus
                </button>
                <button
                  type="button"
                  disabled={isActionBusy}
                  onClick={() =>
                    handleQuickPlan(
                      "BASIC",
                      "ACTIVE",
                      "Admin revoked PREMIUM plan",
                      "revoke_premium"
                    )
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Revoke Premium
                </button>
                <button
                  type="button"
                  disabled={isActionBusy}
                  onClick={handleExpireTrial}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-800 dark:text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "expire_trial" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <TimerOff className="w-3.5 h-3.5" />
                  )}
                  <span>Expire Trial</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSavePlan} className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Subscription Plan
                  </label>
                  <select
                    value={selectedPlan}
                    onChange={(e) => setSelectedPlan(e.target.value as UserPlan)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {PLAN_OPTIONS.map((plan) => (
                      <option key={plan} value={plan}>
                        {plan}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Subscription Status
                  </label>
                  <select
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value as SubscriptionStatus)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Audit note (optional, e.g. Customer support upgrade)"
                  className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="submit"
                  disabled={isActionBusy || !hasChanges}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5"
                >
                  {busyAction === "save_plan" && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>Save Plan</span>
                </button>
              </div>
            </form>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/70 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Effective Feature Entitlements (
                {isAdminAccount ? "ADMIN_UNRESTRICTED · Unlimited Access" : user.plan})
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
                    allowed: effectiveEntitlements.homeInventory,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Add From Expense",
                    allowed: effectiveEntitlements.addFromExpense,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Inventory AI & Analytics",
                    allowed: effectiveEntitlements.inventoryAi,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Google Drive Backup / Restore",
                    allowed:
                      effectiveEntitlements.googleDriveBackup &&
                      effectiveEntitlements.googleDriveRestore,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Archive Import (JSON/XLSX)",
                    allowed: effectiveEntitlements.archiveImport,
                    gateLabel: "Premium Only",
                  },
                  {
                    label: "Archive Export (JSON/XLSX)",
                    allowed: effectiveEntitlements.archiveBackup,
                    gateLabel: "Restricted",
                  },
                  {
                    label: "OCR & General AI",
                    allowed: effectiveEntitlements.ocrReceiptScanning && effectiveEntitlements.aiChat,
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
          </section>

          {/* Admin Role Management (Independent from Subscription Plan) */}
          <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Admin Role Access
                </h4>
              </div>
              <span className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                Current Role: {user.role || "USER"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Admin privileges are strictly independent of subscription plans. Administrators retain portal access even while testing TRIAL or BASIC plans.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isActionBusy || user.role === "ADMIN"}
                onClick={() => handleRoleChange("ADMIN")}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-violet-200 dark:border-violet-800 bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/40 dark:hover:bg-violet-900/50 text-violet-800 dark:text-violet-200 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Promote To Admin
              </button>
              <button
                type="button"
                disabled={isActionBusy || user.role === "USER" || isSelf}
                onClick={() => handleRoleChange("USER")}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Demote To User
              </button>
              {isSelf && (
                <span className="text-[11px] text-amber-700 dark:text-amber-300">
                  Safety guard: You cannot remove your own admin role.
                </span>
              )}
            </div>
          </section>

          {/* Google Drive Single-Account Backup Binding & Support Recovery */}
          <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Unlink className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Google Drive Backup Binding
                </h4>
              </div>
              <span
                className={`text-xs font-semibold ${
                  user.googleDriveAccountIdentifier
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {user.googleDriveAccountIdentifier ? "Connected (1:1 Locked)" : "Not Bound"}
              </span>
            </div>

            {user.googleDriveAccountIdentifier ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-100 dark:border-slate-800">
                <div className="min-w-0">
                  <span className="text-slate-500 dark:text-slate-400 block">Drive Identifier</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                    {user.googleDriveAccountIdentifier}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-500 dark:text-slate-400 block">Drive Email</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 break-all">
                    {user.googleDriveEmail || "—"}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-500 dark:text-slate-400 block">Bound At</span>
                  <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDateTime(user.googleDriveConnectedAt)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No Google Drive backup account is currently bound to this user.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-lg">
                Support recovery clears this 1:1 Google Drive binding so the user or another authorized account can connect cleanly without auto-reassignment.
              </p>
              <button
                type="button"
                disabled={isActionBusy || !user.googleDriveAccountIdentifier}
                onClick={handleUnbindDrive}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/50 text-purple-800 dark:text-purple-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
              >
                {busyAction === "unbind_drive" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Unlink className="w-3.5 h-3.5" />
                )}
                <span>Unbind Google Drive Account</span>
              </button>
            </div>
          </section>

          {/* Usage & Storage Statistics */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                Usage
              </h4>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">OCR Used</span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {isAdminAccount
                        ? `${user.ocrUsed} (Unlimited Access)`
                        : user.ocrUsed}
                    </span>
                    <button
                      type="button"
                      disabled={isActionBusy}
                      onClick={() => handleResetUsage("ocr")}
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset OCR Usage</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    AI Requests Used
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {isAdminAccount
                        ? `${user.aiRequestsUsed} (Unlimited Access)`
                        : user.aiRequestsUsed}
                    </span>
                    <button
                      type="button"
                      disabled={isActionBusy}
                      onClick={() => handleResetUsage("ai")}
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset AI Usage</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Usage Reset Date</span>
                  <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                    {formatDateTime(user.usageResetDate)}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    OCR Used Today (UTC)
                    {freeCommunityMode ? "" : " (Paused)"}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {isAdminAccount
                      ? `${user.communityOcrDailyUsed ?? 0} (Exempt per-user; global cap applies)`
                      : user.communityOcrDailyUsed ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    OCR Used This Month (UTC)
                    {freeCommunityMode ? "" : " (Paused)"}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {isAdminAccount
                      ? `${user.communityOcrMonthlyUsed ?? 0} (Exempt per-user; global cap applies)`
                      : user.communityOcrMonthlyUsed ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    Credits Earned This Month (UTC)
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {isAdminAccount
                      ? "Exempt (Admin Unrestricted)"
                      : `${user.communityOcrEarnedCredits ?? "—"} / ${user.communityOcrMonthlyMaxCredits ?? "—"}`}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    OCR Credits Available Now
                  </span>
                  <span className="font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                    {isAdminAccount
                      ? "Unlimited (Global cap applies)"
                      : user.communityOcrAvailableCredits ?? "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    AI Used Today (UTC)
                    {freeCommunityMode ? "" : " (Paused)"}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {isAdminAccount
                      ? `${user.communityAiDailyUsed ?? 0} (Exempt per-user; global cap applies)`
                      : user.communityAiDailyUsed ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    AI Used This Month (UTC)
                    {freeCommunityMode ? "" : " (Paused)"}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {isAdminAccount
                      ? `${user.communityAiMonthlyUsed ?? 0} (Exempt per-user; global cap applies)`
                      : user.communityAiMonthlyUsed ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">
                    AI Credits Earned This Month (UTC)
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {isAdminAccount
                      ? "Exempt (Admin Unrestricted)"
                      : `${user.communityAiEarnedCredits ?? "—"} / ${user.communityAiMonthlyMaxCredits ?? "—"}`}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-600 dark:text-slate-400">
                    AI Credits Available Now
                  </span>
                  <span className="font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                    {isAdminAccount
                      ? "Unlimited (Global cap applies)"
                      : user.communityAiAvailableCredits ?? "—"}
                  </span>
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                Storage Statistics
              </h4>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Expenses</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {user.storageStats.expensesCount}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Incomes</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {user.storageStats.incomesCount}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Inventory Items</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {user.storageStats.inventoryCount}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Budgets</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {user.storageStats.budgetsCount}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-600 dark:text-slate-400">Shopping Lists</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {user.storageStats.shoppingListsCount}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-600 dark:text-slate-400">Savings Goals</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {user.storageStats.savingsGoalsCount}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Cloud Statistics & Devices */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <Cloud className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Cloud Statistics
                </h4>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Last Sync</span>
                  <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                    {formatDateTime(user.lastSyncedAt)}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-600 dark:text-slate-400">Records Stored</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {Math.max(
                      user.recordsSynced,
                      user.storageStats.totalCloudRecordsCalculated
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-600 dark:text-slate-400">Storage Health</span>
                  <span
                    className={`font-semibold ${
                      user.storageHealthIssue
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {user.storageHealthIssue ? "Issue Detected" : formatSyncStatusLabel(user.cloudSyncStatus)}
                  </span>
                </div>
                {user.storageHealthIssue && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 pt-1">
                    {user.storageHealthIssue}
                  </p>
                )}
              </div>
            </section>

            <section className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                Devices ({user.currentDeviceCount})
              </h4>
              {user.devices.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No registered devices tracked yet for this account.
                </p>
              ) : (
                <div className="space-y-2">
                  {user.devices.map((dev, index) => (
                    <div
                      key={dev.deviceId || index}
                      className="flex items-center justify-between gap-2 text-xs py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800/80"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {renderDeviceIcon(dev.deviceLabel)}
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">
                            {dev.deviceLabel}
                            {index === 0 ? " (Last Active)" : ""}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {dev.browserInfo || dev.platform} <span aria-hidden="true">·</span>{" "}
                            <span className="font-mono">{dev.deviceId}</span>
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                        {formatDateTime(dev.lastSeenAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Danger Zone: Permanent User Account Deletion */}
          {onRequestDeleteUser && (
            <section className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <h4 className="text-sm font-semibold text-rose-900 dark:text-rose-200 flex items-center gap-2">
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>{t("adminDeleteUser.dangerZoneTitle")}</span>
                  </h4>
                  <p className="text-xs text-rose-800/90 dark:text-rose-300/90 leading-relaxed">
                    {isAdminProtectedOrSelfAccount(user, currentAdminUserId)
                      ? t("adminDeleteUser.protectedNotice")
                      : t("adminDeleteUser.dangerZoneDesc")}
                  </p>
                </div>

                {!isAdminProtectedOrSelfAccount(user, currentAdminUserId) && (
                  <button
                    type="button"
                    disabled={isActionBusy}
                    onClick={() => onRequestDeleteUser(user)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{t("adminDeleteUser.actionBtn")}</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
