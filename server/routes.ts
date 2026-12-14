import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { registerAdminRoutes } from "./adminRoutes";
import { isAdminEmail, resolveUserRole } from "../shared/adminAccess";
import {
  analyzeReceiptWithGemini,
  resolveGeminiReceiptModels,
} from "../shared/receiptOcrGemini";

function normalizeFirebaseConfig(raw: Record<string, string | undefined>) {
  const candidates = [
    raw.apiKey,
    raw.authDomain,
    raw.projectId,
    raw.storageBucket,
    raw.messagingSenderId,
    raw.appId,
    raw.oAuthClientId,
  ]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  const apiKey =
    candidates.find((v) => v.startsWith("AIza")) || raw.apiKey || "";
  const appId =
    candidates.find((v) => /^\d+:\d+:(web|ios|android):[a-zA-Z0-9]+$/.test(v)) ||
    raw.appId ||
    "";
  const authDomainCandidate =
    candidates.find((v) => v.endsWith(".firebaseapp.com") || v.endsWith(".web.app")) ||
    "";
  const storageBucketCandidate =
    candidates.find(
      (v) => v.endsWith(".firebasestorage.app") || v.endsWith(".appspot.com")
    ) || "";
  const messagingSenderId =
    candidates.find((v) => /^\d{6,20}$/.test(v)) || raw.messagingSenderId || "";
  const oAuthClientId =
    candidates.find((v) => v.endsWith(".apps.googleusercontent.com")) ||
    raw.oAuthClientId ||
    "";

  const knownSpecials = new Set(
    [
      apiKey,
      appId,
      authDomainCandidate,
      storageBucketCandidate,
      messagingSenderId,
      oAuthClientId,
    ].filter(Boolean)
  );

  const projectIdFromDomain = authDomainCandidate
    ? authDomainCandidate.replace(/\.(firebaseapp\.com|web\.app)$/, "")
    : "";
  const projectIdFromBucket = storageBucketCandidate
    ? storageBucketCandidate.replace(/\.(firebasestorage\.app|appspot\.com)$/, "")
    : "";

  const projectId =
    candidates.find((v) => !knownSpecials.has(v) && !v.includes(".")) ||
    projectIdFromDomain ||
    projectIdFromBucket ||
    raw.projectId ||
    "";

  const authDomain =
    authDomainCandidate ||
    (raw.authDomain && raw.authDomain.includes(".") ? raw.authDomain : "") ||
    (projectId ? `${projectId}.firebaseapp.com` : "");

  const storageBucket =
    storageBucketCandidate ||
    (raw.storageBucket && raw.storageBucket.includes(".")
      ? raw.storageBucket
      : "") ||
    (projectId ? `${projectId}.firebasestorage.app` : "");

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    oAuthClientId,
  };
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Enable CORS & preflight handling for all /api/* endpoints (allows external/static frontends via VITE_API_BASE_URL)
  app.use("/api", (req, res, next) => {
    const reqPath = req.path || "";
    const isAuthenticatedNamespace =
      reqPath.startsWith("/admin") ||
      reqPath.startsWith("/auth") ||
      reqPath.startsWith("/device") ||
      reqPath.startsWith("/ocr");

    if (isAuthenticatedNamespace) {
      const origin = String(req.headers.origin || "");
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
      const appUrl = String(process.env.APP_URL || "").trim();
      let allowedOrigin = false;
      if (origin) {
        try {
          const parsedOrigin = new URL(origin);
          const originHost = parsedOrigin.hostname.toLowerCase();
          const reqHostname = host.split(":")[0].toLowerCase();
          const appHostname = appUrl ? new URL(appUrl).hostname.toLowerCase() : "";
          allowedOrigin =
            originHost === "localhost" ||
            originHost === "127.0.0.1" ||
            originHost.endsWith(".run.app") ||
            originHost === "vasilvarshilov.github.io" ||
            (Boolean(appHostname) && originHost === appHostname) ||
            (Boolean(reqHostname) && originHost === reqHostname);
        } catch {
          allowedOrigin = false;
        }
      }
      if (allowedOrigin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }

    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
    if (req.method === "OPTIONS") {
      if (isAuthenticatedNamespace && req.headers.origin && !res.getHeader("Access-Control-Allow-Origin")) {
        return res.status(403).json({
          success: false,
          error: "CORS_ORIGIN_FORBIDDEN",
          errorCode: "CORS_ORIGIN_FORBIDDEN",
          message: "Origin not allowed.",
        });
      }
      return res.status(204).end();
    }
    return next();
  });

  // Sanitized health check endpoint (no model/config/request log disclosure)
  app.get("/api/ocr/health", (_req, res) => {
    return res.json({
      ok: true,
      service: "budget-force-ocr",
      status: "healthy",
    });
  });

  // Dynamic Firebase config endpoint for client runtime fallback
  app.get("/api/firebase-config", (_req, res) => {
    try {
      // 1. Try environment variables first
      if (process.env.VITE_FIREBASE_API_KEY) {
        return res.json(
          normalizeFirebaseConfig({
            apiKey: process.env.VITE_FIREBASE_API_KEY,
            authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
            projectId: process.env.VITE_FIREBASE_PROJECT_ID,
            storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
            messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
            appId: process.env.VITE_FIREBASE_APP_ID,
            oAuthClientId: process.env.VITE_FIREBASE_OAUTH_CLIENT_ID,
          })
        );
      }

      // 2. Fallback to local gitignored config file if present in dev
      const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, "utf-8");
        const parsed = JSON.parse(raw);
        return res.json(normalizeFirebaseConfig(parsed));
      }

      return res.status(404).json({ message: "Firebase configuration not found" });
    } catch (e: any) {
      return res.status(500).json({ message: "Failed to load Firebase configuration", error: e?.message });
    }
  });

  // Safe public Supabase runtime config (never exposes SUPABASE_SECRET_KEY)
  app.get("/api/supabase-config", (_req, res) => {
    const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
    const publishableKey = (
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ""
    ).trim();

    if (!url || !publishableKey) {
      return res.status(404).json({ message: "Supabase public configuration not found" });
    }

    return res.json({ url, publishableKey });
  });

  // Server-authoritative profile creation & existing-user recovery endpoint.
  // Verifies caller JWT via Supabase Auth, then uses SUPABASE_SECRET_KEY to ensure a row exists in `public.profiles`.
  app.post("/api/auth/ensure-profile", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      const accessToken = tokenMatch?.[1]?.trim();

      if (!accessToken) {
        return res.status(401).json({
          ok: false,
          code: "AUTH_REQUIRED",
          message: "Bearer access token is required.",
        });
      }

      const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
      const secretKey = (
        process.env.SUPABASE_SECRET_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        ""
      ).trim();

      if (!url || !secretKey) {
        return res.status(503).json({
          ok: false,
          code: "ADMIN_CONFIG_MISSING",
          message: "Server profile recovery service is not configured.",
        });
      }

      const adminClient = createClient(url, secretKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });

      const {
        data: { user: authUser },
        error: userError,
      } = await adminClient.auth.getUser(accessToken);

      if (userError || !authUser) {
        return res.status(401).json({
          ok: false,
          code: "INVALID_TOKEN",
          message: "Invalid or expired Supabase session.",
        });
      }

      const preferredNameRaw =
        typeof req.body?.displayName === "string"
          ? req.body.displayName.trim().slice(0, 120)
          : "";

      const identityData =
        Array.isArray(authUser.identities) && authUser.identities[0]?.identity_data
          ? (authUser.identities[0].identity_data as Record<string, unknown>)
          : {};

      const resolvedDisplayName =
        preferredNameRaw ||
        String(authUser.user_metadata?.display_name || "").trim() ||
        String(authUser.user_metadata?.full_name || "").trim() ||
        String(authUser.user_metadata?.name || "").trim() ||
        String(identityData.full_name || "").trim() ||
        String(identityData.name || "").trim() ||
        (authUser.email ? authUser.email.split("@")[0] : "") ||
        "User";

      const { data: existing, error: fetchError } = await adminClient
        .from("profiles")
        .select("*")
        .eq("id", authUser.id)
        .maybeSingle();

      if (fetchError) {
        return res.status(500).json({
          ok: false,
          code: "PROFILE_READ_FAILED",
          message: fetchError.message,
        });
      }

      const extraAdminEmails =
        process.env.ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || "";
      const bootstrapAdmin = isAdminEmail(authUser.email, extraAdminEmails);

      if (existing) {
        const needsEmail = !existing.email && Boolean(authUser.email);
        const needsName =
          !String(existing.display_name || "").trim() && Boolean(resolvedDisplayName);
        const currentRole = resolveUserRole({
          role: existing.role,
          email: existing.email || authUser.email,
          extraAllowlistRaw: extraAdminEmails,
        });
        const needsRoleHeal =
          bootstrapAdmin && String(existing.role || "").toUpperCase() !== "ADMIN";

        if (needsEmail || needsName || needsRoleHeal) {
          const patch: Record<string, unknown> = {};
          if (needsEmail) patch.email = authUser.email || null;
          if (needsName) patch.display_name = resolvedDisplayName;
          if (needsRoleHeal) patch.role = "ADMIN";

          let { data: patched, error: patchError } = await adminClient
            .from("profiles")
            .update(patch)
            .eq("id", authUser.id)
            .select("*")
            .maybeSingle();

          if (patchError && needsRoleHeal) {
            delete patch.role;
            if (Object.keys(patch).length > 0) {
              const retryRes = await adminClient
                .from("profiles")
                .update(patch)
                .eq("id", authUser.id)
                .select("*")
                .maybeSingle();
              patched = retryRes.data;
            }
          }

          return res.json({
            ok: true,
            recovered: false,
            profile: {
              ...(patched || { ...existing, ...patch }),
              role: currentRole,
            },
          });
        }

        return res.json({
          ok: true,
          recovered: false,
          profile: {
            ...existing,
            role: currentRole,
          },
        });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const assignedRole = bootstrapAdmin ? "ADMIN" : "USER";

      const insertPayload: Record<string, unknown> = {
        id: authUser.id,
        email: authUser.email || null,
        display_name: resolvedDisplayName,
        role: assignedRole,
        plan: bootstrapAdmin ? "PREMIUM" : "BASIC",
        subscription_status: "ACTIVE",
        trial_used: false,
        trial_start: null,
        trial_end: null,
        created_at: authUser.created_at || nowIso,
      };

      let { data: inserted, error: insertError } = await adminClient
        .from("profiles")
        .insert(insertPayload)
        .select("*")
        .maybeSingle();

      // Forward/backward compatibility if SQL migrations 006/009 haven't added role or trial_used yet
      if (insertError && (/role/i.test(insertError.message || "") || /trial_used/i.test(insertError.message || ""))) {
        const legacyInsertPayload = { ...insertPayload };
        if (/role/i.test(insertError.message || "")) {
          delete legacyInsertPayload.role;
        }
        if (/trial_used/i.test(insertError.message || "")) {
          delete legacyInsertPayload.trial_used;
        }
        const retryInsert = await adminClient
          .from("profiles")
          .insert(legacyInsertPayload)
          .select("*")
          .maybeSingle();
        inserted = retryInsert.data;
        insertError = retryInsert.error;
      }

      if (insertError) {
        // Handle concurrent creation (e.g. database trigger ran simultaneously)
        if (insertError.code === "23505") {
          const { data: refetch } = await adminClient
            .from("profiles")
            .select("*")
            .eq("id", authUser.id)
            .maybeSingle();
          if (refetch) {
            return res.json({
              ok: true,
              recovered: true,
              profile: {
                ...refetch,
                role: resolveUserRole({
                  role: refetch.role,
                  email: refetch.email || authUser.email,
                  extraAllowlistRaw: extraAdminEmails,
                }),
              },
            });
          }
        }
        return res.status(500).json({
          ok: false,
          code: "PROFILE_INSERT_FAILED",
          message: insertError.message,
        });
      }

      return res.json({
        ok: true,
        recovered: true,
        profile: {
          ...(inserted || insertPayload),
          role: assignedRole,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        code: "PROFILE_RECOVERY_ERROR",
        message: err?.message || "Failed to ensure user profile.",
      });
    }
  });

  // Admin Portal Phase 1 & Device Tracking APIs
  registerAdminRoutes(app);

  // Authenticated + Quota-Enforced OCR Receipt analysis endpoint
  app.post("/api/ocr/receipt", async (req, res) => {
    if (req.headers.origin && !res.getHeader("Access-Control-Allow-Origin")) {
      return res.status(403).json({
        success: false,
        error: "CORS_ORIGIN_FORBIDDEN",
        errorCode: "CORS_ORIGIN_FORBIDDEN",
        message: "Origin not allowed.",
      });
    }

    const authHeader = String(req.headers.authorization || "");
    const bearerMatch = authHeader.match(/^Bearer\s+(\S+)$/i);
    const token = bearerMatch?.[1]?.trim() || "";
    if (!token || token.length > 8192) {
      return res.status(401).json({
        success: false,
        error: "AUTH_REQUIRED",
        errorCode: "AUTH_REQUIRED",
        workerErrorCode: "AUTH_REQUIRED",
        message: "Authentication required.",
      });
    }

    const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "")
      .trim()
      .replace(/\/+$/, "");
    const publishableKey = (
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      ""
    ).trim();

    if (!supabaseUrl || !publishableKey) {
      return res.status(503).json({
        success: false,
        error: "AUTH_SERVICE_UNAVAILABLE",
        errorCode: "AUTH_SERVICE_UNAVAILABLE",
        workerErrorCode: "AUTH_SERVICE_UNAVAILABLE",
        message: "Receipt scanning service is temporarily unavailable.",
      });
    }

    // Verify JWT authentically via Supabase Auth
    try {
      const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: "GET",
        headers: {
          apikey: publishableKey,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      });
      if (userRes.status === 401 || userRes.status === 403) {
        return res.status(401).json({
          success: false,
          error: "INVALID_TOKEN",
          errorCode: "INVALID_TOKEN",
          workerErrorCode: "INVALID_TOKEN",
          message: "Invalid or expired authentication token.",
        });
      }
      if (!userRes.ok) {
        return res.status(503).json({
          success: false,
          error: "AUTH_SERVICE_UNAVAILABLE",
          errorCode: "AUTH_SERVICE_UNAVAILABLE",
          workerErrorCode: "AUTH_SERVICE_UNAVAILABLE",
          message: "Receipt scanning service is temporarily unavailable.",
        });
      }
      const verifiedUser: any = await userRes.json();
      if (!verifiedUser?.id) {
        return res.status(401).json({
          success: false,
          error: "INVALID_TOKEN",
          errorCode: "INVALID_TOKEN",
          workerErrorCode: "INVALID_TOKEN",
          message: "Invalid or expired authentication token.",
        });
      }
    } catch {
      return res.status(503).json({
        success: false,
        error: "AUTH_SERVICE_UNAVAILABLE",
        errorCode: "AUTH_SERVICE_UNAVAILABLE",
        workerErrorCode: "AUTH_SERVICE_UNAVAILABLE",
        message: "Receipt scanning service is temporarily unavailable.",
      });
    }

    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        error: "INVALID_JSON",
        errorCode: "INVALID_JSON",
        workerErrorCode: "INVALID_JSON",
        message: "Request body must be a JSON object.",
      });
    }

    const { imageBase64, mimeType, ocrText, stream } = body as Record<string, unknown>;
    const rawReqId =
      (body as Record<string, unknown>).request_id !== undefined
        ? (body as Record<string, unknown>).request_id
        : (body as Record<string, unknown>).requestId;

    let requestId = "";
    if (rawReqId !== undefined) {
      if (
        typeof rawReqId !== "string" ||
        rawReqId.trim().length < 3 ||
        rawReqId.trim().length > 128 ||
        !/^[A-Za-z0-9._:-]+$/.test(rawReqId.trim())
      ) {
        return res.status(400).json({
          success: false,
          error: "INVALID_REQUEST_ID",
          errorCode: "INVALID_REQUEST_ID",
          workerErrorCode: "INVALID_REQUEST_ID",
          message: "Invalid request_id.",
        });
      }
      requestId = rawReqId.trim();
    } else {
      requestId = `ocr_srv_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }

    const hasImage = typeof imageBase64 === "string" && imageBase64.trim().length > 0;
    const hasOcrText = typeof ocrText === "string" && ocrText.trim().length > 0;
    if (!hasImage && !hasOcrText) {
      return res.status(400).json({
        success: false,
        error: "MISSING_DATA",
        errorCode: "MISSING_DATA",
        workerErrorCode: "MISSING_DATA",
        message: "Missing receipt image or OCR text.",
      });
    }

    if (typeof imageBase64 === "string" && imageBase64.length > 5_500_000) {
      return res.status(413).json({
        success: false,
        error: "PAYLOAD_TOO_LARGE",
        errorCode: "PAYLOAD_TOO_LARGE",
        workerErrorCode: "PAYLOAD_TOO_LARGE",
        message: "Receipt image exceeds maximum allowed size.",
      });
    }

    // Atomically verify & consume 1 OCR_SCAN credit via user-scoped Supabase RPC
    let rpcResult: any = null;
    try {
      const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/check_and_consume_feature_usage`, {
        method: "POST",
        headers: {
          apikey: publishableKey,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          p_feature_name: "OCR_SCAN",
          p_consume: true,
          p_request_id: requestId,
          p_metadata: {
            request_id: requestId,
            source: "express_api",
            has_image: hasImage,
            has_ocr_text: hasOcrText,
          },
        }),
      });
      if (!rpcRes.ok) {
        return res.status(rpcRes.status === 401 ? 401 : 503).json({
          success: false,
          error: rpcRes.status === 401 ? "INVALID_TOKEN" : "QUOTA_SERVICE_UNAVAILABLE",
          errorCode: rpcRes.status === 401 ? "INVALID_TOKEN" : "QUOTA_SERVICE_UNAVAILABLE",
          workerErrorCode: rpcRes.status === 401 ? "INVALID_TOKEN" : "QUOTA_SERVICE_UNAVAILABLE",
          message: "Unable to verify OCR quota.",
        });
      }
      rpcResult = await rpcRes.json();
    } catch {
      return res.status(503).json({
        success: false,
        error: "QUOTA_SERVICE_UNAVAILABLE",
        errorCode: "QUOTA_SERVICE_UNAVAILABLE",
        workerErrorCode: "QUOTA_SERVICE_UNAVAILABLE",
        message: "Unable to verify OCR quota.",
      });
    }

    const usageMeta = {
      request_id: requestId,
      effective_entitlement: String(rpcResult?.effective_entitlement || "BASIC"),
      is_admin_unrestricted: Boolean(rpcResult?.is_admin_unrestricted),
      used: Number(rpcResult?.used ?? rpcResult?.usage_stats?.ocr_used ?? 0),
      limit: rpcResult?.limit ?? null,
      remaining: rpcResult?.remaining ?? null,
      consumed: Boolean(rpcResult?.consumed),
      refunded: false,
      usage_stats: rpcResult?.usage_stats
        ? {
            ocr_used: Number(rpcResult.usage_stats.ocr_used || 0),
            ai_requests_used: Number(rpcResult.usage_stats.ai_requests_used || 0),
            usage_reset_date: rpcResult.usage_stats.usage_reset_date ?? null,
          }
        : null,
    };

    if (!rpcResult?.allowed && !rpcResult?.is_admin_unrestricted) {
      const reason = String(rpcResult?.reason || "");
      const status =
        reason === "limit_reached"
          ? 429
          : reason.startsWith("request_already_")
          ? 409
          : 403;
      const errorCode =
        reason === "limit_reached"
          ? "LIMIT_REACHED"
          : reason.startsWith("request_already_")
          ? "REQUEST_ALREADY_PROCESSED"
          : "PLAN_RESTRICTED";
      return res.status(status).json({
        success: false,
        error: errorCode,
        errorCode,
        workerErrorCode: errorCode,
        errorCategory: "subscription_quota",
        message:
          errorCode === "LIMIT_REACHED"
            ? usageMeta.effective_entitlement === "TRIAL"
              ? "Your trial receipt scanning limit has been reached."
              : "Monthly receipt scanning limit reached."
            : "Receipt scanning is available with Plus or Premium.",
        usage: usageMeta,
      });
    }

    if (rpcResult?.idempotent_replay) {
      return res.status(409).json({
        success: false,
        error: "DUPLICATE_REQUEST_ID",
        errorCode: "DUPLICATE_REQUEST_ID",
        workerErrorCode: "DUPLICATE_REQUEST_ID",
        message: "Duplicate request_id. Please start a new scan.",
        usage: usageMeta,
      });
    }

    if (!rpcResult?.consumed) {
      return res.status(403).json({
        success: false,
        error: "QUOTA_CONSUME_FAILED",
        errorCode: "QUOTA_CONSUME_FAILED",
        workerErrorCode: "QUOTA_CONSUME_FAILED",
        message: "Unable to verify OCR quota.",
      });
    }

    const refundOnFailure = async (reason: string) => {
      try {
        const refRes = await fetch(`${supabaseUrl}/rest/v1/rpc/refund_feature_usage`, {
          method: "POST",
          headers: {
            apikey: publishableKey,
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            p_request_id: requestId,
            p_reason: reason.slice(0, 120),
            p_feature_name: "OCR_SCAN",
          }),
        });
        if (!refRes.ok) return { refunded: false };
        const refJson: any = await refRes.json();
        return {
          refunded: Boolean(refJson?.refunded),
          usage_stats: refJson?.usage_stats,
        };
      } catch {
        return { refunded: false };
      }
    };

    const acceptHeader = String(req.headers.accept || "").toLowerCase();
    const wantsStream =
      acceptHeader.includes("text/event-stream") ||
      req.query?.stream === "1" ||
      stream === true;
    const backupModels =
      process.env.GEMINI_BACKUP_MODELS || process.env.GEMINI_RECEIPT_BACKUP_MODELS;

    if (!wantsStream) {
      const result = await analyzeReceiptWithGemini({
        apiKey: process.env.GEMINI_API_KEY,
        backupModels,
        imageBase64,
        mimeType,
        ocrText,
      });
      if (Boolean((result.body as any)?.success)) {
        return res.status(200).json({
          ...(result.body as Record<string, unknown>),
          usage: usageMeta,
        });
      }
      const refundRes = await refundOnFailure(
        String((result.body as any)?.errorCode || "gemini_execution_failed")
      );
      return res.status(503).json({
        success: false,
        error: "GEMINI_UNAVAILABLE",
        errorCode: "GEMINI_UNAVAILABLE",
        workerErrorCode: "GEMINI_UNAVAILABLE",
        refunded: refundRes.refunded,
        message: "Receipt scanning service is temporarily unavailable. Please try again.",
        usage: {
          ...usageMeta,
          consumed: !refundRes.refunded,
          refunded: refundRes.refunded,
          used:
            refundRes.usage_stats?.ocr_used ??
            (refundRes.refunded ? Math.max(0, usageMeta.used - 1) : usageMeta.used),
        },
      });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const abortController = new AbortController();
    let streamClosed = false;
    res.on("close", () => {
      if (!res.writableEnded) {
        streamClosed = true;
        abortController.abort();
      }
    });

    const keepaliveInterval = setInterval(() => {
      if (!streamClosed && !res.writableEnded) {
        res.write(": keepalive\n\n");
      }
    }, 15000);

    try {
      const result = await analyzeReceiptWithGemini({
        apiKey: process.env.GEMINI_API_KEY,
        backupModels,
        imageBase64,
        mimeType,
        ocrText,
        abortSignal: abortController.signal,
        onProgress: (event) => {
          if (!streamClosed && !res.writableEnded) {
            res.write(`event: progress\ndata: ${JSON.stringify(event)}\n\n`);
          }
        },
      });

      if (Boolean((result.body as any)?.success)) {
        if (!streamClosed && !res.writableEnded) {
          res.write(
            `event: result\ndata: ${JSON.stringify({
              ...(result.body as Record<string, unknown>),
              usage: usageMeta,
            })}\n\n`
          );
          res.end();
        }
      } else {
        const refundRes = await refundOnFailure(
          String((result.body as any)?.errorCode || "gemini_execution_failed")
        );
        if (!streamClosed && !res.writableEnded) {
          res.write(
            `event: result\ndata: ${JSON.stringify({
              success: false,
              error: "GEMINI_UNAVAILABLE",
              errorCode: "GEMINI_UNAVAILABLE",
              workerErrorCode: "GEMINI_UNAVAILABLE",
              refunded: refundRes.refunded,
              message:
                "Receipt scanning service is temporarily unavailable. Please try again.",
              usage: {
                ...usageMeta,
                consumed: !refundRes.refunded,
                refunded: refundRes.refunded,
                used:
                  refundRes.usage_stats?.ocr_used ??
                  (refundRes.refunded ? Math.max(0, usageMeta.used - 1) : usageMeta.used),
              },
            })}\n\n`
          );
          res.end();
        }
      }
    } finally {
      clearInterval(keepaliveInterval);
    }
  });

  // Ensure unsupported HTTP methods on /api/ocr/receipt return JSON 405 instead of falling through to HTML catch-all
  app.all("/api/ocr/receipt", (req, res) => {
    return res.status(405).json({
      success: false,
      error: "METHOD_NOT_ALLOWED",
      errorCode: "METHOD_NOT_ALLOWED",
      errorCategory: "client_error",
      httpStatus: 405,
      fallbackReason: `Method ${req.method} not allowed on /api/ocr/receipt (POST required)`,
      message: "Use POST /api/ocr/receipt.",
    });
  });

  // Catch-all JSON 404 guard for any unmatched /api/* route so Vite/static HTML is never returned for API requests
  app.use("/api", (req, res) => {
    return res.status(404).json({
      success: false,
      error: "ROUTE_NOT_FOUND",
      errorCode: "ROUTE_NOT_FOUND",
      errorCategory: "client_error",
      httpStatus: 404,
      fallbackReason: `Route not found: ${req.method} ${req.originalUrl}`,
      message: `API route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  return httpServer;
}


