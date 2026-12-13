import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { UserPlan } from "@/types/subscription";
import { isAdminEmail, resolveUserRole, type UserRole } from "@shared/adminAccess";
import type {
  EffectivePlanState,
  FeatureUsageLogEntry,
  FeatureUsageName,
  ProfileEnsureOutcome,
  SupabaseProfileRow,
  SupabaseSubscriptionLimitRow,
  SupabaseUpgradeRequestRow,
  SupabaseUsageStatsRow,
} from "@/types/supabase";

const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_DURATION_DAYS = 7;

export const DEFAULT_SUPABASE_LIMITS: Record<
  UserPlan,
  { ocr_limit: number; ai_limit: number }
> = {
  TRIAL: { ocr_limit: 10, ai_limit: 25 },
  BASIC: { ocr_limit: 0, ai_limit: 0 },
  PLUS: { ocr_limit: 15, ai_limit: 50 },
  PREMIUM: { ocr_limit: 100, ai_limit: 250 },
};

export function normalizePlanCode(raw: unknown): UserPlan {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "PRO" || upper === "PLUS") return "PLUS";
  if (upper === "TRIAL" || upper === "BASIC" || upper === "PREMIUM") {
    return upper;
  }
  return "BASIC";
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * DAY_MS);
}

function addOneMonthClamped(base: Date): Date {
  const next = new Date(base.getTime());
  const originalDay = next.getUTCDate();
  next.setUTCMonth(next.getUTCMonth() + 1, 1);
  const daysInTargetMonth = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)
  ).getUTCDate();
  next.setUTCDate(Math.min(originalDay, daysInTargetMonth));
  return next;
}

export function computeEffectivePlanState(
  profile: SupabaseProfileRow | null,
  now: Date = new Date(),
  overrides?: {
    role?: UserRole;
    email?: string | null;
    extraAllowlistRaw?: string;
  }
): EffectivePlanState {
  const role: UserRole =
    overrides?.role ??
    resolveUserRole({
      role: profile?.role,
      email: overrides?.email ?? profile?.email,
      extraAllowlistRaw: overrides?.extraAllowlistRaw,
    });
  const isAdminUnrestricted = role === "ADMIN";

  if (!profile) {
    return {
      role,
      storedPlan: "BASIC",
      effectivePlan: "BASIC",
      effectiveEntitlement: isAdminUnrestricted ? "ADMIN_UNRESTRICTED" : "BASIC",
      isAdminUnrestricted,
      subscriptionStatus: "ACTIVE",
      trialUsed: false,
      canStartTrial: false,
      isTrialActive: false,
      isTrialExpired: false,
      trialDaysRemaining: 0,
      trialStartDate: null,
      trialEndDate: null,
    };
  }

  const storedPlan = normalizePlanCode(profile.plan);
  const trialStart = profile.trial_start || null;
  const trialEnd = profile.trial_end || null;
  const trialEndMs = trialEnd ? Date.parse(trialEnd) : NaN;
  const nowMs = now.getTime();
  const statusUpper = String(profile.subscription_status || "").trim().toUpperCase();

  const trialUsed = Boolean(
    profile.trial_used ||
      storedPlan === "TRIAL" ||
      Boolean(trialStart) ||
      Boolean(trialEnd) ||
      statusUpper === "EXPIRED"
  );

  const trialExpired =
    storedPlan === "TRIAL" && Number.isFinite(trialEndMs) && nowMs >= trialEndMs;

  if (trialExpired) {
    return {
      role,
      storedPlan,
      effectivePlan: "BASIC",
      effectiveEntitlement: isAdminUnrestricted ? "ADMIN_UNRESTRICTED" : "BASIC",
      isAdminUnrestricted,
      subscriptionStatus:
        profile.subscription_status === "ACTIVE"
          ? "EXPIRED"
          : profile.subscription_status || "EXPIRED",
      trialUsed: true,
      canStartTrial: false,
      isTrialActive: false,
      isTrialExpired: true,
      trialDaysRemaining: 0,
      trialStartDate: trialStart,
      trialEndDate: trialEnd,
    };
  }

  const trialDaysRemaining =
    storedPlan === "TRIAL" && Number.isFinite(trialEndMs)
      ? Math.max(0, Math.ceil((trialEndMs - nowMs) / DAY_MS))
      : 0;

  return {
    role,
    storedPlan,
    effectivePlan: storedPlan,
    effectiveEntitlement: isAdminUnrestricted ? "ADMIN_UNRESTRICTED" : storedPlan,
    isAdminUnrestricted,
    subscriptionStatus: profile.subscription_status || "ACTIVE",
    trialUsed,
    canStartTrial: !isAdminUnrestricted && storedPlan === "BASIC" && !trialUsed,
    isTrialActive: storedPlan === "TRIAL" && trialDaysRemaining > 0,
    isTrialExpired:
      storedPlan === "BASIC" &&
      trialUsed &&
      Number.isFinite(trialEndMs) &&
      nowMs >= trialEndMs,
    trialDaysRemaining,
    trialStartDate: trialStart,
    trialEndDate: trialEnd,
  };
}

