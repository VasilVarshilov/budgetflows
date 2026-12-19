export type UserPlan = "TRIAL" | "BASIC" | "PLUS" | "PREMIUM";

export type EffectiveEntitlement = UserPlan | "ADMIN_UNRESTRICTED";

export type SubscriptionFeatureKey =
  | "expenses"
  | "income"
  | "savings"
  | "budgets"
  | "calendar"
  | "reports"
  | "shoppingChecklist"
  | "homeInventory"
  | "addFromExpense"
  | "archiveBackup"
  | "archiveImport"
  | "googleDriveBackup"
  | "googleDriveRestore"
  | "statistics"
  | "ocrReceiptScanning"
  | "aiChat"
  | "aiAnalysis"
  | "monthlyReview"
  | "inventoryAi"
  | "futureAiFeatures";

export type AiFeatureCategory =
  | "ai_chat"
  | "ai_analysis"
  | "monthly_review"
  | "inventory_ai"
  | "future_ai";

export type BillingProvider = "none" | "stripe" | "google_play" | "apple_iap";

export interface PlanEntitlements {
  plan: UserPlan;
  effectiveEntitlement?: EffectiveEntitlement;
  isAdminUnrestricted?: boolean;
  ocrLimit: number;
  aiLimit: number;
  periodKind: "trial_7_days" | "monthly" | "none" | "unlimited";
  features: Record<SubscriptionFeatureKey, boolean>;
}

export interface SubscriptionRecord {
  user_plan: UserPlan;
  ocr_used: number;
  ai_requests_used: number;
  usage_reset_date: string;
  trial_used?: boolean;
  trial_start_date: string;
  trial_end_date: string;
  billing_provider: BillingProvider;
  billing_customer_id?: string | null;
  billing_subscription_id?: string | null;
  billing_product_id?: string | null;
  billing_auto_renew?: boolean;
  upgraded_at?: string | null;
  updated_at: string;
}

export type AccessDeniedReason =
  | "plan_restricted"
  | "limit_reached"
  | "service_unavailable"
  | "entitlement_loading"
  | "entitlement_error";

export type FeatureDenialCode =
  | "no_credits_remaining"
  | "daily_limit_reached"
  | "monthly_limit_reached"
  | "global_daily_limit_reached"
  | "global_monthly_limit_reached"
  | "ocr_emergency_stop"
  | "ocr_config_unavailable"
  | "ai_emergency_stop"
  | "ai_config_unavailable"
  | "plan_restricted"
  | "limit_reached";

export interface FeatureAccessCheckResult {
  allowed: boolean;
  reason?: AccessDeniedReason;
  denialCode?: FeatureDenialCode;
  messageKey?: string;
  plan: UserPlan;
  effectiveEntitlement: EffectiveEntitlement;
  isAdminUnrestricted: boolean;
  freeCommunityMode?: boolean;
  isLoading?: boolean;
  error?: string | null;
  used: number;
  limit: number;
  remaining: number;
  dailyUsed?: number;
  dailyLimit?: number;
  dailyRemaining?: number;
  monthlyUsed?: number;
  monthlyLimit?: number;
  monthlyRemaining?: number;
  earnedCredits?: number | null;
  usedCredits?: number;
  availableCredits?: number | null;
  monthlyMaxCredits?: number | null;
  daysInMonth?: number | null;
  dailyCreditRate?: number | null;
  nextCreditAt?: string | null;
  monthlyResetAt?: string | null;
}

export interface UserMonthlyUsageAnalytics {
  user_id: string;
  month: string; // YYYY-MM
  total_ocr_usage: number;
  total_ai_requests: number;
  by_feature: {
    ocr_scan: number;
    ai_chat: number;
    ai_analysis: number;
    monthly_review: number;
    inventory_ai: number;
    future_ai: number;
  };
  updated_at: string;
}

export interface UserAnalyticsSummary {
  user_id: string;
  total_ocr_usage: number;
  total_ai_requests: number;
  months: UserMonthlyUsageAnalytics[];
}

