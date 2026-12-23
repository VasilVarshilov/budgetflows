/**
 * Deterministic Atomic Cutover Builder for Migrations 022 + 023.
 *
 * Combines `022_ocr_anti_abuse_credit_integration.sql` and
 * `023_ocr_anti_abuse_refund_integration.sql` into a SINGLE PostgreSQL
 * transaction (`supabase/manual/022_023_atomic_ocr_anti_abuse_cutover.sql`)
 * without modifying the original migration files.
 *
 * Modes:
 *   npx tsx script/build-atomic-cutover-022-023.ts          # write artifact
 *   npx tsx script/build-atomic-cutover-022-023.ts --check  # verify byte-exact match
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const PATH_022 = path.join(ROOT, "supabase/migrations/022_ocr_anti_abuse_credit_integration.sql");
const PATH_023 = path.join(ROOT, "supabase/migrations/023_ocr_anti_abuse_refund_integration.sql");
const OUT_PATH = path.join(ROOT, "supabase/manual/022_023_atomic_ocr_anti_abuse_cutover.sql");

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function stripOuterTransaction(sql: string, label: string): string {
  const lines = sql.split(/\r?\n/);
  const beginIndices: number[] = [];
  const commitIndices: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (/^\s*BEGIN;\s*$/i.test(lines[i])) beginIndices.push(i);
    if (/^\s*(COMMIT|ROLLBACK|START\s+TRANSACTION);\s*$/i.test(lines[i])) commitIndices.push(i);
  }

  assert.equal(beginIndices.length, 1, `${label}: expected exactly 1 BEGIN; statement, found ${beginIndices.length}`);
  assert.equal(commitIndices.length, 1, `${label}: expected exactly 1 COMMIT; statement, found ${commitIndices.length}`);
  assert.match(lines[commitIndices[0]], /^\s*COMMIT;\s*$/i, `${label}: closing boundary must be COMMIT;`);
  assert.ok(beginIndices[0] < commitIndices[0], `${label}: BEGIN; must precede COMMIT;`);

  lines[beginIndices[0]] = `-- [atomic-cutover] removed inner BEGIN; from ${label}`;
  lines[commitIndices[0]] = `-- [atomic-cutover] removed inner COMMIT; from ${label}`;
  return lines.join("\n");
}

function buildCutoverSql(): { sql: string; hash022: string; hash023: string } {
  const raw022 = fs.readFileSync(PATH_022, "utf8");
  const raw023 = fs.readFileSync(PATH_023, "utf8");
  const hash022 = sha256(raw022);
  const hash023 = sha256(raw023);

  const body022 = stripOuterTransaction(raw022, "022_ocr_anti_abuse_credit_integration.sql");
  const body023 = stripOuterTransaction(raw023, "023_ocr_anti_abuse_refund_integration.sql");

  const sql = `-- ============================================================================
-- MANUAL ATOMIC CUTOVER ARTIFACT: Migrations 022 + 023 (SINGLE TRANSACTION)
-- ============================================================================
-- GENERATED DETERMINISTICALLY BY: script/build-atomic-cutover-022-023.ts
-- DO NOT EDIT BY HAND. Re-run the generator if 022 or 023 changes.
--
-- SOURCE CHECKSUMS (SHA-256):
--   022_ocr_anti_abuse_credit_integration.sql: ${hash022}
--   023_ocr_anti_abuse_refund_integration.sql: ${hash023}
--
-- SAFETY NOTICE:
--   - Located in supabase/manual/ so migration runners NEVER auto-execute it.
--   - Contains ZERO credentials, secrets, or production identifiers.
--   - Do NOT execute against production without explicit manual approval,
--     active Privacy Policy (7 locales), LIA approval, verified backup,
--     staging verification, and ocr_emergency_stop = true.
--   - Wraps BOTH Migration 022 and Migration 023 in ONE atomic BEGIN/COMMIT
--     transaction so ledger-aware consumption is NEVER committed without
--     ledger-aware refund accounting.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- Fail-closed preflight check before replacing any live RPCs
DO $$
BEGIN
  IF to_regclass('public.ocr_anti_abuse_config') IS NULL
     OR to_regclass('public.ocr_identity_credit_ledger') IS NULL
     OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_021_REQUIRED: Apply 021_ocr_anti_abuse_ledger.sql before atomic 022+023 cutover.'
      USING ERRCODE = '55000';
  END IF;

  IF to_regprocedure('public.service_refund_feature_usage(uuid, text, text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_020A_REQUIRED: Apply 020a_prepare_secure_feature_usage_refunds.sql before atomic 022+023 cutover.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ocr_anti_abuse_config WHERE status = 'active'
  ) THEN
    RAISE EXCEPTION 'ACTIVE_HMAC_KEY_REQUIRED: Seeded active key_version missing in ocr_anti_abuse_config.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- ============================================================================
-- PART 1 OF 2: Migration 022 (Credit Integration)
-- ============================================================================
${body022}

-- ============================================================================
-- PART 2 OF 2: Migration 023 (Refund Integration — Decoupled Purge Fix)
-- ============================================================================
${body023}

-- Post-install assertion inside the SAME transaction (rolls back both on fail)
DO $$
DECLARE
  v_purge_def text;
BEGIN
  IF to_regclass('public.ocr_ledger_request_bindings') IS NULL THEN
    RAISE EXCEPTION 'ATOMIC_CUTOVER_CHECK_FAILED: ocr_ledger_request_bindings missing.'
      USING ERRCODE = '55000';
  END IF;

  v_purge_def := pg_catalog.pg_get_functiondef(
    'public.service_purge_expired_ocr_identity_ledger(integer)'::regprocedure
  );
  IF v_purge_def ~* 'service_finalize_retired_ocr_keys' THEN
    RAISE EXCEPTION 'ATOMIC_CUTOVER_CHECK_FAILED: Purge must remain decoupled from key finalization.'
      USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
`;

  // Verify the generated artifact has strictly ONE outer BEGIN; and ONE outer COMMIT;
  const activeBegins = sql.match(/^\s*BEGIN;\s*$/gim) ?? [];
  const activeCommits = sql.match(/^\s*COMMIT;\s*$/gim) ?? [];
  const activeRollbacks = sql.match(/^\s*ROLLBACK;\s*$/gim) ?? [];
  assert.equal(activeBegins.length, 1, `Expected 1 outer BEGIN;, found ${activeBegins.length}`);
  assert.equal(activeCommits.length, 1, `Expected 1 outer COMMIT;, found ${activeCommits.length}`);
  assert.equal(activeRollbacks.length, 0, `Expected 0 inner ROLLBACK;, found ${activeRollbacks.length}`);
  assert.ok(!/hktgmelzlpzhmlurhzwu/i.test(sql), "Cutover artifact must never hardcode production project ref");

  return { sql, hash022, hash023 };
}

const checkOnly = process.argv.includes("--check");
const { sql, hash022, hash023 } = buildCutoverSql();

if (checkOnly) {
  assert.ok(fs.existsSync(OUT_PATH), `Missing generated artifact: ${OUT_PATH}`);
  const existing = fs.readFileSync(OUT_PATH, "utf8");
  assert.equal(existing, sql, "Generated atomic cutover artifact is out of date with 022/023");
  console.log(`PASS  Atomic cutover artifact matches 022 (${hash022.slice(0, 12)}) + 023 (${hash023.slice(0, 12)}) with strictly 1 BEGIN/COMMIT.`);
} else {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, sql, "utf8");
  console.log(`WROTE ${path.relative(ROOT, OUT_PATH)} (022=${hash022.slice(0, 12)}, 023=${hash023.slice(0, 12)}, 1 outer BEGIN/COMMIT).`);
}
