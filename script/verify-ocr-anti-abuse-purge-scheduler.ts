/**
 * Phase B4-D Offline Security & Regression Tests:
 * OCR Anti-Abuse Cleanup Scheduler Preparation (Migration 025 + Manual 025b)
 *
 * NOTE: Offline static SQL inspection + faithful JS simulations ONLY.
 * Live PostgreSQL / live pg_cron execution has NOT been performed here.
 *
 * Run: npx tsx script/verify-ocr-anti-abuse-purge-scheduler.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const m013 = fs.readFileSync(path.join(ROOT, "supabase/migrations/013_legal_terms_and_account_deletion.sql"), "utf8");
const m015 = fs.readFileSync(path.join(ROOT, "supabase/migrations/015_accumulating_daily_ocr_credits.sql"), "utf8");
const m016 = fs.readFileSync(path.join(ROOT, "supabase/migrations/016_accumulating_ai_credits_and_global_protection.sql"), "utf8");
const m020a = fs.readFileSync(path.join(ROOT, "supabase/migrations/020a_prepare_secure_feature_usage_refunds.sql"), "utf8");
const m020b = fs.readFileSync(path.join(ROOT, "supabase/migrations/020b_revoke_legacy_refund_feature_usage.sql"), "utf8");
const m021 = fs.readFileSync(path.join(ROOT, "supabase/migrations/021_ocr_anti_abuse_ledger.sql"), "utf8");
const m023 = fs.readFileSync(path.join(ROOT, "supabase/migrations/023_ocr_anti_abuse_refund_integration.sql"), "utf8");
const m025 = fs.readFileSync(path.join(ROOT, "supabase/migrations/025_ocr_anti_abuse_purge_scheduler.sql"), "utf8");
const r025b = fs.readFileSync(path.join(ROOT, "supabase/manual/025b_activate_ocr_anti_abuse_pg_cron.sql"), "utf8");

function extractFunctionBody(sql: string, fnName: string): string {
  const re = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fnName}\\b[\\s\\S]*?\\$\\$;`, "i");
  const match = sql.match(re);
  assert.ok(match, `Function public.${fnName} not found`);
  return match[0];
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "");
}

function utcMonthExpiresAtMs(utcMonth: string): number {
  const [y, m] = utcMonth.split("-").map(Number);
  return Date.UTC(y, m, 2, 0, 0, 0); // 2nd of next UTC month at 00:00:00 UTC
}

type KeyRow = { keyVersion: number; status: "active" | "retiring" | "retired"; retireAfterMs: number | null; hmacSecret: string | null };
type LedgerRow = { id: string; keyVersion: number; utcMonth: string; expiresAtMs: number; locked?: boolean };
type BindingRow = { id: string; keyVersion: number; utcMonth: string; expiresAtMs: number; locked?: boolean };

class SchedulerSim {
  nowMs = Date.UTC(2027, 0, 2, 2, 15, 0);
  keys: KeyRow[] = [];
  ledger = new Map<string, LedgerRow>();
  bindings = new Map<string, BindingRow>();
  cronJobs: Array<{ jobname: string; schedule: string; command: string }> = [];
  jobRuns: Array<{ jobname: string; status: "succeeded" | "failed"; message: string }> = [];
  logs: string[] = [];

  private callCronPurgeGuard(ctx: { hasJwt: boolean; sessionUser: string }) {
    if (ctx.hasJwt) throw new Error("42501: FORBIDDEN_CRON_MAINTENANCE_ONLY");
    if (["anon", "authenticated", "authenticator", "service_role"].includes(ctx.sessionUser)) {
      throw new Error("42501: FORBIDDEN_CRON_MAINTENANCE_ONLY");
    }
  }

  private purgeInternal(batchLimit: number) {
    const limit = Math.min(Math.max(Math.trunc(batchLimit || 1000), 1), 10000);
    let deletedBindings = 0;
    let deletedLedger = 0;

    const expBindings = [...this.bindings.entries()]
      .filter(([, b]) => b.expiresAtMs <= this.nowMs && !b.locked)
      .sort((a, b) => a[1].expiresAtMs - b[1].expiresAtMs)
      .slice(0, limit);
    for (const [k] of expBindings) {
      this.bindings.delete(k);
      deletedBindings++;
    }

    const expLedger = [...this.ledger.entries()]
      .filter(([, l]) => l.expiresAtMs <= this.nowMs && !l.locked)
      .sort((a, b) => a[1].expiresAtMs - b[1].expiresAtMs)
      .slice(0, limit);
    for (const [k] of expLedger) {
      this.ledger.delete(k);
      deletedLedger++;
    }

    return { ok: true, deleted_count: deletedLedger, deleted_bindings_count: deletedBindings, batch_limit: limit };
  }

  private finalizeInternal() {
    let finalized = 0;
    for (const k of this.keys) {
      if (
        k.status === "retiring" &&
        k.retireAfterMs !== null &&
        k.retireAfterMs <= this.nowMs &&
        ![...this.ledger.values()].some((l) => l.keyVersion === k.keyVersion) &&
        ![...this.bindings.values()].some((b) => b.keyVersion === k.keyVersion)
      ) {
        k.status = "retired";
        k.hmacSecret = null;
        finalized++;
      }
    }
    return { ok: true, finalized_retired_keys: finalized };
  }

  runCronPurge(ctx: { hasJwt: boolean; sessionUser: string }, opts?: { maxBatches?: number; simulateFail?: boolean }) {
    this.callCronPurgeGuard(ctx);
    if (opts?.simulateFail) {
      this.jobRuns.push({ jobname: "bf_ocr_anti_abuse_purge", status: "failed", message: "simulated db error" });
      throw new Error("simulated db error");
    }
    const batchSize = 1000;
    const maxBatches = opts?.maxBatches ?? 10;
    let batchesRun = 0;
    let totalLedger = 0;
    let totalBindings = 0;
    while (batchesRun < maxBatches) {
      const res = this.purgeInternal(batchSize);
      totalLedger += res.deleted_count;
      totalBindings += res.deleted_bindings_count;
      batchesRun++;
      if (res.deleted_count < batchSize && res.deleted_bindings_count < batchSize) break;
    }
    const hasBacklog =
      [...this.ledger.values()].some((l) => l.expiresAtMs <= this.nowMs) ||
      [...this.bindings.values()].some((b) => b.expiresAtMs <= this.nowMs);
    if (hasBacklog) {
      this.logs.push(
        `bf_ocr_anti_abuse_purge: backlog remains (deleted_ledger=${totalLedger}, deleted_bindings=${totalBindings}, batches=${batchesRun})`
      );
    }
    this.jobRuns.push({ jobname: "bf_ocr_anti_abuse_purge", status: "succeeded", message: "1 row" });
    return {
      ok: true,
      deleted_count: totalLedger,
      deleted_bindings_count: totalBindings,
      batches_run: batchesRun,
      has_remaining_backlog: hasBacklog,
    };
  }

  runCronFinalize(ctx: { hasJwt: boolean; sessionUser: string }) {
    this.callCronPurgeGuard(ctx);
    const res = this.finalizeInternal();
    this.jobRuns.push({ jobname: "bf_ocr_anti_abuse_finalize_keys", status: "succeeded", message: "1 row" });
    return res;
  }

  scheduleIdempotent(jobname: string, schedule: string, command: string) {
    if (!this.cronJobs.some((j) => j.jobname === jobname)) {
      this.cronJobs.push({ jobname, schedule, command });
      return true;
    }
    return false;
  }
}

const results: Array<{ name: string; pass: boolean; detail?: string }> = [];
function runTest(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, pass: true });
  } catch (err) {
    results.push({ name, pass: false, detail: err instanceof Error ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------------
// Static Security & Architecture Verification
// ---------------------------------------------------------------------------
runTest("Static: Migration 025 has zero CREATE EXTENSION, zero cron.schedule, and zero JWT spoofing", () => {
  const code = stripSqlComments(m025);
  assert.match(code, /^\s*BEGIN;/m);
  assert.match(code, /COMMIT;\s*$/m);
  assert.ok(!/CREATE\s+EXTENSION\s+.*pg_cron/i.test(code), "025 must NOT enable pg_cron");
  assert.ok(!/cron\.schedule\s*\(/i.test(code), "025 must NOT create live cron jobs");
  assert.ok(!/set_config\s*\(\s*'request\.jwt\.claims'/i.test(code), "025 must NOT spoof request.jwt.claims");
  assert.ok(!/set_config\s*\(\s*'request\.jwt\.claim\.role'/i.test(code), "025 must NOT spoof request.jwt.claim.role");
  const codeNoGrantExec = code.replace(/\bGRANT\s+EXECUTE\s+ON\s+FUNCTION\b/gi, "");
  assert.ok(!/\bEXECUTE\s+/i.test(codeNoGrantExec), "025 must NOT use dynamic SQL EXECUTE");
  assert.ok(!/pg_catalog\.set_config/i.test(code), "025 must NOT mutate session GUCs");
  assert.ok(!/auth\.users|profiles|user_expenses|user_incomes|ocr_global_usage_counters/i.test(code), "025 must NOT touch unrelated tables");
  assert.match(code, /DECOUPLED_MIGRATION_023_REQUIRED/, "025 must guard against pre-fix Migration 023");
});

runTest("Static: Stage B runbook 025b lives outside supabase/migrations and leaves activation commented out", () => {
  const code = stripSqlComments(r025b);
  assert.ok(!/CREATE\s+EXTENSION/i.test(code), "025b CREATE EXTENSION must remain commented out");
  assert.ok(!/cron\.schedule\s*\(/i.test(code), "025b cron.schedule must remain commented out");
  assert.ok(!/cron\.unschedule\s*\(/i.test(code), "025b cron.unschedule must remain commented out");
  assert.match(r025b, /'bf_ocr_anti_abuse_purge'/);
  assert.match(r025b, /'15 2 \* \* \*'/);
  assert.match(r025b, /'bf_ocr_anti_abuse_finalize_keys'/);
  assert.match(r025b, /'25 2 \* \* \*'/);
  assert.match(r025b, /SHOW cron\.timezone/i);
  assert.ok(!fs.existsSync(path.join(ROOT, "supabase/migrations/025b_activate_ocr_anti_abuse_pg_cron.sql")));
});

runTest("Static: Single canonical internal helpers + strict ACL revocation + preserved service_role RPCs", () => {
  const purgeInternal = extractFunctionBody(m025, "bf_purge_expired_ocr_identity_ledger_internal");
  const finalizeInternal = extractFunctionBody(m025, "bf_finalize_retired_ocr_keys_internal");
  const cronPurge = extractFunctionBody(m025, "bf_cron_purge_expired_ocr_identity_ledger");
  const cronFinalize = extractFunctionBody(m025, "bf_cron_finalize_retired_ocr_keys");
  const svcPurge = extractFunctionBody(m025, "service_purge_expired_ocr_identity_ledger");
  const svcFinalize = extractFunctionBody(m025, "service_finalize_retired_ocr_keys");
  const statusFn = extractFunctionBody(m025, "bf_ocr_anti_abuse_cleanup_status");

  assert.match(purgeInternal, /FOR UPDATE SKIP LOCKED/);
  assert.ok(!/bf_ocr_anti_abuse_key/.test(purgeInternal), "Internal purge must take zero key advisory locks");
  assert.ok(!/bf_finalize_retired_ocr_keys_internal/.test(purgeInternal), "Internal purge must NOT call finalize");

  assert.match(finalizeInternal, /pg_advisory_xact_lock\(pg_catalog\.hashtext\('bf_ocr_anti_abuse_key'\), 1\)/);
  assert.match(finalizeInternal, /ocr_identity_credit_ledger/);
  assert.match(finalizeInternal, /ocr_ledger_request_bindings/);
  assert.match(finalizeInternal, /hmac_secret = NULL/);

  assert.match(cronPurge, /bf_purge_expired_ocr_identity_ledger_internal/);
  assert.ok(!/bf_finalize_retired_ocr_keys_internal/.test(cronPurge), "Cron purge must NOT call finalize");
  assert.match(cronPurge, /v_max_batches constant integer := 10/);
  assert.match(cronPurge, /30 seconds/);
  assert.match(cronPurge, /session_user IN \('anon', 'authenticated', 'authenticator', 'service_role'\)/);
  assert.ok(!/\bcurrent_user\b/.test(stripSqlComments(cronPurge)), "Must not rely on current_user inside SECURITY DEFINER");

  assert.match(cronFinalize, /bf_finalize_retired_ocr_keys_internal/);
  assert.ok(!/\bcurrent_user\b/.test(stripSqlComments(cronFinalize)), "Must not rely on current_user inside SECURITY DEFINER");

  assert.match(svcPurge, /auth\.role\(\) IS DISTINCT FROM 'service_role'/);
  assert.match(svcPurge, /bf_purge_expired_ocr_identity_ledger_internal/);
  assert.match(svcFinalize, /auth\.role\(\) IS DISTINCT FROM 'service_role'/);
  assert.match(svcFinalize, /bf_finalize_retired_ocr_keys_internal/);

  assert.match(statusFn, /auth\.role\(\) IS DISTINCT FROM 'service_role'/);
  assert.ok(!/hmac_secret|identity_hash|user_id|email/i.test(stripSqlComments(statusFn).replace(/SELECT 1[\s\S]*?WHERE [lb]\.key_version = cfg\.key_version/g, "")));

  assert.match(m025, /REVOKE ALL ON FUNCTION public\.bf_purge_expired_ocr_identity_ledger_internal\(integer\)\s+FROM PUBLIC, anon, authenticated, service_role;/);
  assert.match(m025, /REVOKE ALL ON FUNCTION public\.bf_finalize_retired_ocr_keys_internal\(\)\s+FROM PUBLIC, anon, authenticated, service_role;/);
  assert.match(m025, /REVOKE ALL ON FUNCTION public\.bf_cron_purge_expired_ocr_identity_ledger\(\)\s+FROM PUBLIC, anon, authenticated, service_role;/);
  assert.match(m025, /REVOKE ALL ON FUNCTION public\.bf_cron_finalize_retired_ocr_keys\(\)\s+FROM PUBLIC, anon, authenticated, service_role;/);
  assert.match(m025, /REVOKE ALL ON FUNCTION public\.bf_ocr_anti_abuse_cleanup_status\(\)\s+FROM PUBLIC, anon, authenticated;/);
});

// ---------------------------------------------------------------------------
// Required Behavioral Scenarios: Tests A–R
// ---------------------------------------------------------------------------
runTest("Test A: Unauthenticated / anon caller rejected by cron maintenance entry points", () => {
  const sim = new SchedulerSim();
  assert.throws(() => sim.runCronPurge({ hasJwt: true, sessionUser: "anon" }), /42501/);
  assert.throws(() => sim.runCronPurge({ hasJwt: false, sessionUser: "anon" }), /42501/);
  assert.throws(() => sim.runCronFinalize({ hasJwt: true, sessionUser: "anon" }), /42501/);
});

runTest("Test B: Authenticated user and PostgREST authenticator/service_role rejected by cron entry points", () => {
  const sim = new SchedulerSim();
  assert.throws(() => sim.runCronPurge({ hasJwt: true, sessionUser: "authenticated" }), /42501/);
  assert.throws(() => sim.runCronPurge({ hasJwt: false, sessionUser: "authenticator" }), /42501/);
  assert.throws(() => sim.runCronPurge({ hasJwt: true, sessionUser: "service_role" }), /42501/);
  assert.throws(() => sim.runCronFinalize({ hasJwt: true, sessionUser: "authenticated" }), /42501/);
  assert.throws(() => sim.runCronFinalize({ hasJwt: false, sessionUser: "service_role" }), /42501/);
});

runTest("Test C: Trusted non-JWT DB maintenance role invokes cron entry points", () => {
  const sim = new SchedulerSim();
  const resPurge = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  const resFin = sim.runCronFinalize({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(resPurge.ok, true);
  assert.equal(resFin.ok, true);
});

runTest("Test D & E: Purge removes expired ledger rows and expired request bindings", () => {
  const sim = new SchedulerSim();
  sim.nowMs = Date.UTC(2027, 0, 2, 2, 15, 0);
  sim.ledger.set("l1", { id: "l1", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: utcMonthExpiresAtMs("2026-12") });
  sim.bindings.set("b1", { id: "b1", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: utcMonthExpiresAtMs("2026-12") });
  const res = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(res.deleted_count, 1);
  assert.equal(res.deleted_bindings_count, 1);
  assert.equal(sim.ledger.size, 0);
  assert.equal(sim.bindings.size, 0);
});

runTest("Test F & G: Current-month rows and rows inside 24-hour grace period stay intact", () => {
  const sim = new SchedulerSim();
  sim.nowMs = Date.UTC(2027, 0, 1, 23, 59, 59); // Inside Dec 2026 24h grace window
  sim.ledger.set("dec", { id: "dec", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: utcMonthExpiresAtMs("2026-12") });
  sim.ledger.set("jan", { id: "jan", keyVersion: 1, utcMonth: "2027-01", expiresAtMs: utcMonthExpiresAtMs("2027-01") });
  const graceRes = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(graceRes.deleted_count, 0);
  assert.equal(sim.ledger.size, 2);

  sim.nowMs = Date.UTC(2027, 0, 2, 2, 15, 0); // Past Dec expiry; Jan untouched
  const afterGrace = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(afterGrace.deleted_count, 1);
  assert.equal(sim.ledger.has("jan"), true);
  assert.equal(sim.ledger.has("dec"), false);
});

runTest("Test H & I: Purge and key finalization execute separately; keys with remaining references are NOT shredded", () => {
  const sim = new SchedulerSim();
  sim.nowMs = Date.UTC(2027, 0, 2, 2, 15, 0);
  sim.keys.push(
    { keyVersion: 1, status: "retiring", retireAfterMs: utcMonthExpiresAtMs("2026-12"), hmacSecret: "test-secret-v1" },
    { keyVersion: 2, status: "active", retireAfterMs: null, hmacSecret: "test-secret-v2" }
  );
  sim.ledger.set("dec", { id: "dec", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: utcMonthExpiresAtMs("2026-12") });
  sim.bindings.set("b-live", { id: "b-live", keyVersion: 1, utcMonth: "2027-01", expiresAtMs: utcMonthExpiresAtMs("2027-01") });

  // Purge deletes Dec ledger row ONLY — key 1 stays retiring
  const p = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(p.deleted_count, 1);
  assert.equal(sim.keys[0].status, "retiring");
  assert.equal(sim.keys[0].hmacSecret, "test-secret-v1");

  // Finalize refuses to shred key 1 while active binding remains
  assert.equal(sim.runCronFinalize({ hasJwt: false, sessionUser: "db_cron_runner" }).finalized_retired_keys, 0);
  assert.equal(sim.keys[0].status, "retiring");

  // Once binding is removed, separate finalize shreds key 1 and keeps active key 2
  sim.bindings.delete("b-live");
  assert.equal(sim.runCronFinalize({ hasJwt: false, sessionUser: "db_cron_runner" }).finalized_retired_keys, 1);
  assert.equal(sim.keys[0].status, "retired");
  assert.equal(sim.keys[0].hmacSecret, null);
  assert.equal(sim.keys[1].status, "active");
  assert.equal(sim.keys[1].hmacSecret, "test-secret-v2");
});

runTest("Test J: Repeated purge execution is idempotent", () => {
  const sim = new SchedulerSim();
  sim.ledger.set("dec", { id: "dec", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: utcMonthExpiresAtMs("2026-12") });
  assert.equal(sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" }).deleted_count, 1);
  assert.equal(sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" }).deleted_count, 0);
});

runTest("Test K: Large backlog processed in bounded batches with remaining-backlog flag", () => {
  const sim = new SchedulerSim();
  const exp = utcMonthExpiresAtMs("2026-12");
  for (let i = 0; i < 12000; i++) {
    sim.ledger.set(`l-${i}`, { id: `l-${i}`, keyVersion: 1, utcMonth: "2026-12", expiresAtMs: exp });
  }
  const run1 = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(run1.deleted_count, 10000);
  assert.equal(run1.batches_run, 10);
  assert.equal(run1.has_remaining_backlog, true);
  assert.equal(sim.ledger.size, 2000);

  const run2 = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(run2.deleted_count, 2000);
  assert.equal(run2.batches_run, 3);
  assert.equal(run2.has_remaining_backlog, false);
  assert.equal(sim.ledger.size, 0);
});

runTest("Test L: Locked rows are skipped safely without blocking or shredding referencing key", () => {
  const sim = new SchedulerSim();
  const exp = utcMonthExpiresAtMs("2026-12");
  sim.keys.push({ keyVersion: 1, status: "retiring", retireAfterMs: exp, hmacSecret: "test-secret-v1" });
  sim.ledger.set("l-free", { id: "l-free", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: exp, locked: false });
  sim.ledger.set("l-locked", { id: "l-locked", keyVersion: 1, utcMonth: "2026-12", expiresAtMs: exp, locked: true });
  const res = sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.equal(res.deleted_count, 1);
  assert.equal(res.has_remaining_backlog, true);
  assert.equal(sim.runCronFinalize({ hasJwt: false, sessionUser: "db_cron_runner" }).finalized_retired_keys, 0);
  assert.equal(sim.keys[0].status, "retiring");
});

runTest("Test M & N: Failed cron execution is observable and logs contain zero secrets or hashes", () => {
  const sim = new SchedulerSim();
  const exp = utcMonthExpiresAtMs("2026-12");
  const secretSentinel = "super_secret_hmac_sentinel_do_not_log";
  const hashSentinel = "a".repeat(64);
  sim.keys.push({ keyVersion: 1, status: "retiring", retireAfterMs: exp, hmacSecret: secretSentinel });
  for (let i = 0; i < 10500; i++) {
    sim.ledger.set(`${hashSentinel}-${i}`, { id: `${i}`, keyVersion: 1, utcMonth: "2026-12", expiresAtMs: exp });
  }
  sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" });
  assert.throws(() => sim.runCronPurge({ hasJwt: false, sessionUser: "db_cron_runner" }, { simulateFail: true }));
  assert.equal(sim.jobRuns.some((r) => r.status === "failed"), true);
  const allOutput = [...sim.logs, ...sim.jobRuns.map((r) => r.message)].join("\n");
  assert.ok(!allOutput.includes(secretSentinel), "Logs must never include HMAC secrets");
  assert.ok(!allOutput.includes(hashSentinel), "Logs must never include identity hashes");
});

runTest("Test O: Idempotent scheduling prevents duplicate cron jobs", () => {
  const sim = new SchedulerSim();
  assert.equal(sim.scheduleIdempotent("bf_ocr_anti_abuse_purge", "15 2 * * *", "SELECT public.bf_cron_purge_expired_ocr_identity_ledger();"), true);
  assert.equal(sim.scheduleIdempotent("bf_ocr_anti_abuse_purge", "15 2 * * *", "SELECT public.bf_cron_purge_expired_ocr_identity_ledger();"), false);
  assert.equal(sim.scheduleIdempotent("bf_ocr_anti_abuse_finalize_keys", "25 2 * * *", "SELECT public.bf_cron_finalize_retired_ocr_keys();"), true);
  assert.equal(sim.scheduleIdempotent("bf_ocr_anti_abuse_finalize_keys", "25 2 * * *", "SELECT public.bf_cron_finalize_retired_ocr_keys();"), false);
  assert.equal(sim.cronJobs.length, 2);
});

runTest("Test P, Q & R: OCR credits, Secure Refunds, Account Deletion, and Migrations 021/023 remain untouched", () => {
  assert.ok(m013.includes("service_delete_user_account_data"));
  assert.ok(m015.includes("bf_compute_community_ocr_credit_state"));
  assert.ok(m016.includes("bf_compute_community_ai_credit_state"));
  assert.ok(m020a.includes("service_refund_feature_usage"));
  assert.ok(m020b.includes("REVOKE ALL ON FUNCTION public.refund_feature_usage"));
  assert.ok(!/service_finalize_retired_ocr_keys/.test(extractFunctionBody(m021, "service_purge_expired_ocr_identity_ledger")));
  assert.ok(!/service_finalize_retired_ocr_keys/.test(extractFunctionBody(m023, "service_purge_expired_ocr_identity_ledger")));
  assert.ok(!/bf_cron_purge_expired_ocr_identity_ledger|bf_compute_community_ocr_credit_state|service_delete_user_account_data/.test(
    stripSqlComments(m025).replace(/bf_cron_purge_expired_ocr_identity_ledger/g, "")
  ));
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

console.log(`\nScheduler Summary: ${results.length - failed}/${results.length} passed (offline static + simulation only; live PostgreSQL/pg_cron NOT run).`);
if (failed > 0) process.exit(1);
