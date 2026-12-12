import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { AdminAuditLogEntry } from "@/types/admin";

interface AdminAuditLogSectionProps {
  logs: AdminAuditLogEntry[];
}

const ACTION_FILTERS = [
  "ALL",
  "PLAN_CHANGED",
  "TRIAL_EXPIRED",
  "USAGE_RESET",
  "OCR_USAGE_RESET",
  "AI_USAGE_RESET",
  "PROMOTED_TO_ADMIN",
  "DEMOTED_TO_USER",
  "ROLE_CHANGED",
  "UPGRADE_APPROVED",
  "UPGRADE_REJECTED",
  "SUBSCRIPTION_STATUS_UPDATED",
  "PROFILE_RECOVERED",
  "GOOGLE_DRIVE_UNBOUND",
  "MANUAL_MODIFICATION",
];

function formatDateTime(iso: string): string {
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

function summarizeChange(entry: AdminAuditLogEntry): string {
  const prevRole = entry.previousValue?.role ? String(entry.previousValue.role) : null;
  const nextRole = entry.newValue?.role ? String(entry.newValue.role) : null;
  const prevPlan = entry.previousValue?.plan ? String(entry.previousValue.plan) : null;
  const nextPlan = entry.newValue?.plan ? String(entry.newValue.plan) : null;
  const prevStatus = entry.previousValue?.subscription_status
    ? String(entry.previousValue.subscription_status)
    : null;
  const nextStatus = entry.newValue?.subscription_status
    ? String(entry.newValue.subscription_status)
    : null;
  const prevOcr = entry.previousValue?.ocr_used;
  const nextOcr = entry.newValue?.ocr_used;
  const prevAi = entry.previousValue?.ai_requests_used;
  const nextAi = entry.newValue?.ai_requests_used;
  const prevDrive = entry.previousValue?.google_drive_account_identifier
    ? String(entry.previousValue.google_drive_account_identifier)
    : null;
  const supportNote = entry.details?.support_note
    ? String(entry.details.support_note)
    : null;
  const note = entry.details?.note ? String(entry.details.note) : null;
  const variant = entry.details?.action_variant ? String(entry.details.action_variant) : null;

  const parts: string[] = [];
  if (prevDrive) {
    parts.push(`Unbound Drive ID: ${prevDrive}`);
  }
  if (prevRole && nextRole && prevRole !== nextRole) {
    parts.push(`Role: ${prevRole} → ${nextRole}`);
  } else if (nextRole && entry.action.includes("ADMIN")) {
    parts.push(`Role: ${nextRole}`);
  }
  if (prevPlan || nextPlan) {
    if (prevPlan && nextPlan && prevPlan !== nextPlan) {
      parts.push(`Plan: ${prevPlan} → ${nextPlan}`);
    } else if (nextPlan) {
      parts.push(`Plan: ${nextPlan}`);
    }
  }
  if (prevStatus && nextStatus && prevStatus !== nextStatus) {
    parts.push(`Status: ${prevStatus} → ${nextStatus}`);
  }
  if (typeof prevOcr === "number" && typeof nextOcr === "number" && prevOcr !== nextOcr) {
    parts.push(`OCR: ${prevOcr} → ${nextOcr}`);
  }
  if (typeof prevAi === "number" && typeof nextAi === "number" && prevAi !== nextAi) {
    parts.push(`AI: ${prevAi} → ${nextAi}`);
  }
  if (variant) {
    parts.push(`Action: ${variant}`);
  }
  if (supportNote || note) {
    parts.push(`Note: ${supportNote || note}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Recorded";
}

export const AdminAuditLogSection: React.FC<AdminAuditLogSectionProps> = ({
  logs,
}) => {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (actionFilter !== "ALL" && entry.action !== actionFilter) return false;
      if (q) {
        const hay = `${entry.adminEmail} ${entry.targetEmail || ""} ${entry.action} ${JSON.stringify(entry.details || {})}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter audit entries by admin, target email, or note..."
            aria-label="Filter audit logs"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          aria-label="Filter by audit action"
          className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {ACTION_FILTERS.map((act) => (
            <option key={act} value={act}>
              {act === "ALL" ? "All Actions" : act}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No audit log entries recorded matching your filter.
        </div>
      ) : (
        <>
          <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 font-semibold">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-3">Admin</th>
                    <th className="py-3 px-3">Action</th>
                    <th className="py-3 px-3">Target User</th>
                    <th className="py-3 px-4">Change Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filtered.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="py-3 px-3 text-slate-800 dark:text-slate-200 font-medium">
                        {entry.adminEmail}
                      </td>
                      <td className="py-3 px-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {entry.action}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900 dark:text-white">
                        {entry.targetEmail || entry.targetUserId || "—"}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {summarizeChange(entry)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-3">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    {entry.action}
                  </span>
                  <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </div>
                <p className="font-semibold text-slate-900 dark:text-white">
                  Target: {entry.targetEmail || entry.targetUserId || "—"}
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Admin: {entry.adminEmail}
                </p>
                <p className="text-slate-700 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {summarizeChange(entry)}
                </p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
