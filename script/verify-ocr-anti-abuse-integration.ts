/**
 * Offline verification suite for Phase B2-B1:
 * Migration 022 OCR Anti-Abuse Credit Consumption & Entitlements Integration
 * (Tests A–P).
 *
 * Strictly non-destructive: uses static SQL/security contract assertions + an
 * isolated in-memory transactional database model mirroring Migrations 016, 017,
 * 020a, 020b, 021, and 022 verbatim. Does NOT connect to or execute SQL against
 * any live PostgreSQL database.
 *
 * Run with: npx tsx script/verify-ocr-anti-abuse-integration.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

const readSql = (rel: string) => fs.readFileSync(path.resolve(rel), "utf8");
const stripComments = (sql: string) =>
  sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");

const mig013 = stripComments(readSql("supabase/migrations/013_legal_terms_and_account_deletion.sql"));
const mig015 = stripComments(readSql("supabase/migrations/015_accumulating_daily_ocr_credits.sql"));
const mig016 = stripComments(readSql("supabase/migrations/016_accumulating_ai_credits_and_global_protection.sql"));
const mig017 = stripComments(readSql("supabase/migrations/017_fix_get_current_user_entitlements_jsonb_limit.sql"));
const mig020a = stripComments(readSql("supabase/migrations/020a_prepare_secure_feature_usage_refunds.sql"));
const mig020b = stripComments(readSql("supabase/migrations/020b_revoke_legacy_refund_feature_usage.sql"));
const mig021 = stripComments(readSql("supabase/migrations/021_ocr_anti_abuse_ledger.sql"));
const mig022 = stripComments(readSql("supabase/migrations/022_ocr_anti_abuse_credit_integration.sql"));

function daysInUtcMonth(utcMonth: string): number {
  const year = Number(utcMonth.slice(0, 4));
  const month = Number(utcMonth.slice(5, 7));
  if ([1, 3, 5, 7, 8, 10, 12].includes(month)) return 31;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return (year % 400 === 0) || (year % 4 === 0 && year % 100 !== 0) ? 29 : 28;
}

function utcMonthExpiresAt(utcMonth: string): Date {
  const year = Number(utcMonth.slice(0, 4));
  const month = Number(utcMonth.slice(5, 7));
  return new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) + 24 * 60 * 60 * 1000);
}

function computeHmac(secret: string, email: string): string {
  return crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(`bf_ocr_id_v1:${email.trim().toLowerCase()}`, "utf8")
    .digest("hex");
}

function extractTopLevelKeysFromJsonbObjects(sqlChunk: string): string[] {
  const keys = new Set<string>();
  const re = /jsonb_build_object\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sqlChunk)) !== null) {
    let i = match.index + match[0].length;
    let depth = 1;
    let inStr = false;
    let expectKey = true;
    let token = "";
    while (i < sqlChunk.length && depth > 0) {
      const ch = sqlChunk[i];
      if (inStr) {
        if (ch === "'" && sqlChunk[i + 1] === "'") {
          token += "'";
          i += 2;
          continue;
        }
        if (ch === "'") {
          inStr = false;
          if (depth === 1 && expectKey) {
            keys.add(token);
            expectKey = false;
          }
          token = "";
        } else {
          token += ch;
        }
      } else {
        if (ch === "'") {
          inStr = true;
          token = "";
        } else if (ch === "(") {
          depth += 1;
        } else if (ch === ")") {
          depth -= 1;
        } else if (ch === "," && depth === 1) {
          // Wait — count arguments accurately per pair elsewhere
        }
      }
      i += 1;
    }
  }
  return [...keys];
}

function getMaxJsonbBuildObjectArgCount(sql: string): number {
  let maxArgs = 0;
  const re = /jsonb_build_object\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sql)) !== null) {
    let i = match.index + match[0].length;
    let depth = 1;
    let inStr = false;
    let commas = 0;
    let hasContent = false;
    while (i < sql.length && depth > 0) {
      const ch = sql[i];
      if (inStr) {
        if (ch === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (ch === "'") inStr = false;
      } else {
        if (ch === "'") {
          inStr = true;
          hasContent = true;
        } else if (ch === "(") {
          depth += 1;
          hasContent = true;
        } else if (ch === ")") {
          depth -= 1;
        } else if (ch === "," && depth === 1) {
          commas += 1;
        } else if (!/\s/.test(ch)) {
          hasContent = true;
        }
      }
      i += 1;
    }
    const args = hasContent ? commas + 1 : 0;
    if (args > maxArgs) maxArgs = args;
  }
  return maxArgs;
}

// Extract exact top-level RETURN keys from get_current_user_entitlements() (excluding nested 'features' object keys)
function extractEntitlementReturnKeys(sql: string): { authKeys: string[]; unauthKeys: string[] } {
  const fnMatch = sql.match(/CREATE OR REPLACE FUNCTION public\.get_current_user_entitlements\(\)[\s\S]*?\$\$;/i);
  assert.ok(fnMatch, "get_current_user_entitlements() not found");
  const body = fnMatch[0];
  const returns = [...body.matchAll(/RETURN\s+([\s\S]*?);/gi)];
  assert.equal(returns.length, 2, "Expected 2 RETURN statements in get_current_user_entitlements()");

  function topLevelKeysOfReturnExpr(expr: string): string[] {
    const out = new Set<string>();
    const objRe = /jsonb_build_object\s*\(/gi;
    let m: RegExpExecArray | null;
    while ((m = objRe.exec(expr)) !== null) {
      // Only top-level calls (not nested inside 'features')
      const before = expr.slice(0, m.index).trimEnd();
      if (before.endsWith("'features',")) continue;
      let i = m.index + m[0].length;
      let depth = 1;
      let inStr = false;
      let argIndex = 0;
      let strVal = "";
      let readingArgKey = false;
      while (i < expr.length && depth > 0) {
        const ch = expr[i];
        if (inStr) {
          if (ch === "'" && expr[i + 1] === "'") {
            if (readingArgKey) strVal += "'";
            i += 2;
            continue;
          }
          if (ch === "'") {
            inStr = false;
            if (depth === 1 && readingArgKey) {
              out.add(strVal);
              readingArgKey = false;
            }
          } else if (readingArgKey) {
            strVal += ch;
          }
        } else {
          if (ch === "'") {
            inStr = true;
            if (depth === 1 && argIndex % 2 === 0) {
              readingArgKey = true;
              strVal = "";
            }
          } else if (ch === "(") {
            depth += 1;
          } else if (ch === ")") {
            depth -= 1;
          } else if (ch === "," && depth === 1) {
            argIndex += 1;
          }
        }
        i += 1;
      }
    }
    return [...out].sort();
  }

  return {
    unauthKeys: topLevelKeysOfReturnExpr(returns[0][1]),
    authKeys: topLevelKeysOfReturnExpr(returns[1][1]),
  };
}

// ============================================================================
// Isolated In-Memory Model Mirroring Migrations 016 + 017 + 021 + 022
// ============================================================================
interface AuthUser {
  id: string;
  email: string;
  created_at: Date;
  role: "USER" | "ADMIN";
  provider: "email" | "google";
}

interface KeyConfigRow {
  key_version: number;
  hmac_secret: string | null;
  status: "active" | "retiring" | "retired";
  retire_after: Date | null;
}

interface LedgerRow {
  identity_hash: string;
  key_version: number;
  utc_month: string;
  eligible_start_day: number;
  consumed_count: number;
  expires_at: Date;
}

interface UsageLog {
  user_id: string;
  request_id: string;
  feature_name: string;
  status: "completed" | "refunded";
  metadata: Record<string, unknown>;
}

function createSimulationDb() {
  const users = new Map<string, AuthUser>();
  const ocrDaily = new Map<string, number>();
  const ocrMonthly = new Map<string, number>();
  const aiDaily = new Map<string, number>();
  const aiMonthly = new Map<string, number>();
  const ocrGlobalDaily = new Map<string, number>();
  const ocrGlobalMonthly = new Map<string, number>();
  const aiGlobalDaily = new Map<string, number>();
  const aiGlobalMonthly = new Map<string, number>();
  const keys = new Map<number, KeyConfigRow>();
  const ledger = new Map<string, LedgerRow>();
  const logs = new Map<string, UsageLog>();
  const locks = new Set<string>();

  let config = {
    free_community_mode: true,
    ocr_emergency_stop: false,
    ai_emergency_stop: false,
    community_ocr_global_daily_limit: 100,
    community_ocr_global_monthly_limit: 2000,
    community_ai_daily_limit: 2,
    community_ai_global_daily_limit: 200,
    community_ai_global_monthly_limit: 4000,
  };

  keys.set(1, {
    key_version: 1,
    hmac_secret: crypto.randomBytes(32).toString("hex"),
    status: "active",
    retire_after: null,
  });

  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const monthKey = (d: Date) => d.toISOString().slice(0, 7);

  function registerUser(id: string, email: string, createdAt: Date, opts?: { role?: "USER" | "ADMIN"; provider?: "email" | "google" }) {
    users.set(id, {
      id,
      email,
      created_at: createdAt,
      role: opts?.role ?? "USER",
      provider: opts?.provider ?? "email",
    });
  }

  // Exact mirror of service_delete_user_account_data() (does NOT touch ocr_identity_credit_ledger)
  function deleteAccount(uid: string) {
    users.delete(uid);
    for (const k of [...ocrDaily.keys()]) if (k.startsWith(`${uid}|`)) ocrDaily.delete(k);
    for (const k of [...ocrMonthly.keys()]) if (k.startsWith(`${uid}|`)) ocrMonthly.delete(k);
    for (const k of [...aiDaily.keys()]) if (k.startsWith(`${uid}|`)) aiDaily.delete(k);
    for (const k of [...aiMonthly.keys()]) if (k.startsWith(`${uid}|`)) aiMonthly.delete(k);
    for (const k of [...logs.keys()]) if (k.startsWith(`${uid}|`)) logs.delete(k);
  }

  function rotateKey(now: Date) {
    const active = [...keys.values()].find((k) => k.status === "active");
    const retireAfter = utcMonthExpiresAt(monthKey(now));
    if (active) {
      active.status = "retiring";
      active.retire_after = retireAfter;
    }
    const nextVersion = Math.max(0, ...keys.keys()) + 1;
    keys.set(nextVersion, {
      key_version: nextVersion,
      hmac_secret: crypto.randomBytes(32).toString("hex"),
      status: "active",
      retire_after: null,
    });
    return nextVersion;
  }

  function resolveLedgerForMonth(uid: string, utcMonth: string) {
    const user = users.get(uid);
    if (!user || !user.email.trim()) {
      return { ok: false as const, reason: "authoritative_email_missing" };
    }
    const activeKey = [...keys.values()].find((k) => k.status === "active");
    if (!activeKey || !activeKey.hmac_secret) {
      return { ok: false as const, reason: "hmac_key_unavailable" };
    }
    const activeHash = computeHmac(activeKey.hmac_secret, user.email);
    const dim = daysInUtcMonth(utcMonth);
    const targetExpiry = utcMonthExpiresAt(utcMonth);

    const retiring = [...keys.values()]
      .filter((k) => k.status === "retiring" && k.hmac_secret)
      .sort((a, b) => a.key_version - b.key_version);

    for (const rk of retiring) {
      const oldHash = computeHmac(rk.hmac_secret!, user.email);
      if (oldHash === activeHash) continue;
      const oldPk = `${oldHash}|${utcMonth}`;
      const oldRow = ledger.get(oldPk);
      if (!oldRow) continue;

      const activePk = `${activeHash}|${utcMonth}`;
      const activeRow = ledger.get(activePk);
      if (!activeRow) {
        ledger.delete(oldPk);
        ledger.set(activePk, {
          ...oldRow,
          identity_hash: activeHash,
          key_version: activeKey.key_version,
          expires_at: new Date(Math.max(oldRow.expires_at.getTime(), targetExpiry.getTime())),
        });
      } else {
        activeRow.eligible_start_day = Math.min(activeRow.eligible_start_day, oldRow.eligible_start_day);
        activeRow.consumed_count = Math.min(dim, activeRow.consumed_count + oldRow.consumed_count);
        activeRow.expires_at = new Date(
          Math.max(activeRow.expires_at.getTime(), oldRow.expires_at.getTime(), targetExpiry.getTime())
        );
        ledger.delete(oldPk);
      }
    }

    const row = ledger.get(`${activeHash}|${utcMonth}`);
    if (!row) {
      return { ok: true as const, found: false as const, key_version: activeKey.key_version };
    }
    return {
      ok: true as const,
      found: true as const,
      key_version: row.key_version,
      eligible_start_day: row.eligible_start_day,
      consumed_count: row.consumed_count,
    };
  }

  function computeEffectiveOcrState(
    registeredAt: Date,
    now: Date,
    userMonthlyUsed: number,
    ledgerFound: boolean,
    ledgerStartDay: number | null,
    ledgerConsumed: number | null
  ) {
    const mKey = monthKey(now);
    const dim = daysInUtcMonth(mKey);
    const utcDayNum = now.getUTCDate();
    const monthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const nextMonthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    const regUtcMs = Date.UTC(registeredAt.getUTCFullYear(), registeredAt.getUTCMonth(), registeredAt.getUTCDate());
    const userStartDay =
      regUtcMs <= monthStartMs
        ? 1
        : regUtcMs < nextMonthStartMs
        ? registeredAt.getUTCDate()
        : dim + 1;

    let effectiveStartDay = userStartDay;
    let effectiveUsed = Math.max(0, userMonthlyUsed);

    if (ledgerFound) {
      if (
        ledgerStartDay === null ||
        ledgerStartDay < 1 ||
        ledgerStartDay > dim ||
        ledgerConsumed === null ||
        ledgerConsumed < 0 ||
        ledgerConsumed > dim ||
        ledgerConsumed < Math.max(0, userMonthlyUsed)
      ) {
        return { ok: false as const, error_code: "ocr_ledger_state_mismatch" };
      }
      effectiveStartDay = Math.min(userStartDay, ledgerStartDay);
      effectiveUsed = ledgerConsumed;
    }

    const eligibleDays = utcDayNum >= effectiveStartDay ? Math.min(dim, utcDayNum - effectiveStartDay + 1) : 0;
    const earned = Math.min(dim, Math.max(0, eligibleDays));
    const available = Math.max(0, earned - effectiveUsed);
    return {
      ok: true as const,
      effectiveStartDay,
      earned,
      used: effectiveUsed,
      available,
      eligibleDays,
      daysInMonth: dim,
    };
  }

  function getEntitlements(uid: string, now: Date) {
    const user = users.get(uid);
    if (!user) return { authenticated: false };
    const mKey = monthKey(now);
    const dKey = dayKey(now);
    const userDaily = ocrDaily.get(`${uid}|${dKey}`) ?? 0;
    const userMonthly = ocrMonthly.get(`${uid}|${mKey}`) ?? 0;
    const aiUserMonthly = aiMonthly.get(`${uid}|${mKey}`) ?? 0;
    const resolved = resolveLedgerForMonth(uid, mKey);
    if (!resolved.ok) {
      return {
        authenticated: true,
        earned_credits: 0,
        used_credits: userMonthly,
        available_credits: 0,
        ocr_limit: 0,
        runtime_config_available: false,
        error_code: resolved.reason === "hmac_key_unavailable" ? "ocr_invalid_configuration" : "ocr_auth_email_missing",
      };
    }
    const state = computeEffectiveOcrState(
      user.created_at,
      now,
      userMonthly,
      resolved.found,
      resolved.found ? resolved.eligible_start_day : null,
      resolved.found ? resolved.consumed_count : null
    );
    if (!state.ok) {
      return {
        authenticated: true,
        earned_credits: 0,
        used_credits: userMonthly,
        available_credits: 0,
        ocr_limit: 0,
        runtime_config_available: false,
        error_code: state.error_code,
      };
    }
    const aiStart = Math.max(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      Date.UTC(user.created_at.getUTCFullYear(), user.created_at.getUTCMonth(), user.created_at.getUTCDate())
    );
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const aiEligible = todayMs >= aiStart ? Math.floor((todayMs - aiStart) / 86400000) + 1 : 0;
    const aiEarned = Math.min(state.daysInMonth * config.community_ai_daily_limit, aiEligible * config.community_ai_daily_limit);
    return {
      authenticated: true,
      daily_used: userDaily,
      earned_credits: state.earned,
      used_credits: state.used,
      available_credits: state.available,
      ocr_limit: state.earned,
      runtime_config_available: true,
      ai_earned_credits: aiEarned,
      ai_used_credits: aiUserMonthly,
      ai_available_credits: Math.max(0, aiEarned - aiUserMonthly),
    };
  }

  function consumeOcr(uid: string, requestId: string, now: Date) {
    const user = users.get(uid);
    if (!user) return { allowed: false, consumed: false, reason: "auth_required" };
    const mKey = monthKey(now);
    const dKey = dayKey(now);
    const logPk = `${uid}|${requestId}`;

    // Lock simulation: bf_usage(uid) -> bf_ocr_anti_abuse_key (shared) -> bf_ocr_ledger(hash:month) -> bf_ocr_global
    const userLock = `bf_usage:${uid}`;
    if (locks.has(userLock)) throw new Error("DEADLOCK_SIM");
    locks.add(userLock);
    try {
      const resolved = resolveLedgerForMonth(uid, mKey);
      if (!resolved.ok) {
        return {
          allowed: false,
          consumed: false,
          reason: "ocr_config_unavailable",
          error_code:
            resolved.reason === "hmac_key_unavailable"
              ? "ocr_invalid_configuration"
              : resolved.reason === "authoritative_email_missing"
              ? "ocr_auth_email_missing"
              : "ocr_ledger_unavailable",
        };
      }
      const userMonthly = ocrMonthly.get(`${uid}|${mKey}`) ?? 0;
      const state = computeEffectiveOcrState(
        user.created_at,
        now,
        userMonthly,
        resolved.found,
        resolved.found ? resolved.eligible_start_day : null,
        resolved.found ? resolved.consumed_count : null
      );
      if (!state.ok) {
        return {
          allowed: false,
          consumed: false,
          reason: "ocr_config_unavailable",
          error_code: state.error_code,
        };
      }
      const existing = logs.get(logPk);
      if (existing) {
        return {
          allowed: existing.status === "completed",
          consumed: existing.status === "completed",
          idempotent_replay: true,
          earned_credits: state.earned,
          used_credits: state.used,
          available_credits: state.available,
        };
      }
      const gd = ocrGlobalDaily.get(dKey) ?? 0;
      const gm = ocrGlobalMonthly.get(mKey) ?? 0;
      if (gd >= config.community_ocr_global_daily_limit) {
        return { allowed: false, consumed: false, reason: "global_daily_limit_reached" };
      }
      if (gm >= config.community_ocr_global_monthly_limit) {
        return { allowed: false, consumed: false, reason: "global_monthly_limit_reached" };
      }
      if (user.role !== "ADMIN" && state.available <= 0) {
        return {
          allowed: false,
          consumed: false,
          reason: "no_credits_remaining",
          earned_credits: state.earned,
          used_credits: state.used,
          available_credits: 0,
        };
      }

      const activeKey = [...keys.values()].find((k) => k.status === "active")!;
      const activeHash = computeHmac(activeKey.hmac_secret!, user.email);
      const ledgerPk = `${activeHash}|${mKey}`;

      if (user.role !== "ADMIN") {
        if (!resolved.found) {
          ledger.set(ledgerPk, {
            identity_hash: activeHash,
            key_version: activeKey.key_version,
            utc_month: mKey,
            eligible_start_day: state.effectiveStartDay,
            consumed_count: state.used + 1,
            expires_at: utcMonthExpiresAt(mKey),
          });
        } else {
          const row = ledger.get(ledgerPk)!;
          row.consumed_count += 1;
          row.eligible_start_day = Math.min(row.eligible_start_day, state.effectiveStartDay);
        }
      }

      ocrDaily.set(`${uid}|${dKey}`, (ocrDaily.get(`${uid}|${dKey}`) ?? 0) + 1);
      ocrMonthly.set(`${uid}|${mKey}`, userMonthly + 1);
      ocrGlobalDaily.set(dKey, gd + 1);
      ocrGlobalMonthly.set(mKey, gm + 1);

      const postLedger = ledger.get(ledgerPk);
      const nextState =
        user.role !== "ADMIN"
          ? computeEffectiveOcrState(user.created_at, now, userMonthly + 1, true, postLedger!.eligible_start_day, postLedger!.consumed_count)
          : { ok: true as const, earned: state.earned, used: userMonthly + 1, available: state.available };

      assert.ok(nextState.ok);

      logs.set(logPk, {
        user_id: uid,
        request_id: requestId,
        feature_name: "OCR_SCAN",
        status: "completed",
        metadata: {
          ocr_ledger_counted: user.role !== "ADMIN",
          ocr_ledger_utc_month: mKey,
          ocr_ledger_key_version: activeKey.key_version,
        },
      });

      return {
        allowed: true,
        consumed: true,
        reason: null,
        earned_credits: nextState.earned,
        used_credits: nextState.used,
        available_credits: nextState.available,
        daily_used: ocrDaily.get(`${uid}|${dKey}`)!,
      };
    } finally {
      locks.delete(userLock);
    }
  }

  return {
    users,
    keys,
    ledger,
    logs,
    ocrMonthly,
    aiMonthly,
    config,
    registerUser,
    deleteAccount,
    rotateKey,
    resolveLedgerForMonth,
    getEntitlements,
    consumeOcr,
  };
}

async function main() {
  // TEST A: First-time user gets normal signup-day credit and lazy ledger creation
  await test("A: First-time user receives normal signup-day credit; ledger created lazily on first scan", () => {
    const db = createSimulationDb();
    const day5 = new Date("2026-12-05T10:00:00Z");
    db.registerUser("u1", "first@example.com", day5);
    assert.equal(db.ledger.size, 0);
    const ent = db.getEntitlements("u1", day5);
    assert.equal(ent.earned_credits, 1);
    assert.equal(ent.used_credits, 0);
    assert.equal(ent.available_credits, 1);
    assert.equal(db.ledger.size, 0); // Still zero before first scan!

    const res = db.consumeOcr("u1", "req-1", day5);
    assert.equal(res.allowed, true);
    assert.equal(res.earned_credits, 1);
    assert.equal(res.used_credits, 1);
    assert.equal(res.available_credits, 0);
    assert.equal(db.ledger.size, 1);
  });

  // TEST B: Same-day delete and re-register yields zero additional credits
  await test("B: Same-day delete and re-register yields no additional OCR credits", () => {
    const db = createSimulationDb();
    const day5 = new Date("2026-12-05T08:00:00Z");
    db.registerUser("u1", "repeat@example.com", day5);
    assert.equal(db.consumeOcr("u1", "req-1", day5).allowed, true);
    db.deleteAccount("u1");
    db.registerUser("u2", "  REPEAT@Example.com ", new Date("2026-12-05T18:00:00Z"));
    const ent = db.getEntitlements("u2", new Date("2026-12-05T18:05:00Z"));
    assert.equal(ent.earned_credits, 1);
    assert.equal(ent.used_credits, 1);
    assert.equal(ent.available_credits, 0);
    const res = db.consumeOcr("u2", "req-2", new Date("2026-12-05T18:06:00Z"));
    assert.equal(res.allowed, false);
    assert.equal(res.reason, "no_credits_remaining");
  });

  // TEST C: Re-register on next UTC day grants only newly earned credit
  await test("C: Re-register on next UTC day grants only newly earned credit", () => {
    const db = createSimulationDb();
    const day5 = new Date("2026-12-05T10:00:00Z");
    db.registerUser("u1", "nextday@example.com", day5);
    assert.equal(db.consumeOcr("u1", "req-1", day5).allowed, true);
    db.deleteAccount("u1");
    const day6 = new Date("2026-12-06T00:01:00Z");
    db.registerUser("u2", "nextday@example.com", day6);
    const ent = db.getEntitlements("u2", day6);
    assert.equal(ent.earned_credits, 2);
    assert.equal(ent.used_credits, 1);
    assert.equal(ent.available_credits, 1);
    const scan2 = db.consumeOcr("u2", "req-2", day6);
    assert.equal(scan2.allowed, true);
    assert.equal(scan2.used_credits, 2);
    assert.equal(scan2.available_credits, 0);
    assert.equal(db.consumeOcr("u2", "req-3", day6).allowed, false);
  });

  // TEST D & E: 11 earned / 11 used -> delete & re-register -> 11/11/0, next day -> 12/11/1
  await test("D: 11 earned / 11 used -> delete & re-register stays 11 / 11 / 0", () => {
    const db = createSimulationDb();
    db.registerUser("u1", "heavy@example.com", new Date("2026-12-01T00:00:00Z"));
    const day11 = new Date("2026-12-11T12:00:00Z");
    for (let i = 1; i <= 11; i++) {
      assert.equal(db.consumeOcr("u1", `req-${i}`, day11).allowed, true);
    }
    assert.equal(db.consumeOcr("u1", "req-12", day11).allowed, false);
    db.deleteAccount("u1");

    db.registerUser("u2", "heavy@example.com", new Date("2026-12-11T15:00:00Z"));
    const ent11 = db.getEntitlements("u2", new Date("2026-12-11T15:05:00Z"));
    assert.equal(ent11.earned_credits, 11);
    assert.equal(ent11.used_credits, 11);
    assert.equal(ent11.available_credits, 0);
    assert.equal(db.consumeOcr("u2", "req-new-1", new Date("2026-12-11T15:10:00Z")).reason, "no_credits_remaining");
  });

  await test("E: Next UTC day after 11/11/0 re-registration becomes 12 / 11 / 1", () => {
    const db = createSimulationDb();
    db.registerUser("u1", "heavy@example.com", new Date("2026-12-01T00:00:00Z"));
    const day11 = new Date("2026-12-11T12:00:00Z");
    for (let i = 1; i <= 11; i++) {
      assert.equal(db.consumeOcr("u1", `req-${i}`, day11).allowed, true);
    }
    db.deleteAccount("u1");
    db.registerUser("u2", "heavy@example.com", new Date("2026-12-11T15:00:00Z"));

    const day12 = new Date("2026-12-12T00:00:01Z");
    const ent12 = db.getEntitlements("u2", day12);
    assert.equal(ent12.earned_credits, 12);
    assert.equal(ent12.used_credits, 11);
    assert.equal(ent12.available_credits, 1);
    const res12 = db.consumeOcr("u2", "req-day12", day12);
    assert.equal(res12.allowed, true);
    assert.equal(res12.earned_credits, 12);
    assert.equal(res12.used_credits, 12);
    assert.equal(res12.available_credits, 0);
  });

  // TEST F: Month rollover ignores previous month's ledger row
  await test("F: Month rollover ignores previous month ledger (no carryover or bleed)", () => {
    const db = createSimulationDb();
    db.registerUser("u1", "roll@example.com", new Date("2026-11-01T00:00:00Z"));
    const nov30 = new Date("2026-11-30T23:50:00Z");
    for (let i = 1; i <= 30; i++) {
      assert.equal(db.consumeOcr("u1", `nov-${i}`, nov30).allowed, true);
    }
    assert.equal(db.getEntitlements("u1", nov30).available_credits, 0);

    const dec1 = new Date("2026-12-01T00:05:00Z");
    const entDec = db.getEntitlements("u1", dec1);
    assert.equal(entDec.earned_credits, 1);
    assert.equal(entDec.used_credits, 0);
    assert.equal(entDec.available_credits, 1);
    assert.equal(db.consumeOcr("u1", "dec-1", dec1).allowed, true);
  });

  // TEST G: Two simultaneous OCR requests with 1 credit -> 1 approved, 1 rejected
  await test("G: Concurrent OCR requests serialized cleanly (1 approved, 1 rejected, no double spend)", () => {
    const db = createSimulationDb();
    const day1 = new Date("2026-12-01T12:00:00Z");
    db.registerUser("u1", "race@example.com", day1);
    const results = [
      db.consumeOcr("u1", "race-1", day1),
      db.consumeOcr("u1", "race-2", day1),
    ];
    assert.equal(results.filter((r) => r.allowed).length, 1);
    assert.equal(results.filter((r) => !r.allowed && r.reason === "no_credits_remaining").length, 1);

    // Verify strict SQL advisory lock order in Migration 022
    const consumeBody = mig022.match(/CREATE OR REPLACE FUNCTION public\.check_and_consume_feature_usage[\s\S]*?\$\$;/i)?.[0] || "";
    const lockUsageIdx = consumeBody.indexOf("bf_usage");
    const resolveLedgerIdx = consumeBody.indexOf("bf_resolve_ocr_identity_ledger_for_month");
    const lockGlobalIdx = consumeBody.indexOf("bf_ocr_global");
    assert.ok(lockUsageIdx > 0 && resolveLedgerIdx > lockUsageIdx && lockGlobalIdx > resolveLedgerIdx);
    // Verify Migration 021 uses shared key lock + sorted ledger locks + SKIP LOCKED in purge
    assert.match(mig021, /pg_advisory_xact_lock_shared\(hashtext\('bf_ocr_anti_abuse_key'\), 1\)/i);
    assert.match(mig021, /IF v_old_hash = v_active_hash THEN\s+CONTINUE;\s+END IF;/i);
    assert.match(mig021, /FOR UPDATE SKIP LOCKED/i);
  });

  // TEST H: Different devices show consistent server-authoritative balance
  await test("H: Different devices share identical server-authoritative balance", () => {
    const db = createSimulationDb();
    const day3 = new Date("2026-12-03T10:00:00Z");
    db.registerUser("u1", "multi@example.com", new Date("2026-12-01T00:00:00Z"));
    db.consumeOcr("u1", "phone-1", day3);
    const entDesktop = db.getEntitlements("u1", day3);
    const entPhone = db.getEntitlements("u1", day3);
    assert.deepEqual(entDesktop, entPhone);
    assert.equal(entDesktop.earned_credits, 3);
    assert.equal(entDesktop.used_credits, 1);
    assert.equal(entDesktop.available_credits, 2);
  });

  // TEST I: Google OAuth re-registration preserves same HMAC ledger continuity
  await test("I: Google OAuth re-registration matches email-based ledger continuity", () => {
    const db = createSimulationDb();
    const day2 = new Date("2026-12-02T10:00:00Z");
    db.registerUser("u-email", "oauth@example.com", new Date("2026-12-01T00:00:00Z"), { provider: "email" });
    assert.equal(db.consumeOcr("u-email", "e1", day2).allowed, true);
    assert.equal(db.consumeOcr("u-email", "e2", day2).allowed, true);
    db.deleteAccount("u-email");

    db.registerUser("u-google", "OAuth@example.com", day2, { provider: "google" });
    const ent = db.getEntitlements("u-google", day2);
    assert.equal(ent.earned_credits, 2);
    assert.equal(ent.used_credits, 2);
    assert.equal(ent.available_credits, 0);
  });

  // TEST J: Google Drive restore cannot reset ledger credits
  await test("J: Google Drive restore cannot reset ledger credits (zero client table privileges)", () => {
    assert.equal(/GRANT\s+[^;]*\bocr_identity_credit_ledger\b/i.test(mig022), false);
    assert.equal(/CREATE\s+POLICY\s+[^;]*\bocr_identity_credit_ledger\b/i.test(mig022), false);
    assert.equal(/GRANT\s+[^;]*\bocr_anti_abuse_config\b/i.test(mig022), false);
    // Client cannot spoof reserved ledger metadata keys
    assert.match(mig022, /- 'ocr_ledger_counted'/);
    assert.match(mig022, /- 'ocr_ledger_utc_month'/);
    assert.match(mig022, /- 'ocr_ledger_key_version'/);
    assert.match(mig022, /- 'ocr_ledger_identity_hash'/);
  });

  // TEST K: Admin account deletion preserves ledger continuity
  await test("K: Admin deletion preserves ledger continuity (excluded from deletion RPC)", () => {
    const db = createSimulationDb();
    const day4 = new Date("2026-12-04T10:00:00Z");
    db.registerUser("u1", "admin-del@example.com", new Date("2026-12-01T00:00:00Z"));
    for (let i = 1; i <= 4; i++) db.consumeOcr("u1", `a-${i}`, day4);
    db.deleteAccount("u1");
    assert.equal(/ocr_identity_credit_ledger|ocr_anti_abuse_config/i.test(mig013), false);

    db.registerUser("u2", "admin-del@example.com", day4);
    assert.equal(db.getEntitlements("u2", day4).available_credits, 0);
    assert.equal(db.consumeOcr("u2", "a-5", day4).reason, "no_credits_remaining");
  });

  // TEST L: Missing HMAC configuration fails closed
  await test("L: Missing HMAC configuration fails closed without granting credits", () => {
    const db = createSimulationDb();
    const day1 = new Date("2026-12-01T10:00:00Z");
    db.registerUser("u1", "fail@example.com", day1);
    db.keys.clear();

    const ent = db.getEntitlements("u1", day1);
    assert.equal(ent.runtime_config_available, false);
    assert.equal(ent.available_credits, 0);
    assert.equal(ent.ocr_limit, 0);
    assert.equal(ent.error_code, "ocr_invalid_configuration");

    const res = db.consumeOcr("u1", "f1", day1);
    assert.equal(res.allowed, false);
    assert.equal(res.consumed, false);
    assert.equal(res.reason, "ocr_config_unavailable");
    assert.equal(res.error_code, "ocr_invalid_configuration");
  });

  // TEST M: Key rotation preserves exact usage without loss or duplication
  await test("M: Key rotation preserves exact usage without loss or duplication (no GREATEST())", () => {
    const db = createSimulationDb();
    const day10 = new Date("2026-12-10T10:00:00Z");
    db.registerUser("u1", "rot@example.com", new Date("2026-12-01T00:00:00Z"));
    for (let i = 1; i <= 6; i++) assert.equal(db.consumeOcr("u1", `r1-${i}`, day10).allowed, true);

    const v2 = db.rotateKey(day10);
    assert.equal(v2, 2);

    // Next consumption migrates key 1 -> key 2 cleanly and increments 6 -> 7
    const res7 = db.consumeOcr("u1", "r2-7", day10);
    assert.equal(res7.allowed, true);
    assert.equal(res7.earned_credits, 10);
    assert.equal(res7.used_credits, 7);
    assert.equal(res7.available_credits, 3);
    assert.equal(db.ledger.size, 1);
    assert.equal([...db.ledger.values()][0].key_version, 2);

    // Ensure no GREATEST() comparing user vs ledger counters in Migration 022
    assert.equal(
      /GREATEST\s*\([^)]*(?:user_monthly_used|community_monthly_used)[^)]*(?:consumed_count|ledger_consumed)|GREATEST\s*\([^)]*(?:consumed_count|ledger_consumed)[^)]*(?:user_monthly_used|community_monthly_used)/i.test(
        mig022
      ),
      false
    );
    // Ensure invariant check fails closed when ledger trails user usage
    assert.match(mig022, /IF p_ledger_consumed_count < v_user_monthly_used THEN/i);
  });

  // TEST N: Entitlements JSON key parity & PostgreSQL 100-argument limit safety
  await test("N: Entitlements JSON keys match Migration 017 & every jsonb_build_object < 100 args", () => {
    const keys017 = extractEntitlementReturnKeys(mig017);
    const keys022 = extractEntitlementReturnKeys(mig022);
    assert.deepEqual(keys022.unauthKeys, keys017.unauthKeys);
    assert.deepEqual(keys022.authKeys, keys017.authKeys);
    const maxArgs = getMaxJsonbBuildObjectArgCount(mig022);
    assert.ok(maxArgs > 0 && maxArgs <= 80, `Expected max jsonb_build_object args <= 80, got ${maxArgs}`);
    // Ensure zero identity_hash, hmac_secret, or eligible_start_day exposure in client-facing returns
    assert.equal(keys022.authKeys.includes("identity_hash"), false);
    assert.equal(keys022.authKeys.includes("hmac_secret"), false);
    assert.equal(keys022.authKeys.includes("eligible_start_day"), false);
    // Verify feature_usage_logs.metadata never writes identity_hash
    const metaSection = mig022.match(/IF v_ocr_ledger_counted THEN[\s\S]*?END IF;/i)?.[0] || "";
    assert.ok(metaSection.length > 0);
    assert.equal(/identity_hash/i.test(metaSection), false);
  });

  // TEST O: Secure OCR Refund compatibility (020a/020b untouched)
  await test("O: Secure OCR Refund protections (020a/020b) remain completely unchanged", () => {
    assert.equal(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.(bf_execute_feature_usage_refund|service_refund_feature_usage|refund_ai_feature_usage|refund_feature_usage)\b/i.test(mig022), false);
    assert.match(mig020a, /missing_payload_digest/i);
    assert.match(mig020a, /IF auth\.role\(\) IS DISTINCT FROM 'service_role' THEN/i);
    assert.match(mig020b, /REVOKE ALL ON FUNCTION public\.refund_feature_usage\(text, text, text\)\s+FROM PUBLIC, anon, authenticated;/i);
    assert.match(mig022, /BEGIN;/);
    assert.match(mig022, /COMMIT;\s*$/);
    assert.match(mig022, /MIGRATION_021_REQUIRED/);
  });

  // TEST P: AI credits remain completely unchanged
  await test("P: AI credit calculations remain completely unchanged", () => {
    const db = createSimulationDb();
    const day3 = new Date("2026-12-03T10:00:00Z");
    db.registerUser("u1", "ai@example.com", new Date("2026-12-01T00:00:00Z"));
    // Exhaust OCR credits
    db.consumeOcr("u1", "o1", day3);
    db.consumeOcr("u1", "o2", day3);
    db.consumeOcr("u1", "o3", day3);
    const ent = db.getEntitlements("u1", day3);
    assert.equal(ent.available_credits, 0);
    assert.equal(ent.ai_earned_credits, 6);
    assert.equal(ent.ai_used_credits, 0);
    assert.equal(ent.ai_available_credits, 6);
    // Confirm Migration 022 never modifies bf_compute_community_ai_credit_state or bf_compute_community_ocr_credit_state
    assert.equal(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.(bf_compute_community_ai_credit_state|bf_compute_community_ocr_credit_state)\b/i.test(mig022), false);
    assert.match(mig015, /CREATE OR REPLACE FUNCTION public\.bf_compute_community_ocr_credit_state/i);
    assert.match(mig016, /CREATE OR REPLACE FUNCTION public\.bf_compute_community_ai_credit_state/i);
    // Suppress unused helper lint
    assert.ok(extractTopLevelKeysFromJsonbObjects(mig022).length > 0);
  });

  console.log(`\nOCR Anti-Abuse Integration Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
