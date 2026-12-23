import type { UserRole } from "@shared/adminAccess";
import type { FeatureUsageName, SubscriptionStatus } from "./supabase";
import type { UserPlan } from "./subscription";

export type AdminCloudSyncStatus =
  | "healthy"
  | "stale_7d"
  | "stale_30d"
  | "never_synced"
  | "missing_profile"
  | "error";

export type AdminAuditAction =
  | "PLAN_CHANGED"
  | "TRIAL_EXPIRED"
  | "USAGE_RESET"
  | "OCR_USAGE_RESET"
  | "AI_USAGE_RESET"
  | "ROLE_CHANGED"
  | "PROMOTED_TO_ADMIN"
  | "DEMOTED_TO_USER"
  | "UPGRADE_APPROVED"
  | "UPGRADE_REJECTED"
  | "SUBSCRIPTION_STATUS_UPDATED"
  | "PROFILE_RECOVERED"
  | "GOOGLE_DRIVE_UNBOUND"
  | "MANUAL_MODIFICATION"
  | "STOP_ALL_AI"
  | "RESUME_ALL_AI"
  | "STOP_OCR"
  | "RESUME_OCR"
  | "STOP_AI"
  | "RESUME_AI";

export type AdminEmergencyControlAction =
  | "STOP_ALL_AI"
  | "RESUME_ALL_AI"
  | "STOP_OCR"
  | "RESUME_OCR"
  | "STOP_AI"
  | "RESUME_AI";

export interface AdminEmergencyControlState {
  ocr_emergency_stop: boolean;
  ai_emergency_stop: boolean;
}

export interface AdminEmergencyControlResult {
  ok: true;
  action: AdminEmergencyControlAction;
  changed: boolean;
  previous_state: AdminEmergencyControlState;
  new_state: AdminEmergencyControlState;
  updated_at: string | null;
  recorded_at: string | null;
}

export interface AdminDeviceRecord {
  deviceId: string;
  deviceLabel: string; // e.g., iPhone, Android, Desktop
  platform: string;
  browserInfo: string | null;
  lastSeenAt: string | null;
}

export interface AdminUserStorageStats {
  expensesCount: number;
  incomesCount: number;
  inventoryCount: number;
  budgetsCount: number;
  shoppingListsCount: number;
  savingsGoalsCount: number;
  savingsTransactionsCount: number;
  totalCloudRecordsCalculated: number;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  plan: UserPlan;
  subscriptionStatus: SubscriptionStatus;
  createdAt: string | null;
  trialUsed: boolean;
  trialStart: string | null;
  trialEnd: string | null;
  lastLogin: string | null;
  authProvider: string;
  hasProfile: boolean;
  ocrUsed: number;
  aiRequestsUsed: number;
  communityOcrDailyUsed?: number;
  communityOcrMonthlyUsed?: number;
  communityOcrEarnedCredits?: number;
  communityOcrAvailableCredits?: number;
  communityOcrMonthlyMaxCredits?: number;
  communityAiDailyUsed?: number;
  communityAiMonthlyUsed?: number;
  communityAiEarnedCredits?: number;
  communityAiAvailableCredits?: number;
  communityAiMonthlyMaxCredits?: number;
  usageResetDate: string | null;
  lastFeatureActivityAt: string | null;
  currentDeviceCount: number;
  lastActiveDevice: string | null;
  lastActiveDeviceAt: string | null;
  devices: AdminDeviceRecord[];
  cloudSyncStatus: AdminCloudSyncStatus;
  lastSyncedAt: string | null;
  recordsSynced: number;
  storageHealthIssue: string | null;
  googleDriveAccountIdentifier: string | null;
  googleDriveEmail: string | null;
  googleDriveConnectedAt: string | null;
  storageStats: AdminUserStorageStats;
}

export interface AdminDashboardSummary {
  totalUsers: number;
  trialUsers: number;
  basicUsers: number;
  plusUsers: number;
  premiumUsers: number;
  registeredToday: number;
  registeredThisMonth: number;
  pendingUpgradeRequests: number;
}

export interface AdminUpgradeRequestItem {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  currentPlan: UserPlan;
  requestedPlan: Extract<UserPlan, "PLUS" | "PREMIUM">;
  status: "PENDING" | "APPROVED" | "REJECTED" | string;
  createdAt: string;
}