export function normalizeSubscriptionLimitsRows(
  rows: Array<Record<string, any>> | null | undefined
): Record<UserPlan, SupabaseSubscriptionLimitRow> {
  const result: Record<UserPlan, SupabaseSubscriptionLimitRow> = {
    TRIAL: { plan: "TRIAL", ...DEFAULT_SUPABASE_LIMITS.TRIAL },
    BASIC: { plan: "BASIC", ...DEFAULT_SUPABASE_LIMITS.BASIC },
    PLUS: { plan: "PLUS", ...DEFAULT_SUPABASE_LIMITS.PLUS },
    PREMIUM: { plan: "PREMIUM", ...DEFAULT_SUPABASE_LIMITS.PREMIUM },
  };

  if (!Array.isArray(rows)) return result;

  for (const row of rows) {
    const rawCode = String(row?.plan || row?.plan_name || row?.tier || "").trim().toUpperCase();
    const mappedPlan: UserPlan | null =
      rawCode === "PRO" || rawCode === "PLUS"
        ? "PLUS"
        : rawCode === "TRIAL" || rawCode === "BASIC" || rawCode === "PREMIUM"
        ? rawCode
        : null;

    if (mappedPlan) {
      const ocrVal = Number(
        row?.ocr_limit ?? row?.monthly_ocr_limit ?? row?.ocr_scans_limit ?? result[mappedPlan].ocr_limit
      );
      const aiVal = Number(
        row?.ai_limit ??
          row?.ai_requests_limit ??
          row?.monthly_ai_limit ??
          result[mappedPlan].ai_limit
      );
      result[mappedPlan] = {
        plan: mappedPlan,
        ocr_limit: Number.isFinite(ocrVal) && ocrVal >= 0 ? ocrVal : result[mappedPlan].ocr_limit,
        ai_limit: Number.isFinite(aiVal) && aiVal >= 0 ? aiVal : result[mappedPlan].ai_limit,
      };
    }
  }

  return result;
}

export function resolveDisplayNameFromUser(user: User, preferredDisplayName?: string): string {
  const identityData =
    Array.isArray(user.identities) && user.identities[0]?.identity_data
      ? (user.identities[0].identity_data as Record<string, unknown>)
      : {};

  const candidate =
    preferredDisplayName?.trim() ||
    String(user.user_metadata?.display_name || "").trim() ||
    String(user.user_metadata?.full_name || "").trim() ||
    String(user.user_metadata?.name || "").trim() ||
    String(identityData.full_name || "").trim() ||
    String(identityData.name || "").trim() ||
    (user.email ? user.email.split("@")[0] : "") ||
    "User";
  return candidate;
}

function resolveEnsureProfileEndpoint(): string {
  try {
    const rawBase = String((import.meta as any)?.env?.VITE_API_BASE_URL || "").trim();
    if (rawBase) {
      return `${rawBase.replace(/\/+$/, "")}/api/auth/ensure-profile`;
    }
  } catch {
    // ignore in non-Vite test environments
  }
  return "/api/auth/ensure-profile";
}

async function recoverProfileViaServer(
  accessToken: string | null | undefined,
  displayName: string
): Promise<SupabaseProfileRow | null> {
  if (!accessToken || typeof fetch === "undefined") return null;
  try {
    const res = await fetch(resolveEnsureProfileEndpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ displayName }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.ok && json?.profile?.id) {
      return json.profile as SupabaseProfileRow;
    }
  } catch {
    // Offline or backend unavailable
  }
  return null;
}

async function recoverProfileViaRpc(
  client: SupabaseClient,
  displayName: string
): Promise<SupabaseProfileRow | null> {
  try {
    if (typeof (client as any).rpc !== "function") return null;
    const { data, error } = await client.rpc("ensure_current_user_profile", {
      preferred_display_name: displayName,
    });
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    if (row && typeof row === "object" && row.id) {
      return row as SupabaseProfileRow;
    }
  } catch {
    // RPC not deployed yet
  }
  return null;
}

