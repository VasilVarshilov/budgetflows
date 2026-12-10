import type { AdminOverviewResponse } from "@/types/admin";
import type { UserPlan } from "@/types/subscription";
import type { SubscriptionStatus } from "@/types/supabase";
import type { UserRole } from "@shared/adminAccess";

function resolveApiUrl(path: string): string {
  try {
    const rawBase = String((import.meta as any)?.env?.VITE_API_BASE_URL || "").trim();
    if (rawBase) {
      return `${rawBase.replace(/\/+$/, "")}${path}`;
    }
  } catch {
    // ignore in non-Vite runtimes
  }
  return path;
}

async function parseJsonSafe(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchAdminOverview(
  accessToken: string
): Promise<AdminOverviewResponse> {
  const res = await fetch(resolveApiUrl("/api/admin/overview"), {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(
      body?.message || `Failed loading admin telemetry (HTTP ${res.status})`
    );
  }
  return body as AdminOverviewResponse;
}

export async function updateAdminUserPlan(
  accessToken: string,
  userId: string,
  payload: {
    plan: UserPlan;
    subscriptionStatus?: SubscriptionStatus;
    note?: string;
    actionVariant?: string;
    resetUsage?: boolean;
  }
): Promise<{ ok: true; profile: Record<string, any> }> {
  const res = await fetch(
    resolveApiUrl(`/api/admin/users/${encodeURIComponent(userId)}/plan`),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    }
  );

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed updating user plan (HTTP ${res.status})`);
  }
  return body;
}

export async function expireAdminUserTrial(
  accessToken: string,
  userId: string,
  note?: string
): Promise<{ ok: true; profile: Record<string, any> }> {
  const res = await fetch(
    resolveApiUrl(`/api/admin/users/${encodeURIComponent(userId)}/expire-trial`),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(note ? { note } : {}),
    }
  );

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed expiring user trial (HTTP ${res.status})`);
  }
  return body;
}

export async function resetAdminUserUsage(
  accessToken: string,
  userId: string,
  scope: "ocr" | "ai" | "all",
  note?: string
): Promise<{ ok: true; scope: string; usage: Record<string, any> }> {
  const res = await fetch(
    resolveApiUrl(`/api/admin/users/${encodeURIComponent(userId)}/reset-usage`),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ scope, ...(note ? { note } : {}) }),
    }
  );

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed resetting usage counters (HTTP ${res.status})`);
  }
  return body;
}

export async function updateAdminUserRole(
  accessToken: string,
  userId: string,
  role: UserRole,
  note?: string
): Promise<{ ok: true; profile: Record<string, any> }> {
  const res = await fetch(
    resolveApiUrl(`/api/admin/users/${encodeURIComponent(userId)}/role`),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ role, ...(note ? { note } : {}) }),
    }
  );

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed updating admin role (HTTP ${res.status})`);
  }
  return body;
}

export async function recoverAdminUserProfile(
  accessToken: string,
  userId: string
): Promise<{ ok: true; created: boolean; profile: Record<string, any> }> {
  const res = await fetch(
    resolveApiUrl(`/api/admin/users/${encodeURIComponent(userId)}/recover-profile`),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    }
  );

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed recovering profile (HTTP ${res.status})`);
  }
  return body;
}

export async function decideAdminUpgradeRequest(
  accessToken: string,
  requestId: string,
  decision: "APPROVE" | "REJECT"
): Promise<{ ok: true; decision: "APPROVED" | "REJECTED" }> {
  const res = await fetch(
    resolveApiUrl(
      `/api/admin/upgrade-requests/${encodeURIComponent(requestId)}/decision`
    ),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ decision }),
    }
  );

  const body = await parseJsonSafe(res);
  if (!res.ok || !body?.ok) {
    throw new Error(
      body?.message || `Failed processing upgrade request (HTTP ${res.status})`
    );
  }
  return body;
}

export async function sendDeviceHeartbeat(
  accessToken: string,
  deviceId: string
): Promise<void> {
  if (!accessToken || !deviceId || typeof fetch === "undefined") return;
  try {
    const platformHint =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 767px)").matches
        ? "mobile_web"
        : "desktop_web";

    await fetch(resolveApiUrl("/api/device/heartbeat"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ deviceId, platformHint }),
    });
  } catch {
    // Non-blocking heartbeat must never fail user interaction
  }
}
