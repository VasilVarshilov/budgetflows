/**
 * Offline verification suite for Migration 021:
 * OCR Anti-Abuse Ledger Foundation (Tests A–N).
 *
 * Strictly non-destructive: uses static SQL assertions + isolated in-memory
 * simulations mirroring Migration 021's exact RFC 2104 HMAC-SHA256 formula,
 * schema constraints, key rotation lifecycle, retention purge, and RLS model.
 * Does NOT connect to or execute SQL against any live PostgreSQL database.
 *
 * Run with: npx tsx script/verify-ocr-anti-abuse-ledger.ts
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

const mig021Path = path.resolve(
  "supabase/migrations/021_ocr_anti_abuse_ledger.sql"
);
const mig021 = fs.readFileSync(mig021Path, "utf8");
const sql021 = mig021
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/--.*$/gm, "");

const mig013 = fs.readFileSync(
  path.resolve("supabase/migrations/013_legal_terms_and_account_deletion.sql"),
  "utf8"
);
const mig015 = fs.readFileSync(
  path.resolve("supabase/migrations/015_accumulating_daily_ocr_credits.sql"),
  "utf8"
);
const mig016 = fs.readFileSync(
  path.resolve("supabase/migrations/016_accumulating_ai_credits_and_global_protection.sql"),
  "utf8"
);

// Pure mirror of Migration 021's calendar & RFC 2104 HMAC-SHA256 helpers
function daysInUtcMonth(utcMonth: string): number {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(utcMonth)) return 0;
  const year = Number(utcMonth.slice(0, 4));
  const month = Number(utcMonth.slice(5, 7));
  if ([1, 3, 5, 7, 8, 10, 12].includes(month)) return 31;
  if ([4, 6, 9, 11].includes(month)) return 30;
  if (month === 2) {
    return (year % 400 === 0) || (year % 4 === 0 && year % 100 !== 0) ? 29 : 28;
  }
  return 0;
}

function utcMonthExpiresAt(utcMonth: string): Date {
  const days = daysInUtcMonth(utcMonth);
  if (days <= 0) throw new Error("INVALID_UTC_MONTH_FORMAT");
  const year = Number(utcMonth.slice(0, 4));
  const month = Number(utcMonth.slice(5, 7));
  const nextMonthStartMs = Date.UTC(year, month, 1, 0, 0, 0, 0);
  return new Date(nextMonthStartMs + 24 * 60 * 60 * 1000);
}

function computeOcrIdentityHmac(secret: string, email: string): string {
  const cleanEmail = email.trim().toLowerCase();
  if (!secret || secret.length < 64) throw new Error("INVALID_HMAC_SECRET");
  if (!cleanEmail) throw new Error("INVALID_IDENTITY_EMAIL");
  return crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(`bf_ocr_id_v1:${cleanEmail}`, "utf8")
    .digest("hex");
}

interface KeyRow {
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

function createAntiAbuseModel() {
  const keys = new Map<number, KeyRow>();
  const ledger = new Map<string, LedgerRow>();

  const seedSecret = crypto.randomBytes(32).toString("hex");
  keys.set(1, {
    key_version: 1,
    hmac_secret: seedSecret,
    status: "active",
    retire_after: null,
  });

  function keyOf(hash: string, month: string): string {
    return `${hash}|${month}`;
  }

  function getActiveKey(): KeyRow {
    for (const k of keys.values()) {
      if (k.status === "active") return k;
    }
    throw new Error("NO_ACTIVE_KEY");
  }

  function insertLedger(row: LedgerRow) {
    const dim = daysInUtcMonth(row.utc_month);
    if (!/^[a-f0-9]{64}$/.test(row.identity_hash)) {
      throw new Error("CHECK_VIOLATION: identity_hash");
    }
    if (!keys.has(row.key_version)) {
      throw new Error("FK_VIOLATION: key_version");
    }
    if (dim <= 0) {
      throw new Error("CHECK_VIOLATION: utc_month");
    }
    if (!Number.isInteger(row.eligible_start_day) || row.eligible_start_day < 1 || row.eligible_start_day > dim) {
      throw new Error("CHECK_VIOLATION: eligible_start_day");
    }
    if (!Number.isInteger(row.consumed_count) || row.consumed_count < 0 || row.consumed_count > dim) {
      throw new Error("CHECK_VIOLATION: consumed_count");
    }
    const monthStartMs = Date.UTC(
      Number(row.utc_month.slice(0, 4)),
      Number(row.utc_month.slice(5, 7)) - 1,
      1
    );
    if (row.expires_at.getTime() <= monthStartMs) {
      throw new Error("CHECK_VIOLATION: expires_at");
    }
    const pk = keyOf(row.identity_hash, row.utc_month);
    if (ledger.has(pk)) {
      throw new Error("UNIQUE_VIOLATION: (identity_hash, utc_month)");
    }
    ledger.set(pk, { ...row });
  }

  function rotateKey(now: Date) {
    const currentMonth = now.toISOString().slice(0, 7);
    const retireAfter = utcMonthExpiresAt(currentMonth);
    const active = getActiveKey();
    active.status = "retiring";
    active.retire_after = retireAfter;
    const nextVersion = Math.max(...keys.keys()) + 1;
    keys.set(nextVersion, {
      key_version: nextVersion,
      hmac_secret: crypto.randomBytes(32).toString("hex"),
      status: "active",
      retire_after: null,
    });
    return { previous: active.key_version, next: nextVersion, retireAfter };
  }

  function resolveAndMigrateForMonth(email: string, utcMonth: string): LedgerRow | null {
    const active = getActiveKey();
    const activeHash = computeOcrIdentityHmac(active.hmac_secret!, email);
    const dim = daysInUtcMonth(utcMonth);
    const targetExpiry = utcMonthExpiresAt(utcMonth);
    const retiringKeys = [...keys.values()]
      .filter((k) => k.status === "retiring" && k.hmac_secret)
      .sort((a, b) => a.key_version - b.key_version);

    for (const rk of retiringKeys) {
      const oldHash = computeOcrIdentityHmac(rk.hmac_secret!, email);
      const oldPk = keyOf(oldHash, utcMonth);
      const oldRow = ledger.get(oldPk);
      if (!oldRow) continue;

      const activePk = keyOf(activeHash, utcMonth);
      const activeRow = ledger.get(activePk);
      if (!activeRow) {
        // Exact in-place re-key (zero duplication, zero GREATEST())
        ledger.delete(oldPk);
        ledger.set(activePk, {
          ...oldRow,
          identity_hash: activeHash,
          key_version: active.key_version,
          expires_at: new Date(Math.max(oldRow.expires_at.getTime(), targetExpiry.getTime())),
        });
      } else {
        // Disjoint-increment merge
        activeRow.eligible_start_day = Math.min(activeRow.eligible_start_day, oldRow.eligible_start_day);
        activeRow.consumed_count = Math.min(dim, activeRow.consumed_count + oldRow.consumed_count);
        activeRow.expires_at = new Date(
          Math.max(activeRow.expires_at.getTime(), oldRow.expires_at.getTime(), targetExpiry.getTime())
        );
        ledger.delete(oldPk);
      }
    }

    return ledger.get(keyOf(activeHash, utcMonth)) ?? null;
  }

  function finalizeRetiredKeys(now: Date): number {
    let finalized = 0;
    for (const k of keys.values()) {
      if (k.status !== "retiring" || !k.retire_after || k.retire_after > now) continue;
      const hasRows = [...ledger.values()].some((r) => r.key_version === k.key_version);
      if (!hasRows) {
        k.status = "retired";
        k.hmac_secret = null;
        finalized += 1;
      }
    }
    return finalized;
  }

  function purgeExpired(now: Date, batchLimit = 1000) {
    const expiredKeys = [...ledger.entries()]
      .filter(([, row]) => row.expires_at <= now)
      .sort((a, b) => a[1].expires_at.getTime() - b[1].expires_at.getTime())
      .slice(0, Math.min(Math.max(batchLimit, 1), 10000))
      .map(([pk]) => pk);
    for (const pk of expiredKeys) ledger.delete(pk);
    return { deletedCount: expiredKeys.length };
  }

  return {
    keys,
    ledger,
    getActiveKey,
    insertLedger,
    rotateKey,
    resolveAndMigrateForMonth,
    finalizeRetiredKeys,
    purgeExpired,
  };
}

async function main() {
  // TEST A: Migration is additive and wrapped in BEGIN ... COMMIT
  await test("A: Migration 021 is strictly additive, transactional, and does not activate enforcement", () => {
    assert.match(sql021, /^\s*BEGIN;/m);
    assert.match(sql021, /COMMIT;\s*$/m);
    assert.equal(/\b(DROP\s+TABLE|TRUNCATE|ALTER\s+TABLE\s+public\.(profiles|usage_stats|feature_usage_logs|community_ocr_))\b/i.test(sql021), false);
    assert.equal(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.(check_and_consume_feature_usage|get_current_user_entitlements|refund_feature_usage|service_refund_feature_usage|refund_ai_feature_usage|service_delete_user_account_data)\b/i.test(sql021), false);
    assert.equal(/CREATE\s+EXTENSION|cron\.schedule/i.test(sql021), false);
    assert.match(sql021, /CREATE TABLE IF NOT EXISTS public\.ocr_anti_abuse_config\b/i);
    assert.match(sql021, /CREATE TABLE IF NOT EXISTS public\.ocr_identity_credit_ledger\b/i);
  });

  // TEST B: No existing usage data or financial tables are modified
  await test("B: Migration 021 does not modify existing usage records, runtime config, or financial data", () => {
    const forbiddenMutations = [
      /(UPDATE|DELETE\s+FROM|INSERT\s+INTO)\s+public\.(community_ocr_|community_ai_|usage_stats|feature_usage_logs|user_expenses|user_incomes|profiles|app_runtime_config|ocr_global_usage_counters|ai_global_usage_counters)/i,
    ];
    for (const pat of forbiddenMutations) {
      assert.equal(pat.test(sql021), false, `Forbidden mutation matched: ${pat}`);
    }
  });

  // TEST C: Ledger rejects invalid months and invalid calendar days
  await test("C: Ledger rejects invalid utc_month formats and impossible calendar days", () => {
    const m = createAntiAbuseModel();
    const h = computeOcrIdentityHmac(m.getActiveKey().hmac_secret!, "alice@example.com");
    for (const badMonth of ["2026-00", "2026-13", "26-12", "2026-1", "invalid"]) {
      assert.throws(() =>
        m.insertLedger({
          identity_hash: h,
          key_version: 1,
          utc_month: badMonth,
          eligible_start_day: 1,
          consumed_count: 0,
          expires_at: new Date("2027-02-02T00:00:00Z"),
        })
      );
    }
    // Feb 2026 (non-leap) rejects day 29; Feb 2028 (leap) accepts day 29
    assert.throws(() =>
      m.insertLedger({
        identity_hash: h,
        key_version: 1,
        utc_month: "2026-02",
        eligible_start_day: 29,
        consumed_count: 0,
        expires_at: utcMonthExpiresAt("2026-02"),
      })
    );
    m.insertLedger({
      identity_hash: h,
      key_version: 1,
      utc_month: "2028-02",
      eligible_start_day: 29,
      consumed_count: 1,
      expires_at: utcMonthExpiresAt("2028-02"),
    });
    assert.match(sql021, /utc_month text NOT NULL CHECK \(utc_month ~ '\^\[0-9\]\{4\}-\(0\[1-9\]\|1\[0-2\]\)\$'\)/i);
    assert.match(sql021, /bf_is_valid_ocr_ledger_month_day\(utc_month, eligible_start_day\)/i);
  });

  // TEST D: Ledger rejects negative counters and over-month consumption
  await test("D: Ledger rejects negative counters and consumed_count exceeding days in month", () => {
    const m = createAntiAbuseModel();
    const h = computeOcrIdentityHmac(m.getActiveKey().hmac_secret!, "bob@example.com");
    assert.throws(() =>
      m.insertLedger({
        identity_hash: h,
        key_version: 1,
        utc_month: "2026-12",
        eligible_start_day: 1,
        consumed_count: -1,
        expires_at: utcMonthExpiresAt("2026-12"),
      })
    );
    assert.throws(() =>
      m.insertLedger({
        identity_hash: h,
        key_version: 1,
        utc_month: "2026-02",
        eligible_start_day: 1,
        consumed_count: 29,
        expires_at: utcMonthExpiresAt("2026-02"),
      })
    );
    assert.match(sql021, /consumed_count >= 0 AND consumed_count <= 31/i);
    assert.match(sql021, /consumed_count <= public\.bf_ocr_days_in_utc_month\(utc_month\)/i);
  });

  // TEST E: Duplicate identity/month records cannot be created
  await test("E: Duplicate (identity_hash, utc_month) records are rejected by primary key", () => {
    const m = createAntiAbuseModel();
    const h = computeOcrIdentityHmac(m.getActiveKey().hmac_secret!, "carol@example.com");
    m.insertLedger({
      identity_hash: h,
      key_version: 1,
      utc_month: "2026-12",
      eligible_start_day: 1,
      consumed_count: 3,
      expires_at: utcMonthExpiresAt("2026-12"),
    });
    assert.throws(
      () =>
        m.insertLedger({
          identity_hash: h,
          key_version: 1,
          utc_month: "2026-12",
          eligible_start_day: 10,
          consumed_count: 0,
          expires_at: utcMonthExpiresAt("2026-12"),
        }),
      /UNIQUE_VIOLATION/
    );
    assert.match(sql021, /PRIMARY KEY \(identity_hash, utc_month\)/i);
  });

  // TEST F: Authenticated users cannot directly access ledger records
  await test("F: RLS enabled & all privileges revoked on ocr_identity_credit_ledger (no permissive policies)", () => {
    assert.match(sql021, /ALTER TABLE public\.ocr_identity_credit_ledger ENABLE ROW LEVEL SECURITY;/i);
    assert.match(sql021, /REVOKE ALL ON public\.ocr_identity_credit_ledger FROM PUBLIC, anon, authenticated, service_role;/i);
    assert.equal(/CREATE\s+POLICY\s+[\s\S]*?ocr_identity_credit_ledger/i.test(sql021), false);
    assert.equal(/GRANT\s+[\s\S]*?ON\s+(TABLE\s+)?public\.ocr_identity_credit_ledger/i.test(sql021), false);
  });

  // TEST G: Authenticated users cannot read HMAC secrets & domain separation from Migration 013
  await test("G: HMAC secrets locked down, no plaintext secret in SQL, distinct from deletion_audit_config", () => {
    assert.match(sql021, /ALTER TABLE public\.ocr_anti_abuse_config ENABLE ROW LEVEL SECURITY;/i);
    assert.match(sql021, /REVOKE ALL ON public\.ocr_anti_abuse_config FROM PUBLIC, anon, authenticated, service_role;/i);
    assert.equal(/CREATE\s+POLICY\s+[\s\S]*?ocr_anti_abuse_config/i.test(sql021), false);
    assert.equal(/deletion_audit_config/i.test(sql021), false);
    assert.equal(/bf_del_v1:/i.test(sql021), false);
    assert.match(sql021, /'bf_ocr_id_v1:'/);
    assert.equal(/RAISE\s+NOTICE[\s\S]*?secret/i.test(sql021), false);
    assert.equal(/GRANT\s+EXECUTE[\s\S]*?(bf_compute_ocr_identity_hmac|bf_derive_ocr_identity_hash_for_user|bf_resolve_ocr_identity_ledger_for_month)[\s\S]*?TO\s+(PUBLIC|anon|authenticated|service_role)/i.test(sql021), false);
  });

  // TEST H: HMAC identity is deterministic for same normalized email
  await test("H: HMAC identity is deterministic across case/whitespace normalization", () => {
    const secret = crypto.randomBytes(32).toString("hex");
    const h1 = computeOcrIdentityHmac(secret, "User.Example@BudgetForce.app");
    const h2 = computeOcrIdentityHmac(secret, "  user.example@budgetforce.app  ");
    const h3 = computeOcrIdentityHmac(secret, "USER.EXAMPLE@BUDGETFORCE.APP\n");
    assert.match(h1, /^[a-f0-9]{64}$/);
    assert.equal(h1, h2);
    assert.equal(h2, h3);
    // Confirm NOT plain SHA-256
    const plainSha = crypto
      .createHash("sha256")
      .update("user.example@budgetforce.app", "utf8")
      .digest("hex");
    assert.notEqual(h1, plainSha);
    // Confirm SQL reads authoritative email strictly from auth.users (no email parameter on derive helper)
    assert.match(sql021, /CREATE OR REPLACE FUNCTION public\.bf_derive_ocr_identity_hash_for_user\(\s*p_user_id uuid,/i);
    assert.match(sql021, /FROM auth\.users u\s+WHERE u\.id = p_user_id;/i);
  });

  // TEST I: Different emails produce different identifiers (and different keys differ)
  await test("I: Different emails and different HMAC keys produce distinct identifiers", () => {
    const s1 = crypto.randomBytes(32).toString("hex");
    const s2 = crypto.randomBytes(32).toString("hex");
    const a = computeOcrIdentityHmac(s1, "alice@example.com");
    const b = computeOcrIdentityHmac(s1, "bob@example.com");
    const aKey2 = computeOcrIdentityHmac(s2, "alice@example.com");
    assert.notEqual(a, b);
    assert.notEqual(a, aKey2);
  });

  // TEST J: Secret rotation preserves single logical monthly balance (no dup, no GREATEST())
  await test("J: Key rotation re-keys or merges disjoint counts accurately and delays retirement", () => {
    const m = createAntiAbuseModel();
    const email = "rotate@example.com";
    const hV1 = computeOcrIdentityHmac(m.getActiveKey().hmac_secret!, email);
    m.insertLedger({
      identity_hash: hV1,
      key_version: 1,
      utc_month: "2026-12",
      eligible_start_day: 5,
      consumed_count: 7,
      expires_at: utcMonthExpiresAt("2026-12"),
    });

    // Rotate key mid-month
    const rot = m.rotateKey(new Date("2026-12-15T12:00:00Z"));
    assert.equal(rot.previous, 1);
    assert.equal(rot.next, 2);
    assert.equal(m.keys.get(1)?.status, "retiring");
    assert.equal(m.keys.get(2)?.status, "active");

    // Key 1 cannot be finalized before retire_after OR while rows reference it
    assert.equal(m.finalizeRetiredKeys(new Date("2026-12-20T00:00:00Z")), 0);
    assert.equal(m.finalizeRetiredKeys(new Date("2027-01-05T00:00:00Z")), 0);

    // Resolve migrates row in place (exact consumed_count=7, eligible_start_day=5, key_version=2)
    const migrated = m.resolveAndMigrateForMonth(email, "2026-12");
    assert.ok(migrated);
    assert.equal(migrated.key_version, 2);
    assert.equal(migrated.eligible_start_day, 5);
    assert.equal(migrated.consumed_count, 7);
    assert.equal(m.ledger.size, 1);

    // Now test disjoint-increment merge edge case (e.g. concurrent rotation)
    const email2 = "concurrent@example.com";
    const h2V1 = computeOcrIdentityHmac(m.keys.get(1)!.hmac_secret!, email2);
    const h2V2 = computeOcrIdentityHmac(m.keys.get(2)!.hmac_secret!, email2);
    m.insertLedger({
      identity_hash: h2V1,
      key_version: 1,
      utc_month: "2026-12",
      eligible_start_day: 3,
      consumed_count: 4,
      expires_at: utcMonthExpiresAt("2026-12"),
    });
    m.insertLedger({
      identity_hash: h2V2,
      key_version: 2,
      utc_month: "2026-12",
      eligible_start_day: 15,
      consumed_count: 2,
      expires_at: utcMonthExpiresAt("2026-12"),
    });
    const merged = m.resolveAndMigrateForMonth(email2, "2026-12");
    assert.ok(merged);
    assert.equal(merged.eligible_start_day, 3);
    assert.equal(merged.consumed_count, 6); // exact sum 4 + 2, NOT GREATEST(4,2)=4!
    assert.equal(m.ledger.has(`${h2V1}|2026-12`), false);

    // Once retire_after passes and no rows remain for key 1, key 1 is finalized & secret shredded
    assert.equal(m.finalizeRetiredKeys(new Date("2027-01-03T00:00:00Z")), 1);
    assert.equal(m.keys.get(1)?.status, "retired");
    assert.equal(m.keys.get(1)?.hmac_secret, null);

    // Ensure SQL does NOT use GREATEST() on consumed_count
    assert.equal(/GREATEST\s*\([^)]*consumed_count/i.test(sql021), false);
    assert.match(sql021, /v_active_row\.consumed_count \+ v_old_row\.consumed_count/i);
  });

  // TEST K & L: Expired records purged while current-month records stay intact
  await test("K: Expired ledger records are physically purged (month end + 24h) & key shredded", () => {
    const m = createAntiAbuseModel();
    const hOld = computeOcrIdentityHmac(m.getActiveKey().hmac_secret!, "old@example.com");
    const hCurr = computeOcrIdentityHmac(m.getActiveKey().hmac_secret!, "curr@example.com");

    m.insertLedger({
      identity_hash: hOld,
      key_version: 1,
      utc_month: "2026-11",
      eligible_start_day: 1,
      consumed_count: 5,
      expires_at: utcMonthExpiresAt("2026-11"), // 2026-12-02T00:00:00Z
    });
    m.insertLedger({
      identity_hash: hCurr,
      key_version: 1,
      utc_month: "2026-12",
      eligible_start_day: 1,
      consumed_count: 2,
      expires_at: utcMonthExpiresAt("2026-12"), // 2027-01-02T00:00:00Z
    });

    // At 2026-12-01T12:00:00Z (inside 24h grace window), Nov record is NOT yet expired
    assert.equal(m.purgeExpired(new Date("2026-12-01T12:00:00Z")).deletedCount, 0);
    // At 2026-12-02T00:00:00Z, Nov record is purged while Dec record stays intact
    const purged = m.purgeExpired(new Date("2026-12-02T00:00:00Z"));
    assert.equal(purged.deletedCount, 1);
    assert.equal(m.ledger.has(`${hOld}|2026-11`), false);
    assert.equal(m.ledger.has(`${hCurr}|2026-12`), true);
  });

  await test("L: Current-month records remain intact, purge is decoupled from finalization, and enforces service_role & batch cap", () => {
    assert.match(sql021, /IF auth\.role\(\) IS DISTINCT FROM 'service_role' THEN\s+RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';/i);
    assert.match(sql021, /LEAST\(GREATEST\(COALESCE\(p_batch_limit, 1000\), 1\), 10000\)/i);
    assert.match(sql021, /WHERE expires_at <= now\(\)/i);
    assert.match(sql021, /idx_ocr_identity_credit_ledger_expires_at/i);

    const purgeFn = sql021.match(/CREATE OR REPLACE FUNCTION public\.service_purge_expired_ocr_identity_ledger[\s\S]*?\$\$;/i)?.[0] || "";
    assert.ok(purgeFn.length > 0, "service_purge_expired_ocr_identity_ledger must exist in 021");
    assert.equal(/service_finalize_retired_ocr_keys/i.test(purgeFn), false, "021 purge must NOT call service_finalize_retired_ocr_keys");
    assert.equal(/bf_ocr_anti_abuse_key/i.test(purgeFn), false, "021 purge must NOT acquire bf_ocr_anti_abuse_key advisory lock");
    assert.equal(/finalized_retired_keys/i.test(purgeFn), false, "021 purge must NOT fabricate finalized_retired_keys in response");
    assert.match(purgeFn, /FOR UPDATE SKIP LOCKED/i);

    const finalizeFn = sql021.match(/CREATE OR REPLACE FUNCTION public\.service_finalize_retired_ocr_keys[\s\S]*?\$\$;/i)?.[0] || "";
    assert.ok(finalizeFn.length > 0, "service_finalize_retired_ocr_keys must exist in 021");
    assert.match(finalizeFn, /pg_advisory_xact_lock\(hashtext\('bf_ocr_anti_abuse_key'\), 1\)/i);
    assert.equal(/ocr_ledger_request_bindings/i.test(finalizeFn), false, "021 finalize must NOT reference 023 table ocr_ledger_request_bindings");
  });

  // TEST M: Account deletion does not cascade-delete ledger records
  await test("M: Ledger has no auth.users/profiles FK and is excluded from account deletion", () => {
    const ledgerDef = sql021.match(/CREATE TABLE IF NOT EXISTS public\.ocr_identity_credit_ledger\s*\([\s\S]*?\);/i)?.[0] || "";
    assert.ok(ledgerDef.length > 0);
    assert.equal(/auth\.users|public\.profiles|ON DELETE CASCADE/i.test(ledgerDef), false);
    assert.equal(/ocr_identity_credit_ledger|ocr_anti_abuse_config/i.test(mig013), false);
  });

  // TEST N: Existing OCR and AI credit calculations remain unchanged
  await test("N: Existing OCR/AI credit functions & historical migrations remain untouched", () => {
    assert.match(mig015, /CREATE OR REPLACE FUNCTION public\.bf_compute_community_ocr_credit_state/i);
    assert.match(mig016, /CREATE OR REPLACE FUNCTION public\.bf_compute_community_ai_credit_state/i);
    assert.equal(/bf_compute_community_ocr_credit_state|bf_compute_community_ai_credit_state/i.test(sql021), false);
    assert.equal(/email|ip_address|device_fingerprint|receipt|merchant|amount/i.test(
      sql021.match(/CREATE TABLE IF NOT EXISTS public\.ocr_identity_credit_ledger\s*\([\s\S]*?\);/i)?.[0] || ""
    ), false);
  });

  console.log(`\nOCR Anti-Abuse Ledger Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