export async function ensureProfileAndTrialOutcome(
  client: SupabaseClient,
  user: User,
  preferredDisplayName?: string,
  now: Date = new Date(),
  options?: { accessToken?: string | null }
): Promise<ProfileEnsureOutcome> {
  const displayName = resolveDisplayNameFromUser(user, preferredDisplayName);

  const resolveAccessToken = async (): Promise<string | null> => {
    if (options?.accessToken) return options.accessToken;
    try {
      const { data } = await client.auth.getSession();
      return data?.session?.access_token ?? null;
    } catch {
      return null;
    }
  };

  let existing: SupabaseProfileRow | null = null;
  let fetchErrorMessage: string | null = null;

  const { data: fetchedRow, error: fetchError } = await client
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (fetchError) {
    fetchErrorMessage = fetchError.message;
    console.warn("[SupabaseProfile] Error loading profile:", fetchError.message);
  } else {
    existing = (fetchedRow as SupabaseProfileRow | null) ?? null;
  }

  // Automatic recovery when profile is missing (new signup starts on BASIC with opt-in trial)
  if (!existing) {
    const createdAt = (user as { created_at?: string })?.created_at || now.toISOString();

    const isBootstrapAdmin = isAdminEmail(user.email);
    const newProfilePayload: SupabaseProfileRow = {
      id: user.id,
      display_name: displayName,
      email: user.email || null,
      role: isBootstrapAdmin ? "ADMIN" : "USER",
      plan: (isBootstrapAdmin ? "PREMIUM" : "BASIC") as UserPlan,
      subscription_status: "ACTIVE",
      trial_used: false,
      trial_start: null,
      trial_end: null,
      created_at: createdAt,
    };

    if (!fetchErrorMessage) {
      let { data: inserted, error: insertError } = await client
        .from("profiles")
        .insert(newProfilePayload)
        .select("*")
        .maybeSingle();

      // Forward/backward compatibility if SQL migration 009 hasn't added profiles.trial_used yet
      if (insertError && /trial_used/i.test(insertError.message || "")) {
        const { trial_used: _omitted, ...legacyPayload } = newProfilePayload;
        const retryRes = await client
          .from("profiles")
          .insert(legacyPayload)
          .select("*")
          .maybeSingle();
        inserted = retryRes.data;
        insertError = retryRes.error;
      }

      if (!insertError && inserted) {
        existing = inserted as SupabaseProfileRow;
      } else if (insertError?.code === "23505") {
        // Trigger or concurrent auth callback created the row at the same time -> fetch it
        const { data: refetch } = await client
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        if (refetch) {
          existing = refetch as SupabaseProfileRow;
        }
      } else if (insertError) {
        console.warn("[SupabaseProfile] Direct profile insert failed, running recovery:", insertError.message);
      }
    }

    // Recovery Path B: PostgreSQL SECURITY DEFINER RPC
    if (!existing) {
      existing = await recoverProfileViaRpc(client, displayName);
    }

    // Recovery Path C: Server-authoritative recovery via /api/auth/ensure-profile (uses SUPABASE_SECRET_KEY)
    if (!existing) {
      const token = await resolveAccessToken();
      existing = await recoverProfileViaServer(token, displayName);
    }

    if (!existing) {
      const errorMsg =
        fetchErrorMessage ||
        "Unable to load or recover profile from public.profiles. Check database connectivity and try again.";
      console.error(
        "[SupabaseProfile] Unable to load/persist profile to public.profiles (never synthesizing BASIC plan):",
        errorMsg
      );
      return { profile: null, error: errorMsg };
    }
  }

  let profileRow = existing;

  // Backfill missing email, blank display_name, or missing bootstrap admin role without overwriting simulated plan
  const missingEmail = !profileRow.email && Boolean(user.email);
  const missingDisplayName = !String(profileRow.display_name || "").trim() && Boolean(displayName);
  const resolvedRole = resolveUserRole({
    role: profileRow.role,
    email: user.email || profileRow.email,
  });
  const needsRoleFix = profileRow.role !== resolvedRole;
  if (missingEmail || missingDisplayName || needsRoleFix) {
    const patch: Record<string, unknown> = {};
    if (missingEmail) patch.email = user.email || null;
    if (missingDisplayName) patch.display_name = displayName;
    if (needsRoleFix && resolvedRole === "ADMIN") patch.role = "ADMIN";

    const { data: patchedRow } = Object.keys(patch).length > 0
      ? await client
          .from("profiles")
          .update(patch)
          .eq("id", user.id)
          .select("*")
          .maybeSingle()
      : { data: null };

    if (patchedRow) {
      profileRow = patchedRow as SupabaseProfileRow;
    } else {
      const token = await resolveAccessToken();
      const serverPatched = await recoverProfileViaServer(token, displayName);
      if (serverPatched) {
        profileRow = serverPatched;
      } else {
        profileRow = {
          ...profileRow,
          role: resolvedRole,
          ...(missingEmail ? { email: user.email || null } : {}),
          ...(missingDisplayName ? { display_name: displayName } : {}),
        };
      }
    }
  }

  const state = computeEffectivePlanState(profileRow, now);

  // Sync expired trial safely to BASIC without touching any user data
  if (state.isTrialExpired && normalizePlanCode(profileRow.plan) === "TRIAL") {
    let { data: updated, error: expireUpdateErr } = await client
      .from("profiles")
      .update({
        plan: "BASIC",
        subscription_status: "EXPIRED",
        trial_used: true,
      })
      .eq("id", user.id)
      .select("*")
      .maybeSingle();

    if (expireUpdateErr && /trial_used/i.test(expireUpdateErr.message || "")) {
      const retryExpire = await client
        .from("profiles")
        .update({
          plan: "BASIC",
          subscription_status: "EXPIRED",
        })
        .eq("id", user.id)
        .select("*")
        .maybeSingle();
      updated = retryExpire.data;
    }

    if (updated) {
      return { profile: updated as SupabaseProfileRow, error: null };
    }
    return {
      profile: {
        ...profileRow,
        plan: "BASIC",
        subscription_status: "EXPIRED",
        trial_used: true,
      },
      error: null,
    };
  }

  return { profile: profileRow, error: null };
}

export async function ensureProfileAndTrialForUser(
  client: SupabaseClient,
  user: User,
  preferredDisplayName?: string,
  now: Date = new Date(),
  options?: { accessToken?: string | null }
): Promise<SupabaseProfileRow | null> {
  const outcome = await ensureProfileAndTrialOutcome(
    client,
    user,
    preferredDisplayName,
    now,
    options
  );
  return outcome.profile;
}