export interface AdminUsageAnalyticsReport {
  generated_at: string;
  per_user: UserAnalyticsSummary[];
  per_month: Array<{
    month: string;
    total_ocr_usage: number;
    total_ai_requests: number;
    active_users: number;
  }>;
  totals: {
    total_ocr_usage: number;
    total_ai_requests: number;
    total_users: number;
  };
}

export interface BillingProductSkuMap {
  plan: Extract<UserPlan, "PLUS" | "PREMIUM">;
  interval: "monthly";
  stripePriceId: string;
  googlePlayProductId: string;
  appleProductId: string;
}

export interface BillingEntitlementPayload {
  provider: Exclude<BillingProvider, "none">;
  externalCustomerId: string;
  externalSubscriptionId: string;
  productId: string;
  targetPlan: Extract<UserPlan, "PLUS" | "PREMIUM">;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  autoRenew: boolean;
  status: "active" | "trialing" | "past_due" | "canceled" | "expired";
}

export interface BillingCheckoutResult {
  status: "coming_soon" | "ready" | "error";
  provider: BillingProvider;
  targetPlan: Extract<UserPlan, "PLUS" | "PREMIUM">;
  messageKey: string;
}

export interface BillingProviderAdapter {
  provider: Exclude<BillingProvider, "none">;
  isConfigured: () => boolean;
  startCheckout: (targetPlan: Extract<UserPlan, "PLUS" | "PREMIUM">) => BillingCheckoutResult;
  restorePurchases: () => Promise<{ restored: boolean; status: "coming_soon" | "ok" }>;
}

export interface SubscriptionSnapshot {
  record: SubscriptionRecord;
  entitlements: PlanEntitlements;
  role: "USER" | "ADMIN";
  effectiveEntitlement: EffectiveEntitlement;
  isAdminUnrestricted: boolean;
  isUnlimited: boolean;
  freeCommunityMode: boolean;
  communityOcrDailyLimit: number | null;
  communityOcrLimit: number | null;
  communityOcrDailyUsed: number;
  communityOcrMonthlyUsed: number;
  communityOcrDailyRemaining: number | null;
  communityOcrMonthlyRemaining: number | null;
  communityOcrEarnedCredits: number | null;
  communityOcrUsedCredits: number;
  communityOcrAvailableCredits: number | null;
  communityOcrMonthlyMaxCredits: number | null;
  communityOcrDaysInMonth: number;
  communityOcrNextCreditAt: string;
  communityOcrMonthlyResetAt: string;
  communityOcrRegistrationUtcDate: string | null;
  communityOcrUtcDayKey: string;
  communityOcrUtcMonthKey: string;
  ocrEmergencyStop: boolean;
  communityAiDailyLimit: number | null;
  communityAiLimit: number | null;
  communityAiDailyUsed: number;
  communityAiMonthlyUsed: number;
  communityAiDailyRemaining: number | null;
  communityAiMonthlyRemaining: number | null;
  communityAiEarnedCredits: number | null;
  communityAiUsedCredits: number;
  communityAiAvailableCredits: number | null;
  communityAiMonthlyMaxCredits: number | null;
  communityAiDaysInMonth: number;
  communityAiNextCreditAt: string;
  communityAiMonthlyResetAt: string;
  communityAiUtcDayKey: string;
  communityAiUtcMonthKey: string;
  aiEmergencyStop: boolean;
  aiRuntimeConfigError: string | null;
  isSimulated: boolean;
  simulatedPlan: UserPlan | null;
  isEntitlementLoading: boolean;
  entitlementError: string | null;
  trialDaysRemaining: number;
  trialUsed: boolean;
  canStartTrial: boolean;
  isTrialActive: boolean;
  isTrialExpired: boolean;
  ocrLimit: number;
  aiLimit: number;
  ocrRemaining: number;
  aiRemaining: number;
}
