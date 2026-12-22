import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const DEFAULT_PROTECTED_ADMIN_EMAILS = ["vasil.varshilov13@gmail.com"];
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, Accept, x-client-info, apikey",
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

function normalizeEmail(email: unknown): string {
  return String(email || "").trim().toLowerCase();
}

function isProtectedAdminEmail(email: string | null | undefined): boolean {
  const clean = normalizeEmail(email);
  if (!clean) return false;
  const extraEnv = (Deno.env.get("ADMIN_EMAILS") || "")
    .split(/[,\n;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const combined = new Set([...DEFAULT_PROTECTED_ADMIN_EMAILS, ...extraEnv]);
  return combined.has(clean);
}

function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function isNotFoundAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const rec = error as { message?: string; status?: number; code?: string };
  return (
    rec.status === 404 ||
    rec.code === "user_not_found" ||
    /user not found|not.?found|does not exist/i.test(String(rec.message || ""))
  );
}

/**
 * Purges all user-scoped Supabase Storage objects under `{targetUserId}/...`
 * across every storage bucket using two-phase read-only traversal followed by
 * batched removal and post-delete verification (prevents delete-while-paginating
 * skips, prefix confusion, path traversal, and infinite loops).
 */
async function purgeUserStorageAcrossAllBuckets(
  adminClient: any,
  userId: string
): Promise<{ ok: boolean; deletedFiles: number; error?: string }> {
  const { data: buckets, error: bucketsError } =
    await adminClient.storage.listBuckets();
  if (bucketsError) {
    return {
      ok: false,
      deletedFiles: 0,
      error: "Failed to list storage buckets.",
    };
  }

  if (!Array.isArray(buckets) || buckets.length === 0) {
    return { ok: true, deletedFiles: 0 };
  }

  let deletedFiles = 0;
  const pageSize = 100;
  const deleteBatchSize = 100;
  const maxPrefixesPerBucket = 500;
  const maxPagesPerPrefix = 1000;
  const userPrefixBoundary = `${userId}/`;

  const isWithinUserScope = (prefix: string): boolean =>
    prefix === userId || prefix.startsWith(userPrefixBoundary);

  const isSafeEntryName = (name: string): boolean =>
    Boolean(name) &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes("\\");

  for (const bucket of buckets) {
    const bucketName = String(bucket?.name || "").trim();
    if (!bucketName) continue;

    // Phase 1: strictly read-only BFS traversal + pagination
    const queue: string[] = [userId];
    const visitedPrefixes = new Set<string>();
    const collectedFiles = new Set<string>();

    while (queue.length > 0) {
      const currentPrefix = queue.shift()!;
      if (!isWithinUserScope(currentPrefix) || visitedPrefixes.has(currentPrefix)) {
        continue;
      }
      if (visitedPrefixes.size >= maxPrefixesPerBucket) {
        return {
          ok: false,
          deletedFiles,
          error: "Storage directory traversal exceeded safety limit.",
        };
      }
      visitedPrefixes.add(currentPrefix);

      let offset = 0;
      let pagesRead = 0;
      while (true) {
        if (pagesRead >= maxPagesPerPrefix) {
          return {
            ok: false,
            deletedFiles,
            error: "Storage pagination exceeded safety limit.",
          };
        }
        pagesRead += 1;

        const { data: objects, error: listErr } = await adminClient.storage
          .from(bucketName)
          .list(currentPrefix, { limit: pageSize, offset });

        if (listErr) {
          return {
            ok: false,
            deletedFiles,
            error: "Failed listing storage objects.",
          };
        }

        if (!Array.isArray(objects) || objects.length === 0) {
          break;
        }

        let addedNewEntry = false;
        for (const obj of objects) {
          const itemName = String(obj?.name || "").trim();
          if (!isSafeEntryName(itemName)) {
            continue;
          }
          const fullPath = `${currentPrefix}/${itemName}`;
          if (!fullPath.startsWith(userPrefixBoundary)) {
            continue;
          }

          if (obj.id === null || obj.id === undefined) {
            if (!visitedPrefixes.has(fullPath) && !queue.includes(fullPath)) {
              queue.push(fullPath);
              addedNewEntry = true;
            }
          } else if (!collectedFiles.has(fullPath)) {
            collectedFiles.add(fullPath);
            addedNewEntry = true;
          }
        }

        if (objects.length < pageSize) {
          break;
        }

        if (!addedNewEntry) {
          return {
            ok: false,
            deletedFiles,
            error: "Storage pagination did not advance.",
          };
        }

        offset += objects.length;
      }
    }

    // Phase 2: remove strictly user-scoped collected files in deterministic batches
    const filesToDelete = Array.from(collectedFiles).filter((p) =>
      p.startsWith(userPrefixBoundary)
    );
    for (let i = 0; i < filesToDelete.length; i += deleteBatchSize) {
      const batch = filesToDelete.slice(i, i + deleteBatchSize);
      const { error: removeErr } = await adminClient.storage
        .from(bucketName)
        .remove(batch);
      if (removeErr) {
        return {
          ok: false,
          deletedFiles,
          error: "Failed removing storage objects.",
        };
      }
      deletedFiles += batch.length;
    }

    // Phase 3: verify no residual user files remain under root or discovered folders
    const prefixesToVerify = Array.from(visitedPrefixes);
    for (const prefix of prefixesToVerify) {
      const { data: remaining, error: verifyErr } = await adminClient.storage
        .from(bucketName)
        .list(prefix, { limit: 10, offset: 0 });

      if (verifyErr) {
        return {
          ok: false,
          deletedFiles,
          error: "Failed verifying storage cleanup.",
        };
      }

      if (Array.isArray(remaining) && remaining.length > 0) {
        const hasResidualObject = remaining.some((entry) => {
          const name = String(entry?.name || "").trim();
          return isSafeEntryName(name);
        });
        if (hasResidualObject) {
          return {
            ok: false,
            deletedFiles,
            error: "Residual storage objects remained after cleanup.",
          };
        }
      }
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
  const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") || "").trim();

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(req, 503, {
      ok: false,
      code: "SERVER_NOT_CONFIGURED",
      error: "Admin user deletion service is not configured.",
    });
  }

  // 1. Require and verify caller JWT server-side (never trust frontend flags or request body claims).
  const authHeader = (req.headers.get("Authorization") || "").trim();
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse(req, 401, {
      ok: false,
      code: "AUTH_REQUIRED",
      error: "Authentication token is required.",
    });
  }

  const accessToken = authHeader.slice(7).trim();
  if (!accessToken) {
    return jsonResponse(req, 401, {
      ok: false,
      code: "AUTH_REQUIRED",
      error: "Authentication token is empty.",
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
    data: { user: caller },
    error: callerAuthErr,
  } = await adminClient.auth.getUser(accessToken);

  if (callerAuthErr || !caller || !caller.id) {
    return jsonResponse(req, 401, {
      ok: false,
      code: "INVALID_SESSION",
      error: "Invalid or expired user session.",
    });
  }

  // 2. Verify caller holds ADMIN privilege server-side.
  //    Strictly trust `profiles.role` (protected server-side) OR verified `auth.users.email`
  //    (`email_confirmed_at` present). NEVER trust user-mutable `profiles.email` to grant admin access.
  const { data: callerProfile, error: callerProfileErr } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", caller.id)
    .maybeSingle();

  if (callerProfileErr) {
    return jsonResponse(req, 500, {
      ok: false,
      code: "ADMIN_CHECK_FAILED",
      error: "Unable to verify administrator privileges.",
    });
  }

  const callerRole = String(callerProfile?.role || "USER").trim().toUpperCase();
  const callerEmailConfirmed = Boolean(
    (caller as { email_confirmed_at?: string | null; confirmed_at?: string | null })
      .email_confirmed_at ||
      (caller as { email_confirmed_at?: string | null; confirmed_at?: string | null })
        .confirmed_at
  );
  const callerIsAdmin =
    callerRole === "ADMIN" ||
    (callerEmailConfirmed && isProtectedAdminEmail(caller.email));

  if (!callerIsAdmin) {
    return jsonResponse(req, 403, {
      ok: false,
      code: "FORBIDDEN_ADMIN_REQUIRED",
      error: "Administrator privileges are required.",
    });
  }

  // 3. Parse and validate request payload strictly.
  let body: {
    targetUserId?: unknown;
    confirmEmail?: unknown;
  } = {};
  try {
    body = (await req.json()) as {
      targetUserId?: unknown;
      confirmEmail?: unknown;
    };
  } catch {
    return jsonResponse(req, 400, {
      ok: false,
      code: "INVALID_JSON",
      error: "Request body must be valid JSON.",
    });
  }

  const targetUserId = String(body?.targetUserId || "").trim();
  const confirmEmail = String(body?.confirmEmail || "").trim();

  if (!targetUserId || !isValidUuid(targetUserId)) {
    return jsonResponse(req, 400, {
      ok: false,
      code: "INVALID_TARGET_USER_ID",
      error: "A valid target user ID is required.",
    });
  }

  // 4. Reject self-deletion.
  if (targetUserId.toLowerCase() === caller.id.toLowerCase()) {
    return jsonResponse(req, 403, {
      ok: false,
      code: "SELF_DELETION_FORBIDDEN",
      error: "Administrators cannot delete their own account from the Admin Panel.",
    });
  }

  // 5. Verify target user exists in Supabase Auth.
  const { data: targetLookup, error: targetLookupErr } =
    await adminClient.auth.admin.getUserById(targetUserId);

  if (targetLookupErr) {
    if (isNotFoundAuthError(targetLookupErr)) {
      return jsonResponse(req, 404, {
        ok: false,
        code: "USER_NOT_FOUND",
        error: "Target user account was not found.",
      });
    }
    return jsonResponse(req, 500, {
      ok: false,
      code: "TARGET_LOOKUP_FAILED",
      error: "Unable to verify the target user account.",
    });
  }

  const targetUser = targetLookup?.user ?? null;
  if (!targetUser || !targetUser.id) {
    return jsonResponse(req, 404, {
      ok: false,
      code: "USER_NOT_FOUND",
      error: "Target user account was not found.",
    });
  }

  // 6. Verify target account is NOT an admin or protected primary admin account.
  const { data: targetProfile, error: targetProfileErr } = await adminClient
    .from("profiles")
    .select("role, email")
    .eq("id", targetUser.id)
    .maybeSingle();

  if (targetProfileErr) {
    return jsonResponse(req, 500, {
      ok: false,
      code: "TARGET_PROFILE_CHECK_FAILED",
      error: "Unable to verify target account protection status.",
    });
  }

  const targetRole = String(targetProfile?.role || "USER").trim().toUpperCase();
  if (
    targetRole === "ADMIN" ||
    isProtectedAdminEmail(targetUser.email) ||
    isProtectedAdminEmail(targetProfile?.email)
  ) {
    return jsonResponse(req, 403, {
      ok: false,
      code: "ADMIN_ACCOUNT_PROTECTED",
      error: "Administrator accounts are protected and cannot be deleted.",
    });
  }

  // 7. Require exact email confirmation matching the target user's authoritative auth.users email.
  //    Never fall back to user-mutable `profiles.email`.
  const authoritativeTargetEmail = String(targetUser.email || "").trim();
  if (
    !authoritativeTargetEmail ||
    !confirmEmail ||
    normalizeEmail(confirmEmail) !== normalizeEmail(authoritativeTargetEmail)
  ) {
    return jsonResponse(req, 400, {
      ok: false,
      code: "CONFIRMATION_EMAIL_MISMATCH",
      error: "Entered email does not match the target user account.",
    });
  }

  // 8. Reuse existing verified deletion RPCs & storage purge pipeline.
  // Never call signOut() with the admin caller's accessToken!
  const authMethodTag = "admin_panel";

  const { error: beginErr } = await adminClient.rpc(
    "service_begin_account_deletion",
    {
      p_target_user_id: targetUser.id,
      p_auth_method: authMethodTag,
    }
  );

  if (beginErr) {
    if (/ADMIN_ACCOUNT_PROTECTED/i.test(String(beginErr.message || ""))) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "ADMIN_ACCOUNT_PROTECTED",
        error: "Administrator accounts are protected and cannot be deleted.",
      });
    }
    return jsonResponse(req, 500, {
      ok: false,
      code: "DELETION_INIT_FAILED",
      error: "Failed to initiate account deletion.",
    });
  }

  const storagePurge = await purgeUserStorageAcrossAllBuckets(
    adminClient,
    targetUser.id
  );
  if (!storagePurge.ok) {
    await adminClient.rpc("service_mark_account_deletion_failed", {
      p_target_user_id: targetUser.id,
      p_error: "STORAGE_DELETION_FAILED",
    });
    return jsonResponse(req, 500, {
      ok: false,
      code: "STORAGE_DELETION_FAILED",
      error: "Failed to clean up user storage files. Account remains locked for retry.",
    });
  }

  const { error: rpcError } = await adminClient.rpc(
    "service_delete_user_account_data",
    {
      p_target_user_id: targetUser.id,
      p_auth_method: authMethodTag,
    }
  );

  if (rpcError) {
    await adminClient.rpc("service_mark_account_deletion_failed", {
      p_target_user_id: targetUser.id,
      p_error: "DATA_DELETION_FAILED",
    });

    if (/ADMIN_ACCOUNT_PROTECTED/i.test(String(rpcError.message || ""))) {
      return jsonResponse(req, 403, {
        ok: false,
        code: "ADMIN_ACCOUNT_PROTECTED",
        error: "Administrator accounts are protected and cannot be deleted.",
      });
    }
    return jsonResponse(req, 500, {
      ok: false,
      code: "DATA_DELETION_FAILED",
      error: "Failed to delete user database records. Account remains locked for retry.",
    });
  }

  // Deleting the target auth user immediately revokes all sessions/refresh tokens for that user.
  const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(
    targetUser.id
  );
  const authAlreadyDeleted = isNotFoundAuthError(deleteAuthErr);

  if (deleteAuthErr && !authAlreadyDeleted) {
    await adminClient.rpc("service_mark_account_deletion_failed", {
      p_target_user_id: targetUser.id,
      p_error: "AUTH_DELETION_FAILED",
    });
    return jsonResponse(req, 500, {
      ok: false,
      code: "AUTH_DELETION_FAILED",
      error: "Failed to remove user authentication record. Account remains locked for retry.",
    });
  }

  const markFailedSafely = async (stageCode: string) => {
    try {
      await adminClient.rpc("service_mark_account_deletion_failed", {
        p_target_user_id: targetUser.id,
        p_error: stageCode,
      });
    } catch {
      // Preserve primary stage error response if status update also fails.
    }
  };

  // Step 5: Finalize deletion request record and verify success.
  // Note: `account_deletion_requests` has no FK to `auth.users`, so this runs after deleteUser().
  const { data: finalizeData, error: finalizeErr } = await adminClient.rpc(
    "service_finalize_account_deletion",
    {
      p_target_user_id: targetUser.id,
    }
  );

  const finalizeFailed =
    Boolean(finalizeErr) ||
    Boolean(
      finalizeData &&
        typeof finalizeData === "object" &&
        (finalizeData as { ok?: boolean }).ok === false
    );

  if (finalizeFailed) {
    await markFailedSafely("FINALIZATION_FAILED");

    try {
      await adminClient.from("admin_audit_logs").insert({
        admin_user_id: caller.id,
        admin_email: normalizeEmail(caller.email) || "admin",
        action: "MANUAL_MODIFICATION",
        target_user_id: null,
        target_email: null,
        previous_value: null,
        new_value: null,
        details: {
          original_action: "ADMIN_DELETE_USER_FINALIZATION_FAILED",
          source: "admin_panel",
          storage_deleted_count: storagePurge.deletedFiles,
          attempted_at: new Date().toISOString(),
        },
      });
    } catch {
      // Non-fatal audit failure must not mask finalization error.
    }

    return jsonResponse(req, 500, {
      ok: false,
      code: "FINALIZATION_FAILED",
      authDeleted: true,
      dataDeleted: true,
      storageDeletedCount: storagePurge.deletedFiles,
      error:
        "Account data and authentication were removed, but deletion finalization failed. Verify account status before retrying.",
    });
  }

  const deletedAt = new Date().toISOString();

  // Best-effort anonymized admin audit log entry (zero deleted-user PII retained).
  try {
    await adminClient.from("admin_audit_logs").insert({
      admin_user_id: caller.id,
      admin_email: normalizeEmail(caller.email) || "admin",
      action: "MANUAL_MODIFICATION",
      target_user_id: null,
      target_email: null,
      previous_value: null,
      new_value: null,
      details: {
        original_action: "ADMIN_DELETE_USER",
        source: "admin_panel",
        storage_deleted_count: storagePurge.deletedFiles,
        deleted_at: deletedAt,
      },
    });
  } catch {
    // Non-fatal: never fail a completed erasure response due to optional audit write.
  }

  return jsonResponse(req, 200, {
    ok: true,
    code: "USER_DELETED",
    deletedAt,
    storageDeletedCount: storagePurge.deletedFiles,
  });
});