export async function activateTrialForUser(
  client: SupabaseClient,
  user: User,
  now: Date = new Date()
): Promise<{
  success: boolean;
  profile?: SupabaseProfileRow;
  usageStats?: SupabaseUsageStatsRow;
  error?: string;
}> {
  const nowIso = now.toISOString();
  const trialEndIso = addDays(now, TRIAL_DURATION_DAYS).toISOString();

  // Primary atomic path: database RPC enforces one-time trial_used = false constraint
  try {
    if (typeof (client as any).rpc === "function") {
      const { data, error } = await client.rpc("activate_current_user_trial");
      if (!error && data) {
        const row = (Array.isArray(data) ? data[0] : data) as SupabaseProfileRow;
        if (row?.id) {
          const stats = await ensureUsageStatsForUser(client, user.id, now);
          return { success: true, profile: row, usageStats: stats };
        }
      } else if (error) {
        const msg = String(error.message || "");
        if (/already been used|already active|paid plan/i.test(msg)) {
          return { success: false, error: msg };
        }
      }
    }
  } catch {
    // RPC not deployed yet — continue with resilient RLS conditional update fallback
  }

  const currentProfile = await ensureProfileAndTrialForUser(client, user, undefined, now);
  if (!currentProfile) {
    return {
      success: false,
      error: "Unable to verify your subscription profile right now. Please try again.",
    };
  }
  const currentState = computeEffectivePlanState(currentProfile, now);

  if (currentState.effectivePlan !== "BASIC") {
    return {
      success: false,
      error:
        currentState.effectivePlan === "TRIAL"
          ? "Free 7-day trial is already active for this account."
          : "Your account already has an active paid plan.",
    };
  }

  if (currentState.trialUsed) {
    return {
      success: false,
      error: "Free 7-day trial has already been used for this account.",
    };
  }

  let { data: updatedProfile, error: updateError } = await client
    .from("profiles")
    .update({
      plan: "TRIAL",
      subscription_status: "ACTIVE",
      trial_used: true,
      trial_start: nowIso,
      trial_end: trialEndIso,
    })
    .eq("id", user.id)
    .eq("trial_used", false)
    .select("*")
    .maybeSingle();

  if (updateError && /trial_used/i.test(updateError.message || "")) {
    const retryRes = await client
      .from("profiles")
      .update({
        plan: "TRIAL",
        subscription_status: "ACTIVE",
        trial_start: nowIso,
        trial_end: trialEndIso,
      })
      .eq("id", user.id)
      .is("trial_start", null)
      .select("*")
      .maybeSingle();
    updatedProfile = retryRes.data;
    updateError = retryRes.error;
  }

  if (updateError || !updatedProfile) {
    return {
      success: false,
      error:
        updateError?.message ||
        "Unable to activate free 7-day trial. It may have already been used.",
    };
  }

  // Reset trial usage counters cleanly (resilient if usage_reset_date column differs)
  let nextStats: SupabaseUsageStatsRow = {
    user_id: user.id,
    ocr_used: 0,
    ai_requests_used: 0,
    usage_reset_date: trialEndIso,
  };
  try {
    let { data: resetData, error: resetErr } = await client
      .from("usage_stats")
      .upsert(nextStats, { onConflict: "user_id" })
      .select("*")
      .maybeSingle();

    if (resetErr && /usage_reset_date/i.test(resetErr.message || "")) {
      const retryStats = await client
        .from("usage_stats")
        .upsert({ user_id: user.id, ocr_used: 0, ai_requests_used: 0 }, { onConflict: "user_id" })
        .select("*")
        .maybeSingle();
      resetData = retryStats.data;
    }

    if (resetData) {
      nextStats = resetData as SupabaseUsageStatsRow;
    }
  } catch {
    // Non-fatal usage stats reset fallback
  }

  return {
    success: true,
    profile: {
      ...(updatedProfile as SupabaseProfileRow),
      trial_used: true,
    },
    usageStats: nextStats,
  };
}

export interface UsageStatsEnsureOutcome {
  stats: SupabaseUsageStatsRow | null;
  error: string | null;
}

function isMissingColumnDbError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /does not exist|schema cache|Could not find the/i.test(String(error.message || ""))
  );
}

function isRpcMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "");
  return (
    code === "42883" ||
    code === "PGRST202" ||
    /could not find the function|does not exist/i.test(msg)
  );
}

export function resolveUsagePeriodKey(
  planState?: Pick<EffectivePlanState, "effectivePlan" | "trialStartDate"> | null,
  now: Date = new Date()
): string {
  if (planState?.effectivePlan === "TRIAL") {
    const startIso = planState.trialStartDate || now.toISOString();
    return `trial_7_days:${startIso.slice(0, 10)}`;
  }
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `monthly:${y}-${m}`;
}

export function generateUsageRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `req_${crypto.randomUUID()}`;
    }
  } catch {
    // ignore fallback
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function selectUsageStatsDirect(
  client: SupabaseClient,
  userId: string
): Promise<{ row: SupabaseUsageStatsRow | null; error: string | null }> {
  const { data, error } = await client
    .from("usage_stats")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    return { row: null, error: error.message };
  }
  return { row: (data as SupabaseUsageStatsRow | null) ?? null, error: null };
}

