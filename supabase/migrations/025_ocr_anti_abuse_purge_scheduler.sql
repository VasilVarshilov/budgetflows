-- ============================================================================
-- Migration 025: OCR Anti-Abuse Cleanup Scheduler Preparation (Stage A)
-- ============================================================================
-- STATUS: PREPARED ONLY — DO NOT AUTO-EXECUTE IN PRODUCTION.
--
-- PURPOSE:
--   Prepares database-internal, least-privilege maintenance helpers, zero-arg
--   non-PostgREST pg_cron entry points, and aggregate-only monitoring for the
--   OCR Anti-Abuse Ledger WITHOUT enabling pg_cron or creating scheduled jobs.
--
-- DESIGN PRINCIPLES:
--   1. NO `CREATE EXTENSION pg_cron` and NO `cron.schedule()` in this file.
--      Live scheduler activation lives separately in:
--      `supabase/manual/025b_activate_ocr_anti_abuse_pg_cron.sql`
--   2. NO JWT claim spoofing (`request.jwt.claims` is NEVER forged).
--   3. Single canonical cleanup & key-finalization implementation reused by
--      BOTH the existing `service_role` RPCs (preserving exact signatures,
--      grants, auth.role() checks, and JSON contracts) and the cron entry
--      points.
--   4. Strict transactional decoupling preserved: purge NEVER calls key
--      finalization and NEVER acquires `bf_ocr_anti_abuse_key`.
--   5. Zero schema changes, zero dynamic SQL, zero financial/profile/usage/
--      global-limit writes, zero secret or identity-hash exposure.
--
-- DEPENDENCIES (MUST BE APPLIED FIRST):
--   - 021_ocr_anti_abuse_ledger.sql (decoupled deadlock fix)
--   - 022_ocr_anti_abuse_credit_integration.sql
--   - 023_ocr_anti_abuse_refund_integration.sql (decoupled deadlock fix)
--   - 024_ocr_anti_abuse_current_month_backfill_tools.sql
--
-- IMPORTANT SECURITY NOTE ON `pg_cron` EXECUTION ROLE:
--   Inside `SECURITY DEFINER` functions, `current_user` reflects the function
--   owner, NOT the caller. Therefore primary access control is enforced at
--   the PostgreSQL ACL layer (`REVOKE ALL` from PUBLIC, anon, authenticated,
--   and service_role on cron entry points and internal helpers). As defense in
--   depth, cron entry points also reject any PostgREST JWT context and any
--   API/authenticator `session_user`. Before Stage B activation, verify the
--   exact live `pg_cron` execution role on staging PostgreSQL.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 0. Strict Prerequisite & Decoupled-Version Verification
-- ============================================================================
DO $$
DECLARE
  v_purge_def text;
BEGIN
  IF to_regclass('public.ocr_anti_abuse_config') IS NULL
     OR to_regclass('public.ocr_identity_credit_ledger') IS NULL
     OR to_regclass('public.ocr_ledger_request_bindings') IS NULL THEN
    RAISE EXCEPTION 'MIGRATIONS_021_TO_023_REQUIRED: Required OCR anti-abuse tables are missing.'
      USING ERRCODE = '55000';
  END IF;

  IF to_regprocedure('public.service_purge_expired_ocr_identity_ledger(integer)') IS NULL
     OR to_regprocedure('public.service_finalize_retired_ocr_keys()') IS NULL
     OR to_regprocedure('public.service_backfill_ocr_identity_ledger_current_month(integer, uuid)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATIONS_021_TO_024_REQUIRED: Required OCR anti-abuse RPCs are missing.'
      USING ERRCODE = '55000';
  END IF;

  -- Refuse to install on top of a pre-fix Migration 023 where purge still
  -- invoked key finalization inside the same transaction.
  v_purge_def := pg_catalog.pg_get_functiondef(
    'public.service_purge_expired_ocr_identity_ledger(integer)'::regprocedure
  );
  IF v_purge_def ~* 'service_finalize_retired_ocr_keys' THEN
    RAISE EXCEPTION 'DECOUPLED_MIGRATION_023_REQUIRED: Apply the deadlock-fixed Migration 023 before Migration 025.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- ============================================================================
-- 1. Single Canonical Internal Maintenance Helpers (Zero Client/API Grants)
-- ============================================================================
-- Private bounded purge helper.
-- Acquires ZERO advisory locks. Touches ONLY expired rows (expires_at <= now())
-- in `ocr_ledger_request_bindings` and `ocr_identity_credit_ledger`.
-- Current-month rows and rows within the 24-hour grace window are never deleted.
CREATE OR REPLACE FUNCTION public.bf_purge_expired_ocr_identity_ledger_internal(
  p_batch_limit integer DEFAULT 1000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_batch_limit, 1000), 1), 10000);
  v_deleted_ledger integer := 0;
  v_deleted_bindings integer := 0;
