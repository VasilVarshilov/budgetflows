import type { UserPlan } from "./subscription";
import type { UserRole } from "@shared/adminAccess";

export type SubscriptionStatus = "ACTIVE" | "EXPIRED" | "CANCELED" | "PAST_DUE" | string;

export type FeatureUsageName =
  | "OCR_SCAN"
  | "AI_CHAT"
  | "AI_MONTHLY_REVIEW"
  | "AI_ANALYSIS"
  | "INVENTORY_AI"
  | "FUTURE_AI";

export interface SupabaseProfileRow {
  id: string;
  display_name: string | null;
  email: string | null;
  role?: UserRole;
  plan: UserPlan;
  subscription_status: SubscriptionStatus;
  trial_used?: boolean;
  trial_start: string | null;
  trial_end: string | null;
  google_drive_account_identifier?: string | null;
  google_drive_email?: string | null;
  google_drive_connected_at?: string | null;
  terms_version?: string | null;
  terms_accepted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SupabaseUsageStatsRow {
  user_id: string;
  ocr_used: number;
  ai_requests_used: number;
  usage_reset_date: string;
  updated_at?: string;
}

export interface SupabaseSubscriptionLimitRow {
  plan: UserPlan;
  ocr_limit: number;
  ai_limit: number;
}

export interface SupabaseUpgradeRequestRow {
  id?: string;
  user_id: string;
  requested_plan: Extract<UserPlan, "PLUS" | "PREMIUM">;
  status: "PENDING" | "APPROVED" | "REJECTED" | string;
  created_at?: string;
}

export interface FeatureUsageLogEntry {
  id?: string;
  user_id: string;
  feature_name: FeatureUsageName;
  created_at: string;
  request_id?: string | null;
  usage_period?: string | null;
  status?: "completed" | "refunded" | "blocked" | "failed" | string;
  metadata?: Record<string, unknown> | null;
}

export interface EffectivePlanState {
  role: UserRole;
  storedPlan: UserPlan;
  effectivePlan: UserPlan;
  effectiveEntitlement: UserPlan | "ADMIN_UNRESTRICTED";
  isAdminUnrestricted: boolean;
  subscriptionStatus: SubscriptionStatus;
  trialUsed: boolean;
  canStartTrial: boolean;
  isTrialActive: boolean;
  isTrialExpired: boolean;
  trialDaysRemaining: number;
  trialStartDate: string | null;
  trialEndDate: string | null;
}

export type AccountDeletionStatus =
  | "ACTIVE"
  | "DELETION_PENDING"
  | "DELETING"
  | "FAILED_RETRYABLE"
  | "COMPLETED";

export interface ProfileEnsureOutcome {
  profile: SupabaseProfileRow | null;
  error: string | null;
  deletionLocked?: boolean;
  deletionStatus?: AccountDeletionStatus;
}

export interface AppRuntimeConfig {
  freeCommunityMode: boolean;
  communityOcrDailyLimit: number | null;
  communityOcrMonthlyLimit: number | null;
  creditModel?: string;
  monthlyMaxCredits?: number | null;
  utcMonthDays?: number | null;
  nextCreditAt?: string | null;
  monthlyResetAt?: string | null;
  ocrEmergencyStop: boolean;
  runtimeConfigAvailable: boolean;
  aiCreditModel?: string;
  communityAiDailyLimit?: number | null;
  communityAiMonthlyLimit?: number | null;
  aiMonthlyMaxCredits?: number | null;
  aiEmergencyStop?: boolean;
  aiRuntimeConfigAvailable?: boolean;
  updatedAt?: string | null;
}

export interface CommunityOcrUsageSnapshot {
  freeCommunityMode: boolean;
  creditModel?: string;
  dailyUsed: number;
  dailyLimit: number | null;
  dailyRemaining: number | null;
  monthlyUsed: number;
  monthlyLimit: number | null;
  monthlyRemaining: number | null;
  earnedCredits?: number | null;
  usedCredits?: number;
  availableCredits?: number | null;
  monthlyMaxCredits?: number | null;
  daysInMonth?: number | null;
  registrationUtcDate?: string | null;
  registeredAt?: string | null;
  nextCreditAt?: string | null;
  monthlyResetAt?: string | null;
  utcDayKey: string;
  utcMonthKey: string;
  // Shared Community AI Pool Snapshot
  aiCreditModel?: string;
  aiDailyRate?: number | null;
  aiDailyUsed?: number;
  aiDailyLimit?: number | null;
  aiDailyRemaining?: number | null;
  aiMonthlyUsed?: number;
  aiMonthlyLimit?: number | null;
  aiMonthlyRemaining?: number | null;
  aiEarnedCredits?: number | null;
  aiUsedCredits?: number;
  aiAvailableCredits?: number | null;
  aiMonthlyMaxCredits?: number | null;
  aiNextCreditAt?: string | null;
  aiMonthlyResetAt?: string | null;
}