export async function ensureUsageStatsOutcome(
  client: SupabaseClient,
  userId: string,
  now: Date = new Date(),
  options?: {
    planState?: EffectivePlanState | null;
    profile?: SupabaseProfileRow | null;
  }
): Promise<UsageStatsEnsureOutcome> {
  const firstRead = await selectUsageStatsDirect(client, userId);
  if (firstRead.error) {
    console.warn("[SupabaseUsage] Error loading usage_stats:", firstRead.error);
    return { stats: null, error: firstRead.error };
  }

  let resolvedPlanState = options?.planState ?? null;
  if (!resolvedPlanState && options?.profile) {
    resolvedPlanState = computeEffectivePlanState(options.profile, now);
  }

  let row = firstRead.row;

  if (!row) {
    const defaultResetIso =
      resolvedPlanState?.effectivePlan === "TRIAL" && resolvedPlanState.trialEndDate
        ? resolvedPlanState.trialEndDate
        : addOneMonthClamped(now).toISOString();

    const initialStats: SupabaseUsageStatsRow = {
      user_id: userId,
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: defaultResetIso,
    };

    let { data: inserted, error: insertError } = await client
      .from("usage_stats")
      .upsert(initialStats, { onConflict: "user_id", ignoreDuplicates: true })
      .select("*")
      .maybeSingle();

    if (insertError && isMissingColumnDbError(insertError)) {
      const retry = await client
        .from("usage_stats")
        .upsert(
          { user_id: userId, ocr_used: 0, ai_requests_used: 0 },
          { onConflict: "user_id", ignoreDuplicates: true }
        )
        .select("*")
        .maybeSingle();
      inserted = retry.data;
      insertError = retry.error;
    }

    if (insertError) {
      // Check if another concurrent request created it in parallel before failing
      const afterConflictRead = await selectUsageStatsDirect(client, userId);
      if (!afterConflictRead.error && afterConflictRead.row) {
        row = afterConflictRead.row;
      } else {
        console.warn("[SupabaseUsage] Error creating initial usage_stats:", insertError.message);
        return { stats: null, error: insertError.message };
      }
    } else if (inserted) {
      row = inserted as SupabaseUsageStatsRow;
    } else {
      // PostgREST returns null on ON CONFLICT DO NOTHING when the row already exists -> re-fetch explicitly!
      const refetch = await selectUsageStatsDirect(client, userId);
      if (refetch.error) {
        return { stats: null, error: refetch.error };
      }
      if (!refetch.row) {
        return {
          stats: null,
          error: "Unable to create or load usage_stats row for this account.",
        };
      }
      row = refetch.row;
    }
  }

  const resetMs = row.usage_reset_date ? Date.parse(row.usage_reset_date) : NaN;
  const resetDue = Number.isFinite(resetMs) && now.getTime() >= resetMs;

  if (!resolvedPlanState && resetDue) {
    // Resolve authoritative plan before resetting counters so an active TRIAL never resets mid-trial!
    const { data: profData } = await client
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (profData) {
      resolvedPlanState = computeEffectivePlanState(profData as SupabaseProfileRow, now);
    }
  }

  if (resolvedPlanState?.effectivePlan === "TRIAL") {
    // Trial quota (10 OCR / 25 AI) spans the full 7-day window and MUST NEVER reset at calendar month rollover.
    const targetTrialReset = resolvedPlanState.trialEndDate;
    if (targetTrialReset && row.usage_reset_date !== targetTrialReset) {
      const { data: aligned } = await client
        .from("usage_stats")
        .update({ usage_reset_date: targetTrialReset })
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();
      if (aligned) {
        return { stats: aligned as SupabaseUsageStatsRow, error: null };
      }
      return {
        stats: { ...row, usage_reset_date: targetTrialReset },
        error: null,
      };
    }
    return { stats: row, error: null };
  }

  if (resetDue) {
    let nextReset = new Date(resetMs);
    while (nextReset.getTime() <= now.getTime()) {
      nextReset = addOneMonthClamped(nextReset);
    }
    const resetPayload = {
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: nextReset.toISOString(),
    };
    const { data: updated, error: resetErr } = await client
      .from("usage_stats")
      .update(resetPayload)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (!resetErr && updated) {
      return { stats: updated as SupabaseUsageStatsRow, error: null };
    }
    // Only return local rolled-over stats if DB update succeeded cleanly; otherwise preserve live row
    if (!resetErr) {
      return {
        stats: {
          ...row,
          ...resetPayload,
        },
        error: null,
      };
    }
  }

  return { stats: row, error: null };
}

export async function ensureUsageStatsForUser(
  client: SupabaseClient,
  userId: string,
  now: Date = new Date(),
  options?: {
    planState?: EffectivePlanState | null;
    profile?: SupabaseProfileRow | null;
  }
): Promise<SupabaseUsageStatsRow> {
  const outcome = await ensureUsageStatsOutcome(client, userId, now, options);
  if (outcome.stats) {
    return outcome.stats;
  }
  throw new Error(outcome.error || "Unable to load usage statistics.");
}

export async function loadSubscriptionLimits(
  client: SupabaseClient
): Promise<Record<UserPlan, SupabaseSubscriptionLimitRow>> {
  const { data, error } = await client.from("subscription_limits").select("*");
  if (error) {
    console.warn("[SupabaseLimits] Error reading subscription_limits:", error.message);
    return normalizeSubscriptionLimitsRows(null);
  }
  return normalizeSubscriptionLimitsRows(data);
}

export async function loadUserUpgradeRequests(
  client: SupabaseClient,
  userId: string
): Promise<SupabaseUpgradeRequestRow[]> {
  const { data, error } = await client
    .from("upgrade_requests")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("[SupabaseUpgrade] Error loading upgrade_requests:", error.message);
    return [];
  }
  return (data || []) as SupabaseUpgradeRequestRow[];
}

export async function submitUpgradeRequest(
  client: SupabaseClient,
  userId: string,
  requestedPlan: Extract<UserPlan, "PLUS" | "PREMIUM">
): Promise<{
  success: boolean;
  request?: SupabaseUpgradeRequestRow;
  error?: string;
}> {
  const normalizedTarget: Extract<UserPlan, "PLUS" | "PREMIUM"> =
    String(requestedPlan).toUpperCase() === "PREMIUM" ? "PREMIUM" : "PLUS";
  const existing = await loadUserUpgradeRequests(client, userId);
  const existingPending = existing.find(
    (r) =>
      (String(r.requested_plan).toUpperCase() === normalizedTarget ||
        (normalizedTarget === "PLUS" && String(r.requested_plan).toUpperCase() === "PRO")) &&
      String(r.status).toUpperCase() === "PENDING"
  );
  if (existingPending) {
    return { success: true, request: existingPending };
  }

  const payload = {
    user_id: userId,
    requested_plan: normalizedTarget,
    status: "PENDING",
  };

  const { data, error } = await client
    .from("upgrade_requests")
    .insert(payload)
    .select("*")
    .maybeSingle();

  if (error) {
    return { success: false, error: error.message };
  }

  return {
    success: true,
    request: (data as SupabaseUpgradeRequestRow) || {
      ...payload,
      created_at: new Date().toISOString(),
    },
  };
}

const userUsageMutationQueue = new Map<string, Promise<unknown>>();
const completedUsageRequestsCache = new Map<
  string,
  {
    logged: boolean;
    blocked?: boolean;
    reason?: "plan_restricted" | "limit_reached";
    updatedStats?: SupabaseUsageStatsRow;
    requestId?: string;
    error?: string;
  }
>();