BEGIN
  WITH expired_bindings AS (
    SELECT b.user_id, b.request_id
    FROM public.ocr_ledger_request_bindings b
    WHERE b.expires_at <= pg_catalog.now()
    ORDER BY b.expires_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.ocr_ledger_request_bindings b
  USING expired_bindings eb
  WHERE b.user_id = eb.user_id
    AND b.request_id = eb.request_id;

  GET DIAGNOSTICS v_deleted_bindings = ROW_COUNT;

  WITH expired_ledger AS (
    SELECT l.identity_hash, l.utc_month
    FROM public.ocr_identity_credit_ledger l
    WHERE l.expires_at <= pg_catalog.now()
    ORDER BY l.expires_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.ocr_identity_credit_ledger l
  USING expired_ledger el
  WHERE l.identity_hash = el.identity_hash
    AND l.utc_month = el.utc_month;

  GET DIAGNOSTICS v_deleted_ledger = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'deleted_count', v_deleted_ledger,
    'deleted_bindings_count', v_deleted_bindings,
    'batch_limit', v_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_purge_expired_ocr_identity_ledger_internal(integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- Private retired-key finalization helper.
-- Must run in a SEPARATE transaction from purge.
-- Acquires EXCLUSIVE `bf_ocr_anti_abuse_key` advisory lock WITHOUT holding
-- any ledger or binding row locks first. Never shreds an active key, a key
-- whose `retire_after` has not elapsed, or a key still referenced by ANY
-- ledger row or request binding (including skipped/expired backlog rows).
CREATE OR REPLACE FUNCTION public.bf_finalize_retired_ocr_keys_internal()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_finalized_count integer := 0;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('bf_ocr_anti_abuse_key'), 1);

  UPDATE public.ocr_anti_abuse_config cfg
  SET
    status = 'retired',
    hmac_secret = NULL
  WHERE cfg.status = 'retiring'
    AND cfg.retire_after IS NOT NULL
    AND cfg.retire_after <= pg_catalog.now()
    AND NOT EXISTS (
      SELECT 1
      FROM public.ocr_identity_credit_ledger l
      WHERE l.key_version = cfg.key_version
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.ocr_ledger_request_bindings b
      WHERE b.key_version = cfg.key_version
    );

  GET DIAGNOSTICS v_finalized_count = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'finalized_retired_keys', v_finalized_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_finalize_retired_ocr_keys_internal()
  FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 2. Existing Service-Role RPCs (Delegate to Canonical Internal Helpers)
-- ============================================================================
-- Preserves exact signatures, JSON contracts, `auth.role()` checks, and grants.
CREATE OR REPLACE FUNCTION public.service_purge_expired_ocr_identity_ledger(
  p_batch_limit integer DEFAULT 1000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN public.bf_purge_expired_ocr_identity_ledger_internal(p_batch_limit);
END;
$$;

REVOKE ALL ON FUNCTION public.service_purge_expired_ocr_identity_ledger(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_purge_expired_ocr_identity_ledger(integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.service_finalize_retired_ocr_keys()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN public.bf_finalize_retired_ocr_keys_internal();
END;
$$;

REVOKE ALL ON FUNCTION public.service_finalize_retired_ocr_keys()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_finalize_retired_ocr_keys()
  TO service_role;

-- ============================================================================
-- 3. Narrow Non-PostgREST Cron Maintenance Entry Points (Zero Arguments)
-- ============================================================================
-- Job A entry point (planned schedule: 15 2 * * * UTC — separate transaction).
-- Bounded backlog catch-up: up to 10 batches x 1000 rows (max 10,000 rows per
-- table per run) and hard 30-second execution budget. Stops early when caught up.
-- Emits aggregate counts only (NO emails, NO secrets, NO hashes, NO user IDs).
CREATE OR REPLACE FUNCTION public.bf_cron_purge_expired_ocr_identity_ledger()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_jwt_claims text := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
  v_jwt_role text := NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), '');
  v_batch_size constant integer := 1000;
  v_max_batches constant integer := 10;
  v_deadline constant timestamptz := pg_catalog.clock_timestamp() + interval '30 seconds';
  v_batches_run integer := 0;
  v_batch_result jsonb;
  v_batch_ledger integer := 0;
  v_batch_bindings integer := 0;
  v_total_ledger integer := 0;
  v_total_bindings integer := 0;
  v_has_backlog boolean := false;
  v_stopped_by_budget boolean := false;
BEGIN
  -- Reject any PostgREST/JWT context and any API/authenticator login role.
  -- Primary access restriction is enforced via REVOKE ALL below.
  IF v_jwt_claims IS NOT NULL OR v_jwt_role IS NOT NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_CRON_MAINTENANCE_ONLY' USING ERRCODE = '42501';
  END IF;

  IF session_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'FORBIDDEN_CRON_MAINTENANCE_ONLY' USING ERRCODE = '42501';
  END IF;

  LOOP
    EXIT WHEN v_batches_run >= v_max_batches;

    IF v_batches_run > 0 AND pg_catalog.clock_timestamp() >= v_deadline THEN
      v_stopped_by_budget := true;
      EXIT;
    END IF;

    v_batch_result := public.bf_purge_expired_ocr_identity_ledger_internal(v_batch_size);
    v_batch_ledger := COALESCE((v_batch_result ->> 'deleted_count')::integer, 0);
    v_batch_bindings := COALESCE((v_batch_result ->> 'deleted_bindings_count')::integer, 0);

    v_total_ledger := v_total_ledger + v_batch_ledger;
    v_total_bindings := v_total_bindings + v_batch_bindings;
    v_batches_run := v_batches_run + 1;

    EXIT WHEN v_batch_ledger < v_batch_size AND v_batch_bindings < v_batch_size;
  END LOOP;

  SELECT EXISTS (
    SELECT 1
    FROM public.ocr_identity_credit_ledger l
    WHERE l.expires_at <= pg_catalog.now()
  ) OR EXISTS (
    SELECT 1
    FROM public.ocr_ledger_request_bindings b
    WHERE b.expires_at <= pg_catalog.now()
  )
  INTO v_has_backlog;

  IF v_has_backlog THEN
    RAISE NOTICE 'bf_ocr_anti_abuse_purge: backlog remains (deleted_ledger=%, deleted_bindings=%, batches=%, stopped_by_budget=%)',
      v_total_ledger, v_total_bindings, v_batches_run, v_stopped_by_budget;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'deleted_count', v_total_ledger,
    'deleted_bindings_count', v_total_bindings,
    'batches_run', v_batches_run,
    'batch_limit', v_batch_size,
    'stopped_by_budget', v_stopped_by_budget,
    'has_remaining_backlog', v_has_backlog
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_cron_purge_expired_ocr_identity_ledger()
  FROM PUBLIC, anon, authenticated, service_role;

-- Job B entry point (planned schedule: 25 2 * * * UTC — separate transaction).
CREATE OR REPLACE FUNCTION public.bf_cron_finalize_retired_ocr_keys()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_jwt_claims text := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
  v_jwt_role text := NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_jwt_claims IS NOT NULL OR v_jwt_role IS NOT NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_CRON_MAINTENANCE_ONLY' USING ERRCODE = '42501';
  END IF;

  IF session_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'FORBIDDEN_CRON_MAINTENANCE_ONLY' USING ERRCODE = '42501';
  END IF;

  RETURN public.bf_finalize_retired_ocr_keys_internal();
END;
$$;

REVOKE ALL ON FUNCTION public.bf_cron_finalize_retired_ocr_keys()
  FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 4. Read-Only Aggregate Cleanup Monitoring Helper (No PII / No Secrets)
-- ============================================================================
-- Returns strictly aggregate counts so operators can detect missed purge runs,
-- backlog accumulation, or retiring keys awaiting cleanup without viewing any
-- emails, identity hashes, user IDs, or HMAC secrets.
CREATE OR REPLACE FUNCTION public.bf_ocr_anti_abuse_cleanup_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_expired_ledger bigint := 0;
  v_expired_bindings bigint := 0;
  v_retiring_keys bigint := 0;
  v_retiring_keys_eligible bigint := 0;
  v_active_keys bigint := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*)
  INTO v_expired_ledger
  FROM public.ocr_identity_credit_ledger l
  WHERE l.expires_at <= pg_catalog.now();

  SELECT pg_catalog.count(*)
  INTO v_expired_bindings
  FROM public.ocr_ledger_request_bindings b
  WHERE b.expires_at <= pg_catalog.now();

  SELECT
    pg_catalog.count(*) FILTER (WHERE cfg.status = 'active'),
    pg_catalog.count(*) FILTER (WHERE cfg.status = 'retiring'),
    pg_catalog.count(*) FILTER (
      WHERE cfg.status = 'retiring'
        AND cfg.retire_after IS NOT NULL
        AND cfg.retire_after <= pg_catalog.now()
        AND NOT EXISTS (
          SELECT 1
          FROM public.ocr_identity_credit_ledger l
          WHERE l.key_version = cfg.key_version
        )
        AND NOT EXISTS (
          SELECT 1
          FROM public.ocr_ledger_request_bindings b
          WHERE b.key_version = cfg.key_version
        )
    )
  INTO v_active_keys, v_retiring_keys, v_retiring_keys_eligible
  FROM public.ocr_anti_abuse_config cfg;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'checked_at_utc', pg_catalog.now(),
    'expired_ledger_count', v_expired_ledger,
    'expired_bindings_count', v_expired_bindings,
    'active_keys_count', v_active_keys,
    'retiring_keys_count', v_retiring_keys,
    'retiring_keys_eligible_count', v_retiring_keys_eligible,
    'has_backlog', (v_expired_ledger > 0 OR v_expired_bindings > 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_ocr_anti_abuse_cleanup_status()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bf_ocr_anti_abuse_cleanup_status()
  TO service_role;

COMMIT;
