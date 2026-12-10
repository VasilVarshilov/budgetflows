import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { UserPlan } from "@/types/subscription";
import { isAdminEmail, resolveUserRole } from "@shared/adminAccess";
import type {
  EffectivePlanState,
  FeatureUsageLogEntry,
  FeatureUsageName,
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
  PRO: { ocr_limit: 15, ai_limit: 50 },
  PREMIUM: { ocr_limit: 100, ai_limit: 250 },
};

export function normalizePlanCode(raw: unknown): UserPlan {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "TRIAL" || upper === "BASIC" || upper === "PRO" || upper === "PREMIUM") {
    return upper;
  }
  return "TRIAL";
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
  now: Date = new Date()
): EffectivePlanState {
  if (!profile) {
    return {
      storedPlan: "TRIAL",
      effectivePlan: "TRIAL",
      subscriptionStatus: "ACTIVE",
      isTrialActive: true,
      isTrialExpired: false,
      trialDaysRemaining: TRIAL_DURATION_DAYS,
      trialStartDate: now.toISOString(),
      trialEndDate: addDays(now, TRIAL_DURATION_DAYS).toISOString(),
    };
  }

  const storedPlan = normalizePlanCode(profile.plan);
  const trialStart = profile.trial_start || null;
  const trialEnd = profile.trial_end || null;
  const trialEndMs = trialEnd ? Date.parse(trialEnd) : NaN;
  const nowMs = now.getTime();

  const trialExpired =
    storedPlan === "TRIAL" && Number.isFinite(trialEndMs) && nowMs >= trialEndMs;

  if (trialExpired) {
    return {
      storedPlan,
      effectivePlan: "BASIC",
      subscriptionStatus:
        profile.subscription_status === "ACTIVE"
          ? "EXPIRED"
          : profile.subscription_status || "EXPIRED",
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
    storedPlan,
    effectivePlan: storedPlan,
    subscriptionStatus: profile.subscription_status || "ACTIVE",
    isTrialActive: storedPlan === "TRIAL" && trialDaysRemaining > 0,
    isTrialExpired: storedPlan === "BASIC" && Number.isFinite(trialEndMs) && nowMs >= trialEndMs,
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
    PRO: { plan: "PRO", ...DEFAULT_SUPABASE_LIMITS.PRO },
    PREMIUM: { plan: "PREMIUM", ...DEFAULT_SUPABASE_LIMITS.PREMIUM },
  };

  if (!Array.isArray(rows)) return result;

  for (const row of rows) {
    const rawPlan = String(row?.plan || row?.plan_name || row?.tier || "").trim().toUpperCase();
    if (
      rawPlan === "TRIAL" ||
      rawPlan === "BASIC" ||
      rawPlan === "PRO" ||
      rawPlan === "PREMIUM"
    ) {
      const ocrVal = Number(
        row?.ocr_limit ?? row?.monthly_ocr_limit ?? row?.ocr_scans_limit ?? result[rawPlan].ocr_limit
      );
      const aiVal = Number(
        row?.ai_limit ??
          row?.ai_requests_limit ??
          row?.monthly_ai_limit ??
          result[rawPlan].ai_limit
      );
      result[rawPlan] = {
        plan: rawPlan,
        ocr_limit: Number.isFinite(ocrVal) && ocrVal >= 0 ? ocrVal : result[rawPlan].ocr_limit,
        ai_limit: Number.isFinite(aiVal) && aiVal >= 0 ? aiVal : result[rawPlan].ai_limit,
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

export async function ensureProfileAndTrialForUser(
  client: SupabaseClient,
  user: User,
  preferredDisplayName?: string,
  now: Date = new Date(),
  options?: { accessToken?: string | null }
): Promise<SupabaseProfileRow | null> {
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

  // Automatic recovery when profile is missing (new signup without trigger, or existing auth.users account)
  if (!existing) {
    const trialStart = now.toISOString();
    const trialEnd = addDays(now, TRIAL_DURATION_DAYS).toISOString();
    const createdAt = (user as { created_at?: string })?.created_at || trialStart;

    const isBootstrapAdmin = isAdminEmail(user.email);
    const newProfilePayload: SupabaseProfileRow = {
      id: user.id,
      display_name: displayName,
      email: user.email || null,
      role: isBootstrapAdmin ? "ADMIN" : "USER",
      plan: (isBootstrapAdmin ? "PREMIUM" : "TRIAL") as UserPlan,
      subscription_status: "ACTIVE",
      trial_start: trialStart,
      trial_end: trialEnd,
      created_at: createdAt,
    };

    if (!fetchErrorMessage) {
      const { data: inserted, error: insertError } = await client
        .from("profiles")
        .insert(newProfilePayload)
        .select("*")
        .maybeSingle();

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
      console.error(
        "[SupabaseProfile] Unable to persist missing profile to public.profiles. Ensure migrations 004_profiles_trigger_rls_and_backfill.sql or SUPABASE_SECRET_KEY are active."
      );
      return newProfilePayload;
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
    const { data: updated } = await client
      .from("profiles")
      .update({
        plan: "BASIC",
        subscription_status: "EXPIRED",
      })
      .eq("id", user.id)
      .select("*")
      .maybeSingle();

    if (updated) {
      return updated as SupabaseProfileRow;
    }
    return {
      ...profileRow,
      plan: "BASIC",
      subscription_status: "EXPIRED",
    };
  }

  return profileRow;
}

export async function ensureUsageStatsForUser(
  client: SupabaseClient,
  userId: string,
  now: Date = new Date()
): Promise<SupabaseUsageStatsRow> {
  const { data: existing, error: fetchError } = await client
    .from("usage_stats")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchError) {
    console.warn("[SupabaseUsage] Error loading usage_stats:", fetchError.message);
    return {
      user_id: userId,
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: addOneMonthClamped(now).toISOString(),
    };
  }

  if (!existing) {
    const initialStats: SupabaseUsageStatsRow = {
      user_id: userId,
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: addOneMonthClamped(now).toISOString(),
    };
    const { data: inserted, error: insertError } = await client
      .from("usage_stats")
      .upsert(initialStats, { onConflict: "user_id", ignoreDuplicates: true })
      .select("*")
      .maybeSingle();

    if (insertError) {
      console.warn("[SupabaseUsage] Error creating initial usage_stats:", insertError.message);
      return initialStats;
    }
    return (inserted as SupabaseUsageStatsRow) || initialStats;
  }

  const row = existing as SupabaseUsageStatsRow;
  const resetMs = row.usage_reset_date ? Date.parse(row.usage_reset_date) : NaN;
  if (Number.isFinite(resetMs) && now.getTime() >= resetMs) {
    let nextReset = new Date(resetMs);
    while (nextReset.getTime() <= now.getTime()) {
      nextReset = addOneMonthClamped(nextReset);
    }
    const resetPayload = {
      ocr_used: 0,
      ai_requests_used: 0,
      usage_reset_date: nextReset.toISOString(),
    };
    const { data: updated } = await client
      .from("usage_stats")
      .update(resetPayload)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (updated) return updated as SupabaseUsageStatsRow;
    return {
      ...row,
      ...resetPayload,
    };
  }

  return row;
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
  requestedPlan: Extract<UserPlan, "PRO" | "PREMIUM">
): Promise<{
  success: boolean;
  request?: SupabaseUpgradeRequestRow;
  error?: string;
}> {
  const existing = await loadUserUpgradeRequests(client, userId);
  const existingPending = existing.find(
    (r) =>
      String(r.requested_plan).toUpperCase() === requestedPlan &&
      String(r.status).toUpperCase() === "PENDING"
  );
  if (existingPending) {
    return { success: true, request: existingPending };
  }

  const payload = {
    user_id: userId,
    requested_plan: requestedPlan,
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
}> {
  const isOcr = featureName === "OCR_SCAN";

  // Enforce plan & quota BEFORE persisting usage log or incrementing counters
  let current: SupabaseUsageStatsRow;
  try {
    const [{ data: profData }, statsRow, limits] = await Promise.all([
      client.from("profiles").select("*").eq("id", userId).maybeSingle(),
      ensureUsageStatsForUser(client, userId),
      loadSubscriptionLimits(client),
    ]);
    current = statsRow;

    const planState = computeEffectivePlanState(
      (profData as SupabaseProfileRow | null) ?? null
    );
    const activeLimits = limits[planState.effectivePlan] || DEFAULT_SUPABASE_LIMITS.BASIC;
    const limit = isOcr ? activeLimits.ocr_limit : activeLimits.ai_limit;
    const used = isOcr
      ? Number(current.ocr_used) || 0
      : Number(current.ai_requests_used) || 0;

    if (planState.effectivePlan === "BASIC" || limit <= 0) {
      return {
        logged: false,
        blocked: true,
        reason: "plan_restricted",
        updatedStats: current,
      };
    }

    if (used >= limit) {
      return {
        logged: false,
        blocked: true,
        reason: "limit_reached",
        updatedStats: current,
      };
    }
  } catch {
    current = await ensureUsageStatsForUser(client, userId);
  }

  const entry: FeatureUsageLogEntry = {
    user_id: userId,
    feature_name: featureName,
    created_at: new Date().toISOString(),
    metadata: metadata ?? null,
  };

  let logged = false;
  try {
    const { error } = await client.from("feature_usage_logs").insert(entry);
    if (!error) {
      logged = true;
    } else {
      console.warn("[SupabaseUsageLog] Insert warning:", error.message);
    }
  } catch (err) {
    console.warn("[SupabaseUsageLog] Failed inserting feature_usage_logs:", err);
  }

  try {
    const nextPatch = {
      ocr_used: (Number(current.ocr_used) || 0) + (isOcr ? 1 : 0),
      ai_requests_used: (Number(current.ai_requests_used) || 0) + (isOcr ? 0 : 1),
    };
    const { data: updated } = await client
      .from("usage_stats")
      .update(nextPatch)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();

    return {
      logged,
      updatedStats: (updated as SupabaseUsageStatsRow) || {
        ...current,
        ...nextPatch,
      },
    };
  } catch {
    return { logged, updatedStats: current };
  }
}
