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
      reqPath.startsWith("/device");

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
            originHost.endsWith(".github.io") ||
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
      return res.status(204).end();
    }
    return next();
  });

  // Safe diagnostic endpoint to verify API reachability & GEMINI_API_KEY presence (without exposing secrets)
  app.get("/api/ocr/health", async (req, res) => {
    const backupModels =
      process.env.GEMINI_BACKUP_MODELS || process.env.GEMINI_RECEIPT_BACKUP_MODELS;
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    let discoveredModels: Array<{
      name: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
      inputTokenLimit?: number;
      outputTokenLimit?: number;
    }> | undefined;
    let discoverError: string | undefined;

    if (req.query?.discover === "1" && apiKey) {
      try {
        const listRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=100`,
          { headers: { "User-Agent": "aistudio-build" } }
        );
        const listJson: any = await listRes.json();
        if (listRes.ok && Array.isArray(listJson?.models)) {
          discoveredModels = listJson.models
            .filter((m: any) =>
              Array.isArray(m?.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes("generateContent")
            )
            .map((m: any) => ({
              name: String(m.name || "").replace(/^models\//, ""),
              displayName: m.displayName,
              supportedGenerationMethods: m.supportedGenerationMethods,
              inputTokenLimit: m.inputTokenLimit,
              outputTokenLimit: m.outputTokenLimit,
            }));
        } else {
          discoverError = listJson?.error?.message || `HTTP ${listRes.status}`;
        }
      } catch (err: any) {
        discoverError = err?.message || "Failed to query models";
      }
    }

    return res.json({
      ok: true,
      service: "receipt-ocr-gemini",
      hasApiKey: Boolean(apiKey),
      models: resolveGeminiReceiptModels(backupModels),
      ...(discoveredModels ? { discoveredModels } : {}),
      ...(discoverError ? { discoverError } : {}),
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

  // OCR Receipt analysis endpoint using shared 2-pass Gemini multi-model fallback chain + configured GEMINI_BACKUP_MODELS
  app.post("/api/ocr/receipt", async (req, res) => {
    const { imageBase64, mimeType, ocrText, stream } = req.body || {};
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
      return res.status(result.status).json(result.body);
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

      if (!streamClosed && !res.writableEnded) {
        res.write(`event: result\ndata: ${JSON.stringify(result.body)}\n\n`);
        res.end();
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


