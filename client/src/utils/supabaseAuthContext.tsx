import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import type { EffectiveEntitlement, UserPlan } from "@/types/subscription";
import { resolveUserRole, type UserRole } from "@shared/adminAccess";
import {
  clearAuthenticatedEntitlementSession,
  exitAdminSubscriptionSimulation,
  FEATURE_USAGE_REFUND_EVENT,
  markFeatureUsageCommitted,
  SERVER_USAGE_SYNCED_EVENT,
  setAdminSubscriptionSimulation,
  syncSupabaseSubscriptionSnapshot,
} from "./subscriptionStorage";
import type {
  AccountDeletionStatus,
  AppRuntimeConfig,
  CommunityOcrUsageSnapshot,
  EffectivePlanState,
  FeatureUsageName,
  SupabaseProfileRow,
  SupabaseSubscriptionLimitRow,
  SupabaseUpgradeRequestRow,
  SupabaseUsageStatsRow,
} from "@/types/supabase";
import {
  getSupabaseAuthRedirectUrl,
  getSupabaseClientAsync,
  isSupabaseConfigured,
  loadSupabaseConfigAsync,
} from "./supabaseClient";
import {
  activateTrialForUser,
  computeEffectivePlanState,
  DEFAULT_SUPABASE_LIMITS,
  ensureProfileAndTrialOutcome,
  ensureUsageStatsOutcome,
  invokeDeleteAccountEdgeFunction,
  loadAppRuntimeConfig,
  loadCommunityOcrUsageSnapshot,
  loadCurrentUserDeletionStatus,
  loadSubscriptionLimits,
  loadUserUpgradeRequests,
  logFeatureUsageToSupabase,
  normalizeSubscriptionLimitsRows,
  recordCurrentUserTermsAcceptance,
  refundFeatureUsageToSupabase,
  submitUpgradeRequest,
} from "./supabaseProfileService";
import {
  clearSupabaseCacheMetadata,
  clearUserStorage,
  purgeLegacySharedKeys,
} from "./userStorage";
import {
  clearStoredOAuthToken,
  getUnifiedUidMapping,
  markStorageUidDeleted,
  removeUnifiedUidMapping,
} from "./googleAuth";
import { CURRENT_TERMS_VERSION } from "@/components/legal/legalTypes";

export const FEATURE_USAGE_EVENT = "budgetflows:feature-usage";
export const SUPABASE_USAGE_UPDATED_EVENT = "budgetflows:supabase-usage-updated";
const PENDING_DISPLAY_NAME_KEY = "budgetflows_pending_signup_display_name";
export const POST_REAUTH_TAB_KEY = "budgetflows_post_reauth_tab";

export type SupabaseAuthMethod = "google" | "email" | "guest";

export function decodeJwtPayloadForExpiryCheck(
  token: string | null | undefined
): { sub?: string; exp?: number } | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      sub: typeof parsed.sub === "string" ? parsed.sub : undefined,
      exp: typeof parsed.exp === "number" ? parsed.exp : undefined,
    };
  } catch {
    return null;
  }
}

function isLikelyNetworkErrorMessage(msg: string): boolean {
  return /failed to fetch|network|offline|timeout|timed out|load failed|fetch failed|econn|enotfound/i.test(
    msg
  );
}

function isSessionFreshAndOwnedByUser(
  session: Pick<Session, "access_token" | "expires_at" | "user"> | null | undefined,
  expectedUserId: string,
  nowSec: number,
  minRemainingSec = 60
): boolean {
  if (!session?.access_token) return false;
  if (session.user?.id && session.user.id !== expectedUserId) return false;
  const claims = decodeJwtPayloadForExpiryCheck(session.access_token);
  if (!claims) return false;
  if (claims.sub && claims.sub !== expectedUserId) return false;
  const expSec =
    typeof session.expires_at === "number"
      ? session.expires_at
      : typeof claims.exp === "number"
      ? claims.exp
      : null;
  if (expSec === null || !Number.isFinite(expSec)) return false;
  return expSec - nowSec > minRemainingSec;
}

export async function resolveValidDeleteAccountAccessToken(
  activeClient: Pick<SupabaseClient, "auth">,
  expectedUserId: string,
  nowSecOverride?: number
): Promise<
  | { ok: true; accessToken: string; session: Session; refreshed: boolean }
  | { ok: false; code: "SESSION_EXPIRED" | "NETWORK_ERROR"; error: string }
> {
  const nowSec =
    typeof nowSecOverride === "number"
      ? nowSecOverride
      : Math.floor(Date.now() / 1000);

  let currentSession: Session | null = null;
  try {
    const { data, error } = await activeClient.auth.getSession();
    if (error && isLikelyNetworkErrorMessage(error.message || "")) {
      return {
        ok: false,
        code: "NETWORK_ERROR",
        error: "Unable to verify session due to a network error.",
      };
    }
    currentSession = data?.session ?? null;
  } catch (err: any) {
    if (isLikelyNetworkErrorMessage(String(err?.message || ""))) {
      return {
        ok: false,
        code: "NETWORK_ERROR",
        error: "Unable to verify session due to a network error.",
      };
    }
    return {
      ok: false,
      code: "SESSION_EXPIRED",
      error: "Invalid or expired user session.",
    };
  }

  if (isSessionFreshAndOwnedByUser(currentSession, expectedUserId, nowSec)) {
    return {
      ok: true,
      accessToken: currentSession!.access_token,
      session: currentSession!,
      refreshed: false,
    };
  }

  // Attempt one safe refresh using Supabase's built-in session refresh mechanism.
  try {
    const { data: refreshData, error: refreshError } =
      await activeClient.auth.refreshSession();
    if (refreshError) {
      if (isLikelyNetworkErrorMessage(refreshError.message || "")) {
        return {
          ok: false,
          code: "NETWORK_ERROR",
          error: "Unable to refresh session due to a network error.",
        };
      }
      return {
        ok: false,
        code: "SESSION_EXPIRED",
        error: "Invalid or expired user session.",
      };
    }
    const refreshedSession = refreshData?.session ?? null;
    if (isSessionFreshAndOwnedByUser(refreshedSession, expectedUserId, nowSec)) {
      return {
        ok: true,
        accessToken: refreshedSession!.access_token,
        session: refreshedSession!,
        refreshed: true,
      };
    }
  } catch (err: any) {
    if (isLikelyNetworkErrorMessage(String(err?.message || ""))) {
      return {
        ok: false,
        code: "NETWORK_ERROR",
        error: "Unable to refresh session due to a network error.",
      };
    }
  }

  return {
    ok: false,
    code: "SESSION_EXPIRED",
    error: "Invalid or expired user session.",
  };
}

export function resolveUserIdentityCapabilities(
  user: Pick<User, "app_metadata" | "identities" | "email"> | null | undefined
): { hasGoogleIdentity: boolean; hasEmailIdentity: boolean } {
  if (!user) {
    return { hasGoogleIdentity: false, hasEmailIdentity: false };
  }
  const provider =
    typeof user.app_metadata?.provider === "string"
      ? user.app_metadata.provider.toLowerCase()
      : "";
  const providers = Array.isArray(user.app_metadata?.providers)
    ? user.app_metadata.providers.map((p) => String(p).toLowerCase())
    : [];
  const identityProviders = Array.isArray(user.identities)
    ? user.identities.map((id) => String(id?.provider || "").toLowerCase())
    : [];

  const hasGoogleIdentity =
    provider === "google" ||
    providers.includes("google") ||
    identityProviders.includes("google");

  const hasEmailIdentity =
    provider === "email" ||
    providers.includes("email") ||
    identityProviders.includes("email") ||
    !hasGoogleIdentity;

  return { hasGoogleIdentity, hasEmailIdentity };
}

export function resolveSupabaseAuthMethod(
  user: Pick<User, "app_metadata" | "identities" | "email"> | null | undefined
): SupabaseAuthMethod {
  if (!user) return "guest";
  const { hasGoogleIdentity } = resolveUserIdentityCapabilities(user);
  if (hasGoogleIdentity) {
    return "google";
  }
  return "email";
}

export interface AuthActionResult {
  success: boolean;
  needsEmailConfirmation?: boolean;
  error?: string;
}

export interface UpgradeActionResult {
  success: boolean;
  request?: SupabaseUpgradeRequestRow;
  error?: string;
}

