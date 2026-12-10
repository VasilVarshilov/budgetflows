// Shared Admin Role & Allowlist Verification
// Single source of truth used by both frontend gating and backend RBAC enforcement.
// Admin privilege is strictly independent from Subscription Plan (TRIAL/BASIC/PRO/PREMIUM).

export type UserRole = "USER" | "ADMIN";

export const DEFAULT_ADMIN_EMAILS: readonly string[] = [
  "vasil.varshilov13@gmail.com",
];

export function normalizeAdminEmail(email?: string | null): string {
  return String(email || "").trim().toLowerCase();
}

export function normalizeUserRole(role?: unknown): UserRole {
  const upper = String(role || "").trim().toUpperCase();
  return upper === "ADMIN" ? "ADMIN" : "USER";
}

export function parseAdminEmailList(raw?: string | null): string[] {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(/[,\n;]+/)
    .map((entry) => normalizeAdminEmail(entry))
    .filter(Boolean);
}

export function getAdminEmailAllowlist(extraRaw?: string | null): string[] {
  const combined = new Set<string>(
    DEFAULT_ADMIN_EMAILS.map((e) => normalizeAdminEmail(e)).filter(Boolean)
  );
  for (const item of parseAdminEmailList(extraRaw)) {
    combined.add(item);
  }
  return Array.from(combined);
}

export function isAdminEmail(
  email?: string | null,
  extraAllowlistRaw?: string | null
): boolean {
  const normalized = normalizeAdminEmail(email);
  if (!normalized || !normalized.includes("@")) return false;
  const allowlist = getAdminEmailAllowlist(extraAllowlistRaw);
  return allowlist.includes(normalized);
}

export function resolveUserRole(params: {
  role?: unknown;
  email?: string | null;
  extraAllowlistRaw?: string | null;
}): UserRole {
  if (normalizeUserRole(params.role) === "ADMIN") {
    return "ADMIN";
  }
  if (isAdminEmail(params.email, params.extraAllowlistRaw)) {
    return "ADMIN";
  }
  return "USER";
}