function enqueueUserUsageMutation<T>(
  userId: string,
  operation: () => Promise<T>
): Promise<T> {
  const prev = userUsageMutationQueue.get(userId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => operation());
  userUsageMutationQueue.set(userId, next);
  next.finally(() => {
    if (userUsageMutationQueue.get(userId) === next) {
      userUsageMutationQueue.delete(userId);
    }
  });
  return next;
}

function rememberCompletedUsageRequest(
  cacheKey: string,
  value: {
    logged: boolean;
    blocked?: boolean;
    reason?: "plan_restricted" | "limit_reached";
    updatedStats?: SupabaseUsageStatsRow;
    requestId?: string;
    error?: string;
  }
): void {
  if (completedUsageRequestsCache.size >= 500) {
    const oldestKey = completedUsageRequestsCache.keys().next().value;
    if (oldestKey !== undefined) {
      completedUsageRequestsCache.delete(oldestKey);
    }
  }
  completedUsageRequestsCache.set(cacheKey, value);
}

export async function consumeFeatureUsageViaRpc(
  client: SupabaseClient,
  featureName: FeatureUsageName,
  metadata?: Record<string, unknown> | null,
  requestId?: string | null
): Promise<{
  available: boolean;
  error?: string;
  result?: {
    logged: boolean;
    blocked?: boolean;
    reason?: "plan_restricted" | "limit_reached";
    updatedStats?: SupabaseUsageStatsRow;
    requestId?: string;
    error?: string;
  };
}> {
  try {
    if (typeof (client as any).rpc !== "function") {
      return { available: false };
    }

    const enrichedMetadata: Record<string, unknown> = {
      ...(metadata ?? {}),
      ...(requestId ? { request_id: requestId } : {}),
    };

    let { data, error } = await client.rpc("check_and_consume_feature_usage", {
      p_feature_name: featureName,
      p_consume: true,
      p_metadata: enrichedMetadata,
      ...(requestId ? { p_request_id: requestId } : {}),
    });

    // Compatibility with migration 011 3-argument signature if migration 012 hasn't been applied yet
    if (error && requestId && isRpcMissingError(error)) {
      const legacyAttempt = await client.rpc("check_and_consume_feature_usage", {
        p_feature_name: featureName,
        p_consume: true,
        p_metadata: enrichedMetadata,
      });
      data = legacyAttempt.data;
      error = legacyAttempt.error;
    }

    if (error) {
      if (isRpcMissingError(error)) {
        return { available: false };
      }
      const msg = String(error.message || "Feature usage RPC error.");
      console.warn("[SupabaseUsageRPC] check_and_consume_feature_usage error:", msg);
      return {
        available: true,
        error: msg,
        result: {
          logged: false,
          error: msg,
        },
      };
    }

    if (!data || typeof data !== "object") {
      return { available: false };
    }

    const payload = data as {
      allowed?: boolean;
      consumed?: boolean;
      reason?: string | null;
      request_id?: string | null;
      is_admin_unrestricted?: boolean;
      usage_stats?: SupabaseUsageStatsRow | null;
    };

    if (!payload.allowed && !payload.is_admin_unrestricted) {
      return {
        available: true,
        result: {
          logged: false,
          blocked: true,
          reason:
            payload.reason === "limit_reached" ? "limit_reached" : "plan_restricted",
          updatedStats: payload.usage_stats || undefined,
          requestId: payload.request_id || requestId || undefined,
        },
      };
    }

    return {
      available: true,
      result: {
        logged: Boolean(payload.consumed),
        blocked: false,
        updatedStats: payload.usage_stats || undefined,
        requestId: payload.request_id || requestId || undefined,
      },
    };
  } catch {
    return { available: false };
  }
}

