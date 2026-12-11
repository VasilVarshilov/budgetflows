import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

let cachedConfig: SupabasePublicConfig | null = null;
let supabaseClientInstance: SupabaseClient | null = null;
let configLoadPromise: Promise<SupabasePublicConfig | null> | null = null;

function readEnvSupabaseConfig(): SupabasePublicConfig | null {
  try {
    const url = String(import.meta.env.VITE_SUPABASE_URL || "").trim();
    const publishableKey = String(
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
        import.meta.env.VITE_SUPABASE_ANON_KEY ||
        ""
    ).trim();

    if (url && publishableKey) {
      return { url, publishableKey };
    }
  } catch {
    // ignore non-Vite test contexts
  }
  return null;
}

export function isSupabaseConfigured(): boolean {
  if (cachedConfig) return true;
  const fromEnv = readEnvSupabaseConfig();
  if (fromEnv) {
    cachedConfig = fromEnv;
    return true;
  }
  return false;
}

export async function loadSupabaseConfigAsync(): Promise<SupabasePublicConfig | null> {
  if (cachedConfig) return cachedConfig;

  const fromEnv = readEnvSupabaseConfig();
  if (fromEnv) {
    cachedConfig = fromEnv;
    return cachedConfig;
  }

  if (typeof window === "undefined") return null;

  if (!configLoadPromise) {
    configLoadPromise = (async () => {
      try {
        const res = await fetch("/api/supabase-config", {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return null;
        const data = await res.json();
        const url = String(data?.url || "").trim();
        const publishableKey = String(data?.publishableKey || "").trim();
        if (url && publishableKey) {
          cachedConfig = { url, publishableKey };
          return cachedConfig;
        }
      } catch {
        // Fallback silently when running offline/static without runtime server config
      }
      return null;
    })();
  }

  return configLoadPromise;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (supabaseClientInstance) return supabaseClientInstance;

  if (!cachedConfig) {
    cachedConfig = readEnvSupabaseConfig();
  }
  if (!cachedConfig) return null;

  supabaseClientInstance = createClient(cachedConfig.url, cachedConfig.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: "budgetflows_supabase_auth",
    },
  });

  return supabaseClientInstance;
}

export async function getSupabaseClientAsync(): Promise<SupabaseClient | null> {
  const existing = getSupabaseClient();
  if (existing) return existing;
  await loadSupabaseConfigAsync();
  return getSupabaseClient();
}

export function getSupabaseAuthRedirectUrl(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}${window.location.pathname}`;
}
