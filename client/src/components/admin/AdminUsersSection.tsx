import React, { useMemo, useState } from "react";
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Laptop,
  Search,
  Smartphone,
  Tablet,
  Trash2,
} from "lucide-react";
import type { AdminCloudSyncStatus, AdminUserRecord } from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { UserRole } from "@shared/adminAccess";
import { useI18n } from "@/i18n";
import { isAdminProtectedOrSelfAccount } from "@/utils/adminApi";

interface AdminUsersSectionProps {
  users: AdminUserRecord[];
  currentAdminUserId?: string | null;
  freeCommunityMode?: boolean;
  onSelectUser: (user: AdminUserRecord) => void;
  onRequestDeleteUser?: (user: AdminUserRecord) => void;
}

type SortField =
  | "createdAt"
  | "lastLogin"
  | "email"
  | "plan"
  | "deviceCount"
  | "usage";

type PlanFilter = "ALL" | UserPlan;
type RoleFilter = "ALL" | UserRole;
type SyncFilter = "ALL" | AdminCloudSyncStatus;

const PLAN_ORDER: Record<UserPlan, number> = {
  TRIAL: 1,
  BASIC: 2,
  PLUS: 3,
  PREMIUM: 4,
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

function renderPlanBadge(plan: UserPlan) {
  const classes: Record<UserPlan, string> = {
    TRIAL:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    BASIC:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    PLUS:
      "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
    PREMIUM:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold tracking-wide ${classes[plan]}`}
    >
      {plan}
    </span>
  );
}

function renderRoleBadge(role: UserRole) {
  if (role === "ADMIN") {
    return (
      <span
        title="Effective entitlement: ADMIN_UNRESTRICTED (Unlimited Access)"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300 text-[11px] font-semibold tracking-wide"
      >
        <span>ADMIN</span>
        <span className="opacity-75 font-medium">· Unlimited</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400 text-[11px] font-medium tracking-wide">
      USER
    </span>
  );
}

function renderSyncBadge(status: AdminCloudSyncStatus) {
  const map: Record<AdminCloudSyncStatus, { label: string; cls: string }> = {
    healthy: {
      label: "Healthy",
      cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
    },
    stale_7d: {
      label: "7d+ Inactive",
      cls: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    },
    stale_30d: {
      label: "30d+ Inactive",
      cls: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800",
    },
    never_synced: {
      label: "Not Synced",
      cls: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    },
    missing_profile: {
      label: "Missing Profile",
      cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    },
    error: {
      label: "Storage Error",
      cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    },
  };
  const cfg = map[status] || map.never_synced;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

function renderDeviceMiniIcon(deviceLabel: string | null) {
  const lower = String(deviceLabel || "").toLowerCase();
  if (lower.includes("iphone") || lower.includes("android") || lower.includes("mobile")) {
    return <Smartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  }
  if (lower.includes("ipad") || lower.includes("tablet")) {
    return <Tablet className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  }
  return <Laptop className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
}

export const AdminUsersSection: React.FC<AdminUsersSectionProps> = ({
  users,
  currentAdminUserId = null,
  freeCommunityMode = false,
  onSelectUser,
  onRequestDeleteUser,
}) => {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<PlanFilter>("ALL");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [syncFilter, setSyncFilter] = useState<SyncFilter>("ALL");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState<number>(1);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = users.filter((u) => {
      if (planFilter !== "ALL" && u.plan !== planFilter) return false;
      if (roleFilter !== "ALL" && (u.role || "USER") !== roleFilter) return false;
      if (syncFilter !== "ALL" && u.cloudSyncStatus !== syncFilter) return false;
      if (q) {
        const matchesEmail = u.email.toLowerCase().includes(q);
        const matchesName = u.displayName.toLowerCase().includes(q);
        if (!matchesEmail && !matchesName) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "email":
          cmp = a.email.localeCompare(b.email);
          break;
        case "plan":
          cmp = (PLAN_ORDER[a.plan] || 0) - (PLAN_ORDER[b.plan] || 0);
          break;
        case "deviceCount":
          cmp = a.currentDeviceCount - b.currentDeviceCount;
          break;
        case "usage":
          cmp = a.ocrUsed + a.aiRequestsUsed - (b.ocrUsed + b.aiRequestsUsed);
          break;
        case "lastLogin": {
          const ta = a.lastLogin ? new Date(a.lastLogin).getTime() : 0;
          const tb = b.lastLogin ? new Date(b.lastLogin).getTime() : 0;
          cmp = ta - tb;
          break;
        }
        case "createdAt":
        default: {
          const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          cmp = ta - tb;
          break;
        }
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return filtered;
  }, [users, search, planFilter, roleFilter, syncFilter, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedUsers = filteredAndSorted.slice(startIndex, startIndex + pageSize);

  return (
    <div className="space-y-4">
      {/* Toolbar: Search, Filters, Sorting */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by email or display name..."
              aria-label="Search users by email or display name"
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as RoleFilter);
                setPage(1);
              }}
              aria-label="Filter by role"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="USER">USER</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={planFilter}
              onChange={(e) => {
                setPlanFilter(e.target.value as PlanFilter);
                setPage(1);
              }}
              aria-label="Filter by plan"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Plans</option>
              <option value="TRIAL">TRIAL</option>
              <option value="BASIC">BASIC</option>
              <option value="PLUS">PLUS</option>
              <option value="PREMIUM">PREMIUM</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={syncFilter}
              onChange={(e) => {
                setSyncFilter(e.target.value as SyncFilter);
                setPage(1);
              }}
              aria-label="Filter by cloud sync status"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Sync States</option>
              <option value="healthy">Synced & Healthy</option>
              <option value="stale_7d">Inactive 7+ days</option>
              <option value="stale_30d">Inactive 30+ days</option>
              <option value="never_synced">Not Synced Yet</option>
              <option value="missing_profile">Missing Profile</option>
              <option value="error">Storage Warning</option>
            </select>
          </div>

          <div className="md:col-span-2 flex gap-2">
            <select
              value={sortField}
              onChange={(e) => {
                setSortField(e.target.value as SortField);
                setPage(1);
              }}
              aria-label="Sort users by"
              className="flex-1 min-h-[42px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="createdAt">Created Date</option>
              <option value="lastLogin">Last Login</option>
              <option value="email">Email</option>
              <option value="plan">Plan</option>
              <option value="deviceCount">Devices</option>
              <option value="usage">Total Usage</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === "desc" ? "asc" : "desc"))}
              title={`Sort order: ${sortDir === "desc" ? "Descending" : "Ascending"}`}
              aria-label={`Toggle sort direction (currently ${sortDir})`}
              className="min-h-[42px] min-w-[42px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
            >
              <ArrowDownUp className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Showing{" "}
            <strong className="text-slate-800 dark:text-slate-200">
              {filteredAndSorted.length === 0 ? 0 : startIndex + 1}–
              {Math.min(startIndex + pageSize, filteredAndSorted.length)}
            </strong>{" "}
            of{" "}
            <strong className="text-slate-800 dark:text-slate-200">
              {filteredAndSorted.length}
            </strong>{" "}
            users
          </span>
          <div className="flex items-center gap-2">
            <label htmlFor="admin-users-page-size">Rows:</label>
            <select
              id="admin-users-page-size"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>
      </div>

      {/* Empty state */}
      {paginatedUsers.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No users match the selected search and filters.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 font-semibold">
                    <th className="py-3 px-4">User (Email & Name)</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Plan</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Created</th>
                    <th className="py-3 px-3">Trial End</th>
                    <th className="py-3 px-3">Last Login</th>
                    {freeCommunityMode && <th className="py-3 px-3">Community OCR</th>}
                    {freeCommunityMode && <th className="py-3 px-3">Community AI</th>}
                    <th className="py-3 px-3">Devices</th>
                    <th className="py-3 px-4">Cloud Sync</th>
                    {onRequestDeleteUser && (
                      <th className="py-3 px-4 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {paginatedUsers.map((u) => (
                    <tr
                      key={u.id}
                      onClick={() => onSelectUser(u)}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 max-w-[230px]">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {u.email}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {u.displayName}
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">{renderRoleBadge(u.role || "USER")}</td>
                      <td className="py-3 px-3 whitespace-nowrap">{renderPlanBadge(u.plan)}</td>
                      <td className="py-3 px-3 whitespace-nowrap font-medium text-slate-700 dark:text-slate-300">
                        {u.subscriptionStatus}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDate(u.createdAt)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDate(u.trialEnd)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDateTime(u.lastLogin)}
                      </td>
                      {freeCommunityMode && (
                        <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200 font-medium">
                          {u.role === "ADMIN" ? (
                            <span className="text-violet-700 dark:text-violet-300">
                              Exempt · {u.communityOcrMonthlyUsed ?? 0} used
                            </span>
                          ) : (
                            <span>
                              {u.communityOcrEarnedCredits ?? "—"} earned ·{" "}
                              {u.communityOcrMonthlyUsed ?? 0} used ·{" "}
                              <strong>{u.communityOcrAvailableCredits ?? "—"}</strong> avail
                            </span>
                          )}
                        </td>
                      )}
                      {freeCommunityMode && (
                        <td className="py-3 px-3 whitespace-nowrap tabular-nums text-indigo-700 dark:text-indigo-200 font-medium">
                          {u.role === "ADMIN" ? (
                            <span className="text-violet-700 dark:text-violet-300">
                              Exempt · {u.communityAiMonthlyUsed ?? 0} used
                            </span>
                          ) : (
                            <span>
                              {u.communityAiEarnedCredits ?? "—"} earned ·{" "}
                              {u.communityAiMonthlyUsed ?? 0} used ·{" "}
                              <strong>{u.communityAiAvailableCredits ?? "—"}</strong> avail
                            </span>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 tabular-nums">
                          {renderDeviceMiniIcon(u.lastActiveDevice)}
                          <span className="font-semibold">{u.currentDeviceCount}</span>
                          {u.lastActiveDevice && (
                            <span className="text-[11px] text-slate-400 truncate max-w-[90px]">
                              {u.lastActiveDevice}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {renderSyncBadge(u.cloudSyncStatus)}
                      </td>
                      {onRequestDeleteUser && (
                        <td className="py-3 px-4 whitespace-nowrap text-right">
                          {!isAdminProtectedOrSelfAccount(u, currentAdminUserId) ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestDeleteUser(u);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t("adminDeleteUser.actionBtn")}</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {paginatedUsers.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelectUser(u)}
                className="w-full text-left bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {u.email}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {u.displayName}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {renderRoleBadge(u.role || "USER")}
                    {renderPlanBadge(u.plan)}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Status</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {u.subscriptionStatus}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Cloud Sync</span>
                    <div className="mt-0.5">{renderSyncBadge(u.cloudSyncStatus)}</div>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Created</span>
                    <span className="tabular-nums text-slate-800 dark:text-slate-200">
                      {formatDate(u.createdAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Trial End</span>
                    <span className="tabular-nums text-slate-800 dark:text-slate-200">
                      {formatDate(u.trialEnd)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Last Login</span>
                    <span className="tabular-nums text-slate-800 dark:text-slate-200">
                      {formatDateTime(u.lastLogin)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Devices</span>
                    <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                      {u.currentDeviceCount}
                      {u.lastActiveDevice ? ` · ${u.lastActiveDevice}` : ""}
                    </span>
                  </div>
                  {freeCommunityMode && (
                    <div className="col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        OCR Credits (This UTC Month)
                      </span>
                      <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                        {u.role === "ADMIN"
                          ? `Exempt (${u.communityOcrDailyUsed ?? 0} today · ${u.communityOcrMonthlyUsed ?? 0} month)`
                          : `${u.communityOcrEarnedCredits ?? "—"} earned · ${u.communityOcrMonthlyUsed ?? 0} used · ${u.communityOcrAvailableCredits ?? "—"} avail (${u.communityOcrDailyUsed ?? 0} today)`}
                      </span>
                    </div>
                  )}
                  {freeCommunityMode && (
                    <div className="col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        AI Credits (This UTC Month)
                      </span>
                      <span className="tabular-nums font-semibold text-indigo-700 dark:text-indigo-200">
                        {u.role === "ADMIN"
                          ? `Exempt (${u.communityAiDailyUsed ?? 0} today · ${u.communityAiMonthlyUsed ?? 0} month)`
                          : `${u.communityAiEarnedCredits ?? "—"} earned · ${u.communityAiMonthlyUsed ?? 0} used · ${u.communityAiAvailableCredits ?? "—"} avail (${u.communityAiDailyUsed ?? 0} today)`}
                      </span>
                    </div>
                  )}
                </div>

                {onRequestDeleteUser &&
                  !isAdminProtectedOrSelfAccount(u, currentAdminUserId) && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestDeleteUser(u);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            onRequestDeleteUser(u);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t("adminDeleteUser.actionBtn")}</span>
                      </span>
                    </div>
                  )}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          <span className="tabular-nums text-slate-600 dark:text-slate-300 font-medium">
            Page {safePage} of {totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