export async function logFeatureUsageToSupabase(
  client: SupabaseClient,
  userId: string,
  featureName: FeatureUsageName,
  metadata?: Record<string, unknown> | null
): Promise<{
  logged: boolean;
  blocked?: boolean;
  reason?: "plan_restricted" | "limit_reached";
  updatedStats?: SupabaseUsageStatsRow;
  requestId?: string;
  error?: string;
}> {
  return enqueueUserUsageMutation(userId, async () => {
    const rawReqId =
      typeof metadata?.request_id === "string" && metadata.request_id.trim()
        ? metadata.request_id.trim()
        : typeof metadata?.requestId === "string" && metadata.requestId.trim()
        ? metadata.requestId.trim()
        : generateUsageRequestId();

    const cacheKey = `${userId}:${rawReqId}`;
    const cached = completedUsageRequestsCache.get(cacheKey);
    if (cached && (cached.logged || cached.blocked)) {
      return cached;
    }

    const rpcAttempt = await consumeFeatureUsageViaRpc(
      client,
      featureName,
      metadata,
      rawReqId
    );
    if (rpcAttempt.available && rpcAttempt.result) {
      if (rpcAttempt.result.logged || rpcAttempt.result.blocked) {
        rememberCompletedUsageRequest(cacheKey, rpcAttempt.result);
      }
      return rpcAttempt.result;
    }

    const isOcr = featureName === "OCR_SCAN";
    const now = new Date();

    // Fallback path when PostgreSQL RPC is not yet deployed:
    // Load authoritative profile + usage_stats without EVER synthesizing 0/0 on failure.
    const { data: profData, error: profError } = await client
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (profError) {
      return { logged: false, error: profError.message };
    }

    const typedProfile = (profData as SupabaseProfileRow | null) ?? null;
    const planState = computeEffectivePlanState(typedProfile, now);
    const isAdminAccount =
      planState.isAdminUnrestricted ||
      resolveUserRole({
        role: typedProfile?.role,
        email: typedProfile?.email,
      }) === "ADMIN";

    const [statsOutcome, limits] = await Promise.all([
      ensureUsageStatsOutcome(client, userId, now, { planState, profile: typedProfile }),
      loadSubscriptionLimits(client),
    ]);

    if (!statsOutcome.stats) {
      return {
        logged: false,
        error:
          statsOutcome.error ||
          "Unable to verify current usage counters. Usage counter was not modified.",
      };
    }

    const current = statsOutcome.stats;

    if (!isAdminAccount) {
      const activeLimits = limits[planState.effectivePlan] || DEFAULT_SUPABASE_LIMITS.BASIC;
      const limit = isOcr ? activeLimits.ocr_limit : activeLimits.ai_limit;
      const used = isOcr
        ? Number(current.ocr_used) || 0
        : Number(current.ai_requests_used) || 0;

      if (
        planState.effectivePlan === "BASIC" ||
        (featureName === "INVENTORY_AI" && planState.effectivePlan === "PLUS") ||
        limit <= 0
      ) {
        const res = {
          logged: false,
          blocked: true,
          reason: "plan_restricted" as const,
          updatedStats: current,
          requestId: rawReqId,
        };
        rememberCompletedUsageRequest(cacheKey, res);
        return res;
      }

      if (used >= limit) {
        const res = {
          logged: false,
          blocked: true,
          reason: "limit_reached" as const,
          updatedStats: current,
          requestId: rawReqId,
        };
        rememberCompletedUsageRequest(cacheKey, res);
        return res;
      }
    }

    // Check database idempotency if `request_id` column is present on `feature_usage_logs`
    try {
      const { data: existingLog, error: idempErr } = await client
        .from("feature_usage_logs")
        .select("id")
        .eq("user_id", userId)
        .eq("request_id", rawReqId)
        .maybeSingle();

      if (!idempErr && existingLog) {
        const res = {
          logged: true,
          updatedStats: current,
          requestId: rawReqId,
        };
        rememberCompletedUsageRequest(cacheKey, res);
        return res;
      }
    } catch {
      // Optional request_id column may not exist on older schema
    }

    const usagePeriod = resolveUsagePeriodKey(planState, now);
    const enrichedMetadata: Record<string, unknown> = {
      ...(metadata ?? {}),
      request_id: rawReqId,
      usage_period: usagePeriod,
    };

    const fullEntry: FeatureUsageLogEntry = {
      user_id: userId,
      feature_name: featureName,
      created_at: now.toISOString(),
      request_id: rawReqId,
      usage_period: usagePeriod,
      status: "completed",
      metadata: enrichedMetadata,
    };

    let logged = false;
    let { error: logErr } = await client.from("feature_usage_logs").insert(fullEntry);
    if (logErr && isMissingColumnDbError(logErr)) {
      const legacyRetry = await client.from("feature_usage_logs").insert({
        user_id: userId,
        feature_name: featureName,
        created_at: fullEntry.created_at,
        metadata: enrichedMetadata,
      });
      logErr = legacyRetry.error;
    }

    if (!logErr) {
      logged = true;
    } else if (logErr.code === "23505") {
      // Unique `(user_id, request_id)` conflict -> request was already processed atomically
      const res = {
        logged: true,
        updatedStats: current,
        requestId: rawReqId,
      };
      rememberCompletedUsageRequest(cacheKey, res);
      return res;
    } else {
      console.warn("[SupabaseUsageLog] Insert warning:", logErr.message);
    }

    // Strict single-column update: NEVER touch the sibling counter!
    const nextValue = isOcr
      ? (Number(current.ocr_used) || 0) + 1
      : (Number(current.ai_requests_used) || 0) + 1;
    const singleColumnPatch = isOcr
      ? { ocr_used: nextValue }
      : { ai_requests_used: nextValue };

    const { data: updated, error: updateErr } = await client
      .from("usage_stats")
      .update(singleColumnPatch)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();

    if (updateErr) {
      console.warn("[SupabaseUsage] Single-column update warning:", updateErr.message);
      return {
        logged: false,
        updatedStats: current,
        requestId: rawReqId,
        error: updateErr.message,
      };
    }

    const updatedStats: SupabaseUsageStatsRow = (updated as SupabaseUsageStatsRow) || {
      ...current,
      ...singleColumnPatch,
    };
    const finalRes = {
      logged: true,
      updatedStats,
      requestId: rawReqId,
    };
    rememberCompletedUsageRequest(cacheKey, finalRes);
    return finalRes;
  });
}

export async function refundFeatureUsageToSupabase(
  client: SupabaseClient,
  userId: string,
  featureName: FeatureUsageName,
  requestId: string,
  reason: string = "execution_failed"
): Promise<{
  refunded: boolean;
  updatedStats?: SupabaseUsageStatsRow;
  error?: string;
}> {
  const cleanReqId = String(requestId || "").trim();
  if (!cleanReqId) {
    return { refunded: false, error: "request_id is required for refund." };
  }

  return enqueueUserUsageMutation(userId, async () => {
    try {
      if (typeof (client as any).rpc === "function") {
        const { data, error } = await client.rpc("refund_feature_usage", {
          p_request_id: cleanReqId,
          p_reason: reason,
        });
        if (!error && data && typeof data === "object") {
          const payload = data as {
            refunded?: boolean;
            usage_stats?: SupabaseUsageStatsRow | null;
          };
          completedUsageRequestsCache.delete(`${userId}:${cleanReqId}`);
          return {
            refunded: Boolean(payload.refunded),
            updatedStats: payload.usage_stats || undefined,
          };
        }
        if (error && !isRpcMissingError(error)) {
          return { refunded: false, error: error.message };
        }
      }
    } catch {
      // Fallback below
    }

    const isOcr = featureName === "OCR_SCAN";
    await client
      .from("feature_usage_logs")
      .update({ status: "refunded" })
      .eq("user_id", userId)
      .eq("request_id", cleanReqId);

    const read = await selectUsageStatsDirect(client, userId);
    if (!read.row) {
      return { refunded: false, error: read.error || "Usage stats not found." };
    }

    const nextPatch = isOcr
      ? { ocr_used: Math.max(0, (Number(read.row.ocr_used) || 0) - 1) }
      : { ai_requests_used: Math.max(0, (Number(read.row.ai_requests_used) || 0) - 1) };

    const { data: updated, error: updateErr } = await client
      .from("usage_stats")
      .update(nextPatch)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();

    completedUsageRequestsCache.delete(`${userId}:${cleanReqId}`);
    if (updateErr) {
      return { refunded: false, error: updateErr.message };
    }
    return {
      refunded: true,
      updatedStats: (updated as SupabaseUsageStatsRow) || {
        ...read.row,
        ...nextPatch,
      },
    };
  });
}

