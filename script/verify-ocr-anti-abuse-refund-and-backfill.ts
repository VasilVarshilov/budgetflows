/**
 * Offline Static Contract + Simulated Behavioral Verification Suite
 * Phase B2-B2: Secure OCR Anti-Abuse Refund Integration & Current-Month Backfill
 *
 * IMPORTANT:
 *   This suite runs OFFLINE without connecting to PostgreSQL or Supabase.
 *   It validates SQL migration contracts, privilege/RLS boundaries, lock DAG
 *   order, data minimization invariants, and simulates Tests A–T against a
 *   faithful TypeScript model of Migrations 020a/020b/021/022/023/024.
 *   Live PostgreSQL execution tests remain required before production rollout.
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function hmacSha256Hex(secret: string, value: string): string {
  return crypto.createHmac("sha256", secret).update(value.trim().toLowerCase()).digest("hex");
}

function daysInUtcMonth(utcMonth: string): number {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(utcMonth);
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function utcMonthExpiresAtMs(utcMonth: string): number {
  const [y, m] = utcMonth.split("-").map(Number);
  // End of UTC month (00:00 of next month) + 24 hours grace
  return Date.UTC(y, m, 1, 0, 0, 0) + 24 * 60 * 60 * 1000;
}

function utcDateStr(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

function utcMonthStr(ms: number): string {
  return utcDateStr(ms).slice(0, 7);
}

// ---------------------------------------------------------------------------
// Load Migrations & Source Files for Static Contract Checks
// ---------------------------------------------------------------------------
const m020a = readRepoFile("supabase/migrations/020a_prepare_secure_feature_usage_refunds.sql");
const m020b = readRepoFile("supabase/migrations/020b_revoke_legacy_refund_feature_usage.sql");
const m021 = readRepoFile("supabase/migrations/021_ocr_anti_abuse_ledger.sql");
const m022 = readRepoFile("supabase/migrations/022_ocr_anti_abuse_credit_integration.sql");
const m023 = readRepoFile("supabase/migrations/023_ocr_anti_abuse_refund_integration.sql");
const m024 = readRepoFile("supabase/migrations/024_ocr_anti_abuse_current_month_backfill_tools.sql");
const refundEdgeFn = readRepoFile("supabase/functions/refund-ocr-usage/index.ts");

function extractFunctionBody(sql: string, fnName: string): string {
  const startRegex = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fnName}\\s*\\(`, "i");
  const match = startRegex.exec(sql);
  assert.ok(match, `Function public.${fnName} not found`);
  const rest = sql.slice(match.index);
  const endIdx = rest.indexOf("$$;");
  assert.ok(endIdx !== -1, `Function terminator $$; not found for public.${fnName}`);
  return rest.slice(0, endIdx + 3);
}

// ---------------------------------------------------------------------------
// Faithful In-Memory Simulation Model of Migrations 020a–024
// ---------------------------------------------------------------------------
interface KeyRow {
  keyVersion: number;
  status: "active" | "retiring" | "retired";
  hmacSecret: string | null;
  retireAfterMs: number | null;
}

interface LedgerRow {
  identityHash: string;
  keyVersion: number;
  utcMonth: string;
  eligibleStartDay: number;
  consumedCount: number;
  expiresAtMs: number;
}

interface BindingRow {
  userId: string;
  requestId: string;
  identityHash: string;
  keyVersion: number;
  utcMonth: string;
  expiresAtMs: number;
}

interface UserRow {
  id: string;
  email: string;
  role: "USER" | "ADMIN";
  createdAtMs: number;
}

interface UsageLogRow {
  userId: string;
  requestId: string;
  featureName: string;
  status: "completed" | "refunded";
  usagePeriod: string;
  metadata: Record<string, unknown>;
}

class AntiAbuseSim {
  keys: KeyRow[] = [];
  ledger = new Map<string, LedgerRow>(); // `${hash}:${utcMonth}`
  bindings = new Map<string, BindingRow>(); // `${userId}:${requestId}`
  users = new Map<string, UserRow>();
  logs = new Map<string, UsageLogRow>(); // `${userId}:${requestId}`
  dailyUsage = new Map<string, number>(); // `${userId}:${utcDay}`
  monthlyUsage = new Map<string, number>(); // `${userId}:${utcMonth}`
  aiMonthlyUsage = new Map<string, number>(); // `${userId}:${utcMonth}`
  globalDaily = new Map<string, number>();
  globalMonthly = new Map<string, number>();
  globalDailyLimit = 500;
  globalMonthlyLimit = 10000;
  nowMs = Date.UTC(2026, 4, 11, 12, 0, 0); // 2026-05-11T12:00:00Z

  constructor() {
    this.keys.push({
      keyVersion: 1,
      status: "active",
      hmacSecret: "secret-v1-test-32bytes-minimum-key-material",
      retireAfterMs: null,
    });
  }

  private getActiveKey(): KeyRow | undefined {
    return this.keys.find((k) => k.status === "active" && k.hmacSecret !== null);
  }

  private getRetiringKeys(): KeyRow[] {
    return this.keys
      .filter((k) => k.status === "retiring" && k.hmacSecret !== null)
      .sort((a, b) => a.keyVersion - b.keyVersion);
  }

  registerUser(id: string, email: string, role: "USER" | "ADMIN" = "USER", createdAtMs = this.nowMs) {
    this.users.set(id, { id, email: email.trim().toLowerCase(), role, createdAtMs });
  }

  deleteUser(id: string) {
    this.users.delete(id);
    for (const key of [...this.dailyUsage.keys()]) {
      if (key.startsWith(`${id}:`)) this.dailyUsage.delete(key);
    }
    for (const key of [...this.monthlyUsage.keys()]) {
      if (key.startsWith(`${id}:`)) this.monthlyUsage.delete(key);
    }
    for (const key of [...this.logs.keys()]) {
      if (key.startsWith(`${id}:`)) this.logs.delete(key);
    }
    // Intentionally mirrors Migration 023: NO FK cascade on ledger or bindings
  }

  rotateKey(newSecret: string, graceHours = 720) {
    const active = this.getActiveKey();
    const nextVersion = Math.max(0, ...this.keys.map((k) => k.keyVersion)) + 1;
    if (active) {
      active.status = "retiring";
      active.retireAfterMs = this.nowMs + graceHours * 3600 * 1000;
    }
    this.keys.push({
      keyVersion: nextVersion,
      status: "active",
      hmacSecret: newSecret,
      retireAfterMs: null,
    });
  }

  private resolveLedgerForMonth(userId: string, utcMonth: string) {
    const active = this.getActiveKey();
    if (!active || !active.hmacSecret) return { ok: false, reason: "hmac_key_unavailable" as const };
    const user = this.users.get(userId);
    if (!user || !user.email) return { ok: false, reason: "authoritative_email_missing" as const };

    const activeHash = hmacSha256Hex(active.hmacSecret, user.email);
    const activeKey = `${activeHash}:${utcMonth}`;
    let activeRow = this.ledger.get(activeKey);

    for (const rk of this.getRetiringKeys()) {
      const oldHash = hmacSha256Hex(rk.hmacSecret!, user.email);
      if (oldHash === activeHash) continue;
      const oldKey = `${oldHash}:${utcMonth}`;
      const oldRow = this.ledger.get(oldKey);
      if (!oldRow) continue;

      if (!activeRow) {
        activeRow = {
          identityHash: activeHash,
          keyVersion: active.keyVersion,
          utcMonth,
          eligibleStartDay: oldRow.eligibleStartDay,
          consumedCount: oldRow.consumedCount,
          expiresAtMs: Math.max(oldRow.expiresAtMs, utcMonthExpiresAtMs(utcMonth)),
        };
        this.ledger.set(activeKey, activeRow);
      } else {
        activeRow.eligibleStartDay = Math.min(activeRow.eligibleStartDay, oldRow.eligibleStartDay);
        activeRow.consumedCount = Math.min(
          daysInUtcMonth(utcMonth),
          Math.max(activeRow.consumedCount, oldRow.consumedCount)
        );
        activeRow.expiresAtMs = Math.max(activeRow.expiresAtMs, oldRow.expiresAtMs);
      }
      this.ledger.delete(oldKey);
    }

    return {
      ok: true as const,
      found: Boolean(activeRow),
      activeHash,
      keyVersion: active.keyVersion,
      eligibleStartDay: activeRow?.eligibleStartDay ?? null,
      consumedCount: activeRow?.consumedCount ?? null,
    };
  }

  private computeEffectiveStartDay(createdAtMs: number, utcMonth: string): number {
    const regDate = new Date(createdAtMs);
    const regMonth = utcMonthStr(createdAtMs);
    if (regMonth < utcMonth) return 1;
    if (regMonth === utcMonth) return regDate.getUTCDate();
    return new Date(this.nowMs).getUTCDate();
  }

  consumeOcr(userId: string, requestId: string, payloadDigest: string) {
    const user = this.users.get(userId);
    if (!user) return { allowed: false, consumed: false, reason: "auth_required" };
    const utcDay = utcDateStr(this.nowMs);
    const utcMonth = utcMonthStr(this.nowMs);
    const todayDay = new Date(this.nowMs).getUTCDate();
    const maxDays = daysInUtcMonth(utcMonth);

    const gDay = this.globalDaily.get(utcDay) ?? 0;
    const gMonth = this.globalMonthly.get(utcMonth) ?? 0;
    if (gDay >= this.globalDailyLimit) return { allowed: false, consumed: false, reason: "global_daily_limit_reached" };
    if (gMonth >= this.globalMonthlyLimit) return { allowed: false, consumed: false, reason: "global_monthly_limit_reached" };

    const uMonth = this.monthlyUsage.get(`${userId}:${utcMonth}`) ?? 0;
    const regStartDay = this.computeEffectiveStartDay(user.createdAtMs, utcMonth);

    if (user.role !== "ADMIN") {
      const resolved = this.resolveLedgerForMonth(userId, utcMonth);
      if (!resolved.ok) {
        return {
          allowed: false,
          consumed: false,
          reason: "ocr_config_unavailable",
          error_code: resolved.reason === "hmac_key_unavailable" ? "ocr_invalid_configuration" : "ocr_auth_email_missing",
        };
      }
      const effectiveStartDay = resolved.found ? Math.min(regStartDay, resolved.eligibleStartDay!) : regStartDay;
      const earned = Math.max(0, todayDay - effectiveStartDay + 1);
      const used = resolved.found ? Math.max(uMonth, resolved.consumedCount!) : uMonth;
      const available = Math.max(0, earned - used);
      if (available <= 0) {
        return { allowed: false, consumed: false, reason: "no_credits_remaining", earned, used, available };
      }

      const nextConsumed = Math.min(maxDays, used + 1);
      const expiresAtMs = utcMonthExpiresAtMs(utcMonth);
      this.ledger.set(`${resolved.activeHash}:${utcMonth}`, {
        identityHash: resolved.activeHash,
        keyVersion: resolved.keyVersion,
        utcMonth,
        eligibleStartDay: effectiveStartDay,
        consumedCount: nextConsumed,
        expiresAtMs,
      });
      this.bindings.set(`${userId}:${requestId}`, {
        userId,
        requestId,
        identityHash: resolved.activeHash,
        keyVersion: resolved.keyVersion,
        utcMonth,
        expiresAtMs,
      });
      this.dailyUsage.set(`${userId}:${utcDay}`, (this.dailyUsage.get(`${userId}:${utcDay}`) ?? 0) + 1);
      this.monthlyUsage.set(`${userId}:${utcMonth}`, uMonth + 1);
      this.globalDaily.set(utcDay, gDay + 1);
      this.globalMonthly.set(utcMonth, gMonth + 1);
      this.logs.set(`${userId}:${requestId}`, {
        userId,
        requestId,
        featureName: "OCR_SCAN",
        status: "completed",
        usagePeriod: `community:${utcMonth}`,
        metadata: {
          free_community_mode: true,
          community_counted: true,
          community_utc_day: utcDay,
          community_utc_month: utcMonth,
          global_counted: true,
          global_utc_day: utcDay,
          global_utc_month: utcMonth,
          ocr_ledger_counted: true,
          ocr_ledger_utc_month: utcMonth,
          ocr_ledger_key_version: resolved.keyVersion,
          payload_digest: payloadDigest,
        },
      });
      return { allowed: true, consumed: true, earned, used: nextConsumed, available: Math.max(0, earned - nextConsumed) };
    }

    // Admin unrestricted
    this.dailyUsage.set(`${userId}:${utcDay}`, (this.dailyUsage.get(`${userId}:${utcDay}`) ?? 0) + 1);
    this.monthlyUsage.set(`${userId}:${utcMonth}`, uMonth + 1);
    this.globalDaily.set(utcDay, gDay + 1);
    this.globalMonthly.set(utcMonth, gMonth + 1);
    this.logs.set(`${userId}:${requestId}`, {
      userId,
      requestId,
      featureName: "OCR_SCAN",
      status: "completed",
      usagePeriod: `community:${utcMonth}`,
      metadata: {
        free_community_mode: true,
        community_counted: true,
        community_utc_day: utcDay,
        community_utc_month: utcMonth,
        global_counted: true,
        global_utc_day: utcDay,
        global_utc_month: utcMonth,
        payload_digest: payloadDigest,
      },
    });
    return { allowed: true, consumed: true };
  }

  getOcrBalance(userId: string) {
    const user = this.users.get(userId);
    if (!user) return { ok: false, reason: "auth_required" };
    const utcMonth = utcMonthStr(this.nowMs);
    const todayDay = new Date(this.nowMs).getUTCDate();
    const uMonth = this.monthlyUsage.get(`${userId}:${utcMonth}`) ?? 0;
    const regStartDay = this.computeEffectiveStartDay(user.createdAtMs, utcMonth);
    const resolved = this.resolveLedgerForMonth(userId, utcMonth);
    if (!resolved.ok) return { ok: false, reason: resolved.reason };
    const effectiveStartDay = resolved.found ? Math.min(regStartDay, resolved.eligibleStartDay!) : regStartDay;
    const earned = Math.max(0, todayDay - effectiveStartDay + 1);
    const used = resolved.found ? Math.max(uMonth, resolved.consumedCount!) : uMonth;
    return { ok: true, earned, used, available: Math.max(0, earned - used), effectiveStartDay };
  }

  executeRefund(params: {
    role: "authenticated" | "service_role";
    scope: "all" | "ai_only" | "ocr_only";
    uid: string;
    requestId: string;
    expectedDigest?: string;
    reason?: string;
  }) {
    if (params.role === "authenticated" && params.scope !== "ai_only") {
      return { refunded: false, reason: "forbidden" };
    }
    const log = this.logs.get(`${params.uid}:${params.requestId}`);
    if (!log) {
      if (!this.users.has(params.uid)) return { refunded: false, reason: "account_deleted" };
      return { refunded: false, reason: "not_found" };
    }
    if (log.status === "refunded") return { refunded: false, reason: "already_refunded" };
    if (params.scope === "ai_only" && log.featureName === "OCR_SCAN") {
      return { refunded: false, reason: "ocr_refund_server_only" };
    }

    const isOcr = log.featureName === "OCR_SCAN";
    if (isOcr) {
      if (!params.expectedDigest) return { refunded: false, reason: "missing_payload_digest" };
      if (!/^[a-f0-9]{64}$/.test(params.expectedDigest)) return { refunded: false, reason: "invalid_payload_digest" };
      if (log.metadata.payload_digest !== params.expectedDigest) {
        return { refunded: false, reason: "payload_digest_mismatch" };
      }
      if (!this.users.has(params.uid)) {
        return { refunded: false, reason: "account_deleted" };
      }
    }

    const currentMonth = utcMonthStr(this.nowMs);
    const cDay = log.metadata.community_utc_day as string;
    const cMonth = log.metadata.community_utc_month as string;
    const gDay = log.metadata.global_utc_day as string;
    const gMonth = log.metadata.global_utc_month as string;
    const isLedgerCounted = log.metadata.ocr_ledger_counted === true;
    let targetKey: string | null = null;

    if (isOcr && isLedgerCounted) {
      const origMonth = (log.metadata.ocr_ledger_utc_month as string) || cMonth;
      if (origMonth < currentMonth && this.nowMs >= utcMonthExpiresAtMs(origMonth)) {
        return { refunded: false, reason: "ocr_ledger_month_expired" };
      }
      const active = this.getActiveKey();
      if (!active || !active.hmacSecret) {
        return { refunded: false, reason: "ocr_ledger_unavailable", error_code: "ocr_invalid_configuration" };
      }
      const user = this.users.get(params.uid)!;
      const binding = this.bindings.get(`${params.uid}:${params.requestId}`);
      const activeHash = user.email ? hmacSha256Hex(active.hmacSecret, user.email) : null;
      const retiringHashes = user.email
        ? this.getRetiringKeys().map((k) => hmacSha256Hex(k.hmacSecret!, user.email))
        : [];
      const bindingMatchesCurrent = Boolean(
        binding && (binding.identityHash === activeHash || retiringHashes.includes(binding.identityHash))
      );

      if (binding) {
        if (binding.utcMonth !== origMonth) {
          return { refunded: false, reason: "ocr_ledger_identity_mismatch" };
        }
        if (bindingMatchesCurrent) {
          this.resolveLedgerForMonth(params.uid, origMonth);
          targetKey = `${activeHash}:${origMonth}`;
        } else {
          targetKey = `${binding.identityHash}:${origMonth}`;
        }
      } else {
        this.resolveLedgerForMonth(params.uid, origMonth);
        targetKey = `${activeHash}:${origMonth}`;
      }

      const targetRow = this.ledger.get(targetKey);
      if (!targetRow) {
        if (binding && !bindingMatchesCurrent) {
          return { refunded: false, reason: "ocr_ledger_identity_mismatch" };
        }
        if (origMonth < currentMonth) {
          return { refunded: false, reason: "ocr_ledger_month_expired" };
        }
        return { refunded: false, reason: "ocr_ledger_unavailable", error_code: "ocr_ledger_row_missing" };
      }
      if (targetRow.consumedCount <= 0) {
        return { refunded: false, reason: "counter_already_zero" };
      }
    }

    log.status = "refunded";
    if (isOcr) {
      if (isLedgerCounted && targetKey) {
        const row = this.ledger.get(targetKey)!;
        row.consumedCount = Math.max(0, row.consumedCount - 1);
        this.bindings.delete(`${params.uid}:${params.requestId}`);
      }
      if (log.metadata.community_counted === true) {
        this.dailyUsage.set(
          `${params.uid}:${cDay}`,
          Math.max(0, (this.dailyUsage.get(`${params.uid}:${cDay}`) ?? 0) - 1)
        );
        this.monthlyUsage.set(
          `${params.uid}:${cMonth}`,
          Math.max(0, (this.monthlyUsage.get(`${params.uid}:${cMonth}`) ?? 0) - 1)
        );
      }
      if (log.metadata.global_counted === true) {
        this.globalDaily.set(gDay, Math.max(0, (this.globalDaily.get(gDay) ?? 0) - 1));
        this.globalMonthly.set(gMonth, Math.max(0, (this.globalMonthly.get(gMonth) ?? 0) - 1));
      }
    } else {
      this.aiMonthlyUsage.set(
        `${params.uid}:${cMonth}`,
        Math.max(0, (this.aiMonthlyUsage.get(`${params.uid}:${cMonth}`) ?? 0) - 1)
      );
    }

    return { refunded: true, request_id: params.requestId, feature_name: log.featureName };
  }

  backfillCurrentMonth() {
    const utcMonth = utcMonthStr(this.nowMs);
    const maxDays = daysInUtcMonth(utcMonth);
    const expiresAtMs = utcMonthExpiresAtMs(utcMonth);
    const active = this.getActiveKey();
    if (!active || !active.hmacSecret) return { ok: false, error_code: "ocr_invalid_configuration" };

    let inserted = 0;
    let alreadySynced = 0;
    let skippedAdmin = 0;
    let skippedMissingEmail = 0;

    const sortedUserIds = [...this.users.keys()].sort();
    for (const uid of sortedUserIds) {
      const used = this.monthlyUsage.get(`${uid}:${utcMonth}`) ?? 0;
      if (used <= 0) continue;
      const user = this.users.get(uid)!;
      if (user.role === "ADMIN") {
        skippedAdmin++;
        continue;
      }
      if (!user.email) {
        skippedMissingEmail++;
        continue;
      }
      const resolved = this.resolveLedgerForMonth(uid, utcMonth);
      if (!resolved.ok) {
        skippedMissingEmail++;
        continue;
      }
      const startDay = this.computeEffectiveStartDay(user.createdAtMs, utcMonth);
      const key = `${resolved.activeHash}:${utcMonth}`;
      const existing = this.ledger.get(key);
      if (!existing) {
        this.ledger.set(key, {
          identityHash: resolved.activeHash,
          keyVersion: resolved.keyVersion,
          utcMonth,
          eligibleStartDay: startDay,
          consumedCount: Math.min(maxDays, used),
          expiresAtMs,
        });
        inserted++;
      } else {
        if (startDay < existing.eligibleStartDay) {
          existing.eligibleStartDay = startDay;
        }
        alreadySynced++;
      }
    }
    return { ok: true, inserted, alreadySynced, skippedAdmin, skippedMissingEmail };
  }

  purgeExpired() {
    let deletedBindings = 0;
    let deletedLedger = 0;
    for (const [k, b] of this.bindings.entries()) {
      if (b.expiresAtMs <= this.nowMs) {
        this.bindings.delete(k);
        deletedBindings++;
      }
    }
    for (const [k, l] of this.ledger.entries()) {
      if (l.expiresAtMs <= this.nowMs) {
        this.ledger.delete(k);
        deletedLedger++;
      }
    }
    return { deletedBindings, deletedLedger };
  }

  finalizeRetiredKeys() {
    let finalizedKeys = 0;
    for (const key of this.keys) {
      if (
        key.status === "retiring" &&
        key.retireAfterMs !== null &&
        key.retireAfterMs <= this.nowMs &&
        ![...this.ledger.values()].some((l) => l.keyVersion === key.keyVersion) &&
        ![...this.bindings.values()].some((b) => b.keyVersion === key.keyVersion)
      ) {
        key.status = "retired";
        key.hmacSecret = null;
        finalizedKeys++;
      }
    }
    return { finalizedKeys };
  }
}

// ---------------------------------------------------------------------------
// Test Runner
// ---------------------------------------------------------------------------
const results: { name: string; pass: boolean; detail?: string }[] = [];

function runTest(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, pass: true });
  } catch (err) {
    results.push({ name, pass: false, detail: err instanceof Error ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------------
// Static SQL Contract & Security Checks
// ---------------------------------------------------------------------------
runTest("Static: Migration 023 dependency guards, transaction, and private binding RLS", () => {
  assert.match(m023, /^\s*BEGIN;/m);
  assert.match(m023, /COMMIT;\s*$/m);
  assert.match(m023, /MIGRATION_020_REQUIRED/);
  assert.match(m023, /MIGRATION_021_REQUIRED/);
  assert.match(m023, /MIGRATION_022_REQUIRED/);
  assert.match(m023, /CREATE TABLE IF NOT EXISTS public\.ocr_ledger_request_bindings/);
  assert.match(m023, /ALTER TABLE public\.ocr_ledger_request_bindings ENABLE ROW LEVEL SECURITY;/);
  assert.match(m023, /REVOKE ALL ON public\.ocr_ledger_request_bindings FROM PUBLIC, anon, authenticated, service_role;/);
  // No FK to auth.users on binding table
  const tableBlock = m023.slice(
    m023.indexOf("CREATE TABLE IF NOT EXISTS public.ocr_ledger_request_bindings"),
    m023.indexOf("CREATE INDEX IF NOT EXISTS idx_ocr_ledger_request_bindings_expires_at")
  );
  assert.ok(!/REFERENCES\s+auth\.users/i.test(tableBlock), "Binding table must not reference auth.users");
  // No identity_hash stored in feature_usage_logs.metadata or returned to client
  const consumeFn = extractFunctionBody(m023, "check_and_consume_feature_usage");
  assert.match(consumeFn, /- 'ocr_ledger_identity_hash'/);
  assert.match(consumeFn, /- 'ocr_ledger_binding'/);
  assert.ok(!/'identity_hash'\s*,/.test(consumeFn), "identity_hash must never be returned in RPC JSON");
  const refundFn = extractFunctionBody(m023, "bf_execute_feature_usage_refund");
  assert.ok(!/'identity_hash'\s*,/.test(refundFn), "identity_hash must never be returned in refund JSON");
});

runTest("Static: Migration 023 preserves 020a/020b security and Edge Function compatibility", () => {
  assert.match(m023, /REVOKE ALL ON FUNCTION public\.bf_execute_feature_usage_refund\(uuid, text, text, text, text, text\)\s+FROM PUBLIC, anon, authenticated, service_role;/);
  assert.match(m020b, /REVOKE ALL ON FUNCTION public\.refund_feature_usage\(text, text, text\)\s+FROM PUBLIC, anon, authenticated;/);
  assert.match(m020a, /GRANT EXECUTE ON FUNCTION public\.service_refund_feature_usage/);
  assert.match(refundEdgeFn, /service_refund_feature_usage/);
  const refundFn = extractFunctionBody(m023, "bf_execute_feature_usage_refund");
  assert.match(refundFn, /ocr_refund_server_only/);
  assert.match(refundFn, /missing_payload_digest/);
  assert.match(refundFn, /invalid_payload_digest/);
  assert.match(refundFn, /payload_digest_mismatch/);
  assert.match(refundFn, /account_deleted/);
  assert.match(refundFn, /ocr_ledger_month_expired/);
  assert.match(refundFn, /ocr_ledger_identity_mismatch/);
  assert.match(refundFn, /DELETE FROM public\.ocr_ledger_request_bindings/);
});

runTest("Static: Strict advisory lock DAG order in Migration 023 and Migration 024", () => {
  const refundFn = extractFunctionBody(m023, "bf_execute_feature_usage_refund");
  const ocrGlobalIdx = refundFn.indexOf("hashtext('bf_ocr_global')");
  const currResolveIdx = refundFn.indexOf("bf_resolve_ocr_identity_ledger_for_month(uid, v_current_utc_month)");
  const keyLockIdx = refundFn.indexOf("hashtext('bf_ocr_anti_abuse_key')");
  const usageLockIdx = refundFn.indexOf("hashtext('bf_usage')");
  const ledgerLockIdx = refundFn.indexOf("hashtext('bf_ocr_ledger')");
  assert.ok(usageLockIdx > 0 && usageLockIdx < keyLockIdx, "023 refund: bf_usage must precede key lock");
  assert.ok(keyLockIdx < ledgerLockIdx, "023 refund: key lock must precede bf_ocr_ledger");
  assert.ok(currResolveIdx > 0 && currResolveIdx < ocrGlobalIdx, "023 refund: current-month ledger resolve must precede bf_ocr_global");

  const backfillFn = extractFunctionBody(m024, "service_backfill_ocr_identity_ledger_current_month");
  const bUsageIdx = backfillFn.indexOf("hashtext('bf_usage')");
  const bKeyIdx = backfillFn.indexOf("hashtext('bf_ocr_anti_abuse_key')");
  const bResolveIdx = backfillFn.indexOf("bf_resolve_ocr_identity_ledger_for_month");
  assert.ok(bUsageIdx > 0 && bUsageIdx < bKeyIdx, "024 backfill: all bf_usage locks must precede key lock");
  assert.ok(bKeyIdx < bResolveIdx, "024 backfill: key lock must precede bf_ocr_ledger resolution");
  assert.match(m024, /REVOKE ALL ON FUNCTION public\.service_preview_ocr_identity_ledger_backfill\(\)\s+FROM PUBLIC, anon, authenticated;/);
  assert.match(m024, /REVOKE ALL ON FUNCTION public\.service_backfill_ocr_identity_ledger_current_month\(integer, uuid\)\s+FROM PUBLIC, anon, authenticated;/);
  assert.ok(!/SELECT\s+public\.service_backfill_ocr_identity_ledger_current_month/i.test(m024), "024 must NOT auto-execute backfill");
});

runTest("Static: Key retirement and purge cover BOTH ledger and request bindings and are transactionally decoupled", () => {
  const m021 = fs.readFileSync(path.join(ROOT, "supabase/migrations/021_ocr_anti_abuse_ledger.sql"), "utf8");
  const finalizeFn021 = extractFunctionBody(m021, "service_finalize_retired_ocr_keys");
  assert.match(finalizeFn021, /pg_advisory_xact_lock\(hashtext\('bf_ocr_anti_abuse_key'\), 1\)/);
  assert.ok(!/ocr_ledger_request_bindings/.test(finalizeFn021), "021 finalize must not reference 023 binding table");

  const purgeFn021 = extractFunctionBody(m021, "service_purge_expired_ocr_identity_ledger");
  assert.match(purgeFn021, /DELETE FROM public\.ocr_identity_credit_ledger/);
  assert.match(purgeFn021, /FOR UPDATE SKIP LOCKED/);
  assert.ok(!/service_finalize_retired_ocr_keys/.test(purgeFn021), "021 purge must NOT call service_finalize_retired_ocr_keys");
  assert.ok(!/bf_ocr_anti_abuse_key/.test(purgeFn021), "021 purge must NOT acquire bf_ocr_anti_abuse_key");
  assert.ok(!/finalized_retired_keys/.test(purgeFn021), "021 purge must NOT fabricate finalized_retired_keys");

  const finalizeFn023 = extractFunctionBody(m023, "service_finalize_retired_ocr_keys");
  assert.match(finalizeFn023, /pg_advisory_xact_lock\(hashtext\('bf_ocr_anti_abuse_key'\), 1\)/);
  assert.match(finalizeFn023, /FROM public\.ocr_identity_credit_ledger/);
  assert.match(finalizeFn023, /FROM public\.ocr_ledger_request_bindings/);
  assert.match(finalizeFn023, /status = 'retired'/);
  assert.match(finalizeFn023, /hmac_secret = NULL/);

  const purgeFn023 = extractFunctionBody(m023, "service_purge_expired_ocr_identity_ledger");
  assert.match(purgeFn023, /DELETE FROM public\.ocr_ledger_request_bindings/);
  assert.match(purgeFn023, /DELETE FROM public\.ocr_identity_credit_ledger/);
  assert.match(purgeFn023, /FOR UPDATE SKIP LOCKED/);
  assert.ok(!/service_finalize_retired_ocr_keys/.test(purgeFn023), "023 purge must NOT reintroduce nested service_finalize_retired_ocr_keys call");
  assert.ok(!/bf_ocr_anti_abuse_key/.test(purgeFn023), "023 purge must NOT acquire bf_ocr_anti_abuse_key");
  assert.ok(!/finalized_retired_keys/.test(purgeFn023), "023 purge must NOT fabricate finalized_retired_keys");
  assert.match(m023, /REVOKE ALL ON FUNCTION public\.service_purge_expired_ocr_identity_ledger\(integer\)\s+FROM PUBLIC, anon, authenticated;/);
  assert.match(m023, /GRANT EXECUTE ON FUNCTION public\.service_purge_expired_ocr_identity_ledger\(integer\)\s+TO service_role;/);
  assert.match(m023, /REVOKE ALL ON FUNCTION public\.service_finalize_retired_ocr_keys\(\)\s+FROM PUBLIC, anon, authenticated;/);
  assert.match(m023, /GRANT EXECUTE ON FUNCTION public\.service_finalize_retired_ocr_keys\(\)\s+TO service_role;/);
});

// ---------------------------------------------------------------------------
// Required Behavioral Scenarios: Tests A–T
// ---------------------------------------------------------------------------
runTest("Test A: Successful OCR consumption increments ledger + user counters + creates binding", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const res = sim.consumeOcr("u1", "req-a1", sha256Hex("img-a1"));
  assert.equal(res.allowed, true);
  assert.equal(res.consumed, true);
  assert.equal(sim.monthlyUsage.get("u1:2026-05"), 1);
  assert.equal(sim.globalMonthly.get("2026-05"), 1);
  assert.equal(sim.bindings.size, 1);
  const bal = sim.getOcrBalance("u1");
  assert.deepEqual(bal, { ok: true, earned: 11, used: 1, available: 10, effectiveStartDay: 1 });
});

runTest("Test B: Genuine failed OCR decrements ledger + user + global counters + deletes binding", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-b1");
  sim.consumeOcr("u1", "req-b1", digest);
  const ref = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-b1", expectedDigest: digest });
  assert.equal(ref.refunded, true);
  assert.equal(sim.monthlyUsage.get("u1:2026-05"), 0);
  assert.equal(sim.globalMonthly.get("2026-05"), 0);
  assert.equal(sim.bindings.size, 0);
  assert.equal(sim.getOcrBalance("u1").used, 0);
});

runTest("Test C: Duplicate refund causes no second decrement", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest1 = sha256Hex("img-c1");
  const digest2 = sha256Hex("img-c2");
  sim.consumeOcr("u1", "req-c1", digest1);
  sim.consumeOcr("u1", "req-c2", digest2);
  assert.equal(sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-c1", expectedDigest: digest1 }).refunded, true);
  const dup = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-c1", expectedDigest: digest1 });
  assert.equal(dup.refunded, false);
  assert.equal(dup.reason, "already_refunded");
  assert.equal(sim.getOcrBalance("u1").used, 1);
  assert.equal(sim.globalMonthly.get("2026-05"), 1);
});

runTest("Test D: Unauthorized client refund is rejected", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-d1");
  sim.consumeOcr("u1", "req-d1", digest);
  const r1 = sim.executeRefund({ role: "authenticated", scope: "ocr_only", uid: "u1", requestId: "req-d1", expectedDigest: digest });
  const r2 = sim.executeRefund({ role: "authenticated", scope: "ai_only", uid: "u1", requestId: "req-d1", expectedDigest: digest });
  assert.equal(r1.refunded, false);
  assert.equal(r2.refunded, false);
  assert.equal(r2.reason, "ocr_refund_server_only");
  assert.equal(sim.getOcrBalance("u1").used, 1);
});

runTest("Test E: Cross-user refund is rejected", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.registerUser("u2", "bob@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-e1");
  sim.consumeOcr("u1", "req-e1", digest);
  const cross = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u2", requestId: "req-e1", expectedDigest: digest });
  assert.equal(cross.refunded, false);
  assert.equal(cross.reason, "not_found");
  assert.equal(sim.getOcrBalance("u1").used, 1);
});

runTest("Test F: Refund after email change (no rotation decrements original; rotated fails closed)", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "old@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest1 = sha256Hex("img-f1");
  sim.consumeOcr("u1", "req-f1", digest1);
  const oldHash = hmacSha256Hex("secret-v1-test-32bytes-minimum-key-material", "old@example.com");
  sim.users.get("u1")!.email = "new@example.com";
  const ref = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-f1", expectedDigest: digest1 });
  assert.equal(ref.refunded, true);
  assert.equal(sim.ledger.get(`${oldHash}:2026-05`)?.consumedCount, 0);

  // Email change + key rotation where original ledger row is no longer resolvable
  const digest2 = sha256Hex("img-f2");
  sim.consumeOcr("u1", "req-f2", digest2);
  sim.users.get("u1")!.email = "third@example.com";
  sim.rotateKey("secret-v2-test-32bytes-minimum-key-material");
  // Simulate old binding row missing from active ledger after rotation
  const bKey = [...sim.bindings.keys()][0];
  const orphanBinding = sim.bindings.get(bKey)!;
  sim.ledger.delete(`${orphanBinding.identityHash}:${orphanBinding.utcMonth}`);
  const failClosed = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-f2", expectedDigest: digest2 });
  assert.equal(failClosed.refunded, false);
  assert.equal(failClosed.reason, "ocr_ledger_identity_mismatch");
});

runTest("Test G: Refund during/after key rotation migrates and decrements correct ledger", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-g1");
  sim.consumeOcr("u1", "req-g1", digest);
  sim.rotateKey("secret-v2-test-32bytes-minimum-key-material");
  const ref = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-g1", expectedDigest: digest });
  assert.equal(ref.refunded, true);
  const newHash = hmacSha256Hex("secret-v2-test-32bytes-minimum-key-material", "alice@example.com");
  assert.equal(sim.ledger.get(`${newHash}:2026-05`)?.consumedCount, 0);
  assert.equal(sim.ledger.size, 1);
  assert.equal(sim.bindings.size, 0);
});

runTest("Test H: Refund after UTC month rollover inside 24h grace decrements prior month only", () => {
  const sim = new AntiAbuseSim();
  sim.nowMs = Date.UTC(2026, 4, 31, 23, 50, 0); // May 31 23:50 UTC
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-h1");
  sim.consumeOcr("u1", "req-h1", digest);
  sim.nowMs = Date.UTC(2026, 5, 1, 0, 15, 0); // June 1 00:15 UTC (inside 24h grace)
  const digestJune = sha256Hex("img-h2");
  sim.consumeOcr("u1", "req-h2", digestJune);
  const ref = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-h1", expectedDigest: digest });
  assert.equal(ref.refunded, true);
  const h = hmacSha256Hex("secret-v1-test-32bytes-minimum-key-material", "alice@example.com");
  assert.equal(sim.ledger.get(`${h}:2026-05`)?.consumedCount, 0);
  assert.equal(sim.ledger.get(`${h}:2026-06`)?.consumedCount, 1);
  assert.equal(sim.getOcrBalance("u1").earned, 1); // No inflation from prior month
  assert.equal(sim.getOcrBalance("u1").used, 1);
});

runTest("Test I: Refund after ledger expiration returns ocr_ledger_month_expired without recreating history", () => {
  const sim = new AntiAbuseSim();
  sim.nowMs = Date.UTC(2026, 4, 31, 23, 50, 0);
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-i1");
  sim.consumeOcr("u1", "req-i1", digest);
  sim.nowMs = Date.UTC(2026, 5, 2, 1, 0, 0); // June 2 01:00 UTC (past 24h grace)
  sim.purgeExpired();
  assert.equal(sim.ledger.size, 0);
  const ref = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-i1", expectedDigest: digest });
  assert.equal(ref.refunded, false);
  assert.equal(ref.reason, "ocr_ledger_month_expired");
  assert.equal(sim.ledger.size, 0);
});

runTest("Test J: Existing user backfill preserves current-month usage and eligible_start_day", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u-old", "legacy@example.com", "USER", Date.UTC(2026, 4, 3));
  sim.registerUser("u-admin", "admin@example.com", "ADMIN", Date.UTC(2026, 4, 1));
  sim.registerUser("u-zero", "zero@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.registerUser("u-noemail", "", "USER", Date.UTC(2026, 4, 1));
  sim.monthlyUsage.set("u-old:2026-05", 5);
  sim.monthlyUsage.set("u-admin:2026-05", 20);
  sim.monthlyUsage.set("u-zero:2026-05", 0);
  sim.monthlyUsage.set("u-noemail:2026-05", 2);
  const out = sim.backfillCurrentMonth();
  assert.deepEqual(out, { ok: true, inserted: 1, alreadySynced: 0, skippedAdmin: 1, skippedMissingEmail: 1 });
  const bal = sim.getOcrBalance("u-old");
  assert.deepEqual(bal, { ok: true, earned: 9, used: 5, available: 4, effectiveStartDay: 3 });
});

runTest("Test K: Repeated backfill is idempotent with no duplicate consumption", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u-old", "legacy@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.monthlyUsage.set("u-old:2026-05", 6);
  assert.equal(sim.backfillCurrentMonth().inserted, 1);
  const second = sim.backfillCurrentMonth();
  assert.equal(second.inserted, 0);
  assert.equal(second.alreadySynced, 1);
  assert.equal(sim.getOcrBalance("u-old").used, 6);
});

runTest("Test L: Concurrent backfill and scan preserve exact increments (no lost updates)", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "race@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.monthlyUsage.set("u1:2026-05", 3);
  // Scan runs first (reads existing monthly=3, writes ledger=4 & monthly=4)
  sim.consumeOcr("u1", "req-l1", sha256Hex("img-l1"));
  // Backfill runs second under lock — must NOT overwrite ledger=4 back to 3 or add to 7
  const bf = sim.backfillCurrentMonth();
  assert.equal(bf.inserted, 0);
  assert.equal(bf.alreadySynced, 1);
  assert.equal(sim.getOcrBalance("u1").used, 4);
});

runTest("Test M: Account deletion during refund returns account_deleted with zero cross-account leakage", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "gone@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-m1");
  sim.consumeOcr("u1", "req-m1", digest);
  sim.deleteUser("u1");
  // Re-register same email under brand new user ID
  sim.registerUser("u2", "gone@example.com", "USER", Date.UTC(2026, 4, 11));
  const ref = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-m1", expectedDigest: digest });
  assert.equal(ref.refunded, false);
  assert.equal(ref.reason, "account_deleted");
  assert.equal(sim.getOcrBalance("u2").used, 1); // Old consumption preserved on ledger
});

runTest("Test N: Exhausted 11/11/0 account deletion and re-registration yields zero new credits", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "abuse@example.com", "USER", Date.UTC(2026, 4, 1));
  for (let i = 1; i <= 11; i++) {
    assert.equal(sim.consumeOcr("u1", `req-n-${i}`, sha256Hex(`n-${i}`)).allowed, true);
  }
  assert.deepEqual(sim.getOcrBalance("u1"), { ok: true, earned: 11, used: 11, available: 0, effectiveStartDay: 1 });
  sim.deleteUser("u1");
  sim.registerUser("u2", "abuse@example.com", "USER", Date.UTC(2026, 4, 11));
  const bal = sim.getOcrBalance("u2");
  assert.deepEqual(bal, { ok: true, earned: 11, used: 11, available: 0, effectiveStartDay: 1 });
  assert.equal(sim.consumeOcr("u2", "req-n-12", sha256Hex("n-12")).allowed, false);
});

runTest("Test O: Next UTC day yields 12/11/1 for re-registered account", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "abuse@example.com", "USER", Date.UTC(2026, 4, 1));
  for (let i = 1; i <= 11; i++) {
    sim.consumeOcr("u1", `req-o-${i}`, sha256Hex(`o-${i}`));
  }
  sim.deleteUser("u1");
  sim.registerUser("u2", "abuse@example.com", "USER", Date.UTC(2026, 4, 11));
  sim.nowMs = Date.UTC(2026, 4, 12, 0, 5, 0); // Next UTC day
  const bal = sim.getOcrBalance("u2");
  assert.deepEqual(bal, { ok: true, earned: 12, used: 11, available: 1, effectiveStartDay: 1 });
  assert.equal(sim.consumeOcr("u2", "req-o-12", sha256Hex("o-12")).allowed, true);
});

runTest("Test P: AI refund compatibility remains unchanged", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.aiMonthlyUsage.set("u1:2026-05", 3);
  sim.logs.set("u1:ai-req-1", {
    userId: "u1",
    requestId: "ai-req-1",
    featureName: "AI_CHAT",
    status: "completed",
    usagePeriod: "community:2026-05",
    metadata: { free_community_mode: true, community_counted: true, community_utc_month: "2026-05" },
  });
  const ref = sim.executeRefund({ role: "authenticated", scope: "ai_only", uid: "u1", requestId: "ai-req-1" });
  assert.equal(ref.refunded, true);
  assert.equal(sim.aiMonthlyUsage.get("u1:2026-05"), 2);
  // Also confirm SQL preserves AI refund branch
  const refundFn = extractFunctionBody(m023, "bf_execute_feature_usage_refund");
  assert.match(refundFn, /community_ai_monthly_usage/);
  assert.match(refundFn, /bf_compute_community_ai_credit_state/);
});

runTest("Test Q: Global OCR limits remain strictly enforced", () => {
  const sim = new AntiAbuseSim();
  sim.globalDailyLimit = 2;
  sim.registerUser("u1", "a@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.registerUser("u2", "b@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.registerUser("u3", "c@example.com", "USER", Date.UTC(2026, 4, 1));
  assert.equal(sim.consumeOcr("u1", "req-q1", sha256Hex("q1")).allowed, true);
  assert.equal(sim.consumeOcr("u2", "req-q2", sha256Hex("q2")).allowed, true);
  const blocked = sim.consumeOcr("u3", "req-q3", sha256Hex("q3"));
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, "global_daily_limit_reached");
});

runTest("Test R: Scan without AI and OCR processing files remain untouched", () => {
  assert.ok(!/scan.*without.*ai/i.test(m023), "Migration 023 must not touch Scan without AI");
  assert.ok(!/gemini/i.test(m023), "Migration 023 must not reference Gemini");
  assert.ok(!/gemini/i.test(m024), "Migration 024 must not reference Gemini");
  assert.ok(fs.existsSync(path.join(ROOT, "supabase/migrations/021_ocr_anti_abuse_ledger.sql")));
  assert.ok(fs.existsSync(path.join(ROOT, "supabase/migrations/022_ocr_anti_abuse_credit_integration.sql")));
});

runTest("Test S: Missing HMAC configuration fails closed for both consume and refund", () => {
  const sim = new AntiAbuseSim();
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  const digest = sha256Hex("img-s1");
  sim.consumeOcr("u1", "req-s1", digest);
  sim.keys = []; // Remove active key
  const consumeBlocked = sim.consumeOcr("u1", "req-s2", sha256Hex("img-s2"));
  assert.equal(consumeBlocked.allowed, false);
  assert.equal(consumeBlocked.error_code, "ocr_invalid_configuration");
  const refundBlocked = sim.executeRefund({ role: "service_role", scope: "ocr_only", uid: "u1", requestId: "req-s1", expectedDigest: digest });
  assert.equal(refundBlocked.refunded, false);
  assert.equal(refundBlocked.error_code, "ocr_invalid_configuration");
});

runTest("Test T: Expired ledger purge is decoupled from key finalization, idempotent, and preserves active references", () => {
  const sim = new AntiAbuseSim();
  sim.nowMs = Date.UTC(2026, 4, 20, 12, 0, 0); // May 2026
  sim.registerUser("u1", "alice@example.com", "USER", Date.UTC(2026, 4, 1));
  sim.consumeOcr("u1", "req-may", sha256Hex("may"));
  sim.rotateKey("secret-v2-test-32bytes-minimum-key-material", 1);

  // Move to June 1 (inside 24h retention buffer): neither purge nor finalize removes May row/key
  sim.nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  assert.deepEqual(sim.purgeExpired(), { deletedBindings: 0, deletedLedger: 0 });
  assert.equal(sim.finalizeRetiredKeys().finalizedKeys, 0);
  assert.equal(sim.keys.find((k) => k.keyVersion === 1)?.status, "retiring");

  // Move to June 5 (past June 2 00:00 UTC expiry): consume under key 2
  sim.nowMs = Date.UTC(2026, 5, 5, 12, 0, 0);
  sim.consumeOcr("u1", "req-jun", sha256Hex("jun"));

  // Key finalization BEFORE purge refuses to shred key 1 while ledger/binding reference it
  assert.equal(sim.finalizeRetiredKeys().finalizedKeys, 0);
  assert.equal(sim.keys.find((k) => k.keyVersion === 1)?.status, "retiring");

  // Purge removes expired May ledger + binding ONLY; retiring key 1 stays untouched until separate finalize call
  const purged = sim.purgeExpired();
  assert.equal(purged.deletedBindings, 1);
  assert.equal(purged.deletedLedger, 1);
  assert.equal(sim.keys.find((k) => k.keyVersion === 1)?.status, "retiring");
  assert.notEqual(sim.keys.find((k) => k.keyVersion === 1)?.hmacSecret, null);

  // Repeated purge is idempotent
  assert.deepEqual(sim.purgeExpired(), { deletedBindings: 0, deletedLedger: 0 });

  // Active request binding alone must still block shredding
  sim.bindings.set("u1:dangling-v1", {
    userId: "u1",
    requestId: "dangling-v1",
    identityHash: "a".repeat(64),
    keyVersion: 1,
    utcMonth: "2026-06",
    expiresAtMs: Date.UTC(2026, 6, 2, 0, 0, 0),
  });
  assert.equal(sim.finalizeRetiredKeys().finalizedKeys, 0);
  sim.bindings.delete("u1:dangling-v1");

  // Separate finalization transaction shreds key 1 once zero ledger/binding references remain
  assert.equal(sim.finalizeRetiredKeys().finalizedKeys, 1);
  assert.equal(sim.ledger.size, 1);
  assert.equal(sim.bindings.size, 1);
  assert.equal(sim.keys.find((k) => k.keyVersion === 1)?.hmacSecret, null);
  assert.equal(sim.keys.find((k) => k.keyVersion === 1)?.status, "retired");
  // Idempotent repeat finalize does not touch active key 2
  assert.equal(sim.finalizeRetiredKeys().finalizedKeys, 0);
  assert.equal(sim.keys.find((k) => k.keyVersion === 2)?.status, "active");
});

// ---------------------------------------------------------------------------
// Summary Output
// ---------------------------------------------------------------------------
let failed = 0;
for (const r of results) {
  if (r.pass) {
    console.log(`PASS  ${r.name}`);
  } else {
    failed++;
    console.error(`FAIL  ${r.name}\n      ${r.detail}`);
  }
}

console.log(`\nSummary: ${results.length - failed}/${results.length} passed (offline static + simulation only; live PostgreSQL tests NOT run).`);
if (failed > 0) {
  process.exit(1);
}