export interface AdminFeatureUsageBreakdown {
  featureName: FeatureUsageName | string;
  label: string;
  count: number;
  sharePercent: number;
}

export interface AdminDailyUsagePoint {
  date: string;
  ocrScans: number;
  aiRequests: number;
  total: number;
}

export interface AdminMostActiveUserItem {
  userId: string;
  email: string;
  displayName: string;
  plan: UserPlan;
  ocrUsage: number;
  aiUsage: number;
  totalUsage: number;
  lastActivity: string | null;
}

export interface AdminUsageAnalytics {
  totalOcrScans: number;
  totalAiRequests: number;
  totalMonthlyReviews: number;
  totalInventoryAiRequests: number;
  totalAiChat: number;
  totalAiAnalysis: number;
  featureBreakdown: AdminFeatureUsageBreakdown[];
  dailyTrend: AdminDailyUsagePoint[];
  mostActiveUsers: AdminMostActiveUserItem[];
}

export interface AdminCloudHealthSummary {
  totalCloudUsers: number;
  profilesCreated: number;
  usersMissingProfile: number;
  cloudStorageEnabled: number;
  healthyUsersCount: number;
  syncHealthPercent: number;
  notSynced7dCount: number;
  notSynced30dCount: number;
  storageErrorCount: number;
  notSynced7dUsers: AdminUserRecord[];
  notSynced30dUsers: AdminUserRecord[];
  missingProfileUsers: AdminUserRecord[];
  storageErrorUsers: AdminUserRecord[];
}

export interface AdminAuditLogEntry {
  id: string;
  createdAt: string;
  adminUserId: string | null;
  adminEmail: string;
  action: AdminAuditAction | string;
  targetUserId: string | null;
  targetEmail: string | null;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  details: Record<string, unknown> | null;
}

export interface AdminRuntimeModeMonitoring {
  runtimeConfigAvailable: boolean;
  telemetryUnavailable?: boolean;
  errorMessage?: string | null;
  freeCommunityMode: boolean;
  creditModel?: string;
  communityOcrDailyLimit: number | null;
  communityOcrMonthlyLimit: number | null;
  monthlyMaxCredits?: number | null;
  utcMonthDays?: number | null;
  nextCreditAt?: string | null;
  monthlyResetAt?: string | null;
  communityOcrGlobalDailyLimit: number | null;
  communityOcrGlobalMonthlyLimit: number | null;
  ocrEmergencyStop: boolean;
  globalDailyOcrUsed: number;
  globalMonthlyOcrUsed: number;
  globalDailyOcrRemaining: number | null;
  globalMonthlyOcrRemaining: number | null;
  blockedDailyCount: number;
  blockedMonthlyCount: number;
  blockedDailyByReason: Record<string, number>;
  blockedMonthlyByReason: Record<string, number>;
  // AI runtime protection monitoring fields
  aiCreditModel?: string;
  aiDailyCreditRate?: number;
  communityAiDailyLimit?: number | null;
  communityAiMonthlyLimit?: number | null;
  aiMonthlyMaxCredits?: number | null;
  aiNextCreditAt?: string | null;
  aiMonthlyResetAt?: string | null;
  communityAiGlobalDailyLimit?: number | null;
  communityAiGlobalMonthlyLimit?: number | null;
  aiEmergencyStop?: boolean;
  globalDailyAiUsed?: number;
  globalMonthlyAiUsed?: number;
  globalDailyAiRemaining?: number | null;
  globalMonthlyAiRemaining?: number | null;
  aiBlockedDailyCount?: number;
  aiBlockedMonthlyCount?: number;
  aiBlockedDailyByReason?: Record<string, number>;
  aiBlockedMonthlyByReason?: Record<string, number>;
  utcDayKey: string;
  utcMonthKey: string;
  updatedAt: string | null;
}

export interface AdminOverviewResponse {
  ok: true;
  generatedAt: string;
  summary: AdminDashboardSummary;
  users: AdminUserRecord[];
  upgradeRequests: AdminUpgradeRequestItem[];
  usageAnalytics: AdminUsageAnalytics;
  cloudHealth: AdminCloudHealthSummary;
  auditLogs: AdminAuditLogEntry[];
  warnings: string[];
  runtimeMode?: AdminRuntimeModeMonitoring;
}