interface SupabaseAuthContextValue {
  isConfigured: boolean;
  isLoading: boolean;
  isProfileLoading: boolean;
  profileError: string | null;
  isAuthModalOpen: boolean;
  authModalInitialTab: "login" | "register" | "forgot";
  isPasswordRecoveryOpen: boolean;
  openAuthModal: (initialTab?: "login" | "register" | "forgot") => void;
  closeAuthModal: () => void;
  closePasswordRecoveryModal: () => void;
  session: Session | null;
  user: User | null;
  authMethod: SupabaseAuthMethod;
  hasGoogleIdentity: boolean;
  hasEmailIdentity: boolean;
  deletionStatus: AccountDeletionStatus;
  isDeletionLocked: boolean;
  googleEmail: string | null;
  providerToken: string | null;
  profile: SupabaseProfileRow | null;
  userRole: UserRole;
  isAdmin: boolean;
  effectiveEntitlement: EffectiveEntitlement;
  isAdminUnrestricted: boolean;
  simulatedPlan: UserPlan | null;
  isSimulationActive: boolean;
  startPlanSimulation: (plan: UserPlan) => void;
  exitPlanSimulation: () => void;
  usageStats: SupabaseUsageStatsRow | null;
  communityOcrUsage: CommunityOcrUsageSnapshot | null;
  communityOcrUsageError: string | null;
  isCommunityOcrUsageLoading: boolean;
  limitsMap: Record<UserPlan, SupabaseSubscriptionLimitRow>;
  runtimeConfig: AppRuntimeConfig;
  runtimeConfigError: string | null;
  freeCommunityMode: boolean;
  effectivePlanState: EffectivePlanState;
  upgradeRequests: SupabaseUpgradeRequestRow[];
  registerWithEmail: (params: {
    displayName: string;
    email: string;
    password: string;
    termsAccepted: boolean;
    termsVersion?: string;
  }) => Promise<AuthActionResult>;
  loginWithEmail: (params: {
    email: string;
    password: string;
  }) => Promise<AuthActionResult>;
  loginWithGoogle: (options?: { forceReauth?: boolean }) => Promise<AuthActionResult>;
  reauthenticateWithGoogle: () => Promise<AuthActionResult>;
  recordTermsAcceptance: (version?: string) => Promise<AuthActionResult>;
  deleteUserAccount: (params: {
    confirmationText: string;
    acknowledgedIrreversible: boolean;
    currentPassword?: string;
    reauthMethod?: "google" | "password";
  }) => Promise<{ success: boolean; code?: string; error?: string; retryAfterSeconds?: number }>;
  logoutSupabase: () => Promise<void>;
  sendForgotPasswordEmail: (email: string) => Promise<AuthActionResult>;
  updateRecoveredPassword: (newPassword: string) => Promise<AuthActionResult>;
  requestPlanUpgrade: (
    plan: Extract<UserPlan, "PLUS" | "PREMIUM">
  ) => Promise<UpgradeActionResult>;
  startFreeTrial: () => Promise<{ success: boolean; error?: string }>;
  trackFeatureUsage: (
    featureName: FeatureUsageName,
    metadata?: Record<string, unknown> | null
  ) => Promise<void>;
  consumeFeatureUsageAuthoritative: (
    featureName: FeatureUsageName,
    metadata?: Record<string, unknown> | null,
    requestId?: string | null
  ) => Promise<{
    enforced: boolean;
    allowed: boolean;
    consumed: boolean;
    reason?: "plan_restricted" | "limit_reached" | "service_unavailable";
    denialCode?: string;
    requestId?: string;
    earnedCredits?: number | null;
    usedCredits?: number;
    availableCredits?: number | null;
    monthlyMaxCredits?: number | null;
    daysInMonth?: number | null;
    dailyCreditRate?: number | null;
    nextCreditAt?: string | null;
    monthlyResetAt?: string | null;
    dailyUsed?: number;
    dailyLimit?: number | null;
    monthlyUsed?: number;
    monthlyLimit?: number | null;
    freeCommunityMode?: boolean;
    error?: string;
  }>;
  refundFeatureUsageAuthoritative: (
    featureName: FeatureUsageName,
    requestId: string,
    reason?: string
  ) => Promise<boolean>;
  refreshCommunityOcrUsage: () => Promise<{
    snapshot: CommunityOcrUsageSnapshot | null;
    error: string | null;
  }>;
  refreshAccountState: () => Promise<void>;
}

const SupabaseAuthContext = createContext<SupabaseAuthContextValue | null>(null);

