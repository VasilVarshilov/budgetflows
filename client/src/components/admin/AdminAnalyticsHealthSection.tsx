import React, { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Cloud,
  Loader2,
  ScanLine,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type {
  AdminCloudHealthSummary,
  AdminUsageAnalytics,
  AdminUserRecord,
} from "@/types/admin";

interface AdminAnalyticsHealthSectionProps {
  analytics: AdminUsageAnalytics;
  cloudHealth: AdminCloudHealthSummary;
  onSelectUser: (user: AdminUserRecord) => void;
  onRecoverProfile: (userId: string) => Promise<void>;
}

type HealthQueueKey = "stale7d" | "stale30d" | "missingProfile" | "storageErrors";

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

export const AdminAnalyticsHealthSection: React.FC<
  AdminAnalyticsHealthSectionProps
> = ({ analytics, cloudHealth, onSelectUser, onRecoverProfile }) => {
  const [selectedQueue, setSelectedQueue] = useState<HealthQueueKey>("missingProfile");
  const [recoveringUserId, setRecoveringUserId] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);

  const queueItems: { key: HealthQueueKey; label: string; users: AdminUserRecord[] }[] = [
    {
      key: "missingProfile",
      label: "Users missing profile",
      users: cloudHealth.missingProfileUsers,
    },
    {
      key: "stale7d",
      label: "Not synced in last 7 days",
      users: cloudHealth.notSynced7dUsers,
    },
    {
      key: "stale30d",
      label: "Not synced in last 30 days",
      users: cloudHealth.notSynced30dUsers,
    },
    {
      key: "storageErrors",
      label: "Users with storage errors",
      users: cloudHealth.storageErrorUsers,
    },
  ];

  const activeQueue =
    queueItems.find((item) => item.key === selectedQueue) || queueItems[0];

  const handleRecoverClick = async (
    e: React.MouseEvent,
    userId: string
  ) => {
    e.stopPropagation();
    setRecoveringUserId(userId);
    setQueueError(null);
    try {
      await onRecoverProfile(userId);
    } catch (err: any) {
      setQueueError(err?.message || "Failed recovering user profile.");
    } finally {
      setRecoveringUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Usage Analytics KPIs */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Feature Usage Analytics
          </h3>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Total OCR Scans</span>
              <ScanLine className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {analytics.totalOcrScans.toLocaleString()}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Total AI Requests</span>
              <Sparkles className="w-4 h-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {analytics.totalAiRequests.toLocaleString()}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total Monthly Reviews
            </p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {analytics.totalMonthlyReviews.toLocaleString()}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total Inventory AI Requests
            </p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {analytics.totalInventoryAiRequests.toLocaleString()}
            </p>
          </div>
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
              Most Used Features
            </h4>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.featureBreakdown}
                  margin={{ top: 8, right: 12, left: -12, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "12px",
                      fontSize: "12px",
                      border: "1px solid #e2e8f0",
                    }}
                  />
                  <Bar dataKey="count" name="Events" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
              14-Day Activity Trend (OCR vs AI)
            </h4>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.dailyTrend}
                  margin={{ top: 8, right: 12, left: -12, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => String(v).slice(5)}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "12px",
                      fontSize: "12px",
                      border: "1px solid #e2e8f0",
                    }}
                  />
                  <Bar dataKey="ocrScans" name="OCR Scans" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="aiRequests" name="AI Requests" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Most Active Users */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Most Active Users
            </h4>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Sorted by combined OCR + AI usage
            </span>
          </div>

          {analytics.mostActiveUsers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No feature usage recorded yet.
            </div>
          ) : (
            <>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 font-semibold">
                      <th className="py-2.5 px-4">Email</th>
                      <th className="py-2.5 px-3">Plan</th>
                      <th className="py-2.5 px-3 text-right">OCR Usage</th>
                      <th className="py-2.5 px-3 text-right">AI Usage</th>
                      <th className="py-2.5 px-4 text-right">Last Activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {analytics.mostActiveUsers.map((item) => (
                      <tr
                        key={item.userId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                          {item.email}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 font-medium">
                          {item.plan}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                          {item.ocrUsage}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                          {item.aiUsage}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDateTime(item.lastActivity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {analytics.mostActiveUsers.map((item) => (
                  <div key={item.userId} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {item.email}
                      </span>
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {item.plan}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 tabular-nums">
                      <span>OCR: {item.ocrUsage}</span>
                      <span>AI: {item.aiUsage}</span>
                      <span>{formatDateTime(item.lastActivity)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Section 2: Cloud Storage Health */}
      <section className="space-y-4 pt-2">
        <div className="flex items-center gap-2">
          <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Cloud Storage Health
          </h3>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total Cloud Users
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {cloudHealth.totalCloudUsers}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Profiles Created
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {cloudHealth.profilesCreated}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Users Missing Profile
            </p>
            <p
              className={`mt-1.5 text-2xl font-bold tabular-nums ${
                cloudHealth.usersMissingProfile > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-slate-900 dark:text-white"
              }`}
            >
              {cloudHealth.usersMissingProfile}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cloud Storage Enabled
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {cloudHealth.cloudStorageEnabled}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Sync Health %</p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
              {cloudHealth.syncHealthPercent}%
            </p>
          </div>
        </div>

        {/* Actionable Health Queues */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            {queueItems.map((q) => {
              const active = selectedQueue === q.key;
              return (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => setSelectedQueue(q.key)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 ${
                    active
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  <span>{q.label}</span>
                  <span
                    className={`tabular-nums px-1.5 py-0.5 rounded text-[11px] ${
                      active
                        ? "bg-white/20 dark:bg-slate-900/15"
                        : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {q.users.length}
                  </span>
                </button>
              );
            })}
          </div>

          {queueError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{queueError}</span>
            </div>
          )}

          {activeQueue.users.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              All clear — no users in "{activeQueue.label}".
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeQueue.users.map((u) => (
                <div
                  key={u.id}
                  onClick={() => onSelectUser(u)}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-xl cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {u.email} <span className="font-normal text-slate-500">({u.displayName})</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {u.storageHealthIssue
                        ? u.storageHealthIssue
                        : !u.hasProfile
                        ? "Authenticated account missing row in public.profiles"
                        : `Last sync: ${formatDateTime(u.lastSyncedAt)} · Records: ${u.recordsSynced}`}
                    </p>
                  </div>

                  {!u.hasProfile && (
                    <button
                      type="button"
                      disabled={recoveringUserId === u.id}
                      onClick={(e) => handleRecoverClick(e, u.id)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 self-start sm:self-auto"
                    >
                      {recoveringUserId === u.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5" />
                      )}
                      <span>Recover Profile</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
