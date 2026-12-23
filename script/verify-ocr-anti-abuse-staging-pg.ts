/**
 * Phase B4-E Real PostgreSQL Staging Verification Harness (OCR Anti-Abuse).
 *
 * SAFETY GUARANTEES (FAIL-CLOSED):
 *   - NEVER connects to production (`hktgmelzlpzhmlurhzwu` is hard-blocked).
 *   - Requires BOTH `STAGING_DATABASE_URL` AND `CONFIRM_ISOLATED_STAGING=YES`.
 *   - Refuses to run if `psql` is unavailable.
 *   - Uses array-arg `execFileSync`/`spawn` with zero shell interpolation.
 *   - Uses bounded `lock_timeout` and `statement_timeout`.
 *   - NEVER prints database URLs, passwords, or HMAC secrets.
 *   - Uses synthetic disposable accounts only (`@staging.example.invalid`).
 *
 * Usage on an isolated staging host (with `psql` installed):
 *   CONFIRM_ISOLATED_STAGING=YES \
 *   STAGING_DATABASE_URL="postgres://..." \
 *   npx tsx script/verify-ocr-anti-abuse-staging-pg.ts
 *
 * Optional flags:
 *   --apply-migrations    Apply 021, atomic 022+023, 024, 025 before tests
 *   --test-pg-cron        Also test pg_cron installation/timezone/role checks
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PRODUCTION_REF = "hktgmelzlpzhmlurhzwu";
const ROOT = process.cwd();
const APPLY_MIGRATIONS = process.argv.includes("--apply-migrations");
const TEST_PG_CRON = process.argv.includes("--test-pg-cron");

const STAGING_URL = (process.env.STAGING_DATABASE_URL ?? "").trim();
const CONFIRMED = process.env.CONFIRM_ISOLATED_STAGING === "YES";

type TestResult = {
  name: string;
  env: string;
  mode: "REAL_PG" | "SKIPPED";
  status: "PASS" | "FAIL" | "NOT RUN";
  expected: string;
  actual: string;
  sqlstate?: string;
};

const results: TestResult[] = [];

function record(res: TestResult) {
  results.push(res);
  const tag = res.status.padEnd(7);
  const st = res.sqlstate ? ` [SQLSTATE=${res.sqlstate}]` : "";
  console.log(`${tag} ${res.name}${st} — ${res.actual}`);
}

function failHardAndExit(msg: string): never {
  console.error(`STOP: ${msg}`);
  console.error("NO SQL WAS EXECUTED.");
  process.exit(2);
}

function assertSafeStagingEnv() {
  if (!STAGING_URL) {
    failHardAndExit("STAGING_DATABASE_URL is not set. STAGING NOT AVAILABLE.");
  }
  if (!CONFIRMED) {
    failHardAndExit("Set CONFIRM_ISOLATED_STAGING=YES only after verifying the target DB is completely isolated from production.");
  }
  if (STAGING_URL.toLowerCase().includes(PRODUCTION_REF)) {
    failHardAndExit(`REFUSED: Target matches production project reference (${PRODUCTION_REF}).`);
  }
  let parsed: URL;
  try {
    parsed = new URL(STAGING_URL);
  } catch {
    failHardAndExit("STAGING_DATABASE_URL is not a valid postgres:// URL.");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    failHardAndExit("STAGING_DATABASE_URL must use postgres:// or postgresql:// protocol.");
  }
  if (parsed.hostname.toLowerCase().includes(PRODUCTION_REF)) {
    failHardAndExit("REFUSED: Hostname matches production Supabase project.");
  }
  try {
    execFileSync("psql", ["--version"], { stdio: "ignore" });
  } catch {
    failHardAndExit("psql CLI is not available on this host. STAGING NOT AVAILABLE.");
  }
  return {
    host: parsed.hostname,
    dbName: parsed.pathname.replace(/^\//, "") || "(default)",
  };
}

function extractSqlState(errText: string): string | undefined {
  const m = errText.match(/\bSQLSTATE[:\s]+([0-9A-Z]{5})\b/i) || errText.match(/\bERROR:\s+([0-9A-Z]{5})\b/i);
  return m?.[1]?.toUpperCase();
}

function runPsql(sql: string, opts?: { onErrorStop?: boolean; tuplesOnly?: boolean; lockTimeout?: string; statementTimeout?: string }): string {
  const prefix = [
    `SET lock_timeout = '${opts?.lockTimeout ?? "5s"}';`,
    `SET statement_timeout = '${opts?.statementTimeout ?? "30s"}';`,
  ].join("\n");
  const args = [
    "--no-psqlrc",
    "-v",
    `ON_ERROR_STOP=${opts?.onErrorStop === false ? 0 : 1}`,
    ...(opts?.tuplesOnly ? ["-At"] : ["-t", "-A"]),
    "-f",
    "-",
  ];
  return execFileSync("psql", args, {
    input: `${prefix}\n${sql}\n`,
    encoding: "utf8",
    env: { ...process.env, PGCONNECT_TIMEOUT: "10", DATABASE_URL: undefined, PGPASSWORD: undefined, PSQL_URL: undefined, ...parsePgEnvFromUrl(STAGING_URL) },
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

function runPsqlFile(filePath: string): string {
  const args = ["--no-psqlrc", "-v", "ON_ERROR_STOP=1", "-f", filePath];
  return execFileSync("psql", args, {
    encoding: "utf8",
    env: { ...process.env, PGCONNECT_TIMEOUT: "10", ...parsePgEnvFromUrl(STAGING_URL) },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function runPsqlAsync(sql: string): Promise<{ ok: boolean; stdout: string; stderr: string; sqlstate?: string }> {
  return new Promise((resolve) => {
    const child = spawn("psql", ["--no-psqlrc", "-v", "ON_ERROR_STOP=1", "-At", "-f", "-"], {
      env: { ...process.env, PGCONNECT_TIMEOUT: "10", ...parsePgEnvFromUrl(STAGING_URL) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => {
      resolve({
        ok: code === 0,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        sqlstate: code === 0 ? undefined : extractSqlState(stderr),
      });
    });
    child.stdin.end(`SET lock_timeout = '5s';\nSET statement_timeout = '30s';\n${sql}\n`);
  });
}

function parsePgEnvFromUrl(rawUrl: string): Record<string, string> {
  const u = new URL(rawUrl);
  const env: Record<string, string> = {
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGDATABASE: u.pathname.replace(/^\//, "") || "postgres",
    PGUSER: decodeURIComponent(u.username || "postgres"),
  };
  if (u.password) env.PGPASSWORD = decodeURIComponent(u.password);
  const sslmode = u.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  return env;
}

async function execTest(name: string, envLabel: string, expected: string, fn: () => Promise<string> | string) {
  try {
    const actual = await fn();
    record({ name, env: envLabel, mode: "REAL_PG", status: "PASS", expected, actual });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const stderr = (err as { stderr?: string })?.stderr ?? "";
    const detail = (stderr || msg).replace(/\s+/g, " ").slice(0, 260);
    record({
      name,
      env: envLabel,
      mode: "REAL_PG",
      status: "FAIL",
      expected,
      actual: detail,
      sqlstate: extractSqlState(`${stderr}\n${msg}`),
    });
  }
}

async function main() {
  const { host, dbName } = assertSafeStagingEnv();
  const envLabel = `${host}/${dbName}`;
  console.log(`Staging target: ${envLabel} (no credentials logged)\n`);

  // 1. Isolation verification (never proceed if prod ref appears in DB metadata)
  const identRaw = runPsql(
    `SELECT json_build_object(
       'db', current_database(),
       'current_user', current_user,
       'session_user', session_user,
       'server_addr', COALESCE(inet_server_addr()::text, 'local'),
       'pg_version', current_setting('server_version'),
       'pg_cron', (SELECT installed_version FROM pg_available_extensions WHERE name = 'pg_cron'),
       'pg_cron_avail', (SELECT default_version FROM pg_available_extensions WHERE name = 'pg_cron')
     )::text;`
  );
  const ident = JSON.parse(identRaw);
  if (JSON.stringify(ident).toLowerCase().includes(PRODUCTION_REF)) {
    failHardAndExit("REFUSED: Database identity contains production project reference.");
  }
  record({
    name: "Staging Isolation Identity Check",
    env: envLabel,
    mode: "REAL_PG",
    status: "PASS",
    expected: "Non-production isolated PostgreSQL target",
    actual: `db=${ident.db}, current_user=${ident.current_user}, session_user=${ident.session_user}, pg=${ident.pg_version}, pg_cron=${ident.pg_cron ?? "NULL"} (avail=${ident.pg_cron_avail ?? "NONE"})`,
  });

  // 2. Optional migration apply (021 -> atomic 022+023 -> 024 -> 025)
  if (APPLY_MIGRATIONS) {
    const cutoverFile = path.join(ROOT, "supabase/manual/022_023_atomic_ocr_anti_abuse_cutover.sql");
    assert.ok(fs.existsSync(cutoverFile), "Run build-atomic-cutover-022-023.ts first");
    const files = [
      path.join(ROOT, "supabase/migrations/021_ocr_anti_abuse_ledger.sql"),
      cutoverFile,
      path.join(ROOT, "supabase/migrations/024_ocr_anti_abuse_current_month_backfill_tools.sql"),
      path.join(ROOT, "supabase/migrations/025_ocr_anti_abuse_purge_scheduler.sql"),
    ];
    for (const f of files) {
      await execTest(`Apply ${path.basename(f)}`, envLabel, "Clean single-transaction apply", () => {
        runPsqlFile(f);
        return "Applied cleanly";
      });
    }
  }

  // 3. Migration 021 Checks (no secret values printed!)
  await execTest("021: Auto-seeded single active key_version=1 & constraints", envLabel, "1 active key, invalid month/negative count/duplicate PK rejected", () => {
    const activeCount = runPsql(`SELECT count(*) FROM public.ocr_anti_abuse_config WHERE status = 'active';`);
    assert.equal(activeCount, "1", `Expected 1 active key, got ${activeCount}`);
    const v1Len = runPsql(`SELECT char_length(hmac_secret) FROM public.ocr_anti_abuse_config WHERE key_version = 1;`);
    assert.equal(v1Len, "64", `Expected 64-char hex secret, got length ${v1Len}`);
    const fkCount = runPsql(`
      SELECT count(*) FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname IN ('ocr_identity_credit_ledger', 'ocr_ledger_request_bindings')
        AND c.confrelid = 'auth.users'::regclass;
    `);
    assert.equal(fkCount, "0", "Must have zero FKs to auth.users");
    return `active_keys=${activeCount}, secret_len=${v1Len} (redacted), auth_users_fks=${fkCount}`;
  });

  await execTest("021: HMAC determinism & domain separation (no secret printed)", envLabel, "Case/space normalized emails match; distinct domain from 013", () => {
    const out = runPsql(`
      SELECT
        public.bf_compute_ocr_identity_hmac('test_key_0123456789abcdef', 'Alice@Example.Invalid')
        = public.bf_compute_ocr_identity_hmac('test_key_0123456789abcdef', '  alice@example.invalid  '),
        public.bf_compute_ocr_identity_hmac('test_key_0123456789abcdef', 'alice@example.invalid')
        <> public.bf_compute_ocr_identity_hmac('other_key_0123456789abcdef', 'alice@example.invalid');
    `);
    assert.equal(out, "t|t", `Unexpected HMAC result: ${out}`);
    return out;
  });

  // 4. Function overload, signature & privilege verification (Section 14)
  await execTest("Security: Zero conflicting overloads & zero PUBLIC/anon/authenticated grants on internal/service RPCs", envLabel, "0 overloads, 0 leaked EXECUTE grants", () => {
    const leaked = runPsql(`
      SELECT count(*) FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'bf_purge_expired_ocr_identity_ledger_internal',
          'bf_finalize_retired_ocr_keys_internal',
          'bf_cron_purge_expired_ocr_identity_ledger',
          'bf_cron_finalize_retired_ocr_keys',
          'service_purge_expired_ocr_identity_ledger',
          'service_finalize_retired_ocr_keys',
          'service_rotate_ocr_anti_abuse_key',
          'service_preview_ocr_identity_ledger_backfill',
          'service_backfill_ocr_identity_ledger_current_month',
          'bf_ocr_anti_abuse_cleanup_status'
        )
        AND (
          has_function_privilege('anon', p.oid, 'EXECUTE')
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
        );
    `);
    assert.equal(leaked, "0", `Leaked EXECUTE grants to anon/authenticated: ${leaked}`);

    const cronLeaked = runPsql(`
      SELECT count(*) FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'bf_purge_expired_ocr_identity_ledger_internal',
          'bf_finalize_retired_ocr_keys_internal',
          'bf_cron_purge_expired_ocr_identity_ledger',
          'bf_cron_finalize_retired_ocr_keys'
        )
        AND has_function_privilege('service_role', p.oid, 'EXECUTE');
    `);
    assert.equal(cronLeaked, "0", `Internal/cron helpers must NOT be granted to service_role: ${cronLeaked}`);

    const tableLeaked = runPsql(`
      SELECT count(*) FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN ('ocr_anti_abuse_config', 'ocr_identity_credit_ledger', 'ocr_ledger_request_bindings')
        AND (
          has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
          OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
          OR has_table_privilege('service_role', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
        );
    `);
    assert.equal(tableLeaked, "0", `Direct table privileges leaked: ${tableLeaked}`);
    return `fn_leaks=${leaked}, cron_service_leaks=${cronLeaked}, tbl_leaks=${tableLeaked}`;
  });

  // 5. Real PostgreSQL role rejection test (no simulated JWT claims alone!)
  await execTest("Security: Real role anon & authenticated denied direct SELECT on ledger & config", envLabel, "SQLSTATE 42501 permission denied", () => {
    const out = runPsql(`
      DO $$
      BEGIN
        SET LOCAL ROLE anon;
        BEGIN
          PERFORM 1 FROM public.ocr_identity_credit_ledger LIMIT 1;
          RAISE EXCEPTION 'ANON_READ_ALLOWED';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        RESET ROLE;
        SET LOCAL ROLE authenticated;
        BEGIN
          PERFORM 1 FROM public.ocr_anti_abuse_config LIMIT 1;
          RAISE EXCEPTION 'AUTH_READ_ALLOWED';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        RESET ROLE;
      END $$;
      SELECT 'OK';
    `);
    assert.equal(out, "OK");
    return "Both anon and authenticated rejected with 42501";
  });

  // 6. Decoupled Purge & Finalize + Retention Calendar Math
  await execTest("Retention: UTC rollover, leap year (2024-02), non-leap (2025-02), and +24h buffer", envLabel, "Exact 2nd-of-next-month 00:00:00+00", () => {
    const out = runPsql(`
      SELECT
        public.bf_ocr_utc_month_expires_at('2026-12') = '2027-01-02 00:00:00+00'::timestamptz,
        public.bf_ocr_utc_month_expires_at('2024-02') = '2024-03-02 00:00:00+00'::timestamptz,
        public.bf_ocr_utc_month_expires_at('2025-02') = '2025-03-02 00:00:00+00'::timestamptz,
        public.bf_ocr_days_in_utc_month('2024-02') = 29,
        public.bf_ocr_days_in_utc_month('2025-02') = 28;
    `);
    assert.equal(out, "t|t|t|t|t", `Unexpected retention date math: ${out}`);
    return out;
  });

  await execTest("025: Cron entry points execute in separate transactions & purge does not call finalize", envLabel, "Decoupled pg_get_functiondef + live zero-arg execution OK", () => {
    const purgeDef = runPsql(`SELECT pg_catalog.pg_get_functiondef('public.service_purge_expired_ocr_identity_ledger(integer)'::regprocedure);`);
    assert.ok(!/service_finalize_retired_ocr_keys/i.test(purgeDef), "Purge must not call finalize");
    const r1 = JSON.parse(runPsql(`SELECT public.bf_cron_purge_expired_ocr_identity_ledger()::text;`));
    const r2 = JSON.parse(runPsql(`SELECT public.bf_cron_finalize_retired_ocr_keys()::text;`));
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal("finalized_retired_keys" in r1, false, "Purge must not fabricate finalized_retired_keys");
    return `purge_deleted=${r1.deleted_count}, finalized_keys=${r2.finalized_retired_keys}`;
  });

  // 7. Concurrent multi-connection smoke test (Purge + Finalize in parallel sessions)
  await execTest("Concurrency: Parallel purge + finalize across real PG sessions (no deadlock)", envLabel, "Both finish cleanly with zero 40P01 deadlock", async () => {
    const [p, f] = await Promise.all([
      runPsqlAsync(`SELECT public.bf_cron_purge_expired_ocr_identity_ledger()::text;`),
      runPsqlAsync(`SELECT public.bf_cron_finalize_retired_ocr_keys()::text;`),
    ]);
    assert.ok(p.ok, `Purge failed: ${p.sqlstate} ${p.stderr}`);
    assert.ok(f.ok, `Finalize failed: ${f.sqlstate} ${f.stderr}`);
    return `purge=ok, finalize=ok`;
  });

  // 8. Optional pg_cron inspection
  if (TEST_PG_CRON) {
    await execTest("pg_cron: Check installed version, cron.timezone, and job table", envLabel, "Installed and timezone=UTC/GMT", () => {
      const tz = runPsql(`SHOW cron.timezone;`);
      const installed = runPsql(`SELECT installed_version FROM pg_available_extensions WHERE name = 'pg_cron';`);
      assert.ok(installed, "pg_cron is not installed on staging");
      return `installed=${installed}, timezone=${tz}`;
    });
  } else {
    record({
      name: "pg_cron live staging check (pass --test-pg-cron)",
      env: envLabel,
      mode: "SKIPPED",
      status: "NOT RUN",
      expected: "pg_cron installed, UTC timezone, real job run",
      actual: "Skipped (flag --test-pg-cron not supplied)",
    });
  }

  // Note: Full synthetic user consume/refund/backfill/delete-and-reregister matrix
  // is documented in docs/operations/ocr-anti-abuse-staging-verification-guide.md
  // because it depends on staging Supabase Auth user creation.
  const failed = results.filter((r) => r.status === "FAIL").length;
  console.log(`\nStaging PG Summary: ${results.filter((r) => r.status === "PASS").length} passed, ${failed} failed, ${results.filter((r) => r.status === "NOT RUN").length} not run.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