export interface GoogleDriveBindingResult {
  ok: boolean;
  code?:
    | "BOUND"
    | "DRIVE_ACCOUNT_ALREADY_CONNECTED"
    | "PREMIUM_REQUIRED"
    | "AUTH_REQUIRED"
    | "ERROR";
  error?: string;
  profile?: SupabaseProfileRow;
}

export function resolveGoogleDriveIdentifierForUser(params: {
  email?: string | null;
  firebaseUid?: string | null;
  googleSubjectId?: string | null;
}): string | null {
  const cleanEmail = params.email?.trim().toLowerCase() || "";
  const cleanSub = params.googleSubjectId?.trim() || "";
  const cleanUid = params.firebaseUid?.trim() || "";

  if (cleanSub) {
    return `google_sub:${cleanSub.toLowerCase()}`;
  }
  if (cleanEmail) {
    return `google_email:${cleanEmail}`;
  }
  if (cleanUid) {
    return `firebase_uid:${cleanUid.toLowerCase()}`;
  }
  return null;
}

export async function bindGoogleDriveAccountForUser(
  client: SupabaseClient,
  user: User,
  params: {
    driveIdentifier: string;
    driveEmail?: string | null;
  }
): Promise<GoogleDriveBindingResult> {
  const normalizedId = params.driveIdentifier.trim().toLowerCase();
  const normalizedEmail = params.driveEmail?.trim().toLowerCase() || null;

  if (!normalizedId) {
    return {
      ok: false,
      code: "ERROR",
      error: "Google Drive account identifier is required.",
    };
  }

  try {
    if (typeof (client as any).rpc === "function") {
      const { data, error } = await client.rpc("bind_current_user_google_drive", {
        drive_identifier: normalizedId,
        drive_email: normalizedEmail,
      });

      if (!error && data && typeof data === "object") {
        const result = data as {
          ok?: boolean;
          code?: string;
          message?: string;
          profile?: SupabaseProfileRow;
        };
        if (result.ok) {
          return {
            ok: true,
            code: "BOUND",
            profile: result.profile,
          };
        }
        return {
          ok: false,
          code:
            result.code === "DRIVE_ACCOUNT_ALREADY_CONNECTED"
              ? "DRIVE_ACCOUNT_ALREADY_CONNECTED"
              : result.code === "PREMIUM_REQUIRED"
              ? "PREMIUM_REQUIRED"
              : "ERROR",
          error: result.message,
        };
      }
    }
  } catch {
    // RPC may not be deployed yet — continue with resilient RLS fallback below
  }

  // Fallback path if RPC is not yet deployed: verify Premium/Admin entitlement, check exclusivity, and update safely
  try {
    const { data: callerProfileRow, error: callerProfileErr } = await client
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (callerProfileErr || !callerProfileRow) {
      return {
        ok: false,
        code: "ERROR",
        error:
          callerProfileErr?.message ||
          "Unable to verify Google Drive Backup entitlement.",
      };
    }

    const callerState = computeEffectivePlanState(
      callerProfileRow as SupabaseProfileRow,
      new Date(),
      { email: user.email }
    );

    if (!callerState.isAdminUnrestricted && callerState.effectivePlan !== "PREMIUM") {
      return {
        ok: false,
        code: "PREMIUM_REQUIRED",
        error: "Google Drive Backup is available with Premium.",
      };
    }

    const { data: existingConflicting } = await client
      .from("profiles")
      .select("id")
      .neq("id", user.id)
      .ilike("google_drive_account_identifier", normalizedId)
      .limit(1);

    if (Array.isArray(existingConflicting) && existingConflicting.length > 0) {
      return {
        ok: false,
        code: "DRIVE_ACCOUNT_ALREADY_CONNECTED",
        error:
          "This Google Drive account is already connected to another Budget Force account.",
      };
    }

    const { data: updated, error: updateErr } = await client
      .from("profiles")
      .update({
        google_drive_account_identifier: normalizedId,
        google_drive_email: normalizedEmail,
        google_drive_connected_at: new Date().toISOString(),
      })
      .eq("id", user.id)
      .select("*")
      .maybeSingle();

    if (updateErr) {
      const msg = updateErr.message || "";
      if (/already connected|unique|duplicate/i.test(msg)) {
        return {
          ok: false,
          code: "DRIVE_ACCOUNT_ALREADY_CONNECTED",
          error:
            "This Google Drive account is already connected to another Budget Force account.",
        };
      }
      return {
        ok: false,
        code: "ERROR",
        error: msg,
      };
    }

    return {
      ok: true,
      code: "BOUND",
      profile: (updated as SupabaseProfileRow) || undefined,
    };
  } catch (err: any) {
    return {
      ok: false,
      code: "ERROR",
      error: err?.message || "Failed to bind Google Drive account.",
    };
  }
}