export const SupabaseAuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [isConfigured, setIsConfigured] = useState<boolean>(() => isSupabaseConfigured());
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [providerToken, setProviderToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<SupabaseProfileRow | null>(null);
  const [deletionStatus, setDeletionStatus] = useState<AccountDeletionStatus>("ACTIVE");
  const [simulatedPlan, setSimulatedPlan] = useState<UserPlan | null>(null);
  const [accountMirrorTick, setAccountMirrorTick] = useState<number>(0);
  const [usageStats, setUsageStats] = useState<SupabaseUsageStatsRow | null>(null);
  const [communityOcrUsage, setCommunityOcrUsage] =
    useState<CommunityOcrUsageSnapshot | null>(null);
  const [communityOcrUsageError, setCommunityOcrUsageError] = useState<string | null>(null);
  const [isCommunityOcrUsageLoading, setIsCommunityOcrUsageLoading] = useState<boolean>(false);
  const [limitsMap, setLimitsMap] = useState<
    Record<UserPlan, SupabaseSubscriptionLimitRow>
  >(() => normalizeSubscriptionLimitsRows(null));
  const [runtimeConfig, setRuntimeConfig] = useState<AppRuntimeConfig>({
    freeCommunityMode: false,
    communityOcrDailyLimit: null,
    communityOcrMonthlyLimit: null,
    ocrEmergencyStop: false,
    runtimeConfigAvailable: false,
    communityAiDailyLimit: null,
    communityAiMonthlyLimit: null,
    aiEmergencyStop: false,
    aiRuntimeConfigAvailable: false,
    updatedAt: null,
  });
  const [runtimeConfigError, setRuntimeConfigError] = useState<string | null>(null);
  const [upgradeRequests, setUpgradeRequests] = useState<SupabaseUpgradeRequestRow[]>([]);

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalInitialTab, setAuthModalInitialTab] = useState<
    "login" | "register" | "forgot"
  >("login");
  const [isPasswordRecoveryOpen, setIsPasswordRecoveryOpen] = useState(false);

  const clientRef = useRef<SupabaseClient | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const userRef = useRef<User | null>(null);
  const isDeletingAccountRef = useRef(false);
  const usageStatsRef = useRef<SupabaseUsageStatsRow | null>(null);
  const communityOcrUsageRef = useRef<{
    uid: string;
    snapshot: CommunityOcrUsageSnapshot;
  } | null>(null);
  const lastActiveUidRef = useRef<string | null>(null);
  const latestSyncContextRef = useRef<{
    userRole: UserRole;
    effectivePlanState: EffectivePlanState;
    limitsMap: Record<UserPlan, SupabaseSubscriptionLimitRow>;
    activeSimulatedPlan: UserPlan | null;
    runtimeConfig: AppRuntimeConfig;
    runtimeConfigError: string | null;
    resolvedRegisteredAt: string | null;
    profile: SupabaseProfileRow | null;
    profileError: string | null;
    isLoading: boolean;
    isProfileLoading: boolean;
  } | null>(null);
  const hydrationInFlightRef = useRef<Map<string, Promise<void>>>(new Map());
  const usageMutationQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const pendingSyncSourceRef = useRef<
    "hydration" | "usage_mutation" | "admin_reset" | "trial_start"
  >("hydration");

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    usageStatsRef.current = usageStats;
  }, [usageStats]);

  const resetUserScopedState = useCallback((nextUid: string | null) => {
    lastActiveUidRef.current = nextUid;
    usageStatsRef.current = null;
    communityOcrUsageRef.current = null;
    setProfile(null);
    setProfileError(null);
    setDeletionStatus("ACTIVE");
    setSimulatedPlan(null);
    setUsageStats(null);
    setCommunityOcrUsage(null);
    setCommunityOcrUsageError(null);
    setIsCommunityOcrUsageLoading(Boolean(nextUid));
    setUpgradeRequests([]);
    clearAuthenticatedEntitlementSession();
  }, []);

  const hydrateUserAccount = useCallback(
    async (
      activeClient: SupabaseClient,
      activeUser: User | null,
      preferredDisplayName?: string,
      accessToken?: string | null
    ) => {
      if (!activeUser) {
        resetUserScopedState(null);
        setIsCommunityOcrUsageLoading(false);
        try {
          const [loadedLimits, loadedRuntime] = await Promise.all([
            loadSubscriptionLimits(activeClient),
            loadAppRuntimeConfig(activeClient),
          ]);
          setLimitsMap(loadedLimits);
          setRuntimeConfig(loadedRuntime.config);
          setRuntimeConfigError(loadedRuntime.error);
        } catch {
          setLimitsMap(normalizeSubscriptionLimitsRows(null));
          setRuntimeConfig({
            freeCommunityMode: false,
            communityOcrDailyLimit: null,
            communityOcrMonthlyLimit: null,
            ocrEmergencyStop: true,
            runtimeConfigAvailable: false,
            communityAiDailyLimit: null,
            communityAiMonthlyLimit: null,
            aiEmergencyStop: true,
            aiRuntimeConfigAvailable: false,
            updatedAt: null,
          });
          setRuntimeConfigError("Unable to load runtime configuration.");
        }
        return;
      }

      if (lastActiveUidRef.current !== activeUser.id) {
        resetUserScopedState(activeUser.id);
      }

      const existingFlight = hydrationInFlightRef.current.get(activeUser.id);
      if (existingFlight) {
        return existingFlight;
      }

      const task = (async () => {
        setIsProfileLoading(true);
        setIsCommunityOcrUsageLoading(true);
        setProfileError(null);
        setCommunityOcrUsageError(null);
        try {
          let pendingName = preferredDisplayName;
          if (typeof window !== "undefined") {
            try {
              if (!pendingName) {
                pendingName =
                  window.sessionStorage?.getItem(PENDING_DISPLAY_NAME_KEY) || undefined;
              }
            } catch {
              // ignore
            }
          }

          const [profileOutcome, loadedLimits, loadedRequests, loadedRuntime] = await Promise.all([
            ensureProfileAndTrialOutcome(
              activeClient,
              activeUser,
              pendingName,
              new Date(),
              { accessToken }
            ),
            loadSubscriptionLimits(activeClient),
            loadUserUpgradeRequests(activeClient, activeUser.id),
            loadAppRuntimeConfig(activeClient),
          ]);

          if (profileOutcome.deletionLocked) {
            if (userRef.current?.id !== activeUser.id) return;
            setDeletionStatus(profileOutcome.deletionStatus || "DELETION_PENDING");
            setProfile(null);
            setProfileError(profileOutcome.error);
            usageStatsRef.current = null;
            communityOcrUsageRef.current = null;
            setUsageStats(null);
            setCommunityOcrUsage(null);
            setCommunityOcrUsageError(null);
            setLimitsMap(loadedLimits);
            setRuntimeConfig(loadedRuntime.config);
            setRuntimeConfigError(loadedRuntime.error);
            setUpgradeRequests([]);
            clearAuthenticatedEntitlementSession();
            return;
          }

          const [statsOutcome, communityOcrOutcome] = await Promise.all([
            ensureUsageStatsOutcome(
              activeClient,
              activeUser.id,
              new Date(),
              { profile: profileOutcome.profile }
            ),
            loadCommunityOcrUsageSnapshot(activeClient),
          ]);

          if (typeof window !== "undefined") {
            try {
              if (pendingName) {
                window.sessionStorage?.removeItem(PENDING_DISPLAY_NAME_KEY);
              }
            } catch {
              // ignore
            }
          }

          if (userRef.current?.id !== activeUser.id) return;

          const hasPriorStatsForSameUser =
            usageStatsRef.current?.user_id === activeUser.id;
          const hasPriorCommunityForSameUser =
            communityOcrUsageRef.current?.uid === activeUser.id;
          const effectiveError =
            profileOutcome.error ||
            (!statsOutcome.stats && !hasPriorStatsForSameUser ? statsOutcome.error : null);

          let nextCommunityUsageError: string | null = null;
          if (communityOcrOutcome.snapshot) {
            communityOcrUsageRef.current = {
              uid: activeUser.id,
              snapshot: communityOcrOutcome.snapshot,
            };
            setCommunityOcrUsage(communityOcrOutcome.snapshot);
            setCommunityOcrUsageError(null);
          } else if (communityOcrOutcome.error) {
            nextCommunityUsageError = communityOcrOutcome.error;
            setCommunityOcrUsageError(communityOcrOutcome.error);
            if (!hasPriorCommunityForSameUser) {
              setCommunityOcrUsage(null);
            }
          } else if (
            loadedRuntime.config.freeCommunityMode &&
            typeof (activeClient as { rpc?: unknown }).rpc === "function" &&
            !hasPriorCommunityForSameUser
          ) {
            nextCommunityUsageError = "Unable to load OCR credit balance.";
            setCommunityOcrUsage(null);
            setCommunityOcrUsageError(nextCommunityUsageError);
          } else {
            setCommunityOcrUsageError(null);
          }

          pendingSyncSourceRef.current = "hydration";
          setDeletionStatus("ACTIVE");
          setProfile(profileOutcome.profile);
          setProfileError(effectiveError);
          if (statsOutcome.stats) {
            setUsageStats(statsOutcome.stats);
          } else if (!hasPriorStatsForSameUser) {
            setUsageStats(null);
          }
          setLimitsMap(loadedLimits);
          setRuntimeConfig(loadedRuntime.config);
          setRuntimeConfigError(loadedRuntime.error);
          setUpgradeRequests(loadedRequests);

          // Suppress unused var lint if needed while preserving explicit error handling
          void nextCommunityUsageError;
        } finally {
          hydrationInFlightRef.current.delete(activeUser.id);
          if (userRef.current?.id === activeUser.id) {
            setIsProfileLoading(false);
            setIsCommunityOcrUsageLoading(false);
          }
        }
      })();

      hydrationInFlightRef.current.set(activeUser.id, task);
      return task;
    },
    [resetUserScopedState]
  );

  // Initialize Supabase client, handle OAuth popup callbacks, restore persisted session, and subscribe to auth changes
  useEffect(() => {
    let isDisposed = false;
    let unsubscribeAuth: (() => void) | null = null;

    const init = async () => {
      const resolvedClient = await getSupabaseClientAsync();
      if (isDisposed) return;

      if (!resolvedClient) {
        setIsConfigured(false);
        setIsLoading(false);
        return;
      }

      clientRef.current = resolvedClient;
      setClient(resolvedClient);
      setIsConfigured(true);

      // Handle returning OAuth popup inside iframe workflows cleanly
      if (typeof window !== "undefined" && window.opener && window.opener !== window) {
        const hasAuthCallbackParams =
          window.location.search.includes("code=") ||
          window.location.hash.includes("access_token=") ||
          window.location.search.includes("error=") ||
          window.location.hash.includes("error=");

        if (hasAuthCallbackParams) {
          try {
            await resolvedClient.auth.getSession();
          } catch {
            // ignore
          }
          try {
            window.opener.postMessage(
              { type: "SUPABASE_OAUTH_CALLBACK_COMPLETE" },
              "*"
            );
            window.close();
          } catch {
            // ignore close restrictions
          }
        }
      }

      const {
        data: { subscription },
      } = resolvedClient.auth.onAuthStateChange((event, nextSession) => {
        if (isDisposed) return;

        if (event === "PASSWORD_RECOVERY") {
          setIsPasswordRecoveryOpen(true);
        }

        // Prevent server-side global signOut (Step 3 of delete-account) or background auth events
        // from prematurely wiping session/state while account deletion is awaiting confirmation.
        if (isDeletingAccountRef.current) {
          return;
        }

        const nextUser = nextSession?.user ?? null;
        const prevUid = userRef.current?.id ?? null;
        const nextUid = nextUser?.id ?? null;
        if (nextUid !== prevUid) {
          resetUserScopedState(nextUid);
        }
        userRef.current = nextUser;
        setSession(nextSession);
        setUser(nextUser);
        if (!nextUser || resolveSupabaseAuthMethod(nextUser) !== "google") {
          setProviderToken(null);
        } else if (nextSession?.provider_token) {
          setProviderToken(nextSession.provider_token);
        }

        if (nextUser && event === "SIGNED_IN") {
          setIsAuthModalOpen(false);
        } else if (!nextUser && event === "SIGNED_OUT" && typeof window !== "undefined") {
          resetUserScopedState(null);
          setIsCommunityOcrUsageLoading(false);
          try {
            window.sessionStorage?.removeItem(PENDING_DISPLAY_NAME_KEY);
          } catch {
            // ignore
          }
          window.dispatchEvent(new CustomEvent("budgetflows:supabase-logged-out"));
        }

        void hydrateUserAccount(
          resolvedClient,
          nextUser,
          undefined,
          nextSession?.access_token
        );
      });

      unsubscribeAuth = () => subscription.unsubscribe();

      try {
        const {
          data: { session: initialSession },
        } = await resolvedClient.auth.getSession();

        if (isDisposed) return;

        const initialUser = initialSession?.user ?? null;
        userRef.current = initialUser;
        setSession(initialSession);
        setUser(initialUser);
        if (!initialUser || resolveSupabaseAuthMethod(initialUser) !== "google") {
          setProviderToken(null);
        } else if (initialSession?.provider_token) {
          setProviderToken(initialSession.provider_token);
        }
        await hydrateUserAccount(
          resolvedClient,
          initialUser,
          undefined,
          initialSession?.access_token
        );
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void init();

    return () => {
      isDisposed = true;
      unsubscribeAuth?.();
    };
  }, [hydrateUserAccount, resetUserScopedState]);

  // Listen for OAuth completion from popup or sibling browser tab
  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncFromPopupOrStorage = async () => {
      if (isDeletingAccountRef.current) return;
      const activeClient = clientRef.current;
      if (!activeClient) return;
      const {
        data: { session: freshSession },
      } = await activeClient.auth.getSession();
      const freshUser = freshSession?.user ?? null;
      const shouldHydrate =
        Boolean(freshUser) &&
        (freshUser!.id !== userRef.current?.id ||
          freshSession?.access_token !== sessionRef.current?.access_token);
      if (freshUser && shouldHydrate) {
        if (freshUser.id !== userRef.current?.id) {
          resetUserScopedState(freshUser.id);
        }
        sessionRef.current = freshSession;
        userRef.current = freshUser;
        setSession(freshSession);
        setUser(freshUser);
        if (resolveSupabaseAuthMethod(freshUser) === "google" && freshSession?.provider_token) {
          setProviderToken(freshSession.provider_token);
        } else if (resolveSupabaseAuthMethod(freshUser) !== "google") {
          setProviderToken(null);
        }
        setIsAuthModalOpen(false);
        await hydrateUserAccount(
          activeClient,
          freshUser,
          undefined,
          freshSession?.access_token
        );
      } else if (freshSession?.provider_token && resolveSupabaseAuthMethod(freshUser) === "google") {
        sessionRef.current = freshSession;
        setSession(freshSession);
        setProviderToken(freshSession.provider_token);
      }
    };

    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || "";
      if (
        origin !== window.location.origin &&
        !origin.endsWith(".run.app") &&
        !origin.includes("localhost")
      ) {
        return;
      }
      if (event.data?.type === "SUPABASE_OAUTH_CALLBACK_COMPLETE") {
        void syncFromPopupOrStorage();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === "budgetflows_supabase_auth") {
        void syncFromPopupOrStorage();
      }
    };

    window.addEventListener("message", handleMessage);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("storage", handleStorage);
    };
  }, [hydrateUserAccount]);

  // Listen for feature usage and refund events dispatched anywhere in the app
  useEffect(() => {
    if (typeof window === "undefined") return;

    const enqueueUserUsageTask = (uid: string, taskFn: () => Promise<void>) => {
      const prev = usageMutationQueueRef.current.get(uid) ?? Promise.resolve();
      const next = prev.catch(() => undefined).then(taskFn);
      usageMutationQueueRef.current.set(uid, next);
      void next.finally(() => {
        if (usageMutationQueueRef.current.get(uid) === next) {
          usageMutationQueueRef.current.delete(uid);
        }
      });
    };

    const handleFeatureUsage = (event: Event) => {
      const detail = (event as CustomEvent<{
        feature_name?: FeatureUsageName;
        metadata?: Record<string, unknown> | null;
      }>)?.detail;
      const featureName = detail?.feature_name;
      if (!featureName) return;

      const activeClient = clientRef.current;
      const activeUser = userRef.current;
      if (!activeClient || !activeUser) return;

      const targetUid = activeUser.id;
      const rawReqId =
        typeof detail?.metadata?.request_id === "string"
          ? detail.metadata.request_id
          : typeof detail?.metadata?.requestId === "string"
          ? detail.metadata.requestId
          : null;

      enqueueUserUsageTask(targetUid, async () => {
        const result = await logFeatureUsageToSupabase(
          activeClient,
          targetUid,
          featureName,
          detail?.metadata
        );
        markFeatureUsageCommitted(
          result.requestId || rawReqId,
          featureName === "OCR_SCAN" ? "ocr" : "ai"
        );
        if (
          userRef.current?.id === targetUid &&
          result.freeCommunityMode &&
          featureName === "OCR_SCAN" &&
          (result.dailyUsed !== undefined ||
            result.monthlyUsed !== undefined ||
            result.availableCredits !== undefined)
        ) {
          const nowDate = new Date();
          const nextMonthlyUsed =
            result.usedCredits ?? result.monthlyUsed ?? undefined;
          pendingSyncSourceRef.current = "usage_mutation";
          setCommunityOcrUsage((prev) => ({
            freeCommunityMode: true,
            creditModel: "accumulating_daily_utc",
            dailyUsed: result.dailyUsed ?? prev?.dailyUsed ?? 0,
            dailyLimit: result.dailyLimit ?? prev?.dailyLimit ?? null,
            dailyRemaining:
              result.availableCredits ??
              result.dailyRemaining ??
              prev?.dailyRemaining ??
              null,
            monthlyUsed: nextMonthlyUsed ?? prev?.monthlyUsed ?? 0,
            monthlyLimit:
              result.monthlyMaxCredits ??
              result.monthlyLimit ??
              prev?.monthlyLimit ??
              null,
            monthlyRemaining:
              result.availableCredits ??
              result.monthlyRemaining ??
              prev?.monthlyRemaining ??
              null,
            earnedCredits: result.earnedCredits ?? prev?.earnedCredits ?? null,
            usedCredits: nextMonthlyUsed ?? prev?.usedCredits ?? prev?.monthlyUsed ?? 0,
            availableCredits:
              result.availableCredits ?? prev?.availableCredits ?? null,
            monthlyMaxCredits:
              result.monthlyMaxCredits ?? prev?.monthlyMaxCredits ?? null,
            daysInMonth: result.daysInMonth ?? prev?.daysInMonth ?? null,
            registrationUtcDate:
              result.registrationUtcDate ?? prev?.registrationUtcDate ?? null,
            nextCreditAt: result.nextCreditAt ?? prev?.nextCreditAt ?? null,
            monthlyResetAt: result.monthlyResetAt ?? prev?.monthlyResetAt ?? null,
            utcDayKey: prev?.utcDayKey || nowDate.toISOString().slice(0, 10),
            utcMonthKey: prev?.utcMonthKey || nowDate.toISOString().slice(0, 7),
          }));
          window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
        }
        if (
          userRef.current?.id === targetUid &&
          result.freeCommunityMode &&
          featureName !== "OCR_SCAN" &&
          (result.dailyUsed !== undefined ||
            result.monthlyUsed !== undefined ||
            result.availableCredits !== undefined)
        ) {
          const nowDate = new Date();
          const nextAiMonthlyUsed =
            result.usedCredits ?? result.monthlyUsed ?? undefined;
          pendingSyncSourceRef.current = "usage_mutation";
          setCommunityOcrUsage((prev) => ({
            ...(prev || {
              freeCommunityMode: true,
              dailyUsed: 0,
              dailyLimit: null,
              dailyRemaining: null,
              monthlyUsed: 0,
              monthlyLimit: null,
              monthlyRemaining: null,
              utcDayKey: nowDate.toISOString().slice(0, 10),
              utcMonthKey: nowDate.toISOString().slice(0, 7),
            }),
            freeCommunityMode: true,
            aiCreditModel: "accumulating_daily_utc",
            aiDailyRate: result.dailyCreditRate ?? prev?.aiDailyRate ?? 2,
            aiDailyUsed: result.dailyUsed ?? prev?.aiDailyUsed ?? 0,
            aiDailyLimit: result.dailyLimit ?? prev?.aiDailyLimit ?? null,
            aiDailyRemaining:
              result.availableCredits ??
              result.dailyRemaining ??
              prev?.aiDailyRemaining ??
              null,
            aiMonthlyUsed: nextAiMonthlyUsed ?? prev?.aiMonthlyUsed ?? 0,
            aiMonthlyLimit:
              result.monthlyMaxCredits ??
              result.monthlyLimit ??
              prev?.aiMonthlyLimit ??
              null,
            aiMonthlyRemaining:
              result.availableCredits ??
              result.monthlyRemaining ??
              prev?.aiMonthlyRemaining ??
              null,
            aiEarnedCredits: result.earnedCredits ?? prev?.aiEarnedCredits ?? null,
            aiUsedCredits: nextAiMonthlyUsed ?? prev?.aiUsedCredits ?? prev?.aiMonthlyUsed ?? 0,
            aiAvailableCredits:
              result.availableCredits ?? prev?.aiAvailableCredits ?? null,
            aiMonthlyMaxCredits:
              result.monthlyMaxCredits ?? prev?.aiMonthlyMaxCredits ?? null,
            aiNextCreditAt: result.nextCreditAt ?? prev?.aiNextCreditAt ?? null,
            aiMonthlyResetAt: result.monthlyResetAt ?? prev?.aiMonthlyResetAt ?? null,
          }));
          window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
        }
        if (
          result.updatedStats &&
          userRef.current?.id === targetUid &&
          !result.freeCommunityMode
        ) {
          const nextStats = result.updatedStats;
          const isOcr = featureName === "OCR_SCAN";
          pendingSyncSourceRef.current = "usage_mutation";
          setUsageStats((prev) => {
            if (
              prev &&
              prev.user_id === targetUid &&
              (!prev.usage_reset_date ||
                !nextStats.usage_reset_date ||
                prev.usage_reset_date === nextStats.usage_reset_date)
            ) {
              return {
                ...nextStats,
                ocr_used: isOcr
                  ? Math.max(Number(prev.ocr_used) || 0, Number(nextStats.ocr_used) || 0)
                  : Number(prev.ocr_used) || Number(nextStats.ocr_used) || 0,
                ai_requests_used: !isOcr
                  ? Math.max(
                      Number(prev.ai_requests_used) || 0,
                      Number(nextStats.ai_requests_used) || 0
                    )
                  : Number(prev.ai_requests_used) || Number(nextStats.ai_requests_used) || 0,
              };
            }
            return nextStats;
          });
          window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
        }
      });
    };

    const handleFeatureRefund = (event: Event) => {
      const detail = (event as CustomEvent<{
        feature_name?: FeatureUsageName;
        request_id?: string;
        reason?: string;
      }>)?.detail;
      const featureName = detail?.feature_name;
      const requestId = String(detail?.request_id || "").trim();
      if (!featureName || !requestId) return;

      const activeClient = clientRef.current;
      const activeUser = userRef.current;
      if (!activeClient || !activeUser) return;

      const targetUid = activeUser.id;
      enqueueUserUsageTask(targetUid, async () => {
        const res = await refundFeatureUsageToSupabase(
          activeClient,
          targetUid,
          featureName,
          requestId,
          detail?.reason || "execution_failed"
        );
        if (res.refunded && userRef.current?.id === targetUid) {
          if (res.freeCommunityMode && featureName === "OCR_SCAN") {
            const nowDate = new Date();
            pendingSyncSourceRef.current = "usage_mutation";
            setCommunityOcrUsage((prev) => {
              const nextDailyUsed =
                res.dailyUsed ??
                Math.max(0, (prev?.dailyUsed ?? 1) - 1);
              const nextMonthlyUsed =
                res.usedCredits ??
                res.monthlyUsed ??
                Math.max(0, (prev?.monthlyUsed ?? 1) - 1);
              const nextEarned =
                res.earnedCredits ?? prev?.earnedCredits ?? null;
              const nextAvailable =
                res.availableCredits ??
                (nextEarned !== null
                  ? Math.max(0, nextEarned - nextMonthlyUsed)
                  : prev?.availableCredits ?? null);
              return {
                freeCommunityMode: true,
                creditModel: "accumulating_daily_utc",
                dailyUsed: nextDailyUsed,
                dailyLimit: prev?.dailyLimit ?? null,
                dailyRemaining: nextAvailable,
                monthlyUsed: nextMonthlyUsed,
                monthlyLimit:
                  res.monthlyMaxCredits ?? prev?.monthlyLimit ?? null,
                monthlyRemaining: nextAvailable,
                earnedCredits: nextEarned,
                usedCredits: nextMonthlyUsed,
                availableCredits: nextAvailable,
                monthlyMaxCredits:
                  res.monthlyMaxCredits ?? prev?.monthlyMaxCredits ?? null,
                daysInMonth: res.daysInMonth ?? prev?.daysInMonth ?? null,
                registrationUtcDate: prev?.registrationUtcDate ?? null,
                nextCreditAt: res.nextCreditAt ?? prev?.nextCreditAt ?? null,
                monthlyResetAt: res.monthlyResetAt ?? prev?.monthlyResetAt ?? null,
                utcDayKey: prev?.utcDayKey || nowDate.toISOString().slice(0, 10),
                utcMonthKey: prev?.utcMonthKey || nowDate.toISOString().slice(0, 7),
              };
            });
            window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
          } else if (res.freeCommunityMode && featureName !== "OCR_SCAN") {
            const nowDate = new Date();
            pendingSyncSourceRef.current = "usage_mutation";
            setCommunityOcrUsage((prev) => {
              const nextDailyUsed =
                res.dailyUsed ??
                Math.max(0, (prev?.aiDailyUsed ?? 1) - 1);
              const nextMonthlyUsed =
                res.usedCredits ??
                res.monthlyUsed ??
                Math.max(0, (prev?.aiMonthlyUsed ?? 1) - 1);
              const nextEarned =
                res.earnedCredits ?? prev?.aiEarnedCredits ?? null;
              const nextAvailable =
                res.availableCredits ??
                (nextEarned !== null
                  ? Math.max(0, nextEarned - nextMonthlyUsed)
                  : prev?.aiAvailableCredits ?? null);
              return {
                ...(prev || {
                  freeCommunityMode: true,
                  dailyUsed: 0,
                  dailyLimit: null,
                  dailyRemaining: null,
                  monthlyUsed: 0,
                  monthlyLimit: null,
                  monthlyRemaining: null,
                  utcDayKey: nowDate.toISOString().slice(0, 10),
                  utcMonthKey: nowDate.toISOString().slice(0, 7),
                }),
                freeCommunityMode: true,
                aiCreditModel: "accumulating_daily_utc",
                aiDailyUsed: nextDailyUsed,
                aiDailyRemaining: nextAvailable,
                aiMonthlyUsed: nextMonthlyUsed,
                aiMonthlyLimit:
                  res.monthlyMaxCredits ?? prev?.aiMonthlyLimit ?? null,
                aiMonthlyRemaining: nextAvailable,
                aiEarnedCredits: nextEarned,
                aiUsedCredits: nextMonthlyUsed,
                aiAvailableCredits: nextAvailable,
                aiMonthlyMaxCredits:
                  res.monthlyMaxCredits ?? prev?.aiMonthlyMaxCredits ?? null,
                aiNextCreditAt: res.nextCreditAt ?? prev?.aiNextCreditAt ?? null,
                aiMonthlyResetAt: res.monthlyResetAt ?? prev?.aiMonthlyResetAt ?? null,
              };
            });
            window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
          } else if (res.updatedStats) {
            pendingSyncSourceRef.current = "usage_mutation";
            setUsageStats(res.updatedStats);
            window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
          }
        }
      });
    };

    const handleServerUsageSynced = (event: Event) => {
      const detail = (event as CustomEvent<{
        targetUid?: string;
        usageStats?: SupabaseUsageStatsRow | null;
        communityOcrUsage?: CommunityOcrUsageSnapshot | null;
      }>)?.detail;
      if (!userRef.current) return;
      if (detail?.targetUid && detail.targetUid !== userRef.current.id) return;

      const syncedCommunity = detail?.communityOcrUsage;
      if (syncedCommunity) {
        pendingSyncSourceRef.current = "usage_mutation";
        communityOcrUsageRef.current = {
          uid: userRef.current.id,
          snapshot: syncedCommunity,
        };
        setCommunityOcrUsage(syncedCommunity);
        setCommunityOcrUsageError(null);
        window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
        return;
      }

      const syncedStats = detail?.usageStats;
      if (!syncedStats) return;

      pendingSyncSourceRef.current = "usage_mutation";
      setUsageStats((prev) => ({
        ...(prev || {
          user_id: userRef.current!.id,
          ocr_used: 0,
          ai_requests_used: 0,
          usage_reset_date: syncedStats.usage_reset_date,
        }),
        ...syncedStats,
        user_id: userRef.current!.id,
      }));
      window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
    };

    const handleAccountChanged = () => {
      setAccountMirrorTick((t) => t + 1);
    };

    window.addEventListener(FEATURE_USAGE_EVENT, handleFeatureUsage);
    window.addEventListener(FEATURE_USAGE_REFUND_EVENT, handleFeatureRefund);
    window.addEventListener(SERVER_USAGE_SYNCED_EVENT, handleServerUsageSynced);
    window.addEventListener("budgetflows:account-changed", handleAccountChanged);
    return () => {
      window.removeEventListener(FEATURE_USAGE_EVENT, handleFeatureUsage);
      window.removeEventListener(FEATURE_USAGE_REFUND_EVENT, handleFeatureRefund);
      window.removeEventListener(SERVER_USAGE_SYNCED_EVENT, handleServerUsageSynced);
      window.removeEventListener("budgetflows:account-changed", handleAccountChanged);
    };
  }, []);

  const refreshCommunityOcrUsage = useCallback(async (): Promise<{
    snapshot: CommunityOcrUsageSnapshot | null;
    error: string | null;
  }> => {
    const activeClient = clientRef.current;
    const activeUser = userRef.current;
    if (!activeClient || !activeUser) {
      return { snapshot: null, error: null };
    }
    const targetUid = activeUser.id;
    setIsCommunityOcrUsageLoading(true);
    try {
      const outcome = await loadCommunityOcrUsageSnapshot(activeClient);
      if (userRef.current?.id !== targetUid) {
        return { snapshot: null, error: "Account changed during validation." };
      }

      const syncCtx = latestSyncContextRef.current;
      if (outcome.snapshot) {
        pendingSyncSourceRef.current = "hydration";
        communityOcrUsageRef.current = {
          uid: targetUid,
          snapshot: outcome.snapshot,
        };
        setCommunityOcrUsage(outcome.snapshot);
        setCommunityOcrUsageError(null);
        if (syncCtx) {
          syncSupabaseSubscriptionSnapshot({
            uid: targetUid,
            role: syncCtx.userRole,
            effectivePlanState: syncCtx.effectivePlanState,
            usageStats: usageStatsRef.current,
            limitsMap: syncCtx.limitsMap,
            isLoading: false,
            error: !syncCtx.profile ? syncCtx.profileError : null,
            simulatedPlan: syncCtx.activeSimulatedPlan,
            runtimeConfig: syncCtx.runtimeConfig,
            communityOcrUsage: outcome.snapshot,
            communityOcrUsageLoaded: true,
            communityOcrUsageError: null,
            registeredAt: syncCtx.resolvedRegisteredAt,
            runtimeConfigError: syncCtx.runtimeConfigError,
            syncSource: "hydration",
          });
        }
        return { snapshot: outcome.snapshot, error: null };
      }

      const err =
        outcome.error ||
        (syncCtx?.runtimeConfig.freeCommunityMode &&
        typeof (activeClient as { rpc?: unknown }).rpc === "function"
          ? "Unable to load OCR credit balance."
          : null);
      if (err) {
        setCommunityOcrUsageError(err);
        if (syncCtx) {
          const hasPriorForUser =
            communityOcrUsageRef.current?.uid === targetUid;
          syncSupabaseSubscriptionSnapshot({
            uid: targetUid,
            role: syncCtx.userRole,
            effectivePlanState: syncCtx.effectivePlanState,
            usageStats: usageStatsRef.current,
            limitsMap: syncCtx.limitsMap,
            isLoading: false,
            error: !syncCtx.profile ? syncCtx.profileError : null,
            simulatedPlan: syncCtx.activeSimulatedPlan,
            runtimeConfig: syncCtx.runtimeConfig,
            communityOcrUsage: hasPriorForUser
              ? communityOcrUsageRef.current!.snapshot
              : null,
            communityOcrUsageLoaded: hasPriorForUser,
            communityOcrUsageError: err,
            registeredAt: syncCtx.resolvedRegisteredAt,
            runtimeConfigError: syncCtx.runtimeConfigError,
            syncSource: "hydration",
          });
        }
      }
      return { snapshot: null, error: err };
    } finally {
      if (userRef.current?.id === targetUid) {
        setIsCommunityOcrUsageLoading(false);
      }
    }
  }, []);

  const refreshAccountState = useCallback(async () => {
    const activeClient = clientRef.current;
    if (!activeClient) return;
    const {
      data: { session: freshSession },
    } = await activeClient.auth.getSession();
    const freshUser = freshSession?.user ?? null;
    if ((freshUser?.id ?? null) !== (userRef.current?.id ?? null)) {
      resetUserScopedState(freshUser?.id ?? null);
    }
    userRef.current = freshUser;
    setSession(freshSession);
    setUser(freshUser);
    if (!freshUser || resolveSupabaseAuthMethod(freshUser) !== "google") {
      setProviderToken(null);
    } else if (freshSession?.provider_token) {
      setProviderToken(freshSession.provider_token);
    }
    await hydrateUserAccount(
      activeClient,
      freshUser,
      undefined,
      freshSession?.access_token
    );
  }, [hydrateUserAccount, resetUserScopedState]);

  const registerWithEmail = useCallback(
    async ({
      displayName,
      email,
      password,
      termsAccepted,
      termsVersion = CURRENT_TERMS_VERSION,
    }: {
      displayName: string;
      email: string;
      password: string;
      termsAccepted: boolean;
      termsVersion?: string;
    }): Promise<AuthActionResult> => {
      if (!termsAccepted) {
        return {
          success: false,
          error: "Please agree to the Terms of Service and Privacy Policy to continue.",
        };
      }

      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      if (!activeClient) {
        return { success: false, error: "Supabase is not configured." };
      }

      const cleanName = displayName.trim();
      const cleanEmail = email.trim();
      const cleanVersion = termsVersion.trim() || CURRENT_TERMS_VERSION;

      if (typeof window !== "undefined") {
        try {
          if (cleanName) {
            window.sessionStorage?.setItem(PENDING_DISPLAY_NAME_KEY, cleanName);
          }
        } catch {
          // ignore
        }
      }

      const redirectTo = getSupabaseAuthRedirectUrl();
      const { data, error } = await activeClient.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: redirectTo || undefined,
          data: {
            display_name: cleanName,
            full_name: cleanName,
          },
        },
      });

      if (error) {
        return { success: false, error: error.message };
      }

      if (data.user && data.session) {
        if (data.user.id !== userRef.current?.id) {
          resetUserScopedState(data.user.id);
        }
        sessionRef.current = data.session;
        userRef.current = data.user;
        setSession(data.session);
        setUser(data.user);
        await hydrateUserAccount(
          activeClient,
          data.user,
          cleanName,
          data.session.access_token
        );
        const termsRes = await recordCurrentUserTermsAcceptance(
          activeClient,
          data.user,
          cleanVersion
        );
        if (termsRes.success && termsRes.profile && userRef.current?.id === data.user.id) {
          setProfile(termsRes.profile);
        }
        setIsAuthModalOpen(false);
        return { success: true };
      }

      return {
        success: true,
        needsEmailConfirmation: true,
      };
    },
    [hydrateUserAccount, resetUserScopedState]
  );

  const loginWithEmail = useCallback(
    async ({
      email,
      password,
    }: {
      email: string;
      password: string;
    }): Promise<AuthActionResult> => {
      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      if (!activeClient) {
        return { success: false, error: "Supabase is not configured." };
      }

      const { data, error } = await activeClient.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      if (data.user && data.session) {
        if (data.user.id !== userRef.current?.id) {
          resetUserScopedState(data.user.id);
        }
        sessionRef.current = data.session;
        userRef.current = data.user;
        setSession(data.session);
        setUser(data.user);
        await hydrateUserAccount(
          activeClient,
          data.user,
          undefined,
          data.session.access_token
        );
        setIsAuthModalOpen(false);
      }

      return { success: true };
    },
    [hydrateUserAccount, resetUserScopedState]
  );

  const loginWithGoogle = useCallback(
    async (options?: { forceReauth?: boolean }): Promise<AuthActionResult> => {
      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      if (!activeClient) {
        return { success: false, error: "Supabase is not configured." };
      }

      const redirectTo = getSupabaseAuthRedirectUrl();
      const isInsideIframe =
        typeof window !== "undefined" && window.self !== window.top;

      const queryParams: Record<string, string> = {
        access_type: "offline",
        prompt: options?.forceReauth ? "consent select_account" : "select_account",
      };
      if (options?.forceReauth) {
        queryParams.max_age = "0";
      }

      const { data, error } = await activeClient.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectTo || undefined,
          scopes: "https://www.googleapis.com/auth/drive.appdata",
          skipBrowserRedirect: true,
          queryParams,
        },
      });

      if (error || !data?.url) {
        return {
          success: false,
          error: error?.message || "Failed to initialize Google sign-in.",
        };
      }

      if (typeof window !== "undefined") {
        if (isInsideIframe) {
          const popup = window.open(
            data.url,
            "supabase_google_oauth",
            "width=520,height=680"
          );
          if (!popup) {
            return {
              success: false,
              error: "Popup blocked. Please allow popups for Google sign-in.",
            };
          }
          return { success: true };
        }

        window.location.assign(data.url);
      }

      return { success: true };
    },
    []
  );

  const reauthenticateWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage?.setItem(POST_REAUTH_TAB_KEY, "settings:account");
      } catch {
        // ignore
      }
    }
    return loginWithGoogle({ forceReauth: true });
  }, [loginWithGoogle]);

  const recordTermsAcceptance = useCallback(
    async (version: string = CURRENT_TERMS_VERSION): Promise<AuthActionResult> => {
      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      const activeUser = userRef.current;
      if (!activeClient || !activeUser) {
        return { success: false, error: "Authentication required." };
      }
      const res = await recordCurrentUserTermsAcceptance(
        activeClient,
        activeUser,
        version
      );
      if (res.success && res.profile && userRef.current?.id === activeUser.id) {
        setProfile(res.profile);
      }
      return { success: res.success, error: res.error };
    },
    []
  );

  const logoutSupabase = useCallback(async () => {
    const activeClient = clientRef.current || client;
    if (activeClient) {
      try {
        await activeClient.auth.signOut();
      } catch {
        // ignore signOut network errors and still purge local session state
      }
    }
    sessionRef.current = null;
    userRef.current = null;
    setSession(null);
    setUser(null);
    setProviderToken(null);
    resetUserScopedState(null);
    setIsProfileLoading(false);
    setIsCommunityOcrUsageLoading(false);
    setIsAuthModalOpen(false);
    setIsPasswordRecoveryOpen(false);
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage?.removeItem(PENDING_DISPLAY_NAME_KEY);
      } catch {
        // ignore
      }
      window.dispatchEvent(new CustomEvent("budgetflows:supabase-logged-out"));
    }
  }, [client, resetUserScopedState]);

  const deleteUserAccount = useCallback(
    async (params: {
      confirmationText: string;
      acknowledgedIrreversible: boolean;
      currentPassword?: string;
      reauthMethod?: "google" | "password";
    }): Promise<{
      success: boolean;
      code?: string;
      error?: string;
      retryAfterSeconds?: number;
      uncertainOutcome?: boolean;
    }> => {
      if (isDeletingAccountRef.current) {
        return {
          success: false,
          code: "DELETION_IN_PROGRESS",
          error: "Account deletion is already in progress.",
        };
      }

      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      const activeUser = userRef.current;
      if (!activeClient || !activeUser) {
        return {
          success: false,
          code: "SESSION_EXPIRED",
          error: "Invalid or expired user session.",
        };
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return {
          success: false,
          code: "OFFLINE_NETWORK_ERROR",
          error: "Device is offline.",
        };
      }

      const config = await loadSupabaseConfigAsync();
      if (!config?.url || !config?.publishableKey) {
        return {
          success: false,
          code: "SERVER_NOT_CONFIGURED",
          error: "Supabase configuration is missing.",
        };
      }

      // Validate current session, check expiration & ownership, and refresh once if needed.
      // Never invoke delete-account or clear local data if authentication cannot be verified.
      const tokenCheck = await resolveValidDeleteAccountAccessToken(
        activeClient,
        activeUser.id
      );
      if (!tokenCheck.ok) {
        return {
          success: false,
          code: tokenCheck.code,
          error: tokenCheck.error,
        };
      }

      if (tokenCheck.refreshed) {
        sessionRef.current = tokenCheck.session;
        setSession(tokenCheck.session);
      }

      const deletedUid = activeUser.id;
      const deletedEmail = activeUser.email?.trim().toLowerCase() || null;
      const mappedEffectiveUid = getUnifiedUidMapping(deletedEmail);
      const uidsToClean = Array.from(
        new Set(
          [deletedUid, mappedEffectiveUid].filter(
            (id): id is string => Boolean(id && id !== "guest")
          )
        )
      );

      isDeletingAccountRef.current = true;
      let result: Awaited<ReturnType<typeof invokeDeleteAccountEdgeFunction>>;
      try {
        result = await invokeDeleteAccountEdgeFunction({
          supabaseUrl: config.url,
          publishableKey: config.publishableKey,
          accessToken: tokenCheck.accessToken,
          confirmationText: params.confirmationText,
          acknowledgedIrreversible: params.acknowledgedIrreversible,
          currentPassword: params.currentPassword,
          reauthMethod: params.reauthMethod,
        });
      } finally {
        // Keep guard active only if confirmed success is immediately finalizing local cleanup below.
        // We clear it before returning on all failure paths.
      }

      if (!result.ok) {
        try {
          if (result.uncertainOutcome) {
            // Lost response or gateway timeout: never blindly retry or delete local data.
            // Safely check read-only authentication state to distinguish active vs uncertain outcome.
            let verifiedActive = false;
            try {
              const { data: userData, error: userErr } = await activeClient.auth.getUser();
              if (!userErr && userData?.user?.id === activeUser.id) {
                const latestStatus = await loadCurrentUserDeletionStatus(activeClient);
                if (latestStatus !== "ACTIVE") {
                  setDeletionStatus(latestStatus);
                  setProfile(null);
                  clearAuthenticatedEntitlementSession();
                } else {
                  verifiedActive = true;
                }
              }
            } catch {
              verifiedActive = false;
            }

            if (verifiedActive) {
              return {
                success: false,
                code: "NETWORK_ERROR",
                error: result.error,
                uncertainOutcome: false,
              };
            }

            return {
              success: false,
              code: "DELETION_OUTCOME_UNCERTAIN",
              error: result.error,
              uncertainOutcome: true,
            };
          }

          if (result.code !== "INVALID_SESSION" && result.code !== "AUTH_REQUIRED") {
            const latestStatus = await loadCurrentUserDeletionStatus(activeClient);
            if (userRef.current?.id === activeUser.id && latestStatus !== "ACTIVE") {
              setDeletionStatus(latestStatus);
              setProfile(null);
              clearAuthenticatedEntitlementSession();
            }
          }

          return {
            success: false,
            code: result.code,
            error: result.error,
            retryAfterSeconds: result.retryAfterSeconds,
            uncertainOutcome: false,
          };
        } finally {
          isDeletingAccountRef.current = false;
        }
      }

      try {
        // Server deletion confirmed: perform fault-tolerant scoped local cleanup without logging PII.
        for (const uid of uidsToClean) {
          try {
            clearUserStorage(uid);
          } catch {
            console.warn("[AccountDeletion] Partial local storage cleanup failure.");
          }
          try {
            clearSupabaseCacheMetadata(uid);
          } catch {
            console.warn("[AccountDeletion] Partial sync metadata cleanup failure.");
          }
          try {
            markStorageUidDeleted(uid);
          } catch {
            // ignore storage exceptions
          }
        }

        try {
          removeUnifiedUidMapping(deletedEmail);
        } catch {
          console.warn("[AccountDeletion] Identity mapping cleanup failure.");
        }

        try {
          clearStoredOAuthToken();
        } catch {
          // ignore in-memory token cleanup exceptions
        }

        try {
          purgeLegacySharedKeys();
        } catch {
          // ignore storage exceptions
        }

        try {
          clearAuthenticatedEntitlementSession();
        } catch {
          // ignore storage exceptions
        }

        if (typeof window !== "undefined") {
          try {
            window.localStorage?.removeItem("budgetflows_supabase_auth");
            window.localStorage?.removeItem("budgetflows_active_google_drive");
            window.sessionStorage?.removeItem(PENDING_DISPLAY_NAME_KEY);
            window.sessionStorage?.removeItem(POST_REAUTH_TAB_KEY);
          } catch {
            // ignore storage exceptions
          }
        }

        try {
          await activeClient.auth.signOut({ scope: "local" });
        } catch {
          // User already deleted on server
        }

        sessionRef.current = null;
        userRef.current = null;
        setSession(null);
        setUser(null);
        setProviderToken(null);
        resetUserScopedState(null);
        setIsProfileLoading(false);
        setIsCommunityOcrUsageLoading(false);
        setIsAuthModalOpen(false);
        setIsPasswordRecoveryOpen(false);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("budgetflows:supabase-logged-out", {
              detail: { reason: "account_deleted" },
            })
          );
        }

        return { success: true, code: result.code || "ACCOUNT_DELETED" };
      } finally {
        isDeletingAccountRef.current = false;
      }
    },
    []
  );

  const sendForgotPasswordEmail = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      if (!activeClient) {
        return { success: false, error: "Supabase is not configured." };
      }

      const redirectTo = getSupabaseAuthRedirectUrl();
      const { error } = await activeClient.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: redirectTo || undefined,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true };
    },
    []
  );

  const updateRecoveredPassword = useCallback(
    async (newPassword: string): Promise<AuthActionResult> => {
      const activeClient = clientRef.current || (await getSupabaseClientAsync());
      if (!activeClient) {
        return { success: false, error: "Supabase is not configured." };
      }

      const { error } = await activeClient.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      setIsPasswordRecoveryOpen(false);
      return { success: true };
    },
    []
  );

  const requestPlanUpgrade = useCallback(
    async (
      requestedPlan: Extract<UserPlan, "PLUS" | "PREMIUM">
    ): Promise<UpgradeActionResult> => {
      const activeClient = clientRef.current;
      const activeUser = userRef.current;
      if (!activeClient || !activeUser) {
        setAuthModalInitialTab("login");
        setIsAuthModalOpen(true);
        return { success: false, error: "AUTH_REQUIRED" };
      }

      const res = await submitUpgradeRequest(activeClient, activeUser.id, requestedPlan);
      if (res.success) {
        const refreshed = await loadUserUpgradeRequests(activeClient, activeUser.id);
        setUpgradeRequests(refreshed);
      }
      return res;
    },
    []
  );

  const startFreeTrial = useCallback(async (): Promise<{
    success: boolean;
    error?: string;
  }> => {
    const activeClient = clientRef.current;
    const activeUser = userRef.current;
    if (!activeClient || !activeUser) {
      setAuthModalInitialTab("login");
      setIsAuthModalOpen(true);
      return { success: false, error: "AUTH_REQUIRED" };
    }

    const res = await activateTrialForUser(activeClient, activeUser);
    if (!res.success || !res.profile) {
      return { success: false, error: res.error || "Unable to activate trial." };
    }

    if (userRef.current?.id === activeUser.id) {
      pendingSyncSourceRef.current = "trial_start";
      setProfile(res.profile);
      setProfileError(null);
      if (res.usageStats) {
        setUsageStats(res.usageStats);
      }
      const nextRole = resolveUserRole({
        role: res.profile.role,
        email: activeUser.email || res.profile.email,
      });
      const nextPlanState = computeEffectivePlanState(res.profile, new Date(), {
        role: nextRole,
        email: activeUser.email || res.profile.email,
      });
      const trialRegCandidates = [activeUser.created_at, res.profile.created_at]
        .map((v) => (typeof v === "string" && v.trim() ? v.trim() : null))
        .filter((v): v is string => Boolean(v))
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
      syncSupabaseSubscriptionSnapshot({
        uid: activeUser.id,
        role: nextRole,
        effectivePlanState: nextPlanState,
        usageStats: res.usageStats || usageStats,
        limitsMap: limitsMap || normalizeSubscriptionLimitsRows(null),
        isLoading: false,
        error: null,
        simulatedPlan: nextRole === "ADMIN" ? simulatedPlan : null,
        runtimeConfig,
        communityOcrUsage,
        communityOcrUsageLoaded: Boolean(communityOcrUsage),
        communityOcrUsageError,
        registeredAt: trialRegCandidates[0] ?? null,
        runtimeConfigError,
        syncSource: "trial_start",
      });
    }

    return { success: true };
  }, [
    communityOcrUsage,
    communityOcrUsageError,
    limitsMap,
    runtimeConfig,
    runtimeConfigError,
    simulatedPlan,
    usageStats,
  ]);

  const trackFeatureUsage = useCallback(
    async (
      featureName: FeatureUsageName,
      metadata?: Record<string, unknown> | null
    ) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(FEATURE_USAGE_EVENT, {
            detail: { feature_name: featureName, metadata: metadata ?? null },
          })
        );
      }
    },
    []
  );

  const consumeFeatureUsageAuthoritative = useCallback(
    async (
      featureName: FeatureUsageName,
      metadata?: Record<string, unknown> | null,
      requestId?: string | null
    ) => {
      const activeClient = clientRef.current;
      const activeUser = userRef.current;
      if (!activeClient || !activeUser) {
        return { enforced: false, allowed: true, consumed: false };
      }

      const targetUid = activeUser.id;
      const effectiveReqId =
        (requestId && requestId.trim()) ||
        (typeof metadata?.request_id === "string" && metadata.request_id.trim()) ||
        `req_${typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`}`;

      const result = await logFeatureUsageToSupabase(
        activeClient,
        targetUid,
        featureName,
        { ...(metadata ?? {}), request_id: effectiveReqId }
      );

      markFeatureUsageCommitted(
        result.requestId || effectiveReqId,
        featureName === "OCR_SCAN" ? "ocr" : "ai"
      );

      if (result.blocked) {
        return {
          enforced: true,
          allowed: false,
          consumed: false,
          reason: result.reason,
          denialCode: result.denialCode,
          requestId: result.requestId || effectiveReqId,
          freeCommunityMode: result.freeCommunityMode,
          earnedCredits: result.earnedCredits,
          usedCredits: result.usedCredits,
          availableCredits: result.availableCredits,
          monthlyMaxCredits: result.monthlyMaxCredits,
          daysInMonth: result.daysInMonth,
          dailyCreditRate: result.dailyCreditRate,
          nextCreditAt: result.nextCreditAt,
          monthlyResetAt: result.monthlyResetAt,
          dailyUsed: result.dailyUsed,
          dailyLimit: result.dailyLimit,
          monthlyUsed: result.monthlyUsed,
          monthlyLimit: result.monthlyLimit,
        };
      }

      if (!result.logged && result.error) {
        return {
          enforced: true,
          allowed: false,
          consumed: false,
          reason: "service_unavailable" as const,
          denialCode: featureName === "OCR_SCAN" ? "ocr_config_unavailable" : "ai_config_unavailable",
          requestId: result.requestId || effectiveReqId,
          error: result.error,
        };
      }

      if (
        userRef.current?.id === targetUid &&
        result.freeCommunityMode &&
        featureName !== "OCR_SCAN" &&
        (result.dailyUsed !== undefined ||
          result.monthlyUsed !== undefined ||
          result.availableCredits !== undefined)
      ) {
        const nowDate = new Date();
        const nextAiMonthlyUsed =
          result.usedCredits ?? result.monthlyUsed ?? undefined;
        pendingSyncSourceRef.current = "usage_mutation";
        setCommunityOcrUsage((prev) => ({
          ...(prev || {
            freeCommunityMode: true,
            dailyUsed: 0,
            dailyLimit: null,
            dailyRemaining: null,
            monthlyUsed: 0,
            monthlyLimit: null,
            monthlyRemaining: null,
            utcDayKey: nowDate.toISOString().slice(0, 10),
            utcMonthKey: nowDate.toISOString().slice(0, 7),
          }),
          freeCommunityMode: true,
          aiCreditModel: "accumulating_daily_utc",
          aiDailyRate: result.dailyCreditRate ?? prev?.aiDailyRate ?? 2,
          aiDailyUsed: result.dailyUsed ?? prev?.aiDailyUsed ?? 0,
          aiDailyLimit: result.dailyLimit ?? prev?.aiDailyLimit ?? null,
          aiDailyRemaining:
            result.availableCredits ??
            result.dailyRemaining ??
            prev?.aiDailyRemaining ??
            null,
          aiMonthlyUsed: nextAiMonthlyUsed ?? prev?.aiMonthlyUsed ?? 0,
          aiMonthlyLimit:
            result.monthlyMaxCredits ??
            result.monthlyLimit ??
            prev?.aiMonthlyLimit ??
            null,
          aiMonthlyRemaining:
            result.availableCredits ??
            result.monthlyRemaining ??
            prev?.aiMonthlyRemaining ??
            null,
          aiEarnedCredits: result.earnedCredits ?? prev?.aiEarnedCredits ?? null,
          aiUsedCredits: nextAiMonthlyUsed ?? prev?.aiUsedCredits ?? prev?.aiMonthlyUsed ?? 0,
          aiAvailableCredits:
            result.availableCredits ?? prev?.aiAvailableCredits ?? null,
          aiMonthlyMaxCredits:
            result.monthlyMaxCredits ?? prev?.aiMonthlyMaxCredits ?? null,
          aiNextCreditAt: result.nextCreditAt ?? prev?.aiNextCreditAt ?? null,
          aiMonthlyResetAt: result.monthlyResetAt ?? prev?.aiMonthlyResetAt ?? null,
        }));
        window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
      } else if (
        result.updatedStats &&
        userRef.current?.id === targetUid &&
        !result.freeCommunityMode
      ) {
        pendingSyncSourceRef.current = "usage_mutation";
        setUsageStats(result.updatedStats);
        window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
      }

      return {
        enforced: true,
        allowed: true,
        consumed: Boolean(result.logged),
        requestId: result.requestId || effectiveReqId,
        freeCommunityMode: result.freeCommunityMode,
        earnedCredits: result.earnedCredits,
        usedCredits: result.usedCredits,
        availableCredits: result.availableCredits,
        monthlyMaxCredits: result.monthlyMaxCredits,
        daysInMonth: result.daysInMonth,
        dailyCreditRate: result.dailyCreditRate,
        nextCreditAt: result.nextCreditAt,
        monthlyResetAt: result.monthlyResetAt,
        dailyUsed: result.dailyUsed,
        dailyLimit: result.dailyLimit,
        monthlyUsed: result.monthlyUsed,
        monthlyLimit: result.monthlyLimit,
      };
    },
    []
  );

  const refundFeatureUsageAuthoritative = useCallback(
    async (
      featureName: FeatureUsageName,
      requestId: string,
      reason: string = "execution_failed"
    ): Promise<boolean> => {
      const activeClient = clientRef.current;
      const activeUser = userRef.current;
      if (!activeClient || !activeUser || !requestId) return false;
      const res = await refundFeatureUsageToSupabase(
        activeClient,
        activeUser.id,
        featureName,
        requestId,
        reason
      );
      if (res.refunded && userRef.current?.id === activeUser.id) {
        if (res.freeCommunityMode && featureName !== "OCR_SCAN") {
          const nowDate = new Date();
          pendingSyncSourceRef.current = "usage_mutation";
          setCommunityOcrUsage((prev) => {
            const nextDailyUsed =
              res.dailyUsed ?? Math.max(0, (prev?.aiDailyUsed ?? 1) - 1);
            const nextMonthlyUsed =
              res.usedCredits ??
              res.monthlyUsed ??
              Math.max(0, (prev?.aiMonthlyUsed ?? 1) - 1);
            const nextEarned = res.earnedCredits ?? prev?.aiEarnedCredits ?? null;
            const nextAvailable =
              res.availableCredits ??
              (nextEarned !== null
                ? Math.max(0, nextEarned - nextMonthlyUsed)
                : prev?.aiAvailableCredits ?? null);
            return {
              ...(prev || {
                freeCommunityMode: true,
                dailyUsed: 0,
                dailyLimit: null,
                dailyRemaining: null,
                monthlyUsed: 0,
                monthlyLimit: null,
                monthlyRemaining: null,
                utcDayKey: nowDate.toISOString().slice(0, 10),
                utcMonthKey: nowDate.toISOString().slice(0, 7),
              }),
              freeCommunityMode: true,
              aiCreditModel: "accumulating_daily_utc",
              aiDailyUsed: nextDailyUsed,
              aiDailyRemaining: nextAvailable,
              aiMonthlyUsed: nextMonthlyUsed,
              aiMonthlyLimit:
                res.monthlyMaxCredits ?? prev?.aiMonthlyLimit ?? null,
              aiMonthlyRemaining: nextAvailable,
              aiEarnedCredits: nextEarned,
              aiUsedCredits: nextMonthlyUsed,
              aiAvailableCredits: nextAvailable,
              aiMonthlyMaxCredits:
                res.monthlyMaxCredits ?? prev?.aiMonthlyMaxCredits ?? null,
              aiNextCreditAt: res.nextCreditAt ?? prev?.aiNextCreditAt ?? null,
              aiMonthlyResetAt: res.monthlyResetAt ?? prev?.aiMonthlyResetAt ?? null,
            };
          });
          window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
        } else if (res.updatedStats) {
          pendingSyncSourceRef.current = "usage_mutation";
          setUsageStats(res.updatedStats);
          window.dispatchEvent(new CustomEvent(SUPABASE_USAGE_UPDATED_EVENT));
        }
      }
      return Boolean(res.refunded);
    },
    []
  );

  const openAuthModal = useCallback(
    (initialTab: "login" | "register" | "forgot" = "login") => {
      setAuthModalInitialTab(initialTab);
      setIsAuthModalOpen(true);
    },
    []
  );

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  const closePasswordRecoveryModal = useCallback(() => {
    setIsPasswordRecoveryOpen(false);
  }, []);

  const mergedLimitsMap = useMemo(
    () => limitsMap || normalizeSubscriptionLimitsRows(null),
    [limitsMap]
  );

  const userRole = useMemo<UserRole>(() => {
    if (!user) return "USER";
    let extraAdminEnv = "";
    try {
      extraAdminEnv = String(import.meta.env.VITE_ADMIN_EMAILS || "");
    } catch {
      extraAdminEnv = "";
    }
    return resolveUserRole({
      role: profile?.role,
      email: user.email || profile?.email,
      extraAllowlistRaw: extraAdminEnv,
    });
  }, [user, profile?.role, profile?.email]);

  const isAdmin = userRole === "ADMIN";

  const effectivePlanState = useMemo(() => {
    if (!user) {
      return computeEffectivePlanState(null);
    }
    if (profile) {
      return computeEffectivePlanState(profile, new Date(), {
        role: userRole,
        email: user.email || profile.email,
      });
    }
    return computeEffectivePlanState(null, new Date(), {
      role: userRole,
      email: user.email,
    });
  }, [user, profile, userRole]);

  const isSimulationActive = isAdmin && simulatedPlan !== null;
  const activeSimulatedPlan = isAdmin ? simulatedPlan : null;

  const effectiveEntitlement: EffectiveEntitlement = useMemo(() => {
    if (!user) return "BASIC";
    if (isAdmin) {
      return activeSimulatedPlan ?? "ADMIN_UNRESTRICTED";
    }
    return effectivePlanState.effectivePlan;
  }, [user, isAdmin, activeSimulatedPlan, effectivePlanState.effectivePlan]);

  const isAdminUnrestricted = Boolean(user && isAdmin && !activeSimulatedPlan);

  const startPlanSimulation = useCallback(
    (plan: UserPlan) => {
      if (!isAdmin) return;
      setSimulatedPlan(plan);
      setAdminSubscriptionSimulation(plan, true);
    },
    [isAdmin]
  );

  const exitPlanSimulation = useCallback(() => {
    setSimulatedPlan(null);
    exitAdminSubscriptionSimulation(true);
  }, []);

  const resolvedRegisteredAt = useMemo(() => {
    const candidates = [user?.created_at, profile?.created_at]
      .map((v) => (typeof v === "string" && v.trim() ? v.trim() : null))
      .filter((v): v is string => Boolean(v));
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
    return candidates[0];
  }, [user?.created_at, profile?.created_at]);

  latestSyncContextRef.current = {
    userRole,
    effectivePlanState,
    limitsMap: mergedLimitsMap,
    activeSimulatedPlan,
    runtimeConfig,
    runtimeConfigError,
    resolvedRegisteredAt,
    profile,
    profileError,
    isLoading,
    isProfileLoading,
  };

  // Keep subscriptionStorage + SubscriptionProvider synchronized with authoritative Supabase role, plan, limits, and usage
  useEffect(() => {
    if (!user?.id) {
      clearAuthenticatedEntitlementSession();
      return;
    }
    const stillFetchingInitialProfile = Boolean(user && !profile && !profileError);
    const hasCommunityUsageForUser = Boolean(
      communityOcrUsage &&
        communityOcrUsageRef.current?.uid === user.id
    );
    const syncSource = pendingSyncSourceRef.current;
    pendingSyncSourceRef.current = "hydration";
    syncSupabaseSubscriptionSnapshot({
      uid: user.id,
      role: userRole,
      effectivePlanState,
      usageStats,
      limitsMap: mergedLimitsMap,
      isLoading:
        isLoading ||
        isProfileLoading ||
        stillFetchingInitialProfile ||
        (runtimeConfig.freeCommunityMode &&
          isCommunityOcrUsageLoading &&
          !hasCommunityUsageForUser),
      error: !profile ? profileError : null,
      simulatedPlan: activeSimulatedPlan,
      runtimeConfig,
      communityOcrUsage: hasCommunityUsageForUser ? communityOcrUsage : null,
      communityOcrUsageLoaded: hasCommunityUsageForUser,
      communityOcrUsageError,
      registeredAt: resolvedRegisteredAt,
      runtimeConfigError,
      syncSource,
    });
  }, [
    user?.id,
    userRole,
    profile,
    profileError,
    isLoading,
    isProfileLoading,
    isCommunityOcrUsageLoading,
    effectivePlanState,
    usageStats,
    communityOcrUsage,
    communityOcrUsageError,
    resolvedRegisteredAt,
    mergedLimitsMap,
    activeSimulatedPlan,
    runtimeConfig,
    runtimeConfigError,
    accountMirrorTick,
  ]);

  const freeCommunityMode = Boolean(
    runtimeConfig.runtimeConfigAvailable &&
      runtimeConfig.freeCommunityMode &&
      !isSimulationActive
  );

  const identityCaps = useMemo(() => resolveUserIdentityCapabilities(user), [user]);
  const authMethod = useMemo(() => resolveSupabaseAuthMethod(user), [user]);
  const isDeletionLocked = deletionStatus !== "ACTIVE";
  const googleEmail = useMemo(() => {
    if (authMethod !== "google") return null;
    const raw = user?.email || profile?.email || "";
    return raw.trim() || null;
  }, [authMethod, user, profile]);

  return (
    <SupabaseAuthContext.Provider
      value={{
        isConfigured,
        isLoading,
        isProfileLoading,
        profileError,
        isAuthModalOpen,
        authModalInitialTab,
        isPasswordRecoveryOpen,
        openAuthModal,
        closeAuthModal,
        closePasswordRecoveryModal,
        session,
        user,
        authMethod,
        hasGoogleIdentity: identityCaps.hasGoogleIdentity,
        hasEmailIdentity: identityCaps.hasEmailIdentity,
        deletionStatus,
        isDeletionLocked,
        googleEmail,
        providerToken,
        profile,
        userRole,
        isAdmin,
        effectiveEntitlement,
        isAdminUnrestricted,
        simulatedPlan: activeSimulatedPlan,
        isSimulationActive,
        startPlanSimulation,
        exitPlanSimulation,
        usageStats,
        communityOcrUsage,
        communityOcrUsageError,
        isCommunityOcrUsageLoading,
        limitsMap: mergedLimitsMap,
        runtimeConfig,
        runtimeConfigError,
        freeCommunityMode,
        effectivePlanState,
        upgradeRequests,
        registerWithEmail,
        loginWithEmail,
        loginWithGoogle,
        reauthenticateWithGoogle,
        recordTermsAcceptance,
        deleteUserAccount,
        logoutSupabase,
        sendForgotPasswordEmail,
        updateRecoveredPassword,
        requestPlanUpgrade,
        startFreeTrial,
        trackFeatureUsage,
        consumeFeatureUsageAuthoritative,
        refundFeatureUsageAuthoritative,
        refreshCommunityOcrUsage,
        refreshAccountState,
      }}
    >
      {children}
    </SupabaseAuthContext.Provider>
  );
};

export function useSupabaseAuth(): SupabaseAuthContextValue {
  const ctx = useContext(SupabaseAuthContext);
  if (ctx) return ctx;

  return {
    isConfigured: isSupabaseConfigured(),
    isLoading: false,
    isProfileLoading: false,
    profileError: null,
    isAuthModalOpen: false,
    authModalInitialTab: "login",
    isPasswordRecoveryOpen: false,
    openAuthModal: () => {},
    closeAuthModal: () => {},
    closePasswordRecoveryModal: () => {},
    session: null,
    user: null,
    authMethod: "guest",
    hasGoogleIdentity: false,
    hasEmailIdentity: false,
    deletionStatus: "ACTIVE",
    isDeletionLocked: false,
    googleEmail: null,
    providerToken: null,
    profile: null,
    userRole: "USER",
    isAdmin: false,
    effectiveEntitlement: "BASIC",
    isAdminUnrestricted: false,
    simulatedPlan: null,
    isSimulationActive: false,
    startPlanSimulation: () => {},
    exitPlanSimulation: () => {},
    usageStats: null,
    communityOcrUsage: null,
    communityOcrUsageError: null,
    isCommunityOcrUsageLoading: false,
    limitsMap: {
      TRIAL: { plan: "TRIAL", ...DEFAULT_SUPABASE_LIMITS.TRIAL },
      BASIC: { plan: "BASIC", ...DEFAULT_SUPABASE_LIMITS.BASIC },
      PLUS: { plan: "PLUS", ...DEFAULT_SUPABASE_LIMITS.PLUS },
      PREMIUM: { plan: "PREMIUM", ...DEFAULT_SUPABASE_LIMITS.PREMIUM },
    },
    runtimeConfig: {
      freeCommunityMode: false,
      communityOcrDailyLimit: null,
      communityOcrMonthlyLimit: null,
      ocrEmergencyStop: false,
      runtimeConfigAvailable: false,
      communityAiDailyLimit: null,
      communityAiMonthlyLimit: null,
      aiEmergencyStop: false,
      aiRuntimeConfigAvailable: false,
      updatedAt: null,
    },
    runtimeConfigError: null,
    freeCommunityMode: false,
    effectivePlanState: computeEffectivePlanState(null),
    upgradeRequests: [],
    registerWithEmail: async () => ({ success: false }),
    loginWithEmail: async () => ({ success: false }),
    loginWithGoogle: async () => ({ success: false }),
    reauthenticateWithGoogle: async () => ({ success: false }),
    recordTermsAcceptance: async () => ({ success: false }),
    deleteUserAccount: async () => ({ success: false }),
    logoutSupabase: async () => {},
    sendForgotPasswordEmail: async () => ({ success: false }),
    updateRecoveredPassword: async () => ({ success: false }),
    requestPlanUpgrade: async () => ({ success: false }),
    startFreeTrial: async () => ({ success: false }),
    trackFeatureUsage: async () => {},
    consumeFeatureUsageAuthoritative: async () => ({
      enforced: false,
      allowed: true,
      consumed: false,
    }),
    refundFeatureUsageAuthoritative: async () => false,
    refreshCommunityOcrUsage: async () => ({ snapshot: null, error: null }),
    refreshAccountState: async () => {},
  };
}
