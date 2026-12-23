-- ============================================================================
-- Migration 024: OCR Anti-Abuse Current-Month Backfill Tools (Optional / Manual)
--                (DEFINES RPCs ONLY — DOES NOT EXECUTE BACKFILL AUTOMATICALLY)
-- ============================================================================
-- DEPENDENCIES:
--   - Migration 021 (021_ocr_anti_abuse_ledger.sql)
--   - Migration 022 (022_ocr_anti_abuse_credit_integration.sql)
--   - Migration 023 (023_ocr_anti_abuse_refund_integration.sql)
--
-- PRIVACY & COMPLIANCE GATE:
--   Do NOT invoke `service_backfill_ocr_identity_ledger_current_month()` until
--   Privacy Policy disclosures and legal review for pseudonymized personal data
--   processing are complete.
--   - CURRENT UTC MONTH ONLY (no historical monthly imports).
--   - NO plaintext email storage or exposure.
--   - NO user IDs or identity hashes returned in preview/backfill summaries.
--   - Strictly service_role only (auth.role() IS DISTINCT FROM 'service_role' -> 42501).
--   - Idempotent & non-destructive: NEVER resets counters, NEVER overwrites
--     newer ledger consumption values, NEVER modifies existing usage logs or
--     financial data, and skips ADMIN accounts.
--
-- CONCURRENCY SAFETY:
--   Processes bounded batches in strictly ascending `user_id` order using the
--   same advisory lock order as consumption/refunds:
--     bf_usage(user_id) -> bf_ocr_anti_abuse_key (SHARED) -> bf_ocr_ledger (sorted)
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.ocr_anti_abuse_config') IS NULL
     OR to_regclass('public.ocr_identity_credit_ledger') IS NULL
     OR to_regprocedure('public.bf_ocr_days_in_utc_month(text)') IS NULL
     OR to_regprocedure('public.bf_ocr_utc_month_expires_at(text)') IS NULL
     OR to_regprocedure('public.bf_derive_ocr_identity_hash_for_user(uuid, integer)') IS NULL
     OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_021_REQUIRED: Apply 021_ocr_anti_abuse_ledger.sql before 024_ocr_anti_abuse_current_month_backfill_tools.sql.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- ============================================================================
-- 1. Read-Only Dry-Run Preview (Aggregate Counts Only — Zero User Identities)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.service_preview_ocr_identity_ledger_backfill()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_now timestamptz := now();
  v_utc_month text := to_char((v_now AT TIME ZONE 'UTC')::date, 'YYYY-MM');
  v_active_key public.ocr_anti_abuse_config%ROWTYPE;
  v_total_candidates integer := 0;
  v_would_insert integer := 0;
  v_already_present integer := 0;
  v_skipped_admin integer := 0;
  v_skipped_missing_email integer := 0;
  v_skipped_zero_usage integer := 0;
  v_rec record;
  v_email text;
  v_hash text;
  v_has_retiring boolean := false;
  v_retiring_rec record;
  v_exists boolean := false;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock_shared(hashtext('bf_ocr_anti_abuse_key'), 1);

  SELECT * INTO v_active_key
  FROM public.ocr_anti_abuse_config
  WHERE status = 'active'
  LIMIT 1;

  IF v_active_key.key_version IS NULL OR v_active_key.hmac_secret IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ocr_invalid_configuration',
      'utc_month', v_utc_month
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.ocr_anti_abuse_config
    WHERE status = 'retiring'
      AND hmac_secret IS NOT NULL
  ) INTO v_has_retiring;

  SELECT COUNT(*)::integer INTO v_skipped_zero_usage
  FROM public.community_ocr_monthly_usage m
  WHERE m.utc_month = v_utc_month
    AND COALESCE(m.used_count, 0) <= 0;

  FOR v_rec IN
    SELECT
      m.user_id,
      COALESCE(m.used_count, 0) AS used_count,
      lower(btrim(COALESCE(u.email, ''))) AS email,
      upper(trim(COALESCE(p.role, 'USER'))) AS role
    FROM public.community_ocr_monthly_usage m
    LEFT JOIN auth.users u ON u.id = m.user_id
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.utc_month = v_utc_month
      AND COALESCE(m.used_count, 0) > 0
    ORDER BY m.user_id ASC
  LOOP
    v_total_candidates := v_total_candidates + 1;

    IF v_rec.role = 'ADMIN' THEN
      v_skipped_admin := v_skipped_admin + 1;
      CONTINUE;
    END IF;

    v_email := v_rec.email;
    IF v_email IS NULL OR v_email = '' THEN
      v_skipped_missing_email := v_skipped_missing_email + 1;
      CONTINUE;
    END IF;

    v_hash := public.bf_compute_ocr_identity_hmac(v_active_key.hmac_secret, v_email);
    SELECT EXISTS (
      SELECT 1
      FROM public.ocr_identity_credit_ledger l
      WHERE l.identity_hash = v_hash
        AND l.utc_month = v_utc_month
    ) INTO v_exists;

    IF NOT v_exists AND v_has_retiring THEN
      FOR v_retiring_rec IN
        SELECT hmac_secret
        FROM public.ocr_anti_abuse_config
        WHERE status = 'retiring'
          AND hmac_secret IS NOT NULL
        ORDER BY key_version ASC
      LOOP
        IF EXISTS (
          SELECT 1
          FROM public.ocr_identity_credit_ledger l
          WHERE l.identity_hash = public.bf_compute_ocr_identity_hmac(v_retiring_rec.hmac_secret, v_email)
            AND l.utc_month = v_utc_month
        ) THEN
          v_exists := true;
          EXIT;
        END IF;
      END LOOP;
    END IF;

    IF v_exists THEN
      v_already_present := v_already_present + 1;
    ELSE
      v_would_insert := v_would_insert + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'dry_run', true,
    'privacy_scope', 'current_utc_month_only',
    'utc_month', v_utc_month,
    'active_key_version', v_active_key.key_version,
    'total_candidates', v_total_candidates,
    'would_insert', v_would_insert,
    'already_present', v_already_present,
    'skipped_admin', v_skipped_admin,
    'skipped_missing_email', v_skipped_missing_email,
    'skipped_zero_usage', v_skipped_zero_usage
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_preview_ocr_identity_ledger_backfill()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_preview_ocr_identity_ledger_backfill()
  TO service_role;

