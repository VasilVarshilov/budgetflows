import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const DEFAULT_PROTECTED_ADMIN_EMAILS = ["vasil.varshilov13@gmail.com"];
const REAUTH_MAX_AGE_SECONDS = 600; // 10 minutes
const ALLOWED_PRODUCTION_ORIGINS = [
  "https://vasilvarshilov.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function resolveOriginCheck(req: Request): {
  hasOrigin: boolean;
  allowed: boolean;
  allowOriginHeader: string;
} {
  const origin = (req.headers.get("origin") || "").trim();
  if (!origin) {
    return {
      hasOrigin: false,
      allowed: true,
      allowOriginHeader: "https://vasilvarshilov.github.io",
    };
  }

  const extraAllowed = (Deno.env.get("ALLOWED_ORIGIN") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowList = new Set([...ALLOWED_PRODUCTION_ORIGINS, ...extraAllowed]);

  let normalizedOrigin = "";
  try {
    normalizedOrigin = new URL(origin).origin;
  } catch {
    normalizedOrigin = "";
  }

  if (normalizedOrigin && allowList.has(normalizedOrigin)) {
    return {
      hasOrigin: true,
      allowed: true,
      allowOriginHeader: normalizedOrigin,
    };
  }

  return {
    hasOrigin: true,
    allowed: false,
    allowOriginHeader: "https://vasilvarshilov.github.io",
  };
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const check = resolveOriginCheck(req);
  return {
    "Access-Control-Allow-Origin": check.allowOriginHeader,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, x-client-info, apikey",
    Vary: "Origin",
  };
}

function jsonResponse(
  req: Request,
  status: number,
  payload: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function parseJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = atob(padded);
    return JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isProtectedAdminEmail(email: string | null | undefined): boolean {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean) return false;
  const extraEnv = (Deno.env.get("ADMIN_EMAILS") || "")
    .split(/[,\n;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const combined = new Set([...DEFAULT_PROTECTED_ADMIN_EMAILS, ...extraEnv]);
  return combined.has(clean);
}

function resolveUserIdentities(user: {
  app_metadata?: Record<string, unknown>;
  identities?: Array<{ provider?: string }>;
}): {
  primaryProvider: "google" | "email";
  hasGoogleIdentity: boolean;
  hasEmailIdentity: boolean;
} {
  const provider = String(user.app_metadata?.provider || "").toLowerCase();
  const providers = Array.isArray(user.app_metadata?.providers)
    ? (user.app_metadata!.providers as unknown[]).map((p) => String(p).toLowerCase())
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

  return {
    primaryProvider: hasGoogleIdentity ? "google" : "email",
    hasGoogleIdentity,
    hasEmailIdentity,
  };
}

function isFreshGoogleInteractiveReauth(
  user: { last_sign_in_at?: string | null },
  accessToken: string,
  nowSec: number
): boolean {
  const lastSignInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
  if (!Number.isFinite(lastSignInMs)) {
    return false;
  }

  const lastSignInSec = Math.floor(lastSignInMs / 1000);
  const lastSignInAgeSec = nowSec - lastSignInSec;
  if (lastSignInAgeSec > REAUTH_MAX_AGE_SECONDS || lastSignInAgeSec < -60) {
    return false;
  }

  // Never trust JWT `iat` (token refresh mints a fresh `iat` on an old session).
  // Additionally verify interactive `amr` / `auth_time` claims when present in the JWT.
  const jwtPayload = parseJwtPayload(accessToken);
  if (!jwtPayload) {
    return false;
  }

  if (typeof jwtPayload.auth_time === "number") {
    const authTimeAge = nowSec - jwtPayload.auth_time;
    if (authTimeAge > REAUTH_MAX_AGE_SECONDS || authTimeAge < -60) {
      return false;
    }
  }

  if (Array.isArray(jwtPayload.amr) && jwtPayload.amr.length > 0) {
    const freshOAuthEntry = jwtPayload.amr.some((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const method = String((entry as { method?: unknown }).method || "").toLowerCase();
      const ts = Number((entry as { timestamp?: unknown }).timestamp);
      if (method !== "oauth" || !Number.isFinite(ts) || ts <= 0) {
        return false;
      }
      const ageSec = nowSec - ts;
      return ageSec <= REAUTH_MAX_AGE_SECONDS && ageSec >= -60;
    });

    if (!freshOAuthEntry) {
      return false;
    }
  }

  return true;
}

async function purgeUserStorageAcrossAllBuckets(
  adminClient: any,
  userId: string
): Promise<{ ok: boolean; deletedFiles: number; error?: string }> {
  const { data: buckets, error: bucketsError } = await adminClient.storage.listBuckets();
  if (bucketsError) {
    return {
      ok: false,
      deletedFiles: 0,
      error: bucketsError.message || "Failed to list Supabase Storage buckets.",
    };
  }

  if (!Array.isArray(buckets) || buckets.length === 0) {
    return { ok: true, deletedFiles: 0 };
  }

  let deletedFiles = 0;
  const pageSize = 100;

  for (const bucket of buckets) {
    const bucketName = String(bucket?.name || "").trim();
    if (!bucketName) continue;

    const queue: string[] = [userId];
    const visitedPrefixes = new Set<string>();

    while (queue.length > 0) {
      const currentPrefix = queue.shift()!;
      if (!currentPrefix.startsWith(userId) || visitedPrefixes.has(currentPrefix)) {
        continue;
      }
      visitedPrefixes.add(currentPrefix);

      let offset = 0;
      while (true) {
        const { data: objects, error: listErr } = await adminClient.storage
          .from(bucketName)
          .list(currentPrefix, { limit: pageSize, offset });

        if (listErr) {
          return {
            ok: false,
            deletedFiles,
            error: `Failed listing storage bucket "${bucketName}" (${currentPrefix}): ${listErr.message}`,
          };
        }

        if (!Array.isArray(objects) || objects.length === 0) {
          break;
        }

        const filePaths: string[] = [];
        for (const obj of objects) {
          const itemName = String(obj?.name || "").trim();
          if (!itemName) continue;
          const fullPath = `${currentPrefix}/${itemName}`;
          if (!fullPath.startsWith(`${userId}/`)) continue;

          // Supabase Storage folders have `id === null`; files have non-null `id`
          if (obj.id === null || obj.id === undefined) {
            if (!visitedPrefixes.has(fullPath)) {
              queue.push(fullPath);
            }
          } else {
            filePaths.push(fullPath);
          }
        }

        if (filePaths.length > 0) {
          const { error: removeErr } = await adminClient.storage
            .from(bucketName)
            .remove(filePaths);
          if (removeErr) {
            return {
              ok: false,
              deletedFiles,
              error: `Failed removing storage objects from "${bucketName}": ${removeErr.message}`,
            };
          }
          deletedFiles += filePaths.length;
        }

        if (objects.length < pageSize) {
          break;
        }

        // If any entries in this page were folders (not deleted), advance offset to read remaining entries
        const folderCount = objects.length - filePaths.length;
        if (folderCount > 0) {
          offset += folderCount;
        }
      }
    }

    // Verify no user-owned objects remain under user prefix in this bucket
    const { data: remaining, error: verifyErr } = await adminClient.storage
      .from(bucketName)
      .list(userId, { limit: 10, offset: 0 });

    if (verifyErr) {
      return {
        ok: false,
        deletedFiles,
        error: `Failed verifying storage cleanup for "${bucketName}": ${verifyErr.message}`,
      };
    }

    if (Array.isArray(remaining) && remaining.length > 0) {
      return {
        ok: false,
        deletedFiles,
        error: `Storage cleanup verification failed: residual objects remain in "${bucketName}".`,
      };
    }
  }

  return { ok: true, deletedFiles };
}

Deno.serve(async (req: Request) => {
  const originCheck = resolveOriginCheck(req);

  if (req.method === "OPTIONS") {
    if (originCheck.hasOrigin && !originCheck.allowed) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "CORS_ORIGIN_FORBIDDEN",
        error: "Origin not allowed.",
      });
    }
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (originCheck.hasOrigin && !originCheck.allowed) {
    return jsonResponse(req, 403, {
      ok: false,
      code: "CORS_ORIGIN_FORBIDDEN",
      error: "Origin not allowed.",
    });
  }

  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      ok: false,
      code: "METHOD_NOT_ALLOWED",
      error: "Only POST requests are supported.",
    });
  }

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
  const serviceRoleKey = (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SUPABASE_SECRET_KEY") ||
    ""
  ).trim();
  const anonKey = (
    Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
    ""
  ).trim();

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(req, 503, {
      ok: false,
      code: "SERVER_NOT_CONFIGURED",
      error: "Account deletion backend is missing required Supabase configuration.",
    });
  }

  const authHeader = req.headers.get("Authorization") || "";
  const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = tokenMatch?.[1]?.trim();

  if (!accessToken) {
    return jsonResponse(req, 401, {
      ok: false,
      code: "AUTH_REQUIRED",
      error: "Authenticated Bearer session token is required.",
    });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const {
    data: { user },
    error: getUserError,
  } = await adminClient.auth.getUser(accessToken);

  if (getUserError || !user) {
    return jsonResponse(req, 401, {
      ok: false,
      code: "INVALID_SESSION",
      error: "Invalid or expired user session.",
    });
  }

  // Parse request body strictly
  let body: {
    confirmationText?: string;
    acknowledgedIrreversible?: boolean;
    currentPassword?: string;
    reauthMethod?: "google" | "password";
    userId?: unknown;
    targetUserId?: unknown;
    target_user_id?: unknown;
    id?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonResponse(req, 400, {
      ok: false,
      code: "INVALID_BODY",
      error: "Invalid JSON request body.",
    });
  }

  if (
    body?.userId !== undefined ||
    body?.targetUserId !== undefined ||
    body?.target_user_id !== undefined ||
    body?.id !== undefined
  ) {
    return jsonResponse(req, 403, {
      ok: false,
      code: "CROSS_USER_TARGET_FORBIDDEN",
      error: "Target user IDs may not be specified; deletion applies strictly to the authenticated caller.",
    });
  }

  if (body?.acknowledgedIrreversible !== true) {
    return jsonResponse(req, 400, {
      ok: false,
      code: "ACKNOWLEDGEMENT_REQUIRED",
      error: "Explicit acknowledgement of irreversible deletion is required.",
    });
  }

  if (String(body?.confirmationText || "").trim() !== "DELETE") {
    return jsonResponse(req, 400, {
      ok: false,
      code: "CONFIRMATION_REQUIRED",
      error: "You must type DELETE to confirm permanent account removal.",
    });
  }

  // Check administrator account protection BEFORE modifying or deleting anything
  const { data: profileRow } = await adminClient
    .from("profiles")
    .select("role, email")
    .eq("id", user.id)
    .maybeSingle();

  const profileRole = String(profileRow?.role || "USER").trim().toUpperCase();
  if (
    profileRole === "ADMIN" ||
    isProtectedAdminEmail(user.email) ||
    isProtectedAdminEmail(profileRow?.email as string | undefined)
  ) {
    return jsonResponse(req, 403, {
      ok: false,
      code: "ADMIN_ACCOUNT_PROTECTED",
      error: "Administrator accounts are protected and cannot be self-deleted.",
    });
  }

  // Determine & enforce interactive reauthentication
  const identities = resolveUserIdentities(user);
  const requestedMethodRaw =
    typeof body?.reauthMethod === "string"
      ? body.reauthMethod.trim().toLowerCase()
      : "";

  let verificationMethod: "google" | "password";
  if (requestedMethodRaw === "google") {
    if (!identities.hasGoogleIdentity) {
      return jsonResponse(req, 400, {
        ok: false,
        code: "INVALID_REAUTH_METHOD",
        error: "Google re-verification is not enabled for this account.",
      });
    }
    verificationMethod = "google";
  } else if (requestedMethodRaw === "password") {
    verificationMethod = "password";
  } else if (typeof body?.currentPassword === "string" && body.currentPassword.length > 0) {
    verificationMethod = "password";
  } else {
    verificationMethod = identities.hasGoogleIdentity ? "google" : "password";
  }

  if (verificationMethod === "google") {
    const nowSec = Math.floor(Date.now() / 1000);
    if (!isFreshGoogleInteractiveReauth(user, accessToken, nowSec)) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "REAUTH_REQUIRED",
        error:
          "Please re-verify your identity with Google within the last 10 minutes before deleting your account.",
      });
    }
  } else {
    const currentPassword = String(body?.currentPassword || "");
    if (!currentPassword) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "PASSWORD_REQUIRED",
        error: "Current password is required to delete your account.",
      });
    }
    if (!user.email) {
      return jsonResponse(req, 400, {
        ok: false,
        code: "EMAIL_MISSING",
        error: "Account email address could not be verified.",
      });
    }

    const { data: rateCheck, error: rateCheckErr } = await adminClient.rpc(
      "service_check_and_record_reauth_attempt",
      {
        p_target_user_id: user.id,
        p_action: "check",
      }
    );

    if (rateCheckErr) {
      return jsonResponse(req, 500, {
        ok: false,
        code: "REAUTH_CHECK_FAILED",
        error: rateCheckErr.message || "Unable to verify reauthentication rate limit.",
      });
    }

    if (rateCheck && (rateCheck.locked || rateCheck.allowed === false)) {
      return jsonResponse(req, 429, {
        ok: false,
        code: "REAUTH_RATE_LIMITED",
        retryAfterSeconds: Number(rateCheck.retry_after_seconds) || 900,
        error: "Too many incorrect password attempts. Please wait 15 minutes before trying again.",
      });
    }

    const verifyClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    const { data: verifyData, error: verifyErr } =
      await verifyClient.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });

    if (verifyErr || !verifyData?.user || verifyData.user.id !== user.id) {
      const { data: failureResult } = await adminClient.rpc(
        "service_check_and_record_reauth_attempt",
        {
          p_target_user_id: user.id,
          p_action: "record_failure",
        }
      );

      if (failureResult?.locked) {
        return jsonResponse(req, 429, {
          ok: false,
          code: "REAUTH_RATE_LIMITED",
          retryAfterSeconds: Number(failureResult.retry_after_seconds) || 900,
          error: "Too many incorrect password attempts. Please wait 15 minutes before trying again.",
        });
      }

      return jsonResponse(req, 403, {
        ok: false,
        code: "INVALID_PASSWORD",
        error: "Current password verification failed.",
      });
    }

    await adminClient.rpc("service_check_and_record_reauth_attempt", {
      p_target_user_id: user.id,
      p_action: "clear",
    });
  }

  const normalizedAuthMethod =
    verificationMethod === "google" ? "google" : identities.hasGoogleIdentity ? "google" : "email";

  // Step 1: Enter durable deletion lock state (DELETION_PENDING -> DELETING)
  const { error: beginErr } = await adminClient.rpc("service_begin_account_deletion", {
    p_target_user_id: user.id,
    p_auth_method: normalizedAuthMethod,
  });

  if (beginErr) {
    const msg = beginErr.message || "Unable to initiate account deletion.";
    if (/ADMIN_ACCOUNT_PROTECTED/i.test(msg)) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "ADMIN_ACCOUNT_PROTECTED",
        error: "Administrator accounts are protected and cannot be deleted.",
      });
    }
    return jsonResponse(req, 500, {
      ok: false,
      code: "DELETION_INIT_FAILED",
      error: msg,
    });
  }

  // Step 2: Purge all user-scoped Supabase Storage objects cleanly before removing DB rows
  const storagePurge = await purgeUserStorageAcrossAllBuckets(adminClient, user.id);
  if (!storagePurge.ok) {
    await adminClient.rpc("service_mark_account_deletion_failed", {
      p_target_user_id: user.id,
      p_error: storagePurge.error || "Storage cleanup failed.",
    });
    return jsonResponse(req, 500, {
      ok: false,
      code: "STORAGE_DELETION_FAILED",
      error: storagePurge.error || "Failed to clean up user storage files.",
    });
  }

  // Step 3: Revoke active user Auth sessions globally before erasing DB/Auth state
  try {
    await adminClient.auth.admin.signOut(accessToken, "global");
  } catch {
    // Non-fatal if session already rotated
  }

  // Step 4: Atomically delete all user database records & profile and write keyed tombstone
  const { data: rpcResult, error: rpcError } = await adminClient.rpc(
    "service_delete_user_account_data",
    {
      p_target_user_id: user.id,
      p_auth_method: normalizedAuthMethod,
    }
  );

  if (rpcError) {
    const msg = rpcError.message || "Failed to purge account database records.";
    await adminClient.rpc("service_mark_account_deletion_failed", {
      p_target_user_id: user.id,
      p_error: msg,
    });

    if (/ADMIN_ACCOUNT_PROTECTED/i.test(msg)) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "ADMIN_ACCOUNT_PROTECTED",
        error: "Administrator accounts are protected and cannot be deleted.",
      });
    }
    return jsonResponse(req, 500, {
      ok: false,
      code: "DATA_DELETION_FAILED",
      error: msg,
    });
  }

  // Step 5: Permanently remove user from Supabase Auth
  const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(user.id);
  const authAlreadyDeleted = Boolean(
    deleteAuthErr &&
      (/user not found|not.?found|does not exist/i.test(deleteAuthErr.message || "") ||
        (deleteAuthErr as { status?: number }).status === 404)
  );

  if (deleteAuthErr && !authAlreadyDeleted) {
    const errMsg = deleteAuthErr.message || "Failed to remove user authentication record.";
    await adminClient.rpc("service_mark_account_deletion_failed", {
      p_target_user_id: user.id,
      p_error: errMsg,
    });
    return jsonResponse(req, 500, {
      ok: false,
      code: "AUTH_DELETION_FAILED",
      error: errMsg,
    });
  }

  // Step 6: Clear deletion state request row (zero residual user_id PII rows remain)
  await adminClient.rpc("service_finalize_account_deletion", {
    p_target_user_id: user.id,
  });

  return jsonResponse(req, 200, {
    ok: true,
    code: "ACCOUNT_DELETED",
    deletedAt: new Date().toISOString(),
    storageDeletedCount: storagePurge.deletedFiles,
    summary: rpcResult,
  });
});