-- ============================================================================
-- 2. Bounded, Idempotent Current-Month Backfill RPC (service_role ONLY)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.service_backfill_ocr_identity_ledger_current_month(
  p_batch_limit integer DEFAULT 200,
  p_after_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_batch_limit, 200), 1), 1000);
  v_now timestamptz := now();
  v_utc_today date := (v_now AT TIME ZONE 'UTC')::date;
  v_utc_month text := to_char(v_utc_today, 'YYYY-MM');
  v_month_start date := date_trunc('month', v_utc_today)::date;
  v_next_month_start date := (v_month_start + interval '1 month')::date;
  v_days_in_month integer := public.bf_ocr_days_in_utc_month(v_utc_month);
  v_expires_at timestamptz := public.bf_ocr_utc_month_expires_at(v_utc_month);
  v_active_key public.ocr_anti_abuse_config%ROWTYPE;
  v_candidate_ids uuid[] := ARRAY[]::uuid[];
  v_lock_uid uuid;
  v_rec record;
  v_last_user_id uuid := NULL;
  v_has_more boolean := false;
  v_processed integer := 0;
  v_inserted integer := 0;
  v_already_synced integer := 0;
  v_skipped_admin integer := 0;
  v_skipped_missing_email integer := 0;
  v_skipped_drift integer := 0;
  v_reg_at timestamptz;
  v_reg_utc_date date;
  v_start_day integer;
  v_resolved jsonb;
  v_derive jsonb;
  v_active_hash text;
  v_active_version integer;
  v_existing_row public.ocr_identity_credit_ledger%ROWTYPE;
  v_clamped_used integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  -- Step 1: Collect bounded batch of candidate user_ids in ascending order
  -- BEFORE acquiring any advisory locks (never invert bf_usage -> key lock).
  SELECT COALESCE(array_agg(c.user_id ORDER BY c.user_id ASC), ARRAY[]::uuid[])
  INTO v_candidate_ids
  FROM (
    SELECT m.user_id
    FROM public.community_ocr_monthly_usage m
    WHERE m.utc_month = v_utc_month
      AND COALESCE(m.used_count, 0) > 0
      AND (p_after_user_id IS NULL OR m.user_id > p_after_user_id)
    ORDER BY m.user_id ASC
    LIMIT v_limit + 1
  ) c;

  IF array_length(v_candidate_ids, 1) > v_limit THEN
    v_has_more := true;
    v_candidate_ids := v_candidate_ids[1:v_limit];
  END IF;

  -- Lock order step 1: Acquire bf_usage(user_id) for ALL candidates in batch
  -- in strictly ascending user_id order BEFORE taking bf_ocr_anti_abuse_key.
  IF COALESCE(array_length(v_candidate_ids, 1), 0) > 0 THEN
    FOREACH v_lock_uid IN ARRAY v_candidate_ids LOOP
      PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(v_lock_uid::text));
    END LOOP;
  END IF;

  -- Lock order step 2: Acquire shared HMAC key lock AFTER all bf_usage locks.
  PERFORM pg_advisory_xact_lock_shared(hashtext('bf_ocr_anti_abuse_key'), 1);

  SELECT * INTO v_active_key
  FROM public.ocr_anti_abuse_config
  WHERE status = 'active'
  LIMIT 1;

  IF v_active_key.key_version IS NULL OR v_active_key.hmac_secret IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ocr_invalid_configuration',
      'utc_month', v_utc_month
    );
  END IF;

  IF COALESCE(array_length(v_candidate_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'ok', true,
      'privacy_scope', 'current_utc_month_only',
      'utc_month', v_utc_month,
      'active_key_version', v_active_key.key_version,
      'batch_limit', v_limit,
      'processed', 0,
      'inserted', 0,
      'already_synced', 0,
      'skipped_admin', 0,
      'skipped_missing_email', 0,
      'skipped_drift', 0,
      'has_more', false,
      'next_after_user_id', NULL
    );
  END IF;

  FOR v_rec IN
    SELECT
      m.user_id,
      COALESCE(m.used_count, 0) AS used_count,
      u.created_at AS auth_created_at,
      p.created_at AS profile_created_at,
      lower(btrim(COALESCE(u.email, ''))) AS email,
      upper(trim(COALESCE(p.role, 'USER'))) AS role
    FROM public.community_ocr_monthly_usage m
    LEFT JOIN auth.users u ON u.id = m.user_id
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.utc_month = v_utc_month
      AND m.user_id = ANY(v_candidate_ids)
    ORDER BY m.user_id ASC
  LOOP
    v_processed := v_processed + 1;
    v_last_user_id := v_rec.user_id;

    IF v_rec.role = 'ADMIN' THEN
      v_skipped_admin := v_skipped_admin + 1;
      CONTINUE;
    END IF;

    IF v_rec.email IS NULL OR v_rec.email = '' THEN
      v_skipped_missing_email := v_skipped_missing_email + 1;
      CONTINUE;
    END IF;

    -- Re-read authoritative current-month usage under already-held bf_usage lock
    SELECT GREATEST(0, COALESCE(used_count, 0))
    INTO v_clamped_used
    FROM public.community_ocr_monthly_usage
    WHERE user_id = v_rec.user_id
      AND utc_month = v_utc_month;

    v_clamped_used := LEAST(v_days_in_month, GREATEST(0, COALESCE(v_clamped_used, 0)));
    IF v_clamped_used <= 0 THEN
      CONTINUE;
    END IF;

    -- Lock order steps 2 & 3: migrate any retiring-key row cleanly before checking existence
    v_resolved := public.bf_resolve_ocr_identity_ledger_for_month(v_rec.user_id, v_utc_month);
    IF NOT COALESCE((v_resolved ->> 'ok')::boolean, false) THEN
      v_skipped_missing_email := v_skipped_missing_email + 1;
      CONTINUE;
    END IF;

    v_derive := public.bf_derive_ocr_identity_hash_for_user(v_rec.user_id, NULL);
    IF NOT COALESCE((v_derive ->> 'ok')::boolean, false) THEN
      v_skipped_missing_email := v_skipped_missing_email + 1;
      CONTINUE;
    END IF;

    v_active_hash := v_derive ->> 'identity_hash';
    v_active_version := (v_derive ->> 'key_version')::integer;

    v_reg_at := LEAST(
      COALESCE(v_rec.auth_created_at, v_rec.profile_created_at, v_now),
      COALESCE(v_rec.profile_created_at, v_rec.auth_created_at, v_now)
    );
    v_reg_utc_date := (v_reg_at AT TIME ZONE 'UTC')::date;

    IF v_reg_utc_date <= v_month_start THEN
      v_start_day := 1;
    ELSIF v_reg_utc_date < v_next_month_start THEN
      v_start_day := EXTRACT(DAY FROM v_reg_utc_date)::integer;
    ELSE
      v_start_day := EXTRACT(DAY FROM v_utc_today)::integer;
    END IF;

    SELECT * INTO v_existing_row
    FROM public.ocr_identity_credit_ledger
    WHERE identity_hash = v_active_hash
      AND utc_month = v_utc_month
    FOR UPDATE;

    IF v_existing_row.identity_hash IS NULL THEN
      INSERT INTO public.ocr_identity_credit_ledger (
        identity_hash,
        key_version,
        utc_month,
        eligible_start_day,
        consumed_count,
        expires_at,
        updated_at
      )
      VALUES (
        v_active_hash,
        v_active_version,
        v_utc_month,
        v_start_day::smallint,
        v_clamped_used,
        v_expires_at,
        v_now
      );
      v_inserted := v_inserted + 1;
    ELSE
      -- Idempotent & non-destructive: NEVER overwrite newer consumed_count or add counters together.
      IF v_existing_row.consumed_count < v_clamped_used THEN
        v_skipped_drift := v_skipped_drift + 1;
      ELSE
        IF v_start_day < v_existing_row.eligible_start_day THEN
          UPDATE public.ocr_identity_credit_ledger
          SET
            eligible_start_day = v_start_day::smallint,
            expires_at = GREATEST(expires_at, v_expires_at),
            updated_at = v_now
          WHERE identity_hash = v_active_hash
            AND utc_month = v_utc_month;
        END IF;
        v_already_synced := v_already_synced + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'privacy_scope', 'current_utc_month_only',
    'utc_month', v_utc_month,
    'active_key_version', v_active_key.key_version,
    'batch_limit', v_limit,
    'processed', v_processed,
    'inserted', v_inserted,
    'already_synced', v_already_synced,
    'skipped_admin', v_skipped_admin,
    'skipped_missing_email', v_skipped_missing_email,
    'skipped_drift', v_skipped_drift,
    'has_more', v_has_more,
    'next_after_user_id', CASE WHEN v_has_more THEN v_last_user_id ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_backfill_ocr_identity_ledger_current_month(integer, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_backfill_ocr_identity_ledger_current_month(integer, uuid)
  TO service_role;

COMMIT;
