-- ============================================================================
-- MANUAL ATOMIC CUTOVER ARTIFACT: Migrations 022 + 023 (SINGLE TRANSACTION)
-- ============================================================================
-- GENERATED DETERMINISTICALLY BY: script/build-atomic-cutover-022-023.ts
-- DO NOT EDIT BY HAND. Re-run the generator if 022 or 023 changes.
--
-- SOURCE CHECKSUMS (SHA-256):
--   022_ocr_anti_abuse_credit_integration.sql: 04f398f25d755c0a5756d5234238cf9c781141c704c8a06874864281f0a36ca4
--   023_ocr_anti_abuse_refund_integration.sql: fd5deb1921ec59865e4cb6aa509e1809123ae6005131d2f879ef8ae62f72cc08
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
-- ============================================================================
-- Migration 022: OCR Anti-Abuse Credit Consumption & Entitlements Integration
--                (Phase B2-B1 — PREPARED ONLY, DO NOT EXECUTE OR ACTIVATE YET)
-- ============================================================================
-- DEPENDENCIES:
--   Requires Migration 021 (supabase/migrations/021_ocr_anti_abuse_ledger.sql),
--   including the minimal concurrency/edge-case corrections applied during
--   Phase B2-B1 audit:
--     1. pg_advisory_xact_lock_shared('bf_ocr_anti_abuse_key', 1) inside
--        bf_resolve_ocr_identity_ledger_for_month()
--     2. Self-merge/self-delete guard (IF v_old_hash = v_active_hash THEN CONTINUE;)
--     3. FOR UPDATE SKIP LOCKED inside service_purge_expired_ocr_identity_ledger()
--
-- CRITICAL ROLLOUT GATE (DO NOT ACTIVATE BEFORE PHASE B2-B2):
--   This migration integrates the HMAC-based OCR anti-abuse ledger into
--   consumption (`check_and_consume_feature_usage`) and balance reporting
--   (`get_current_user_entitlements`). It intentionally does NOT modify the
--   deployed Secure OCR Refund RPCs (Migrations 020a/020b).
--   Do NOT execute Migrations 021 or 022 in production until Phase B2-B2
--   completes ledger-aware OCR refund integration AND Privacy Policy / GDPR
--   disclosures for pseudonymized personal data are updated and approved.
--
-- AUTHORITATIVE OCR ACCOUNTING MODEL (NO DOUBLE-COUNTING, NO BLIND GREATEST()):
--   - Steady state (ledger row exists for active key & current UTC month):
--       * `ocr_identity_credit_ledger.consumed_count` is the SINGLE authoritative
--         monthly consumed counter for the identity.
--       * `effective_start_day = LEAST(user_start_day_in_month, ledger.eligible_start_day)`.
--       * Invariant: `ledger.consumed_count >= user_monthly_used`.
--         (Equal when no prior deletion occurred in the month; strictly greater
--         when a previous account with the same email consumed credits earlier
--         in the month before deletion.)
--       * If `ledger.consumed_count < user_monthly_used`, fail closed with
--         `error_code = 'ocr_ledger_state_mismatch'` (never add counters together
--         and never mask drift with GREATEST()).
--   - Transition / First-time state (no ledger row exists yet):
--       * `effective_start_day = user_start_day_in_month`.
--       * `effective_used = user_monthly_used` (0 for genuinely new users;
--         preserves existing month usage for pre-B2-B users until their first
--         B2-B scan lazily initializes the ledger row).
--   - ADMIN_UNRESTRICTED remains exempt from personal credit caps and skips the
--     personal ledger's <= days_in_month cap while remaining strictly bound by
--     runtime config validation, emergency stop, and global OCR caps.
--
-- ADVISORY LOCK HIERARCHY (STRICT TOTAL ORDER — ZERO CYCLES):
--   1. pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text))
--   2. pg_advisory_xact_lock_shared(hashtext('bf_ocr_anti_abuse_key'), 1)
--   3. pg_advisory_xact_lock(hashtext('bf_ocr_ledger'), hashtext(hash || ':' || utc_month)) [sorted]
--   4. pg_advisory_xact_lock(hashtext('bf_ocr_global'), 1) [or 'bf_ai_global']
--
-- PRIVACY & EXPOSURE GUARANTEES:
--   - HMAC-SHA256 email identifiers remain PSEUDONYMIZED personal data.
--   - `identity_hash`, `hmac_secret`, and `eligible_start_day` are NEVER
--     returned to clients and NEVER written to `feature_usage_logs.metadata`
--     (because authenticated users can SELECT their own feature_usage_logs rows).
--   - Only non-hash metadata (`ocr_ledger_counted`, `ocr_ledger_utc_month`,
--     `ocr_ledger_key_version`) is written to `feature_usage_logs.metadata`.
--
-- PRESERVATION GUARANTEES:
--   - Does NOT modify historical migrations (001–020b).
--   - Does NOT modify Migration 020a/020b refund authorization or payload_digest checks.
--   - Does NOT modify AI credit calculations, commercial plans, or global limits.
--   - Does NOT modify OCR processing, Gemini prompts, parsing, or frontend code.
-- ============================================================================

-- [atomic-cutover] removed inner BEGIN; from 022_ocr_anti_abuse_credit_integration.sql

-- ============================================================================
-- 0. Fail-Fast Dependency Verification (Requires Migration 021)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.ocr_anti_abuse_config') IS NULL
     OR to_regclass('public.ocr_identity_credit_ledger') IS NULL
     OR to_regprocedure('public.bf_ocr_days_in_utc_month(text)') IS NULL
     OR to_regprocedure('public.bf_ocr_utc_month_expires_at(text)') IS NULL
     OR to_regprocedure('public.bf_derive_ocr_identity_hash_for_user(uuid, integer)') IS NULL
     OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_021_REQUIRED: Apply 021_ocr_anti_abuse_ledger.sql before 022_ocr_anti_abuse_credit_integration.sql.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- ============================================================================
-- 1. Shared Internal Authoritative OCR Credit State Helper
-- ============================================================================
-- Single source of truth used by BOTH get_current_user_entitlements() and
-- check_and_consume_feature_usage(). Preserves the exact accumulating UTC
-- daily credit rules (+1/UTC day, no borrowing, no carryover, dynamic 28/29/30/31
-- calendar month ceiling) while seamlessly honoring identity ledger continuity.
CREATE OR REPLACE FUNCTION public.bf_compute_effective_ocr_credit_state(
  p_registered_at timestamptz,
  p_now_ts timestamptz,
  p_user_monthly_used integer,
  p_ledger_found boolean,
  p_ledger_eligible_start_day integer DEFAULT NULL,
  p_ledger_consumed_count integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now_ts, now());
  v_reg_ts timestamptz := COALESCE(p_registered_at, v_now);
  v_utc_today date := (v_now AT TIME ZONE 'UTC')::date;
  v_month_start date := date_trunc('month', v_utc_today)::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_utc_day_num integer := EXTRACT(DAY FROM v_utc_today)::integer;
  v_reg_utc_date date := (v_reg_ts AT TIME ZONE 'UTC')::date;
  v_user_monthly_used integer := GREATEST(0, COALESCE(p_user_monthly_used, 0));
  v_user_start_day integer;
  v_effective_start_day integer;
  v_effective_used integer;
  v_eligible_days integer := 0;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
BEGIN
  IF v_reg_utc_date <= v_month_start THEN
    v_user_start_day := 1;
  ELSIF v_reg_utc_date < v_next_month_start THEN
    v_user_start_day := EXTRACT(DAY FROM v_reg_utc_date)::integer;
  ELSE
    -- Future registration date (clock skew safety): zero eligible days
    v_user_start_day := v_days_in_month + 1;
  END IF;

  IF COALESCE(p_ledger_found, false) THEN
    IF p_ledger_eligible_start_day IS NULL
       OR p_ledger_eligible_start_day < 1
       OR p_ledger_eligible_start_day > v_days_in_month
       OR p_ledger_consumed_count IS NULL
       OR p_ledger_consumed_count < 0
       OR p_ledger_consumed_count > v_days_in_month THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error_code', 'ocr_ledger_state_mismatch'
      );
    END IF;

    -- Strict steady-state invariant: identity ledger must NEVER trail current user usage.
    -- Fail closed on drift instead of double-counting or applying GREATEST().
    IF p_ledger_consumed_count < v_user_monthly_used THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error_code', 'ocr_ledger_state_mismatch'
      );
    END IF;

    v_effective_start_day := LEAST(v_user_start_day, p_ledger_eligible_start_day);
    v_effective_used := p_ledger_consumed_count;
  ELSE
    v_effective_start_day := v_user_start_day;
    v_effective_used := v_user_monthly_used;
  END IF;

  IF v_utc_day_num >= v_effective_start_day THEN
    v_eligible_days := LEAST(v_days_in_month, (v_utc_day_num - v_effective_start_day) + 1);
  ELSE
    v_eligible_days := 0;
  END IF;

  v_earned_credits := LEAST(v_days_in_month, GREATEST(0, v_eligible_days));
  v_available_credits := GREATEST(0, v_earned_credits - v_effective_used);

  RETURN jsonb_build_object(
    'ok', true,
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', 1,
    'utc_day_key', to_char(v_utc_today, 'YYYY-MM-DD'),
    'utc_month_key', to_char(v_utc_today, 'YYYY-MM'),
    'registration_utc_date', to_char(v_reg_utc_date, 'YYYY-MM-DD'),
    'effective_start_day', v_effective_start_day,
    'days_in_month', v_days_in_month,
    'eligible_days', v_eligible_days,
    'earned_credits', v_earned_credits,
    'used_credits', v_effective_used,
    'available_credits', v_available_credits,
    'monthly_max_credits', v_days_in_month,
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_compute_effective_ocr_credit_state(timestamptz, timestamptz, integer, boolean, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 2. Updated Entitlements RPC (Migration 017 Base + Authoritative OCR Ledger)
-- ============================================================================
-- Preserves exact signature, grants, AI credit model, commercial plans, and
-- concatenated jsonb_build_object() chunks (all strictly below PostgreSQL's
-- 100-argument function limit).
CREATE OR REPLACE FUNCTION public.get_current_user_entitlements()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  cfg_row public.app_runtime_config%ROWTYPE;
  config_found boolean := false;
  ocr_limits_valid boolean := false;
  ai_limits_valid boolean := false;
  ocr_free_mode_active boolean := false;
  ai_free_mode_active boolean := false;
  free_mode_active boolean := false;
  ocr_emergency_stop boolean := false;
  ai_emergency_stop boolean := false;
  now_ts timestamptz := now();
  v_utc_today date := (now_ts AT TIME ZONE 'UTC')::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
  utc_day_key text := to_char(v_utc_today, 'YYYY-MM-DD');
  utc_month_key text := to_char(v_utc_today, 'YYYY-MM');
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  sub_status text := 'ACTIVE';
  is_trial_expired boolean := false;
  ocr_limit integer := NULL;
  ai_limit integer := NULL;
  resolved_ocr_limit integer := NULL;
  resolved_ai_limit integer := NULL;
  ocr_used integer := 0;
  ai_used integer := 0;
  community_daily_used integer := 0;
  community_monthly_used integer := 0;
  effective_ocr_monthly_used integer := 0;
  community_ai_daily_used integer := 0;
  community_ai_monthly_used integer := 0;
  auth_created_at timestamptz := NULL;
  v_registered_at timestamptz := now_ts;
  credit_state jsonb;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
  v_eligible_days integer := 0;
  v_ocr_ledger_available boolean := true;
  v_ocr_ledger_result jsonb;
  v_ocr_ledger_found boolean := false;
  v_ocr_ledger_start_day integer := NULL;
  v_ocr_ledger_consumed integer := NULL;
  v_ocr_ledger_error_code text := NULL;
  v_ocr_runtime_available boolean := false;
  ai_credit_state jsonb;
  v_ai_daily_rate integer := 2;
  v_ai_monthly_max integer := v_days_in_month * 2;
  v_ai_earned_credits integer := 0;
  v_ai_available_credits integer := 0;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  has_usage_reset_date boolean := false;
  resolved_usage_period text;
BEGIN
  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;
  config_found := FOUND;

  IF config_found THEN
    ocr_limits_valid := (
      cfg_row.community_ocr_daily_limit IS NOT NULL AND cfg_row.community_ocr_daily_limit >= 1
      AND cfg_row.community_ocr_monthly_limit IS NOT NULL AND cfg_row.community_ocr_monthly_limit >= 1
      AND cfg_row.community_ocr_global_daily_limit IS NOT NULL AND cfg_row.community_ocr_global_daily_limit >= 1
      AND cfg_row.community_ocr_global_monthly_limit IS NOT NULL AND cfg_row.community_ocr_global_monthly_limit >= 1
    );

    ai_limits_valid := (
      cfg_row.community_ai_daily_limit IS NOT NULL AND cfg_row.community_ai_daily_limit >= 1
      AND cfg_row.community_ai_monthly_limit IS NOT NULL AND cfg_row.community_ai_monthly_limit >= 1
      AND cfg_row.community_ai_global_daily_limit IS NOT NULL AND cfg_row.community_ai_global_daily_limit >= 1
      AND cfg_row.community_ai_global_monthly_limit IS NOT NULL AND cfg_row.community_ai_global_monthly_limit >= 1
    );

    IF ai_limits_valid THEN
      v_ai_daily_rate := cfg_row.community_ai_daily_limit;
      v_ai_monthly_max := v_days_in_month * v_ai_daily_rate;
    END IF;
  END IF;

  ocr_free_mode_active := (config_found AND COALESCE(cfg_row.free_community_mode, false) AND ocr_limits_valid);
  ai_free_mode_active := (config_found AND COALESCE(cfg_row.free_community_mode, false) AND ai_limits_valid);
  free_mode_active := ocr_free_mode_active OR ai_free_mode_active;
  ocr_emergency_stop := (NOT config_found) OR COALESCE(cfg_row.ocr_emergency_stop, false) OR (COALESCE(cfg_row.free_community_mode, false) AND NOT ocr_limits_valid);
  ai_emergency_stop := (NOT config_found) OR COALESCE(cfg_row.ai_emergency_stop, false) OR (COALESCE(cfg_row.free_community_mode, false) AND NOT ai_limits_valid);
  v_ocr_runtime_available := config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ocr_limits_valid);

  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'role', 'USER',
      'plan', 'BASIC',
      'effective_plan', 'BASIC',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'subscription_status', 'ACTIVE',
      'free_community_mode', free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', 1,
      'community_ocr_daily_limit', CASE WHEN config_found AND ocr_limits_valid THEN cfg_row.community_ocr_daily_limit ELSE NULL END,
      'community_ocr_monthly_limit', CASE WHEN config_found AND ocr_limits_valid THEN v_days_in_month ELSE NULL END,
      'community_ocr_daily_used', 0,
      'community_ocr_monthly_used', 0,
      'earned_credits', 0,
      'used_credits', 0,
      'available_credits', 0,
      'monthly_max_credits', v_days_in_month,
      'days_in_month', v_days_in_month,
      'eligible_days', 0
    ) || jsonb_build_object(
      'ai_credit_model', 'accumulating_daily_utc',
      'ai_daily_credit_rate', CASE WHEN config_found AND ai_limits_valid THEN v_ai_daily_rate ELSE NULL END,
      'community_ai_daily_limit', CASE WHEN config_found AND ai_limits_valid THEN v_ai_daily_rate ELSE NULL END,
      'community_ai_monthly_limit', CASE WHEN config_found AND ai_limits_valid THEN v_ai_monthly_max ELSE NULL END,
      'community_ai_daily_used', 0,
      'community_ai_monthly_used', 0,
      'ai_earned_credits', 0,
      'ai_used_credits', 0,
      'ai_available_credits', 0,
      'ai_monthly_max_credits', v_ai_monthly_max,
      'ai_eligible_days', 0,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'ai_next_credit_at', v_next_credit_at,
      'ai_monthly_reset_at', v_monthly_reset_at,
      'utc_day_key', utc_day_key,
      'utc_month_key', utc_month_key,
      'ocr_emergency_stop', ocr_emergency_stop,
      'ai_emergency_stop', ai_emergency_stop,
      'runtime_config_available', v_ocr_runtime_available,
      'ai_runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ai_limits_valid),
      'ocr_used', 0,
      'ai_requests_used', 0,
      'ocr_limit', 0,
      'ai_limit', 0
    );
  END IF;

  -- Lock order step 1: bf_usage
  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  prof_row := public.ensure_current_user_profile(NULL);
  SELECT u.created_at INTO auth_created_at
  FROM auth.users u
  WHERE u.id = uid;
  v_registered_at := LEAST(
    COALESCE(auth_created_at, prof_row.created_at, now_ts),
    COALESCE(prof_row.created_at, auth_created_at, now_ts)
  );

  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  sub_status := upper(trim(COALESCE(prof_row.subscription_status, 'ACTIVE')));
  is_trial_expired := (
    NOT free_mode_active
    AND stored_plan = 'TRIAL'
    AND prof_row.trial_end IS NOT NULL
    AND prof_row.trial_end <= now_ts
  );

  IF is_trial_expired THEN
    effective_plan := 'BASIC';
    sub_status := CASE WHEN sub_status = 'ACTIVE' THEN 'EXPIRED' ELSE sub_status END;

    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  ELSE
    effective_plan := stored_plan;
  END IF;

  IF caller_is_admin THEN
    effective_entitlement := 'ADMIN_UNRESTRICTED';
  ELSE
    effective_entitlement := effective_plan;
  END IF;

  IF to_regclass('public.subscription_limits') IS NOT NULL THEN
    SELECT
      sl.ocr_limit,
      sl.ai_limit
    INTO ocr_limit, ai_limit
    FROM public.subscription_limits sl
    WHERE upper(trim(COALESCE(sl.plan, ''))) = effective_plan
    LIMIT 1;
  END IF;

  IF ocr_limit IS NULL OR ai_limit IS NULL THEN
    CASE effective_plan
      WHEN 'TRIAL' THEN ocr_limit := 10; ai_limit := 25;
      WHEN 'PLUS' THEN ocr_limit := 15; ai_limit := 50;
      WHEN 'PREMIUM' THEN ocr_limit := 100; ai_limit := 250;
      ELSE ocr_limit := 0; ai_limit := 0;
    END CASE;
  END IF;

  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'usage_reset_date'
    ) INTO has_usage_reset_date;

    IF NOT COALESCE(cfg_row.free_community_mode, false) THEN
      default_reset_ts := CASE
        WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
        ELSE now_ts + interval '1 month'
      END;

      IF has_usage_reset_date THEN
        INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
        VALUES (uid, 0, 0, default_reset_ts)
        ON CONFLICT (user_id) DO NOTHING;
      ELSE
        INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
        VALUES (uid, 0, 0)
        ON CONFLICT (user_id) DO NOTHING;
      END IF;

      SELECT * INTO stats_row
      FROM public.usage_stats
      WHERE user_id = uid
      FOR UPDATE;

      IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
        UPDATE public.usage_stats
        SET usage_reset_date = default_reset_ts
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;

      IF effective_plan = 'TRIAL' THEN
        IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
          UPDATE public.usage_stats
          SET usage_reset_date = prof_row.trial_end
          WHERE user_id = uid
          RETURNING * INTO stats_row;
        END IF;
      ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
        months_ahead := 1;
        reset_ts := stats_row.usage_reset_date + interval '1 month';
        WHILE reset_ts <= now_ts LOOP
          months_ahead := months_ahead + 1;
          reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
        END LOOP;

        UPDATE public.usage_stats
        SET
          ocr_used = 0,
          ai_requests_used = 0,
          usage_reset_date = reset_ts
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;
    ELSE
      SELECT * INTO stats_row
      FROM public.usage_stats
      WHERE user_id = uid;
    END IF;

    ocr_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    ai_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
  END IF;

  IF to_regclass('public.community_ocr_daily_usage') IS NOT NULL THEN
    SELECT COALESCE(used_count, 0) INTO community_daily_used
    FROM public.community_ocr_daily_usage
    WHERE user_id = uid AND utc_day = utc_day_key;
    community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));
  END IF;

  IF to_regclass('public.community_ocr_monthly_usage') IS NOT NULL THEN
    SELECT COALESCE(used_count, 0) INTO community_monthly_used
    FROM public.community_ocr_monthly_usage
    WHERE user_id = uid AND utc_month = utc_month_key;
    community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));
  END IF;

  effective_ocr_monthly_used := community_monthly_used;

  -- Authoritative OCR anti-abuse ledger integration (Community Mode, non-admin only)
  IF ocr_free_mode_active AND NOT caller_is_admin THEN
    IF to_regclass('public.ocr_identity_credit_ledger') IS NULL
       OR to_regclass('public.ocr_anti_abuse_config') IS NULL
       OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL THEN
      v_ocr_ledger_available := false;
      v_ocr_ledger_error_code := 'ocr_ledger_unavailable';
    ELSE
      -- Lock order steps 2 & 3: bf_ocr_anti_abuse_key (SHARED) -> bf_ocr_ledger (sorted)
      v_ocr_ledger_result := public.bf_resolve_ocr_identity_ledger_for_month(uid, utc_month_key);

      IF COALESCE((v_ocr_ledger_result ->> 'ok')::boolean, false) THEN
        v_ocr_ledger_found := COALESCE((v_ocr_ledger_result ->> 'found')::boolean, false);
        IF v_ocr_ledger_found THEN
          v_ocr_ledger_start_day := (v_ocr_ledger_result ->> 'eligible_start_day')::integer;
          v_ocr_ledger_consumed := (v_ocr_ledger_result ->> 'consumed_count')::integer;
        END IF;

        credit_state := public.bf_compute_effective_ocr_credit_state(
          v_registered_at,
          now_ts,
          community_monthly_used,
          v_ocr_ledger_found,
          v_ocr_ledger_start_day,
          v_ocr_ledger_consumed
        );

        IF COALESCE((credit_state ->> 'ok')::boolean, false) THEN
          v_earned_credits := (credit_state ->> 'earned_credits')::integer;
          effective_ocr_monthly_used := (credit_state ->> 'used_credits')::integer;
          v_available_credits := (credit_state ->> 'available_credits')::integer;
          v_eligible_days := (credit_state ->> 'eligible_days')::integer;
        ELSE
          v_ocr_ledger_available := false;
          v_ocr_ledger_error_code := COALESCE(credit_state ->> 'error_code', 'ocr_ledger_state_mismatch');
        END IF;
      ELSE
        v_ocr_ledger_available := false;
        v_ocr_ledger_error_code := CASE v_ocr_ledger_result ->> 'reason'
          WHEN 'hmac_key_unavailable' THEN 'ocr_invalid_configuration'
          WHEN 'authoritative_email_missing' THEN 'ocr_auth_email_missing'
          ELSE 'ocr_ledger_unavailable'
        END;
      END IF;
    END IF;

    IF NOT v_ocr_ledger_available THEN
      -- Fail closed: never fabricate positive available credits or bypass ledger
      v_earned_credits := 0;
      v_available_credits := 0;
      v_eligible_days := 0;
      v_ocr_runtime_available := false;
    END IF;
  ELSE
    credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, community_monthly_used);
    v_earned_credits := (credit_state ->> 'earned_credits')::integer;
    v_available_credits := (credit_state ->> 'available_credits')::integer;
    v_eligible_days := (credit_state ->> 'eligible_days')::integer;
  END IF;

  -- AI Community Credits (completely untouched)
  IF to_regclass('public.community_ai_daily_usage') IS NOT NULL THEN
    SELECT COALESCE(used_count, 0) INTO community_ai_daily_used
    FROM public.community_ai_daily_usage
    WHERE user_id = uid AND utc_day = utc_day_key;
    community_ai_daily_used := GREATEST(0, COALESCE(community_ai_daily_used, 0));
  END IF;

  IF to_regclass('public.community_ai_monthly_usage') IS NOT NULL THEN
    SELECT COALESCE(used_count, 0) INTO community_ai_monthly_used
    FROM public.community_ai_monthly_usage
    WHERE user_id = uid AND utc_month = utc_month_key;
    community_ai_monthly_used := GREATEST(0, COALESCE(community_ai_monthly_used, 0));
  END IF;

  ai_credit_state := public.bf_compute_community_ai_credit_state(v_registered_at, now_ts, community_ai_monthly_used, v_ai_daily_rate);
  v_ai_earned_credits := (ai_credit_state ->> 'earned_credits')::integer;
  v_ai_available_credits := (ai_credit_state ->> 'available_credits')::integer;

  resolved_usage_period := CASE
    WHEN free_mode_active THEN 'community:' || utc_month_key
    ELSE public.bf_resolve_usage_period(
      effective_plan,
      prof_row.trial_start,
      prof_row.trial_end,
      CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
      now_ts
    )
  END;

  IF ocr_emergency_stop OR (ocr_free_mode_active AND NOT caller_is_admin AND NOT v_ocr_ledger_available) THEN
    resolved_ocr_limit := 0;
  ELSIF caller_is_admin THEN
    resolved_ocr_limit := NULL;
  ELSIF ocr_free_mode_active THEN
    resolved_ocr_limit := v_earned_credits;
  ELSE
    resolved_ocr_limit := ocr_limit;
  END IF;

  IF ai_emergency_stop THEN
    resolved_ai_limit := 0;
  ELSIF caller_is_admin THEN
    resolved_ai_limit := NULL;
  ELSIF ai_free_mode_active THEN
    resolved_ai_limit := v_ai_earned_credits;
  ELSE
    resolved_ai_limit := ai_limit;
  END IF;

  -- Split across concatenated jsonb_build_object(...) calls (each <= 42 args)
  -- to stay safely below PostgreSQL's 100-argument function limit (Migration 017).
  -- Never exposes identity_hash, hmac_secret, or internal eligible_start_day.
  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', uid,
    'role', CASE WHEN caller_is_admin THEN 'ADMIN' ELSE 'USER' END,
    'plan', effective_plan,
    'effective_plan', effective_plan,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'subscription_status', sub_status,
    'free_community_mode', free_mode_active,
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', 1,
    'community_ocr_daily_limit', CASE WHEN config_found AND ocr_limits_valid THEN cfg_row.community_ocr_daily_limit ELSE NULL END,
    'community_ocr_monthly_limit', CASE WHEN config_found AND ocr_limits_valid THEN v_days_in_month ELSE NULL END,
    'community_ocr_daily_used', community_daily_used,
    'community_ocr_monthly_used', effective_ocr_monthly_used,
    'earned_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_earned_credits END,
    'used_credits', effective_ocr_monthly_used,
    'available_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_available_credits END,
    'monthly_max_credits', v_days_in_month,
    'days_in_month', v_days_in_month,
    'eligible_days', v_eligible_days
  ) || jsonb_build_object(
    -- AI Community Credits (unchanged)
    'ai_credit_model', 'accumulating_daily_utc',
    'ai_daily_credit_rate', CASE WHEN config_found AND ai_limits_valid THEN v_ai_daily_rate ELSE NULL END,
    'community_ai_daily_limit', CASE WHEN config_found AND ai_limits_valid THEN v_ai_daily_rate ELSE NULL END,
    'community_ai_monthly_limit', CASE WHEN config_found AND ai_limits_valid THEN v_ai_monthly_max ELSE NULL END,
    'community_ai_daily_used', community_ai_daily_used,
    'community_ai_monthly_used', community_ai_monthly_used,
    'ai_earned_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_ai_earned_credits END,
    'ai_used_credits', community_ai_monthly_used,
    'ai_available_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_ai_available_credits END,
    'ai_monthly_max_credits', v_ai_monthly_max,
    'ai_eligible_days', (ai_credit_state ->> 'eligible_days')::integer,
    'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
    'registered_at', v_registered_at,
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at,
    'ai_next_credit_at', v_next_credit_at,
    'ai_monthly_reset_at', v_monthly_reset_at,
    'utc_day_key', utc_day_key,
    'utc_month_key', utc_month_key
  ) || jsonb_build_object(
    'ocr_emergency_stop', ocr_emergency_stop,
    'ai_emergency_stop', ai_emergency_stop,
    'runtime_config_available', v_ocr_runtime_available,
    'ai_runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ai_limits_valid),
    'trial_used', COALESCE(prof_row.trial_used, false),
    'trial_start', prof_row.trial_start,
    'trial_end', prof_row.trial_end,
    'ocr_used', ocr_used,
    'ai_requests_used', ai_used,
    'ocr_limit', resolved_ocr_limit,
    'ai_limit', resolved_ai_limit,
    'usage_period', resolved_usage_period,
    'usage_reset_date', CASE WHEN stats_row.user_id IS NOT NULL AND has_usage_reset_date THEN to_jsonb(stats_row.usage_reset_date) ELSE 'null'::jsonb END,
    'features', jsonb_build_object(
      'ocr_receipt_scanning', caller_is_admin OR ocr_free_mode_active OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'ai_chat', caller_is_admin OR ai_free_mode_active OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'ai_analysis', caller_is_admin OR ai_free_mode_active OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'monthly_review', caller_is_admin OR ai_free_mode_active OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'home_inventory', caller_is_admin OR free_mode_active OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'add_from_expense', caller_is_admin OR free_mode_active OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'inventory_ai', caller_is_admin OR ai_free_mode_active OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'archive_import', caller_is_admin OR free_mode_active OR effective_plan = 'PREMIUM',
      'google_drive_backup', caller_is_admin OR free_mode_active OR effective_plan = 'PREMIUM',
      'google_drive_restore', caller_is_admin OR free_mode_active OR effective_plan = 'PREMIUM'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_current_user_entitlements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_current_user_entitlements() TO authenticated, service_role;

-- ============================================================================
-- 3. Updated Atomic Usage Check & Consume RPC (Migration 016 Base + OCR Ledger)
-- ============================================================================
-- Preserves exact signature, grants, AI credits, global caps, emergency stop,
-- idempotency, commercial plans, and return JSON contract.
CREATE OR REPLACE FUNCTION public.check_and_consume_feature_usage(
  p_feature_name text,
  p_consume boolean DEFAULT true,
  p_metadata jsonb DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  raw_feature text := upper(trim(COALESCE(p_feature_name, '')));
  norm_feature text;
  param_req_id text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  meta_req_id text := NULLIF(btrim(COALESCE(p_metadata ->> 'request_id', '')), '');
  req_id text;
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  existing_log public.feature_usage_logs%ROWTYPE;
  cfg_row public.app_runtime_config%ROWTYPE;
  config_found boolean := false;
  ocr_limits_valid boolean := false;
  ai_limits_valid boolean := false;
  feature_free_mode_active boolean := false;
  now_ts timestamptz := now();
  v_utc_today date := (now_ts AT TIME ZONE 'UTC')::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  is_ocr boolean := false;
  is_ai boolean := false;
  is_allowed boolean := false;
  deny_reason text := NULL;
  deny_error_code text := NULL;
  ocr_limit integer := NULL;
  ai_limit integer := NULL;
  current_limit integer := 0;
  current_used integer := 0;
  next_used integer := 0;
  community_daily_used integer := 0;
  community_monthly_used integer := 0;
  effective_ocr_monthly_used integer := 0;
  next_community_daily_used integer := 0;
  next_community_monthly_used integer := 0;
  auth_created_at timestamptz := NULL;
  v_registered_at timestamptz := now_ts;
  credit_state jsonb;
  next_credit_state jsonb;
  v_daily_rate integer := 1;
  v_monthly_max_credits integer := v_days_in_month;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
  v_next_available_credits integer := 0;
  v_ocr_ledger_available boolean := true;
  v_ocr_ledger_result jsonb;
  v_ocr_ledger_found boolean := false;
  v_ocr_ledger_start_day integer := NULL;
  v_ocr_ledger_consumed integer := NULL;
  v_ocr_ledger_key_version integer := NULL;
  v_ocr_ledger_error_code text := NULL;
  v_effective_start_day integer := NULL;
  v_derive_result jsonb;
  v_active_identity_hash text := NULL;
  v_active_key_version integer := NULL;
  v_next_ledger_consumed integer := 0;
  v_ledger_expires_at timestamptz := NULL;
  v_ocr_ledger_counted boolean := false;
  has_usage_reset_date boolean := false;
  has_request_id_col boolean := false;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  usage_period text;
  clean_meta jsonb;
  utc_day_key text := to_char(v_utc_today, 'YYYY-MM-DD');
  utc_month_key text := to_char(v_utc_today, 'YYYY-MM');
  global_daily_used integer := 0;
  global_monthly_used integer := 0;
  global_daily_limit integer := NULL;
  global_monthly_limit integer := NULL;
  global_counted boolean := false;
  community_counted boolean := false;
  emergency_flag boolean := false;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', 'auth_required',
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'used', 0,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', 0,
      'available_credits', 0,
      'monthly_max_credits', v_days_in_month
    );
  END IF;

  norm_feature := CASE
    WHEN raw_feature IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
    WHEN raw_feature IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
    WHEN raw_feature IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
    WHEN raw_feature IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
    WHEN raw_feature IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
    WHEN raw_feature IN ('FUTURE_AI', 'AI_FUTURE', 'AI_GENERAL', 'AI_FEATURE') THEN 'FUTURE_AI'
    ELSE NULL
  END;

  IF norm_feature IS NULL THEN
    RAISE EXCEPTION 'Unsupported feature name: %', p_feature_name;
  END IF;

  IF param_req_id IS NOT NULL AND meta_req_id IS NOT NULL AND param_req_id <> meta_req_id THEN
    RAISE EXCEPTION 'Mismatched request_id between parameter and metadata.';
  END IF;

  req_id := COALESCE(param_req_id, meta_req_id);

  IF COALESCE(p_consume, true) THEN
    IF req_id IS NULL THEN
      RAISE EXCEPTION 'A valid request_id is required when consuming feature usage.';
    END IF;
    IF char_length(req_id) < 3 OR char_length(req_id) > 128 OR req_id !~ '^[A-Za-z0-9._:-]+$' THEN
      RAISE EXCEPTION 'Invalid request_id format.';
    END IF;
  END IF;

  IF p_metadata IS NOT NULL AND pg_catalog.length(p_metadata::text) > 8192 THEN
    RAISE EXCEPTION 'Metadata payload too large.';
  END IF;

  is_ocr := (norm_feature = 'OCR_SCAN');
  is_ai := NOT is_ocr;

  -- Lock order step 1: per-user `bf_usage` ALWAYS before `bf_ocr_anti_abuse_key`,
  -- `bf_ocr_ledger`, and `bf_ocr_global` / `bf_ai_global`.
  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;
  config_found := FOUND;

  IF config_found THEN
    ocr_limits_valid := (
      cfg_row.community_ocr_daily_limit IS NOT NULL AND cfg_row.community_ocr_daily_limit >= 1
      AND cfg_row.community_ocr_monthly_limit IS NOT NULL AND cfg_row.community_ocr_monthly_limit >= 1
      AND cfg_row.community_ocr_global_daily_limit IS NOT NULL AND cfg_row.community_ocr_global_daily_limit >= 1
      AND cfg_row.community_ocr_global_monthly_limit IS NOT NULL AND cfg_row.community_ocr_global_monthly_limit >= 1
    );

    ai_limits_valid := (
      cfg_row.community_ai_daily_limit IS NOT NULL AND cfg_row.community_ai_daily_limit >= 1
      AND cfg_row.community_ai_monthly_limit IS NOT NULL AND cfg_row.community_ai_monthly_limit >= 1
      AND cfg_row.community_ai_global_daily_limit IS NOT NULL AND cfg_row.community_ai_global_daily_limit >= 1
      AND cfg_row.community_ai_global_monthly_limit IS NOT NULL AND cfg_row.community_ai_global_monthly_limit >= 1
    );
  END IF;

  IF is_ocr THEN
    feature_free_mode_active := (config_found AND COALESCE(cfg_row.free_community_mode, false) AND ocr_limits_valid);
    v_daily_rate := 1;
    v_monthly_max_credits := v_days_in_month;
    emergency_flag := COALESCE(cfg_row.ocr_emergency_stop, false);
    IF config_found THEN
      global_daily_limit := cfg_row.community_ocr_global_daily_limit;
      global_monthly_limit := cfg_row.community_ocr_global_monthly_limit;
    END IF;
  ELSE
    feature_free_mode_active := (config_found AND COALESCE(cfg_row.free_community_mode, false) AND ai_limits_valid);
    v_daily_rate := CASE WHEN config_found AND ai_limits_valid THEN cfg_row.community_ai_daily_limit ELSE 2 END;
    v_monthly_max_credits := v_days_in_month * v_daily_rate;
    emergency_flag := COALESCE(cfg_row.ai_emergency_stop, false);
    IF config_found THEN
      global_daily_limit := cfg_row.community_ai_global_daily_limit;
      global_monthly_limit := cfg_row.community_ai_global_monthly_limit;
    END IF;
  END IF;

  prof_row := public.ensure_current_user_profile(NULL);
  SELECT u.created_at INTO auth_created_at
  FROM auth.users u
  WHERE u.id = uid;
  v_registered_at := LEAST(
    COALESCE(auth_created_at, prof_row.created_at, now_ts),
    COALESCE(prof_row.created_at, auth_created_at, now_ts)
  );

  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  IF NOT feature_free_mode_active AND stored_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  ELSE
    effective_plan := stored_plan;
  END IF;

  IF caller_is_admin THEN
    effective_entitlement := 'ADMIN_UNRESTRICTED';
  ELSE
    effective_entitlement := effective_plan;
  END IF;

  IF to_regclass('public.subscription_limits') IS NOT NULL THEN
    SELECT
      sl.ocr_limit,
      sl.ai_limit
    INTO ocr_limit, ai_limit
    FROM public.subscription_limits sl
    WHERE upper(trim(COALESCE(sl.plan, ''))) = effective_plan
    LIMIT 1;
  END IF;

  IF ocr_limit IS NULL OR ai_limit IS NULL THEN
    CASE effective_plan
      WHEN 'TRIAL' THEN ocr_limit := 10; ai_limit := 25;
      WHEN 'PLUS' THEN ocr_limit := 15; ai_limit := 50;
      WHEN 'PREMIUM' THEN ocr_limit := 100; ai_limit := 250;
      ELSE ocr_limit := 0; ai_limit := 0;
    END CASE;
  END IF;

  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'usage_reset_date'
    ) INTO has_usage_reset_date;

    IF NOT COALESCE(cfg_row.free_community_mode, false) THEN
      default_reset_ts := CASE
        WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
        ELSE now_ts + interval '1 month'
      END;

      IF has_usage_reset_date THEN
        INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
        VALUES (uid, 0, 0, default_reset_ts)
        ON CONFLICT (user_id) DO NOTHING;
      ELSE
        INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
        VALUES (uid, 0, 0)
        ON CONFLICT (user_id) DO NOTHING;
      END IF;

      SELECT * INTO stats_row
      FROM public.usage_stats
      WHERE user_id = uid
      FOR UPDATE;

      IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
        UPDATE public.usage_stats
        SET usage_reset_date = default_reset_ts
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;

      IF effective_plan = 'TRIAL' THEN
        IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
          UPDATE public.usage_stats
          SET usage_reset_date = prof_row.trial_end
          WHERE user_id = uid
          RETURNING * INTO stats_row;
        END IF;
      ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
        months_ahead := 1;
        reset_ts := stats_row.usage_reset_date + interval '1 month';
        WHILE reset_ts <= now_ts LOOP
          months_ahead := months_ahead + 1;
          reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
        END LOOP;

        UPDATE public.usage_stats
        SET
          ocr_used = 0,
          ai_requests_used = 0,
          usage_reset_date = reset_ts
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;
    ELSE
      SELECT * INTO stats_row
      FROM public.usage_stats
      WHERE user_id = uid;
    END IF;
  END IF;

  IF feature_free_mode_active AND is_ocr THEN
    IF COALESCE(p_consume, true) THEN
      INSERT INTO public.community_ocr_daily_usage (user_id, utc_day, used_count, updated_at)
      VALUES (uid, utc_day_key, 0, now_ts)
      ON CONFLICT (user_id, utc_day) DO NOTHING;

      SELECT used_count INTO community_daily_used
      FROM public.community_ocr_daily_usage
      WHERE user_id = uid AND utc_day = utc_day_key
      FOR UPDATE;
      community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));

      INSERT INTO public.community_ocr_monthly_usage (user_id, utc_month, used_count, updated_at)
      VALUES (uid, utc_month_key, 0, now_ts)
      ON CONFLICT (user_id, utc_month) DO NOTHING;

      SELECT used_count INTO community_monthly_used
      FROM public.community_ocr_monthly_usage
      WHERE user_id = uid AND utc_month = utc_month_key
      FOR UPDATE;
      community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));
    ELSE
      SELECT COALESCE(used_count, 0) INTO community_daily_used
      FROM public.community_ocr_daily_usage
      WHERE user_id = uid AND utc_day = utc_day_key;
      community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));

      SELECT COALESCE(used_count, 0) INTO community_monthly_used
      FROM public.community_ocr_monthly_usage
      WHERE user_id = uid AND utc_month = utc_month_key;
      community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));
    END IF;

    effective_ocr_monthly_used := community_monthly_used;
    usage_period := 'community:' || utc_month_key;

    -- Resolve authoritative anti-abuse identity ledger (non-admin only)
    IF NOT caller_is_admin THEN
      IF to_regclass('public.ocr_identity_credit_ledger') IS NULL
         OR to_regclass('public.ocr_anti_abuse_config') IS NULL
         OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL
         OR to_regprocedure('public.bf_derive_ocr_identity_hash_for_user(uuid, integer)') IS NULL THEN
        v_ocr_ledger_available := false;
        v_ocr_ledger_error_code := 'ocr_ledger_unavailable';
      ELSE
        -- Lock order steps 2 & 3: bf_ocr_anti_abuse_key (SHARED) -> bf_ocr_ledger (sorted)
        v_ocr_ledger_result := public.bf_resolve_ocr_identity_ledger_for_month(uid, utc_month_key);

        IF COALESCE((v_ocr_ledger_result ->> 'ok')::boolean, false) THEN
          v_ocr_ledger_found := COALESCE((v_ocr_ledger_result ->> 'found')::boolean, false);
          v_ocr_ledger_key_version := (v_ocr_ledger_result ->> 'key_version')::integer;
          IF v_ocr_ledger_found THEN
            v_ocr_ledger_start_day := (v_ocr_ledger_result ->> 'eligible_start_day')::integer;
            v_ocr_ledger_consumed := (v_ocr_ledger_result ->> 'consumed_count')::integer;
          END IF;

          credit_state := public.bf_compute_effective_ocr_credit_state(
            v_registered_at,
            now_ts,
            community_monthly_used,
            v_ocr_ledger_found,
            v_ocr_ledger_start_day,
            v_ocr_ledger_consumed
          );

          IF COALESCE((credit_state ->> 'ok')::boolean, false) THEN
            v_earned_credits := (credit_state ->> 'earned_credits')::integer;
            effective_ocr_monthly_used := (credit_state ->> 'used_credits')::integer;
            v_available_credits := (credit_state ->> 'available_credits')::integer;
            v_effective_start_day := (credit_state ->> 'effective_start_day')::integer;
          ELSE
            v_ocr_ledger_available := false;
            v_ocr_ledger_error_code := COALESCE(credit_state ->> 'error_code', 'ocr_ledger_state_mismatch');
          END IF;
        ELSE
          v_ocr_ledger_available := false;
          v_ocr_ledger_error_code := CASE v_ocr_ledger_result ->> 'reason'
            WHEN 'hmac_key_unavailable' THEN 'ocr_invalid_configuration'
            WHEN 'authoritative_email_missing' THEN 'ocr_auth_email_missing'
            ELSE 'ocr_ledger_unavailable'
          END;
        END IF;
      END IF;

      IF v_ocr_ledger_available THEN
        current_limit := v_earned_credits;
        current_used := effective_ocr_monthly_used;
      ELSE
        current_limit := 0;
        current_used := effective_ocr_monthly_used;
        v_earned_credits := 0;
        v_available_credits := 0;
      END IF;
    ELSE
      -- ADMIN_UNRESTRICTED: exempt from personal credit caps & ledger <= days_in_month limit
      credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, community_monthly_used);
      v_earned_credits := (credit_state ->> 'earned_credits')::integer;
      v_available_credits := (credit_state ->> 'available_credits')::integer;
      current_limit := v_earned_credits;
      current_used := community_monthly_used;
    END IF;
  ELSIF feature_free_mode_active AND is_ai THEN
    -- Shared accumulating AI credits (completely unchanged from Migration 016)
    INSERT INTO public.community_ai_daily_usage (user_id, utc_day, used_count, updated_at)
    VALUES (uid, utc_day_key, 0, now_ts)
    ON CONFLICT (user_id, utc_day) DO NOTHING;

    SELECT used_count INTO community_daily_used
    FROM public.community_ai_daily_usage
    WHERE user_id = uid AND utc_day = utc_day_key
    FOR UPDATE;
    community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));

    INSERT INTO public.community_ai_monthly_usage (user_id, utc_month, used_count, updated_at)
    VALUES (uid, utc_month_key, 0, now_ts)
    ON CONFLICT (user_id, utc_month) DO NOTHING;

    SELECT used_count INTO community_monthly_used
    FROM public.community_ai_monthly_usage
    WHERE user_id = uid AND utc_month = utc_month_key
    FOR UPDATE;
    community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));

    credit_state := public.bf_compute_community_ai_credit_state(v_registered_at, now_ts, community_monthly_used, v_daily_rate);
    v_earned_credits := (credit_state ->> 'earned_credits')::integer;
    v_available_credits := (credit_state ->> 'available_credits')::integer;

    current_limit := v_earned_credits;
    current_used := community_monthly_used;
    usage_period := 'community:' || utc_month_key;
  ELSIF is_ocr THEN
    current_limit := ocr_limit;
    current_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    usage_period := public.bf_resolve_usage_period(
      effective_plan,
      prof_row.trial_start,
      prof_row.trial_end,
      CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
      now_ts
    );
  ELSE
    current_limit := ai_limit;
    current_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
    usage_period := public.bf_resolve_usage_period(
      effective_plan,
      prof_row.trial_start,
      prof_row.trial_end,
      CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
      now_ts
    );
  END IF;

  -- Strict idempotency check BEFORE quota enforcement or counter updates
  IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'feature_usage_logs'
        AND column_name = 'request_id'
    ) INTO has_request_id_col;

    IF COALESCE(p_consume, true) AND req_id IS NOT NULL AND has_request_id_col THEN
      SELECT * INTO existing_log
      FROM public.feature_usage_logs l
      WHERE l.user_id = uid
        AND l.request_id = req_id
      FOR UPDATE;

      IF existing_log.id IS NOT NULL THEN
        IF upper(trim(COALESCE(existing_log.feature_name, ''))) IS DISTINCT FROM norm_feature THEN
          RAISE EXCEPTION 'request_id "%" is already bound to feature %.', req_id, existing_log.feature_name;
        END IF;

        IF COALESCE(existing_log.status, 'completed') = 'completed' THEN
          RETURN jsonb_build_object(
            'allowed', true,
            'consumed', true,
            'idempotent_replay', true,
            'reason', NULL,
            'free_community_mode', feature_free_mode_active,
            'credit_model', 'accumulating_daily_utc',
            'daily_credit_rate', v_daily_rate,
            'request_id', req_id,
            'usage_period', COALESCE(existing_log.usage_period, usage_period),
            'effective_entitlement', effective_entitlement,
            'is_admin_unrestricted', caller_is_admin,
            'used', current_used,
            'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
            'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, COALESCE(current_limit, 0) - current_used) END,
            'daily_used', community_daily_used,
            'daily_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_daily_rate END,
            'daily_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'monthly_used', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
            'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
            'used_credits', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'monthly_max_credits', v_monthly_max_credits,
            'days_in_month', v_days_in_month,
            'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
            'next_credit_at', v_next_credit_at,
            'monthly_reset_at', v_monthly_reset_at,
            'ocr_emergency_stop', CASE WHEN is_ocr THEN emergency_flag ELSE COALESCE(cfg_row.ocr_emergency_stop, false) END,
            'ai_emergency_stop', CASE WHEN is_ai THEN emergency_flag ELSE COALESCE(cfg_row.ai_emergency_stop, false) END,
            'utc_day_key', utc_day_key,
            'utc_month_key', utc_month_key,
            'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
          );
        ELSE
          RETURN jsonb_build_object(
            'allowed', false,
            'consumed', false,
            'idempotent_replay', true,
            'reason', 'request_already_' || COALESCE(existing_log.status, 'refunded'),
            'free_community_mode', feature_free_mode_active,
            'credit_model', 'accumulating_daily_utc',
            'daily_credit_rate', v_daily_rate,
            'request_id', req_id,
            'usage_period', COALESCE(existing_log.usage_period, usage_period),
            'effective_entitlement', effective_entitlement,
            'is_admin_unrestricted', caller_is_admin,
            'used', current_used,
            'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
            'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, COALESCE(current_limit, 0) - current_used) END,
            'daily_used', community_daily_used,
            'monthly_used', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
            'used_credits', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'monthly_max_credits', v_monthly_max_credits,
            'days_in_month', v_days_in_month,
            'next_credit_at', v_next_credit_at,
            'monthly_reset_at', v_monthly_reset_at,
            'utc_day_key', utc_day_key,
            'utc_month_key', utc_month_key,
            'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
          );
        END IF;
      END IF;
    END IF;
  END IF;

  -- Fail-closed checks for runtime config & emergency kill switch (ALL USERS INCLUDING ADMIN)
  IF NOT config_found THEN
    IF COALESCE(p_consume, true) THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event('ocr_config_unavailable', utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event('ai_config_unavailable', utc_day_key, utc_month_key);
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', CASE WHEN is_ocr THEN 'ocr_config_unavailable' ELSE 'ai_config_unavailable' END,
      'error_code', CASE WHEN is_ocr THEN 'ocr_invalid_configuration' ELSE 'ai_invalid_configuration' END,
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', CASE WHEN is_ocr THEN false ELSE true END,
      'ai_emergency_stop', CASE WHEN is_ai THEN false ELSE true END,
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', current_used,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF emergency_flag THEN
    IF COALESCE(p_consume, true) THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event('ocr_emergency_stop', utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event('ai_emergency_stop', utc_day_key, utc_month_key);
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', CASE WHEN is_ocr THEN 'ocr_emergency_stop' ELSE 'ai_emergency_stop' END,
      'free_community_mode', feature_free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', CASE WHEN is_ocr THEN true ELSE COALESCE(cfg_row.ocr_emergency_stop, false) END,
      'ai_emergency_stop', CASE WHEN is_ai THEN true ELSE COALESCE(cfg_row.ai_emergency_stop, false) END,
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', current_used,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF COALESCE(cfg_row.free_community_mode, false) AND ((is_ocr AND NOT ocr_limits_valid) OR (is_ai AND NOT ai_limits_valid)) THEN
    IF COALESCE(p_consume, true) THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event('ocr_config_unavailable', utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event('ai_config_unavailable', utc_day_key, utc_month_key);
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', CASE WHEN is_ocr THEN 'ocr_config_unavailable' ELSE 'ai_config_unavailable' END,
      'error_code', CASE WHEN is_ocr THEN 'ocr_invalid_configuration' ELSE 'ai_invalid_configuration' END,
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
      'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', 0,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', 0,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  -- Fail closed if anti-abuse ledger verification failed (NEVER grant credits or call Gemini)
  IF feature_free_mode_active AND is_ocr AND NOT caller_is_admin AND NOT v_ocr_ledger_available THEN
    IF COALESCE(p_consume, true) THEN
      PERFORM public.bf_record_ocr_blocked_event(COALESCE(v_ocr_ledger_error_code, 'ocr_ledger_unavailable'), utc_day_key, utc_month_key);
    END IF;
    -- Uses existing frontend-recognized 'ocr_config_unavailable' reason for localized
    -- service-unavailable UX while preserving exact structured distinction in error_code.
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', 'ocr_config_unavailable',
      'error_code', COALESCE(v_ocr_ledger_error_code, 'ocr_ledger_unavailable'),
      'free_community_mode', feature_free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
      'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', current_used,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'utc_day_key', utc_day_key,
      'utc_month_key', utc_month_key,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  -- Authorization & quota evaluation
  IF feature_free_mode_active THEN
    IF is_ocr THEN
      -- Lock order step 4: bf_ocr_global (ALWAYS after bf_usage, bf_ocr_anti_abuse_key, bf_ocr_ledger)
      PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_global'), 1);

      INSERT INTO public.ocr_global_usage_counters (bucket_type, bucket_key, used_count, updated_at)
      VALUES
        ('daily', utc_day_key, 0, now_ts),
        ('monthly', utc_month_key, 0, now_ts)
      ON CONFLICT (bucket_type, bucket_key) DO NOTHING;

      SELECT used_count INTO global_daily_used
      FROM public.ocr_global_usage_counters
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      FOR UPDATE;
      global_daily_used := GREATEST(0, COALESCE(global_daily_used, 0));

      SELECT used_count INTO global_monthly_used
      FROM public.ocr_global_usage_counters
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      FOR UPDATE;
      global_monthly_used := GREATEST(0, COALESCE(global_monthly_used, 0));
    ELSE
      PERFORM pg_advisory_xact_lock(hashtext('bf_ai_global'), 1);

      INSERT INTO public.ai_global_usage_counters (bucket_type, bucket_key, used_count, updated_at)
      VALUES
        ('daily', utc_day_key, 0, now_ts),
        ('monthly', utc_month_key, 0, now_ts)
      ON CONFLICT (bucket_type, bucket_key) DO NOTHING;

      SELECT used_count INTO global_daily_used
      FROM public.ai_global_usage_counters
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      FOR UPDATE;
      global_daily_used := GREATEST(0, COALESCE(global_daily_used, 0));

      SELECT used_count INTO global_monthly_used
      FROM public.ai_global_usage_counters
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      FOR UPDATE;
      global_monthly_used := GREATEST(0, COALESCE(global_monthly_used, 0));
    END IF;

    IF global_daily_used >= global_daily_limit THEN
      is_allowed := false;
      deny_reason := 'global_daily_limit_reached';
      deny_error_code := 'global_daily_limit_reached';
    ELSIF global_monthly_used >= global_monthly_limit THEN
      is_allowed := false;
      deny_reason := 'global_monthly_limit_reached';
      deny_error_code := 'global_monthly_limit_reached';
    ELSIF caller_is_admin THEN
      is_allowed := true;
      deny_reason := NULL;
    ELSIF v_available_credits <= 0 THEN
      is_allowed := false;
      deny_reason := 'no_credits_remaining';
      deny_error_code := 'no_credits_remaining';
    ELSE
      is_allowed := true;
      deny_reason := NULL;
    END IF;
  ELSE
    -- Reversible commercial subscription enforcement (Migration 012 semantics)
    IF caller_is_admin THEN
      is_allowed := true;
      deny_reason := NULL;
    ELSE
      IF effective_plan = 'BASIC' THEN
        is_allowed := false;
        deny_reason := 'plan_restricted';
      ELSIF norm_feature = 'INVENTORY_AI' AND effective_plan = 'PLUS' THEN
        is_allowed := false;
        deny_reason := 'plan_restricted';
      ELSIF COALESCE(current_limit, 0) <= 0 THEN
        is_allowed := false;
        deny_reason := 'plan_restricted';
      ELSIF current_used >= current_limit THEN
        is_allowed := false;
        deny_reason := 'limit_reached';
      ELSE
        is_allowed := true;
        deny_reason := NULL;
      END IF;
    END IF;
  END IF;

  IF NOT is_allowed THEN
    IF COALESCE(p_consume, true) AND deny_reason IS NOT NULL THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event(deny_reason, utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event(deny_reason, utc_day_key, utc_month_key);
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', deny_reason,
      'error_code', deny_error_code,
      'free_community_mode', feature_free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
      'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
      'remaining', CASE
        WHEN caller_is_admin THEN NULL
        WHEN feature_free_mode_active THEN v_available_credits
        ELSE GREATEST(0, COALESCE(current_limit, 0) - current_used)
      END,
      'daily_used', community_daily_used,
      'daily_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_daily_rate END,
      'daily_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'monthly_used', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
      'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
      'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
      'used_credits', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
      'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'global_daily_used', global_daily_used,
      'global_daily_limit', CASE WHEN feature_free_mode_active THEN global_daily_limit ELSE NULL END,
      'global_monthly_used', global_monthly_used,
      'global_monthly_limit', CASE WHEN feature_free_mode_active THEN global_monthly_limit ELSE NULL END,
      'utc_day_key', utc_day_key,
      'utc_month_key', utc_month_key,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  next_used := current_used;
  next_community_daily_used := community_daily_used;
  next_community_monthly_used := CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END;
  v_next_available_credits := v_available_credits;

  IF COALESCE(p_consume, true) THEN
    IF feature_free_mode_active AND is_ocr THEN
      -- Atomically reserve identity anti-abuse ledger FIRST inside same transaction
      IF NOT caller_is_admin THEN
        v_derive_result := public.bf_derive_ocr_identity_hash_for_user(uid, NULL);
        IF NOT COALESCE((v_derive_result ->> 'ok')::boolean, false) THEN
          RAISE EXCEPTION 'OCR_LEDGER_UNAVAILABLE: %', COALESCE(v_derive_result ->> 'reason', 'derive_failed')
            USING ERRCODE = '55000';
        END IF;

        v_active_identity_hash := v_derive_result ->> 'identity_hash';
        v_active_key_version := (v_derive_result ->> 'key_version')::integer;
        v_ledger_expires_at := public.bf_ocr_utc_month_expires_at(utc_month_key);

        IF NOT v_ocr_ledger_found THEN
          -- Lazy creation on first OCR consumption (never created for non-scanning users)
          v_next_ledger_consumed := effective_ocr_monthly_used + 1;
          IF v_next_ledger_consumed > v_days_in_month THEN
            RAISE EXCEPTION 'OCR_LEDGER_LIMIT_EXCEEDED' USING ERRCODE = '22023';
          END IF;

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
            v_active_identity_hash,
            v_active_key_version,
            utc_month_key,
            v_effective_start_day::smallint,
            v_next_ledger_consumed,
            v_ledger_expires_at,
            now_ts
          )
          RETURNING consumed_count, key_version INTO v_next_ledger_consumed, v_ocr_ledger_key_version;
        ELSE
          UPDATE public.ocr_identity_credit_ledger
          SET
            consumed_count = consumed_count + 1,
            eligible_start_day = LEAST(eligible_start_day, v_effective_start_day::smallint),
            expires_at = GREATEST(expires_at, v_ledger_expires_at),
            updated_at = now_ts
          WHERE identity_hash = v_active_identity_hash
            AND utc_month = utc_month_key
            AND consumed_count < v_days_in_month
          RETURNING consumed_count, key_version INTO v_next_ledger_consumed, v_ocr_ledger_key_version;

          IF NOT FOUND THEN
            RAISE EXCEPTION 'OCR_LEDGER_UPDATE_FAILED' USING ERRCODE = '55000';
          END IF;
        END IF;

        v_ocr_ledger_counted := true;
      END IF;

      UPDATE public.community_ocr_daily_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_day = utc_day_key
      RETURNING used_count INTO next_community_daily_used;

      UPDATE public.community_ocr_monthly_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_month = utc_month_key
      RETURNING used_count INTO next_community_monthly_used;

      UPDATE public.ocr_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      RETURNING used_count INTO global_daily_used;

      UPDATE public.ocr_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      RETURNING used_count INTO global_monthly_used;

      community_counted := true;
      global_counted := true;

      IF NOT caller_is_admin THEN
        next_credit_state := public.bf_compute_effective_ocr_credit_state(
          v_registered_at,
          now_ts,
          next_community_monthly_used,
          true,
          v_effective_start_day,
          v_next_ledger_consumed
        );
        IF NOT COALESCE((next_credit_state ->> 'ok')::boolean, false) THEN
          RAISE EXCEPTION 'OCR_LEDGER_POST_UPDATE_INVARIANT_FAILED' USING ERRCODE = '55000';
        END IF;

        v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
        next_used := (next_credit_state ->> 'used_credits')::integer;
        next_community_monthly_used := next_used;
        v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
      ELSE
        next_used := next_community_monthly_used;
        next_credit_state := public.bf_compute_community_ocr_credit_state(
          v_registered_at,
          now_ts,
          next_community_monthly_used
        );
        v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
        v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
      END IF;
    ELSIF feature_free_mode_active AND is_ai THEN
      -- Increment ONLY dedicated Community AI daily/monthly tables & global counters. NEVER touch usage_stats.
      UPDATE public.community_ai_daily_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_day = utc_day_key
      RETURNING used_count INTO next_community_daily_used;

      UPDATE public.community_ai_monthly_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_month = utc_month_key
      RETURNING used_count INTO next_community_monthly_used;

      UPDATE public.ai_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      RETURNING used_count INTO global_daily_used;

      UPDATE public.ai_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      RETURNING used_count INTO global_monthly_used;

      community_counted := true;
      global_counted := true;
      next_used := next_community_monthly_used;

      next_credit_state := public.bf_compute_community_ai_credit_state(
        v_registered_at,
        now_ts,
        next_community_monthly_used,
        v_daily_rate
      );
      v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
      v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
    ELSIF is_ocr THEN
      UPDATE public.usage_stats
      SET ocr_used = GREATEST(0, COALESCE(ocr_used, 0)) + 1
      WHERE user_id = uid
      RETURNING * INTO stats_row;
      next_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    ELSE
      UPDATE public.usage_stats
      SET ai_requests_used = GREATEST(0, COALESCE(ai_requests_used, 0)) + 1
      WHERE user_id = uid
      RETURNING * INTO stats_row;
      next_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
    END IF;

    -- Strip any client-spoofed status/user/ledger fields before attaching authoritative metadata
    clean_meta := (
      COALESCE(p_metadata, '{}'::jsonb)
      - 'status'
      - 'user_id'
      - 'ocr_ledger_counted'
      - 'ocr_ledger_utc_month'
      - 'ocr_ledger_key_version'
      - 'ocr_ledger_identity_hash'
    )
      || jsonb_build_object(
        'request_id', req_id,
        'usage_period', usage_period,
        'status', 'completed',
        'recorded_via', 'rpc',
        'free_community_mode', feature_free_mode_active,
        'credit_model', CASE WHEN feature_free_mode_active THEN 'accumulating_daily_utc' ELSE 'commercial_plan' END,
        'daily_credit_rate', v_daily_rate
      );

    IF community_counted THEN
      clean_meta := clean_meta || jsonb_build_object(
        'community_counted', true,
        'community_utc_day', utc_day_key,
        'community_utc_month', utc_month_key
      );
    END IF;

    IF global_counted THEN
      clean_meta := clean_meta || jsonb_build_object(
        'global_counted', true,
        'global_utc_day', utc_day_key,
        'global_utc_month', utc_month_key
      );
    END IF;

    -- Non-hash refund metadata for Phase B2-B2 (identity_hash is intentionally
    -- omitted because authenticated users can SELECT their own feature_usage_logs rows).
    IF v_ocr_ledger_counted THEN
      clean_meta := clean_meta || jsonb_build_object(
        'ocr_ledger_counted', true,
        'ocr_ledger_utc_month', utc_month_key,
        'ocr_ledger_key_version', v_ocr_ledger_key_version
      );
    END IF;

    IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
      IF has_request_id_col THEN
        INSERT INTO public.feature_usage_logs (
          user_id,
          feature_name,
          created_at,
          request_id,
          usage_period,
          status,
          metadata
        )
        VALUES (
          uid,
          norm_feature,
          now_ts,
          req_id,
          usage_period,
          'completed',
          clean_meta
        );
      ELSE
        INSERT INTO public.feature_usage_logs (user_id, feature_name, created_at, metadata)
        VALUES (uid, norm_feature, now_ts, clean_meta);
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'consumed', COALESCE(p_consume, true),
    'reason', NULL,
    'free_community_mode', feature_free_mode_active,
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', v_daily_rate,
    'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
    'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
    'request_id', req_id,
    'usage_period', usage_period,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'used', next_used,
    'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
    'remaining', CASE
      WHEN caller_is_admin THEN NULL
      WHEN feature_free_mode_active THEN v_next_available_credits
      ELSE GREATEST(0, COALESCE(current_limit, 0) - next_used)
    END,
    'daily_used', next_community_daily_used,
    'daily_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_daily_rate END,
    'daily_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_next_available_credits END,
    'monthly_used', next_community_monthly_used,
    'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
    'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_next_available_credits END,
    'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
    'used_credits', next_community_monthly_used,
    'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_next_available_credits END,
    'monthly_max_credits', v_monthly_max_credits,
    'days_in_month', v_days_in_month,
    'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at,
    'global_daily_used', global_daily_used,
    'global_daily_limit', CASE WHEN feature_free_mode_active THEN global_daily_limit ELSE NULL END,
    'global_monthly_used', global_monthly_used,
    'global_monthly_limit', CASE WHEN feature_free_mode_active THEN global_monthly_limit ELSE NULL END,
    'utc_day_key', utc_day_key,
    'utc_month_key', utc_month_key,
    'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb, text) TO authenticated, service_role;

-- [atomic-cutover] removed inner COMMIT; from 022_ocr_anti_abuse_credit_integration.sql


-- ============================================================================
-- PART 2 OF 2: Migration 023 (Refund Integration — Decoupled Purge Fix)
-- ============================================================================
-- ============================================================================
-- Migration 023: Secure OCR Anti-Abuse Refund Integration (Phase B2-B2)
--                (PREPARED ONLY — DO NOT EXECUTE OR DEPLOY YET)
-- ============================================================================
-- DEPENDENCIES:
--   - Migration 020a (020a_prepare_secure_feature_usage_refunds.sql)
--   - Migration 020b (020b_revoke_legacy_refund_feature_usage.sql)
--   - Migration 021  (021_ocr_anti_abuse_ledger.sql)
--   - Migration 022  (022_ocr_anti_abuse_credit_integration.sql)
--
-- PURPOSE:
--   Complete the atomic OCR anti-abuse accounting loop by integrating
--   `public.ocr_identity_credit_ledger` into `public.bf_execute_feature_usage_refund()`
--   WITHOUT weakening Migration 020a/020b authorization, payload_digest checks,
--   or service_role-only OCR refund boundaries.
--
-- SERVER-ONLY IDENTITY BINDING (EMAIL-CHANGE SAFE, ZERO CLIENT EXPOSURE):
--   Because authenticated users can SELECT their own `feature_usage_logs` rows,
--   `identity_hash` is NEVER stored in `feature_usage_logs.metadata` and NEVER
--   returned to clients. To handle the edge case where a user changes their
--   email address between OCR consumption and a delayed refund, this migration
--   adds a minimal RLS-locked private table:
--     `public.ocr_ledger_request_bindings`
--   holding only `(user_id, request_id, identity_hash, key_version, utc_month, expires_at)`.
--   All direct table privileges are revoked from PUBLIC, anon, authenticated,
--   and service_role. Rows are deleted immediately upon successful refund and
--   physically purged at end of UTC month + 24 hours.
--
-- STRICT ADVISORY LOCK HIERARCHY (TOTAL DAG ORDER — ZERO CYCLES):
--   1. pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text))
--   2. pg_advisory_xact_lock_shared(hashtext('bf_ocr_anti_abuse_key'), 1)
--   3. pg_advisory_xact_lock(hashtext('bf_ocr_ledger'), hashtext(hash || ':' || utc_month))
--      ordered strictly by (utc_month ASC, hash ASC)
--   4. pg_advisory_xact_lock(hashtext('bf_ocr_global'), 1) [or 'bf_ai_global']
--
-- PRESERVATION GUARANTEES:
--   - Does NOT modify historical migrations (001–022).
--   - Does NOT alter signatures or GRANTs of service_refund_feature_usage(),
--     refund_ai_feature_usage(), refund_feature_usage(), or check_and_consume_feature_usage().
--   - Does NOT weaken payload_digest validation or service_role enforcement.
--   - Does NOT modify AI refunds, commercial plans, global limits, Worker,
--     Edge Functions, frontend, OCR engine, or legal documents.
-- ============================================================================

-- [atomic-cutover] removed inner BEGIN; from 023_ocr_anti_abuse_refund_integration.sql

-- ============================================================================
-- 0. Fail-Fast Dependency Verification (Requires 020a, 020b, 021, 022)
-- ============================================================================
DO $$
BEGIN
  IF to_regprocedure('public.bf_execute_feature_usage_refund(uuid, text, text, text, text, text)') IS NULL
     OR to_regprocedure('public.service_refund_feature_usage(uuid, text, text, text, text)') IS NULL
     OR to_regprocedure('public.refund_ai_feature_usage(text, text, text)') IS NULL
     OR to_regprocedure('public.refund_feature_usage(text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_020_REQUIRED: Apply 020a and 020b before 023_ocr_anti_abuse_refund_integration.sql.'
      USING ERRCODE = '55000';
  END IF;

  IF to_regclass('public.ocr_anti_abuse_config') IS NULL
     OR to_regclass('public.ocr_identity_credit_ledger') IS NULL
     OR to_regprocedure('public.bf_ocr_days_in_utc_month(text)') IS NULL
     OR to_regprocedure('public.bf_ocr_utc_month_expires_at(text)') IS NULL
     OR to_regprocedure('public.bf_compute_ocr_identity_hmac(text, text)') IS NULL
     OR to_regprocedure('public.bf_derive_ocr_identity_hash_for_user(uuid, integer)') IS NULL
     OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_021_REQUIRED: Apply 021_ocr_anti_abuse_ledger.sql before 023_ocr_anti_abuse_refund_integration.sql.'
      USING ERRCODE = '55000';
  END IF;

  IF to_regprocedure('public.bf_compute_effective_ocr_credit_state(timestamptz, timestamptz, integer, boolean, integer, integer)') IS NULL
     OR to_regprocedure('public.check_and_consume_feature_usage(text, boolean, jsonb, text)') IS NULL
     OR to_regprocedure('public.get_current_user_entitlements()') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_022_REQUIRED: Apply 022_ocr_anti_abuse_credit_integration.sql before 023_ocr_anti_abuse_refund_integration.sql.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- ============================================================================
-- 1. Private Server-Only Request-to-Identity Binding Table
-- ============================================================================
-- Intentionally NO foreign key to auth.users so account deletion never blocks
-- or relies on Migration 013 changes. Contains NO plaintext email, NO receipt
-- data, NO financial data, NO IP/device info, and expires at month end + 24h.
CREATE TABLE IF NOT EXISTS public.ocr_ledger_request_bindings (
  user_id uuid NOT NULL,
  request_id text NOT NULL CHECK (char_length(request_id) >= 3 AND char_length(request_id) <= 128),
  identity_hash text NOT NULL CHECK (identity_hash ~ '^[a-f0-9]{64}$'),
  key_version integer NOT NULL REFERENCES public.ocr_anti_abuse_config(key_version) ON DELETE RESTRICT,
  utc_month text NOT NULL CHECK (utc_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);

CREATE INDEX IF NOT EXISTS idx_ocr_ledger_request_bindings_expires_at
  ON public.ocr_ledger_request_bindings (expires_at);

CREATE INDEX IF NOT EXISTS idx_ocr_ledger_request_bindings_key_version
  ON public.ocr_ledger_request_bindings (key_version);

ALTER TABLE public.ocr_ledger_request_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ocr_ledger_request_bindings FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 2. Key Retirement & Bounded Expiration Purge (Include Request Bindings)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.service_finalize_retired_ocr_keys()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_finalized_count integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_anti_abuse_key'), 1);

  UPDATE public.ocr_anti_abuse_config cfg
  SET
    status = 'retired',
    hmac_secret = NULL
  WHERE cfg.status = 'retiring'
    AND cfg.retire_after IS NOT NULL
    AND cfg.retire_after <= now()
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

  RETURN jsonb_build_object(
    'ok', true,
    'finalized_retired_keys', v_finalized_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_finalize_retired_ocr_keys()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_finalize_retired_ocr_keys()
  TO service_role;

-- Bounded physical purge of expired request bindings and ledger rows.
-- Intentionally does NOT call service_finalize_retired_ocr_keys() inside this
-- transaction to prevent AB-BA deadlocks between row locks and the EXCLUSIVE
-- bf_ocr_anti_abuse_key advisory lock. Run key finalization separately.
CREATE OR REPLACE FUNCTION public.service_purge_expired_ocr_identity_ledger(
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
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  WITH expired_bindings AS (
    SELECT user_id, request_id
    FROM public.ocr_ledger_request_bindings
    WHERE expires_at <= now()
    ORDER BY expires_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.ocr_ledger_request_bindings b
  USING expired_bindings eb
  WHERE b.user_id = eb.user_id
    AND b.request_id = eb.request_id;

  GET DIAGNOSTICS v_deleted_bindings = ROW_COUNT;

  WITH expired AS (
    SELECT identity_hash, utc_month
    FROM public.ocr_identity_credit_ledger
    WHERE expires_at <= now()
    ORDER BY expires_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.ocr_identity_credit_ledger l
  USING expired e
  WHERE l.identity_hash = e.identity_hash
    AND l.utc_month = e.utc_month;

  GET DIAGNOSTICS v_deleted_ledger = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_count', v_deleted_ledger,
    'deleted_bindings_count', v_deleted_bindings,
    'batch_limit', v_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_purge_expired_ocr_identity_ledger(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_purge_expired_ocr_identity_ledger(integer)
  TO service_role;

-- ============================================================================
-- 3. Record Private Request Binding During Atomic OCR Consumption
-- ============================================================================
-- Preserves exact Migration 022 behavior, signatures, grants, lock order,
-- fail-closed semantics, and response payload; adds only the atomic INSERT into
-- `public.ocr_ledger_request_bindings` inside the same transaction.
CREATE OR REPLACE FUNCTION public.check_and_consume_feature_usage(
  p_feature_name text,
  p_consume boolean DEFAULT true,
  p_metadata jsonb DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  raw_feature text := upper(trim(COALESCE(p_feature_name, '')));
  norm_feature text;
  param_req_id text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  meta_req_id text := NULLIF(btrim(COALESCE(p_metadata ->> 'request_id', '')), '');
  req_id text;
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  existing_log public.feature_usage_logs%ROWTYPE;
  cfg_row public.app_runtime_config%ROWTYPE;
  config_found boolean := false;
  ocr_limits_valid boolean := false;
  ai_limits_valid boolean := false;
  feature_free_mode_active boolean := false;
  now_ts timestamptz := now();
  v_utc_today date := (now_ts AT TIME ZONE 'UTC')::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  is_ocr boolean := false;
  is_ai boolean := false;
  is_allowed boolean := false;
  deny_reason text := NULL;
  deny_error_code text := NULL;
  ocr_limit integer := NULL;
  ai_limit integer := NULL;
  current_limit integer := 0;
  current_used integer := 0;
  next_used integer := 0;
  community_daily_used integer := 0;
  community_monthly_used integer := 0;
  effective_ocr_monthly_used integer := 0;
  next_community_daily_used integer := 0;
  next_community_monthly_used integer := 0;
  auth_created_at timestamptz := NULL;
  v_registered_at timestamptz := now_ts;
  credit_state jsonb;
  next_credit_state jsonb;
  v_daily_rate integer := 1;
  v_monthly_max_credits integer := v_days_in_month;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
  v_next_available_credits integer := 0;
  v_ocr_ledger_available boolean := true;
  v_ocr_ledger_result jsonb;
  v_ocr_ledger_found boolean := false;
  v_ocr_ledger_start_day integer := NULL;
  v_ocr_ledger_consumed integer := NULL;
  v_ocr_ledger_key_version integer := NULL;
  v_ocr_ledger_error_code text := NULL;
  v_effective_start_day integer := NULL;
  v_derive_result jsonb;
  v_active_identity_hash text := NULL;
  v_active_key_version integer := NULL;
  v_next_ledger_consumed integer := 0;
  v_ledger_expires_at timestamptz := NULL;
  v_ocr_ledger_counted boolean := false;
  has_usage_reset_date boolean := false;
  has_request_id_col boolean := false;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  usage_period text;
  clean_meta jsonb;
  utc_day_key text := to_char(v_utc_today, 'YYYY-MM-DD');
  utc_month_key text := to_char(v_utc_today, 'YYYY-MM');
  global_daily_used integer := 0;
  global_monthly_used integer := 0;
  global_daily_limit integer := NULL;
  global_monthly_limit integer := NULL;
  global_counted boolean := false;
  community_counted boolean := false;
  emergency_flag boolean := false;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', 'auth_required',
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'used', 0,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', 0,
      'available_credits', 0,
      'monthly_max_credits', v_days_in_month
    );
  END IF;

  norm_feature := CASE
    WHEN raw_feature IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
    WHEN raw_feature IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
    WHEN raw_feature IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
    WHEN raw_feature IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
    WHEN raw_feature IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
    WHEN raw_feature IN ('FUTURE_AI', 'AI_FUTURE', 'AI_GENERAL', 'AI_FEATURE') THEN 'FUTURE_AI'
    ELSE NULL
  END;

  IF norm_feature IS NULL THEN
    RAISE EXCEPTION 'Unsupported feature name: %', p_feature_name;
  END IF;

  IF param_req_id IS NOT NULL AND meta_req_id IS NOT NULL AND param_req_id <> meta_req_id THEN
    RAISE EXCEPTION 'Mismatched request_id between parameter and metadata.';
  END IF;

  req_id := COALESCE(param_req_id, meta_req_id);

  IF COALESCE(p_consume, true) THEN
    IF req_id IS NULL THEN
      RAISE EXCEPTION 'A valid request_id is required when consuming feature usage.';
    END IF;
    IF char_length(req_id) < 3 OR char_length(req_id) > 128 OR req_id !~ '^[A-Za-z0-9._:-]+$' THEN
      RAISE EXCEPTION 'Invalid request_id format.';
    END IF;
  END IF;

  IF p_metadata IS NOT NULL AND pg_catalog.length(p_metadata::text) > 8192 THEN
    RAISE EXCEPTION 'Metadata payload too large.';
  END IF;

  is_ocr := (norm_feature = 'OCR_SCAN');
  is_ai := NOT is_ocr;

  -- Lock order step 1: bf_usage
  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;
  config_found := FOUND;

  IF config_found THEN
    ocr_limits_valid := (
      cfg_row.community_ocr_daily_limit IS NOT NULL AND cfg_row.community_ocr_daily_limit >= 1
      AND cfg_row.community_ocr_monthly_limit IS NOT NULL AND cfg_row.community_ocr_monthly_limit >= 1
      AND cfg_row.community_ocr_global_daily_limit IS NOT NULL AND cfg_row.community_ocr_global_daily_limit >= 1
      AND cfg_row.community_ocr_global_monthly_limit IS NOT NULL AND cfg_row.community_ocr_global_monthly_limit >= 1
    );

    ai_limits_valid := (
      cfg_row.community_ai_daily_limit IS NOT NULL AND cfg_row.community_ai_daily_limit >= 1
      AND cfg_row.community_ai_monthly_limit IS NOT NULL AND cfg_row.community_ai_monthly_limit >= 1
      AND cfg_row.community_ai_global_daily_limit IS NOT NULL AND cfg_row.community_ai_global_daily_limit >= 1
      AND cfg_row.community_ai_global_monthly_limit IS NOT NULL AND cfg_row.community_ai_global_monthly_limit >= 1
    );
  END IF;

  IF is_ocr THEN
    feature_free_mode_active := (config_found AND COALESCE(cfg_row.free_community_mode, false) AND ocr_limits_valid);
    v_daily_rate := 1;
    v_monthly_max_credits := v_days_in_month;
    emergency_flag := COALESCE(cfg_row.ocr_emergency_stop, false);
    IF config_found THEN
      global_daily_limit := cfg_row.community_ocr_global_daily_limit;
      global_monthly_limit := cfg_row.community_ocr_global_monthly_limit;
    END IF;
  ELSE
    feature_free_mode_active := (config_found AND COALESCE(cfg_row.free_community_mode, false) AND ai_limits_valid);
    v_daily_rate := CASE WHEN config_found AND ai_limits_valid THEN cfg_row.community_ai_daily_limit ELSE 2 END;
    v_monthly_max_credits := v_days_in_month * v_daily_rate;
    emergency_flag := COALESCE(cfg_row.ai_emergency_stop, false);
    IF config_found THEN
      global_daily_limit := cfg_row.community_ai_global_daily_limit;
      global_monthly_limit := cfg_row.community_ai_global_monthly_limit;
    END IF;
  END IF;

  prof_row := public.ensure_current_user_profile(NULL);
  SELECT u.created_at INTO auth_created_at
  FROM auth.users u
  WHERE u.id = uid;
  v_registered_at := LEAST(
    COALESCE(auth_created_at, prof_row.created_at, now_ts),
    COALESCE(prof_row.created_at, auth_created_at, now_ts)
  );

  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  IF NOT feature_free_mode_active AND stored_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  ELSE
    effective_plan := stored_plan;
  END IF;

  IF caller_is_admin THEN
    effective_entitlement := 'ADMIN_UNRESTRICTED';
  ELSE
    effective_entitlement := effective_plan;
  END IF;

  IF to_regclass('public.subscription_limits') IS NOT NULL THEN
    SELECT sl.ocr_limit, sl.ai_limit
    INTO ocr_limit, ai_limit
    FROM public.subscription_limits sl
    WHERE upper(trim(COALESCE(sl.plan, ''))) = effective_plan
    LIMIT 1;
  END IF;

  IF ocr_limit IS NULL OR ai_limit IS NULL THEN
    CASE effective_plan
      WHEN 'TRIAL' THEN ocr_limit := 10; ai_limit := 25;
      WHEN 'PLUS' THEN ocr_limit := 15; ai_limit := 50;
      WHEN 'PREMIUM' THEN ocr_limit := 100; ai_limit := 250;
      ELSE ocr_limit := 0; ai_limit := 0;
    END CASE;
  END IF;

  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'usage_reset_date'
    ) INTO has_usage_reset_date;

    IF NOT COALESCE(cfg_row.free_community_mode, false) THEN
      default_reset_ts := CASE
        WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
        ELSE now_ts + interval '1 month'
      END;

      IF has_usage_reset_date THEN
        INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
        VALUES (uid, 0, 0, default_reset_ts)
        ON CONFLICT (user_id) DO NOTHING;
      ELSE
        INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
        VALUES (uid, 0, 0)
        ON CONFLICT (user_id) DO NOTHING;
      END IF;

      SELECT * INTO stats_row
      FROM public.usage_stats
      WHERE user_id = uid
      FOR UPDATE;

      IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
        UPDATE public.usage_stats
        SET usage_reset_date = default_reset_ts
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;

      IF effective_plan = 'TRIAL' THEN
        IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
          UPDATE public.usage_stats
          SET usage_reset_date = prof_row.trial_end
          WHERE user_id = uid
          RETURNING * INTO stats_row;
        END IF;
      ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
        months_ahead := 1;
        reset_ts := stats_row.usage_reset_date + interval '1 month';
        WHILE reset_ts <= now_ts LOOP
          months_ahead := months_ahead + 1;
          reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
        END LOOP;

        UPDATE public.usage_stats
        SET
          ocr_used = 0,
          ai_requests_used = 0,
          usage_reset_date = reset_ts
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;
    ELSE
      SELECT * INTO stats_row
      FROM public.usage_stats
      WHERE user_id = uid;
    END IF;
  END IF;

  IF feature_free_mode_active AND is_ocr THEN
    IF COALESCE(p_consume, true) THEN
      INSERT INTO public.community_ocr_daily_usage (user_id, utc_day, used_count, updated_at)
      VALUES (uid, utc_day_key, 0, now_ts)
      ON CONFLICT (user_id, utc_day) DO NOTHING;

      SELECT used_count INTO community_daily_used
      FROM public.community_ocr_daily_usage
      WHERE user_id = uid AND utc_day = utc_day_key
      FOR UPDATE;
      community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));

      INSERT INTO public.community_ocr_monthly_usage (user_id, utc_month, used_count, updated_at)
      VALUES (uid, utc_month_key, 0, now_ts)
      ON CONFLICT (user_id, utc_month) DO NOTHING;

      SELECT used_count INTO community_monthly_used
      FROM public.community_ocr_monthly_usage
      WHERE user_id = uid AND utc_month = utc_month_key
      FOR UPDATE;
      community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));
    ELSE
      SELECT COALESCE(used_count, 0) INTO community_daily_used
      FROM public.community_ocr_daily_usage
      WHERE user_id = uid AND utc_day = utc_day_key;
      community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));

      SELECT COALESCE(used_count, 0) INTO community_monthly_used
      FROM public.community_ocr_monthly_usage
      WHERE user_id = uid AND utc_month = utc_month_key;
      community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));
    END IF;

    effective_ocr_monthly_used := community_monthly_used;
    usage_period := 'community:' || utc_month_key;

    IF NOT caller_is_admin THEN
      IF to_regclass('public.ocr_identity_credit_ledger') IS NULL
         OR to_regclass('public.ocr_anti_abuse_config') IS NULL
         OR to_regclass('public.ocr_ledger_request_bindings') IS NULL
         OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL
         OR to_regprocedure('public.bf_derive_ocr_identity_hash_for_user(uuid, integer)') IS NULL THEN
        v_ocr_ledger_available := false;
        v_ocr_ledger_error_code := 'ocr_ledger_unavailable';
      ELSE
        -- Lock order steps 2 & 3: bf_ocr_anti_abuse_key (SHARED) -> bf_ocr_ledger (sorted)
        v_ocr_ledger_result := public.bf_resolve_ocr_identity_ledger_for_month(uid, utc_month_key);

        IF COALESCE((v_ocr_ledger_result ->> 'ok')::boolean, false) THEN
          v_ocr_ledger_found := COALESCE((v_ocr_ledger_result ->> 'found')::boolean, false);
          v_ocr_ledger_key_version := (v_ocr_ledger_result ->> 'key_version')::integer;
          IF v_ocr_ledger_found THEN
            v_ocr_ledger_start_day := (v_ocr_ledger_result ->> 'eligible_start_day')::integer;
            v_ocr_ledger_consumed := (v_ocr_ledger_result ->> 'consumed_count')::integer;
          END IF;

          credit_state := public.bf_compute_effective_ocr_credit_state(
            v_registered_at,
            now_ts,
            community_monthly_used,
            v_ocr_ledger_found,
            v_ocr_ledger_start_day,
            v_ocr_ledger_consumed
          );

          IF COALESCE((credit_state ->> 'ok')::boolean, false) THEN
            v_earned_credits := (credit_state ->> 'earned_credits')::integer;
            effective_ocr_monthly_used := (credit_state ->> 'used_credits')::integer;
            v_available_credits := (credit_state ->> 'available_credits')::integer;
            v_effective_start_day := (credit_state ->> 'effective_start_day')::integer;
          ELSE
            v_ocr_ledger_available := false;
            v_ocr_ledger_error_code := COALESCE(credit_state ->> 'error_code', 'ocr_ledger_state_mismatch');
          END IF;
        ELSE
          v_ocr_ledger_available := false;
          v_ocr_ledger_error_code := CASE v_ocr_ledger_result ->> 'reason'
            WHEN 'hmac_key_unavailable' THEN 'ocr_invalid_configuration'
            WHEN 'authoritative_email_missing' THEN 'ocr_auth_email_missing'
            ELSE 'ocr_ledger_unavailable'
          END;
        END IF;
      END IF;

      IF v_ocr_ledger_available THEN
        current_limit := v_earned_credits;
        current_used := effective_ocr_monthly_used;
      ELSE
        current_limit := 0;
        current_used := effective_ocr_monthly_used;
        v_earned_credits := 0;
        v_available_credits := 0;
      END IF;
    ELSE
      credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, community_monthly_used);
      v_earned_credits := (credit_state ->> 'earned_credits')::integer;
      v_available_credits := (credit_state ->> 'available_credits')::integer;
      current_limit := v_earned_credits;
      current_used := community_monthly_used;
    END IF;
  ELSIF feature_free_mode_active AND is_ai THEN
    INSERT INTO public.community_ai_daily_usage (user_id, utc_day, used_count, updated_at)
    VALUES (uid, utc_day_key, 0, now_ts)
    ON CONFLICT (user_id, utc_day) DO NOTHING;

    SELECT used_count INTO community_daily_used
    FROM public.community_ai_daily_usage
    WHERE user_id = uid AND utc_day = utc_day_key
    FOR UPDATE;
    community_daily_used := GREATEST(0, COALESCE(community_daily_used, 0));

    INSERT INTO public.community_ai_monthly_usage (user_id, utc_month, used_count, updated_at)
    VALUES (uid, utc_month_key, 0, now_ts)
    ON CONFLICT (user_id, utc_month) DO NOTHING;

    SELECT used_count INTO community_monthly_used
    FROM public.community_ai_monthly_usage
    WHERE user_id = uid AND utc_month = utc_month_key
    FOR UPDATE;
    community_monthly_used := GREATEST(0, COALESCE(community_monthly_used, 0));

    credit_state := public.bf_compute_community_ai_credit_state(v_registered_at, now_ts, community_monthly_used, v_daily_rate);
    v_earned_credits := (credit_state ->> 'earned_credits')::integer;
    v_available_credits := (credit_state ->> 'available_credits')::integer;

    current_limit := v_earned_credits;
    current_used := community_monthly_used;
    usage_period := 'community:' || utc_month_key;
  ELSIF is_ocr THEN
    current_limit := ocr_limit;
    current_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    usage_period := public.bf_resolve_usage_period(
      effective_plan,
      prof_row.trial_start,
      prof_row.trial_end,
      CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
      now_ts
    );
  ELSE
    current_limit := ai_limit;
    current_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
    usage_period := public.bf_resolve_usage_period(
      effective_plan,
      prof_row.trial_start,
      prof_row.trial_end,
      CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
      now_ts
    );
  END IF;

  -- Strict idempotency check BEFORE quota enforcement or counter updates
  IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'feature_usage_logs'
        AND column_name = 'request_id'
    ) INTO has_request_id_col;

    IF COALESCE(p_consume, true) AND req_id IS NOT NULL AND has_request_id_col THEN
      SELECT * INTO existing_log
      FROM public.feature_usage_logs l
      WHERE l.user_id = uid
        AND l.request_id = req_id
      FOR UPDATE;

      IF existing_log.id IS NOT NULL THEN
        IF upper(trim(COALESCE(existing_log.feature_name, ''))) IS DISTINCT FROM norm_feature THEN
          RAISE EXCEPTION 'request_id "%" is already bound to feature %.', req_id, existing_log.feature_name;
        END IF;

        IF COALESCE(existing_log.status, 'completed') = 'completed' THEN
          RETURN jsonb_build_object(
            'allowed', true,
            'consumed', true,
            'idempotent_replay', true,
            'reason', NULL,
            'free_community_mode', feature_free_mode_active,
            'credit_model', 'accumulating_daily_utc',
            'daily_credit_rate', v_daily_rate,
            'request_id', req_id,
            'usage_period', COALESCE(existing_log.usage_period, usage_period),
            'effective_entitlement', effective_entitlement,
            'is_admin_unrestricted', caller_is_admin,
            'used', current_used,
            'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
            'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, COALESCE(current_limit, 0) - current_used) END,
            'daily_used', community_daily_used,
            'daily_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_daily_rate END,
            'daily_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'monthly_used', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
            'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
            'used_credits', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'monthly_max_credits', v_monthly_max_credits,
            'days_in_month', v_days_in_month,
            'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
            'next_credit_at', v_next_credit_at,
            'monthly_reset_at', v_monthly_reset_at,
            'ocr_emergency_stop', CASE WHEN is_ocr THEN emergency_flag ELSE COALESCE(cfg_row.ocr_emergency_stop, false) END,
            'ai_emergency_stop', CASE WHEN is_ai THEN emergency_flag ELSE COALESCE(cfg_row.ai_emergency_stop, false) END,
            'utc_day_key', utc_day_key,
            'utc_month_key', utc_month_key,
            'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
          );
        ELSE
          RETURN jsonb_build_object(
            'allowed', false,
            'consumed', false,
            'idempotent_replay', true,
            'reason', 'request_already_' || COALESCE(existing_log.status, 'refunded'),
            'free_community_mode', feature_free_mode_active,
            'credit_model', 'accumulating_daily_utc',
            'daily_credit_rate', v_daily_rate,
            'request_id', req_id,
            'usage_period', COALESCE(existing_log.usage_period, usage_period),
            'effective_entitlement', effective_entitlement,
            'is_admin_unrestricted', caller_is_admin,
            'used', current_used,
            'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
            'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, COALESCE(current_limit, 0) - current_used) END,
            'daily_used', community_daily_used,
            'monthly_used', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
            'used_credits', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
            'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'monthly_max_credits', v_monthly_max_credits,
            'days_in_month', v_days_in_month,
            'next_credit_at', v_next_credit_at,
            'monthly_reset_at', v_monthly_reset_at,
            'utc_day_key', utc_day_key,
            'utc_month_key', utc_month_key,
            'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
          );
        END IF;
      END IF;
    END IF;
  END IF;

  -- Fail-closed checks for runtime config & emergency stop
  IF NOT config_found THEN
    IF COALESCE(p_consume, true) THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event('ocr_config_unavailable', utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event('ai_config_unavailable', utc_day_key, utc_month_key);
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', CASE WHEN is_ocr THEN 'ocr_config_unavailable' ELSE 'ai_config_unavailable' END,
      'error_code', CASE WHEN is_ocr THEN 'ocr_invalid_configuration' ELSE 'ai_invalid_configuration' END,
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', CASE WHEN is_ocr THEN false ELSE true END,
      'ai_emergency_stop', CASE WHEN is_ai THEN false ELSE true END,
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', current_used,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF emergency_flag THEN
    IF COALESCE(p_consume, true) THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event('ocr_emergency_stop', utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event('ai_emergency_stop', utc_day_key, utc_month_key);
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', CASE WHEN is_ocr THEN 'ocr_emergency_stop' ELSE 'ai_emergency_stop' END,
      'free_community_mode', feature_free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', CASE WHEN is_ocr THEN true ELSE COALESCE(cfg_row.ocr_emergency_stop, false) END,
      'ai_emergency_stop', CASE WHEN is_ai THEN true ELSE COALESCE(cfg_row.ai_emergency_stop, false) END,
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', current_used,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF COALESCE(cfg_row.free_community_mode, false) AND ((is_ocr AND NOT ocr_limits_valid) OR (is_ai AND NOT ai_limits_valid)) THEN
    IF COALESCE(p_consume, true) THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event('ocr_config_unavailable', utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event('ai_config_unavailable', utc_day_key, utc_month_key);
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', CASE WHEN is_ocr THEN 'ocr_config_unavailable' ELSE 'ai_config_unavailable' END,
      'error_code', CASE WHEN is_ocr THEN 'ocr_invalid_configuration' ELSE 'ai_invalid_configuration' END,
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
      'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', 0,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', 0,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF feature_free_mode_active AND is_ocr AND NOT caller_is_admin AND NOT v_ocr_ledger_available THEN
    IF COALESCE(p_consume, true) THEN
      PERFORM public.bf_record_ocr_blocked_event(COALESCE(v_ocr_ledger_error_code, 'ocr_ledger_unavailable'), utc_day_key, utc_month_key);
    END IF;
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', 'ocr_config_unavailable',
      'error_code', COALESCE(v_ocr_ledger_error_code, 'ocr_ledger_unavailable'),
      'free_community_mode', feature_free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
      'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', 0,
      'remaining', 0,
      'earned_credits', 0,
      'used_credits', current_used,
      'available_credits', 0,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'utc_day_key', utc_day_key,
      'utc_month_key', utc_month_key,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF feature_free_mode_active THEN
    IF is_ocr THEN
      -- Lock order step 4: bf_ocr_global
      PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_global'), 1);

      INSERT INTO public.ocr_global_usage_counters (bucket_type, bucket_key, used_count, updated_at)
      VALUES
        ('daily', utc_day_key, 0, now_ts),
        ('monthly', utc_month_key, 0, now_ts)
      ON CONFLICT (bucket_type, bucket_key) DO NOTHING;

      SELECT used_count INTO global_daily_used
      FROM public.ocr_global_usage_counters
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      FOR UPDATE;
      global_daily_used := GREATEST(0, COALESCE(global_daily_used, 0));

      SELECT used_count INTO global_monthly_used
      FROM public.ocr_global_usage_counters
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      FOR UPDATE;
      global_monthly_used := GREATEST(0, COALESCE(global_monthly_used, 0));
    ELSE
      PERFORM pg_advisory_xact_lock(hashtext('bf_ai_global'), 1);

      INSERT INTO public.ai_global_usage_counters (bucket_type, bucket_key, used_count, updated_at)
      VALUES
        ('daily', utc_day_key, 0, now_ts),
        ('monthly', utc_month_key, 0, now_ts)
      ON CONFLICT (bucket_type, bucket_key) DO NOTHING;

      SELECT used_count INTO global_daily_used
      FROM public.ai_global_usage_counters
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      FOR UPDATE;
      global_daily_used := GREATEST(0, COALESCE(global_daily_used, 0));

      SELECT used_count INTO global_monthly_used
      FROM public.ai_global_usage_counters
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      FOR UPDATE;
      global_monthly_used := GREATEST(0, COALESCE(global_monthly_used, 0));
    END IF;

    IF global_daily_used >= global_daily_limit THEN
      is_allowed := false;
      deny_reason := 'global_daily_limit_reached';
      deny_error_code := 'global_daily_limit_reached';
    ELSIF global_monthly_used >= global_monthly_limit THEN
      is_allowed := false;
      deny_reason := 'global_monthly_limit_reached';
      deny_error_code := 'global_monthly_limit_reached';
    ELSIF caller_is_admin THEN
      is_allowed := true;
      deny_reason := NULL;
    ELSIF v_available_credits <= 0 THEN
      is_allowed := false;
      deny_reason := 'no_credits_remaining';
      deny_error_code := 'no_credits_remaining';
    ELSE
      is_allowed := true;
      deny_reason := NULL;
    END IF;
  ELSE
    IF caller_is_admin THEN
      is_allowed := true;
      deny_reason := NULL;
    ELSE
      IF effective_plan = 'BASIC' THEN
        is_allowed := false;
        deny_reason := 'plan_restricted';
      ELSIF norm_feature = 'INVENTORY_AI' AND effective_plan = 'PLUS' THEN
        is_allowed := false;
        deny_reason := 'plan_restricted';
      ELSIF COALESCE(current_limit, 0) <= 0 THEN
        is_allowed := false;
        deny_reason := 'plan_restricted';
      ELSIF current_used >= current_limit THEN
        is_allowed := false;
        deny_reason := 'limit_reached';
      ELSE
        is_allowed := true;
        deny_reason := NULL;
      END IF;
    END IF;
  END IF;

  IF NOT is_allowed THEN
    IF COALESCE(p_consume, true) AND deny_reason IS NOT NULL THEN
      IF is_ocr THEN
        PERFORM public.bf_record_ocr_blocked_event(deny_reason, utc_day_key, utc_month_key);
      ELSE
        PERFORM public.bf_record_ai_blocked_event(deny_reason, utc_day_key, utc_month_key);
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', deny_reason,
      'error_code', deny_error_code,
      'free_community_mode', feature_free_mode_active,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
      'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', caller_is_admin,
      'used', current_used,
      'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
      'remaining', CASE
        WHEN caller_is_admin THEN NULL
        WHEN feature_free_mode_active THEN v_available_credits
        ELSE GREATEST(0, COALESCE(current_limit, 0) - current_used)
      END,
      'daily_used', community_daily_used,
      'daily_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_daily_rate END,
      'daily_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'monthly_used', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
      'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
      'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
      'used_credits', CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END,
      'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'global_daily_used', global_daily_used,
      'global_daily_limit', CASE WHEN feature_free_mode_active THEN global_daily_limit ELSE NULL END,
      'global_monthly_used', global_monthly_used,
      'global_monthly_limit', CASE WHEN feature_free_mode_active THEN global_monthly_limit ELSE NULL END,
      'utc_day_key', utc_day_key,
      'utc_month_key', utc_month_key,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  next_used := current_used;
  next_community_daily_used := community_daily_used;
  next_community_monthly_used := CASE WHEN is_ocr AND feature_free_mode_active AND NOT caller_is_admin THEN effective_ocr_monthly_used ELSE community_monthly_used END;
  v_next_available_credits := v_available_credits;

  IF COALESCE(p_consume, true) THEN
    IF feature_free_mode_active AND is_ocr THEN
      IF NOT caller_is_admin THEN
        v_derive_result := public.bf_derive_ocr_identity_hash_for_user(uid, NULL);
        IF NOT COALESCE((v_derive_result ->> 'ok')::boolean, false) THEN
          RAISE EXCEPTION 'OCR_LEDGER_UNAVAILABLE: %', COALESCE(v_derive_result ->> 'reason', 'derive_failed')
            USING ERRCODE = '55000';
        END IF;

        v_active_identity_hash := v_derive_result ->> 'identity_hash';
        v_active_key_version := (v_derive_result ->> 'key_version')::integer;
        v_ledger_expires_at := public.bf_ocr_utc_month_expires_at(utc_month_key);

        IF NOT v_ocr_ledger_found THEN
          v_next_ledger_consumed := effective_ocr_monthly_used + 1;
          IF v_next_ledger_consumed > v_days_in_month THEN
            RAISE EXCEPTION 'OCR_LEDGER_LIMIT_EXCEEDED' USING ERRCODE = '22023';
          END IF;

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
            v_active_identity_hash,
            v_active_key_version,
            utc_month_key,
            v_effective_start_day::smallint,
            v_next_ledger_consumed,
            v_ledger_expires_at,
            now_ts
          )
          RETURNING consumed_count, key_version INTO v_next_ledger_consumed, v_ocr_ledger_key_version;
        ELSE
          UPDATE public.ocr_identity_credit_ledger
          SET
            consumed_count = consumed_count + 1,
            eligible_start_day = LEAST(eligible_start_day, v_effective_start_day::smallint),
            expires_at = GREATEST(expires_at, v_ledger_expires_at),
            updated_at = now_ts
          WHERE identity_hash = v_active_identity_hash
            AND utc_month = utc_month_key
            AND consumed_count < v_days_in_month
          RETURNING consumed_count, key_version INTO v_next_ledger_consumed, v_ocr_ledger_key_version;

          IF NOT FOUND THEN
            RAISE EXCEPTION 'OCR_LEDGER_UPDATE_FAILED' USING ERRCODE = '55000';
          END IF;
        END IF;

        -- Private server-only binding for email-change-safe refunds (never exposed to clients)
        INSERT INTO public.ocr_ledger_request_bindings (
          user_id,
          request_id,
          identity_hash,
          key_version,
          utc_month,
          expires_at,
          created_at
        )
        VALUES (
          uid,
          req_id,
          v_active_identity_hash,
          v_ocr_ledger_key_version,
          utc_month_key,
          v_ledger_expires_at,
          now_ts
        );

        v_ocr_ledger_counted := true;
      END IF;

      UPDATE public.community_ocr_daily_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_day = utc_day_key
      RETURNING used_count INTO next_community_daily_used;

      UPDATE public.community_ocr_monthly_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_month = utc_month_key
      RETURNING used_count INTO next_community_monthly_used;

      UPDATE public.ocr_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      RETURNING used_count INTO global_daily_used;

      UPDATE public.ocr_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      RETURNING used_count INTO global_monthly_used;

      community_counted := true;
      global_counted := true;

      IF NOT caller_is_admin THEN
        next_credit_state := public.bf_compute_effective_ocr_credit_state(
          v_registered_at,
          now_ts,
          next_community_monthly_used,
          true,
          v_effective_start_day,
          v_next_ledger_consumed
        );
        IF NOT COALESCE((next_credit_state ->> 'ok')::boolean, false) THEN
          RAISE EXCEPTION 'OCR_LEDGER_POST_UPDATE_INVARIANT_FAILED' USING ERRCODE = '55000';
        END IF;

        v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
        next_used := (next_credit_state ->> 'used_credits')::integer;
        next_community_monthly_used := next_used;
        v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
      ELSE
        next_used := next_community_monthly_used;
        next_credit_state := public.bf_compute_community_ocr_credit_state(
          v_registered_at,
          now_ts,
          next_community_monthly_used
        );
        v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
        v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
      END IF;
    ELSIF feature_free_mode_active AND is_ai THEN
      UPDATE public.community_ai_daily_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_day = utc_day_key
      RETURNING used_count INTO next_community_daily_used;

      UPDATE public.community_ai_monthly_usage
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE user_id = uid AND utc_month = utc_month_key
      RETURNING used_count INTO next_community_monthly_used;

      UPDATE public.ai_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'daily' AND bucket_key = utc_day_key
      RETURNING used_count INTO global_daily_used;

      UPDATE public.ai_global_usage_counters
      SET
        used_count = GREATEST(0, used_count) + 1,
        updated_at = now_ts
      WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key
      RETURNING used_count INTO global_monthly_used;

      community_counted := true;
      global_counted := true;
      next_used := next_community_monthly_used;

      next_credit_state := public.bf_compute_community_ai_credit_state(
        v_registered_at,
        now_ts,
        next_community_monthly_used,
        v_daily_rate
      );
      v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
      v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
    ELSIF is_ocr THEN
      UPDATE public.usage_stats
      SET ocr_used = GREATEST(0, COALESCE(ocr_used, 0)) + 1
      WHERE user_id = uid
      RETURNING * INTO stats_row;
      next_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    ELSE
      UPDATE public.usage_stats
      SET ai_requests_used = GREATEST(0, COALESCE(ai_requests_used, 0)) + 1
      WHERE user_id = uid
      RETURNING * INTO stats_row;
      next_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
    END IF;

    clean_meta := (
      COALESCE(p_metadata, '{}'::jsonb)
      - 'status'
      - 'user_id'
      - 'ocr_ledger_counted'
      - 'ocr_ledger_utc_month'
      - 'ocr_ledger_key_version'
      - 'ocr_ledger_identity_hash'
      - 'ocr_ledger_binding'
    )
      || jsonb_build_object(
        'request_id', req_id,
        'usage_period', usage_period,
        'status', 'completed',
        'recorded_via', 'rpc',
        'free_community_mode', feature_free_mode_active,
        'credit_model', CASE WHEN feature_free_mode_active THEN 'accumulating_daily_utc' ELSE 'commercial_plan' END,
        'daily_credit_rate', v_daily_rate
      );

    IF community_counted THEN
      clean_meta := clean_meta || jsonb_build_object(
        'community_counted', true,
        'community_utc_day', utc_day_key,
        'community_utc_month', utc_month_key
      );
    END IF;

    IF global_counted THEN
      clean_meta := clean_meta || jsonb_build_object(
        'global_counted', true,
        'global_utc_day', utc_day_key,
        'global_utc_month', utc_month_key
      );
    END IF;

    IF v_ocr_ledger_counted THEN
      clean_meta := clean_meta || jsonb_build_object(
        'ocr_ledger_counted', true,
        'ocr_ledger_utc_month', utc_month_key,
        'ocr_ledger_key_version', v_ocr_ledger_key_version
      );
    END IF;

    IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
      IF has_request_id_col THEN
        INSERT INTO public.feature_usage_logs (
          user_id,
          feature_name,
          created_at,
          request_id,
          usage_period,
          status,
          metadata
        )
        VALUES (
          uid,
          norm_feature,
          now_ts,
          req_id,
          usage_period,
          'completed',
          clean_meta
        );
      ELSE
        INSERT INTO public.feature_usage_logs (user_id, feature_name, created_at, metadata)
        VALUES (uid, norm_feature, now_ts, clean_meta);
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'consumed', COALESCE(p_consume, true),
    'reason', NULL,
    'free_community_mode', feature_free_mode_active,
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', v_daily_rate,
    'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false),
    'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false),
    'request_id', req_id,
    'usage_period', usage_period,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'used', next_used,
    'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
    'remaining', CASE
      WHEN caller_is_admin THEN NULL
      WHEN feature_free_mode_active THEN v_next_available_credits
      ELSE GREATEST(0, COALESCE(current_limit, 0) - next_used)
    END,
    'daily_used', next_community_daily_used,
    'daily_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_daily_rate END,
    'daily_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_next_available_credits END,
    'monthly_used', next_community_monthly_used,
    'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
    'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_next_available_credits END,
    'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
    'used_credits', next_community_monthly_used,
    'available_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_next_available_credits END,
    'monthly_max_credits', v_monthly_max_credits,
    'days_in_month', v_days_in_month,
    'registration_utc_date', to_char((v_registered_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'),
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at,
    'global_daily_used', global_daily_used,
    'global_daily_limit', CASE WHEN feature_free_mode_active THEN global_daily_limit ELSE NULL END,
    'global_monthly_used', global_monthly_used,
    'global_monthly_limit', CASE WHEN feature_free_mode_active THEN global_monthly_limit ELSE NULL END,
    'utc_day_key', utc_day_key,
    'utc_month_key', utc_month_key,
    'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb, text) TO authenticated, service_role;

-- ============================================================================
-- 4. Ledger-Aware Internal Refund Execution Helper (020a Hardening Preserved)
-- ============================================================================
-- Preserves exact signature, REVOKE ALL (never directly callable by any API role),
-- mandatory 64-char SHA-256 payload_digest for OCR_SCAN, ai_only isolation,
-- idempotency, admin reset guard, global counter restoration, and commercial
-- subscription refund semantics.
CREATE OR REPLACE FUNCTION public.bf_execute_feature_usage_refund(
  p_uid uuid,
  p_request_id text,
  p_reason text DEFAULT NULL,
  p_feature_name text DEFAULT NULL,
  p_allowed_scope text DEFAULT 'all',
  p_expected_payload_digest text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  uid uuid := p_uid;
  clean_req_id text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  raw_requested_feature text := NULLIF(upper(trim(COALESCE(p_feature_name, ''))), '');
  requested_feature text := NULL;
  allowed_scope text := lower(btrim(COALESCE(p_allowed_scope, 'all')));
  clean_expected_digest text := NULLIF(btrim(COALESCE(p_expected_payload_digest, '')), '');
  stored_payload_digest text := NULL;
  log_feature text;
  log_period text;
  current_period text;
  prof_row public.profiles%ROWTYPE;
  log_row public.feature_usage_logs%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  cfg_row public.app_runtime_config%ROWTYPE;
  now_ts timestamptz := now();
  v_utc_today date := (now_ts AT TIME ZONE 'UTC')::date;
  v_current_utc_month text := to_char(v_utc_today, 'YYYY-MM');
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
  effective_plan text := 'BASIC';
  caller_is_admin boolean := false;
  auth_created_at timestamptz := NULL;
  v_current_email text := '';
  v_registered_at timestamptz := now_ts;
  credit_state jsonb;
  v_daily_rate integer := 1;
  v_monthly_max_credits integer := v_days_in_month;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
  v_effective_monthly_used integer := 0;
  has_usage_reset_date boolean := false;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  cycle_start timestamptz;
  is_ocr boolean := false;
  is_community_log boolean := false;
  is_ledger_counted boolean := false;
  reset_logged_after boolean := false;
  c_day text;
  c_month text;
  g_day text;
  g_month text;
  v_orig_month text;
  v_active_key public.ocr_anti_abuse_config%ROWTYPE;
  v_active_hash text := NULL;
  v_retiring_rec record;
  v_retiring_hash text;
  v_binding_row public.ocr_ledger_request_bindings%ROWTYPE;
  v_binding_matches_current boolean := false;
  v_lock_keys text[] := ARRAY[]::text[];
  v_lock_key text;
  v_target_hash text := NULL;
  v_target_ledger_row public.ocr_identity_credit_ledger%ROWTYPE;
  v_curr_ledger_result jsonb;
  v_curr_ledger_found boolean := false;
  v_curr_ledger_start_day integer := NULL;
  v_curr_ledger_consumed integer := NULL;
  restored_daily_used integer := 0;
  restored_monthly_used integer := 0;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'auth_required', 'error_code', 'auth_required');
  END IF;

  IF allowed_scope NOT IN ('all', 'ocr_only', 'ai_only') THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_scope', 'error_code', 'invalid_scope');
  END IF;

  IF clean_req_id IS NULL
     OR char_length(clean_req_id) < 3
     OR char_length(clean_req_id) > 128
     OR clean_req_id !~ '^[A-Za-z0-9._:-]+$' THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_request', 'error_code', 'invalid_request');
  END IF;

  IF clean_expected_digest IS NOT NULL AND char_length(clean_expected_digest) > 256 THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_payload_digest', 'error_code', 'invalid_payload_digest');
  END IF;

  IF raw_requested_feature IS NOT NULL THEN
    requested_feature := CASE
      WHEN raw_requested_feature IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
      WHEN raw_requested_feature IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
      WHEN raw_requested_feature IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
      WHEN raw_requested_feature IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
      WHEN raw_requested_feature IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
      WHEN raw_requested_feature IN ('FUTURE_AI', 'AI_FUTURE', 'AI_GENERAL', 'AI_FEATURE') THEN 'FUTURE_AI'
      ELSE NULL
    END;
    IF requested_feature IS NULL THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_feature', 'error_code', 'invalid_feature');
    END IF;

    IF allowed_scope = 'ai_only' AND requested_feature = 'OCR_SCAN' THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'ocr_refund_server_only', 'error_code', 'ocr_refund_server_only');
    END IF;

    IF allowed_scope = 'ocr_only' AND requested_feature <> 'OCR_SCAN' THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'feature_scope_mismatch', 'error_code', 'feature_scope_mismatch');
    END IF;
  END IF;

  IF to_regclass('public.feature_usage_logs') IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'tables_missing', 'error_code', 'tables_missing');
  END IF;

  -- Lock order step 1: bf_usage ALWAYS before bf_ocr_anti_abuse_key, bf_ocr_ledger, bf_ocr_global / bf_ai_global
  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;

  IF auth.uid() = uid THEN
    prof_row := public.ensure_current_user_profile(NULL);
    caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';
  ELSE
    SELECT * INTO prof_row
    FROM public.profiles
    WHERE id = uid;
    caller_is_admin := upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';
  END IF;

  SELECT u.created_at, lower(btrim(COALESCE(u.email, '')))
  INTO auth_created_at, v_current_email
  FROM auth.users u
  WHERE u.id = uid;

  v_registered_at := LEAST(
    COALESCE(auth_created_at, prof_row.created_at, now_ts),
    COALESCE(prof_row.created_at, auth_created_at, now_ts)
  );

  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    SELECT * INTO stats_row
    FROM public.usage_stats
    WHERE user_id = uid
    FOR UPDATE;
  END IF;

  SELECT * INTO log_row
  FROM public.feature_usage_logs
  WHERE user_id = uid
    AND request_id = clean_req_id
  FOR UPDATE;

  IF log_row.id IS NULL THEN
    IF auth_created_at IS NULL THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'account_deleted', 'error_code', 'account_deleted');
    END IF;
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'not_found',
      'error_code', 'not_found',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF COALESCE(log_row.status, 'completed') = 'refunded' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'already_refunded',
      'error_code', 'already_refunded',
      'request_id', clean_req_id,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF COALESCE(log_row.status, 'completed') <> 'completed' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'not_refundable_status',
      'error_code', 'not_refundable_status',
      'status', log_row.status,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  log_feature := CASE
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('FUTURE_AI', 'AI_FUTURE', 'AI_GENERAL', 'AI_FEATURE') THEN 'FUTURE_AI'
    ELSE NULL
  END;

  IF log_feature IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'invalid_original_feature',
      'error_code', 'invalid_original_feature',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF allowed_scope = 'ai_only' AND log_feature = 'OCR_SCAN' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'ocr_refund_server_only',
      'error_code', 'ocr_refund_server_only',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF allowed_scope = 'ocr_only' AND log_feature <> 'OCR_SCAN' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'feature_scope_mismatch',
      'error_code', 'feature_scope_mismatch',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF requested_feature IS NOT NULL AND requested_feature <> log_feature THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'feature_mismatch',
      'error_code', 'feature_mismatch',
      'original_feature', log_feature,
      'requested_feature', requested_feature,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  is_ocr := (log_feature = 'OCR_SCAN');

  -- Mandatory 64-char lowercase SHA-256 hex digest verification for OCR_SCAN (020a)
  IF is_ocr THEN
    IF clean_expected_digest IS NULL THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'missing_payload_digest',
        'error_code', 'missing_payload_digest',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;

    IF clean_expected_digest !~ '^[a-f0-9]{64}$' THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'invalid_payload_digest',
        'error_code', 'invalid_payload_digest',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;

    stored_payload_digest := NULLIF(btrim(COALESCE(log_row.metadata ->> 'payload_digest', '')), '');
    IF stored_payload_digest IS DISTINCT FROM clean_expected_digest THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'payload_digest_mismatch',
        'error_code', 'payload_digest_mismatch',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;
  ELSIF clean_expected_digest IS NOT NULL THEN
    stored_payload_digest := NULLIF(btrim(COALESCE(log_row.metadata ->> 'payload_digest', '')), '');
    IF stored_payload_digest IS DISTINCT FROM clean_expected_digest THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'payload_digest_mismatch',
        'error_code', 'payload_digest_mismatch',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;
  END IF;

  is_community_log := (
    COALESCE(log_row.metadata ->> 'free_community_mode', 'false') = 'true'
    OR COALESCE(log_row.metadata ->> 'community_counted', 'false') = 'true'
  );

  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.admin_audit_logs a
      WHERE a.target_user_id = uid
        AND a.created_at > log_row.created_at
        AND (
          a.action = 'USAGE_RESET'
          OR (is_ocr AND a.action = 'OCR_USAGE_RESET')
          OR (NOT is_ocr AND a.action = 'AI_USAGE_RESET')
        )
    ) INTO reset_logged_after;

    IF reset_logged_after THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'counter_reset_after_request',
        'error_code', 'counter_reset_after_request',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;
  END IF;

  log_period := COALESCE(
    NULLIF(btrim(COALESCE(log_row.usage_period, '')), ''),
    NULLIF(btrim(COALESCE(log_row.metadata ->> 'usage_period', '')), '')
  );

  -- Branch 1: Community Mode refund
  IF is_community_log THEN
    c_day := NULLIF(btrim(COALESCE(log_row.metadata ->> 'community_utc_day', '')), '');
    c_month := NULLIF(btrim(COALESCE(log_row.metadata ->> 'community_utc_month', '')), '');
    g_day := NULLIF(btrim(COALESCE(log_row.metadata ->> 'global_utc_day', '')), '');
    g_month := NULLIF(btrim(COALESCE(log_row.metadata ->> 'global_utc_month', '')), '');

    IF is_ocr THEN
      -- Account deletion during in-flight OCR: never decrement any identity ledger
      IF auth_created_at IS NULL THEN
        RETURN jsonb_build_object(
          'refunded', false,
          'reason', 'account_deleted',
          'error_code', 'account_deleted'
        );
      END IF;

      is_ledger_counted := (COALESCE(log_row.metadata ->> 'ocr_ledger_counted', 'false') = 'true');

      IF is_ledger_counted THEN
        v_orig_month := COALESCE(
          NULLIF(btrim(COALESCE(log_row.metadata ->> 'ocr_ledger_utc_month', '')), ''),
          c_month
        );

        IF v_orig_month IS NULL OR public.bf_ocr_days_in_utc_month(v_orig_month) <= 0 THEN
          RETURN jsonb_build_object(
            'refunded', false,
            'reason', 'ocr_ledger_unavailable',
            'error_code', 'ocr_ledger_invalid_month'
          );
        END IF;

        -- Past-month refund after physical retention expiration: do NOT recreate expired history
        IF v_orig_month < v_current_utc_month
           AND now_ts >= public.bf_ocr_utc_month_expires_at(v_orig_month) THEN
          RETURN jsonb_build_object(
            'refunded', false,
            'reason', 'ocr_ledger_month_expired',
            'error_code', 'ocr_ledger_month_expired',
            'original_usage_period', log_period
          );
        END IF;

        IF to_regclass('public.ocr_anti_abuse_config') IS NULL
           OR to_regclass('public.ocr_identity_credit_ledger') IS NULL
           OR to_regclass('public.ocr_ledger_request_bindings') IS NULL
           OR to_regprocedure('public.bf_compute_ocr_identity_hmac(text, text)') IS NULL
           OR to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NULL THEN
          RETURN jsonb_build_object(
            'refunded', false,
            'reason', 'ocr_ledger_unavailable',
            'error_code', 'ocr_ledger_unavailable'
          );
        END IF;

        -- Lock order step 2: bf_ocr_anti_abuse_key (SHARED)
        PERFORM pg_advisory_xact_lock_shared(hashtext('bf_ocr_anti_abuse_key'), 1);

        SELECT * INTO v_active_key
        FROM public.ocr_anti_abuse_config
        WHERE status = 'active'
        LIMIT 1;

        IF v_active_key.key_version IS NULL OR v_active_key.hmac_secret IS NULL THEN
          RETURN jsonb_build_object(
            'refunded', false,
            'reason', 'ocr_ledger_unavailable',
            'error_code', 'ocr_invalid_configuration'
          );
        END IF;

        SELECT * INTO v_binding_row
        FROM public.ocr_ledger_request_bindings
        WHERE user_id = uid
          AND request_id = clean_req_id;

        IF v_current_email <> '' THEN
          v_active_hash := public.bf_compute_ocr_identity_hmac(v_active_key.hmac_secret, v_current_email);
          v_lock_keys := array_append(v_lock_keys, v_active_hash);

          IF v_binding_row.identity_hash IS NOT NULL AND v_binding_row.identity_hash = v_active_hash THEN
            v_binding_matches_current := true;
          END IF;

          FOR v_retiring_rec IN
            SELECT key_version, hmac_secret
            FROM public.ocr_anti_abuse_config
            WHERE status = 'retiring'
              AND hmac_secret IS NOT NULL
            ORDER BY key_version ASC
          LOOP
            v_retiring_hash := public.bf_compute_ocr_identity_hmac(v_retiring_rec.hmac_secret, v_current_email);
            v_lock_keys := array_append(v_lock_keys, v_retiring_hash);
            IF v_binding_row.identity_hash IS NOT NULL AND v_binding_row.identity_hash = v_retiring_hash THEN
              v_binding_matches_current := true;
            END IF;
          END LOOP;
        END IF;

        IF v_binding_row.identity_hash IS NOT NULL THEN
          v_lock_keys := array_append(v_lock_keys, v_binding_row.identity_hash);
        END IF;

        -- Lock order step 3: bf_ocr_ledger for v_orig_month in strictly sorted hash order
        FOR v_lock_key IN
          SELECT DISTINCT k
          FROM unnest(v_lock_keys) AS k
          ORDER BY k ASC
        LOOP
          PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_ledger'), hashtext(v_lock_key || ':' || v_orig_month));
        END LOOP;

        IF v_binding_row.identity_hash IS NOT NULL THEN
          IF v_binding_row.utc_month IS DISTINCT FROM v_orig_month THEN
            RETURN jsonb_build_object(
              'refunded', false,
              'reason', 'ocr_ledger_identity_mismatch',
              'error_code', 'ocr_ledger_identity_mismatch'
            );
          END IF;

          IF v_binding_matches_current THEN
            -- Same email (possibly key rotated): migrate retiring row cleanly, then target active hash
            PERFORM public.bf_resolve_ocr_identity_ledger_for_month(uid, v_orig_month);
            v_target_hash := v_active_hash;
          ELSE
            -- Email changed between consume and refund: target ONLY the original bound identity hash
            v_target_hash := v_binding_row.identity_hash;
          END IF;
        ELSE
          -- Legacy pre-023 Migration 022 log without binding row
          IF v_current_email = '' OR v_active_hash IS NULL THEN
            RETURN jsonb_build_object(
              'refunded', false,
              'reason', 'ocr_ledger_unavailable',
              'error_code', 'ocr_auth_email_missing'
            );
          END IF;
          PERFORM public.bf_resolve_ocr_identity_ledger_for_month(uid, v_orig_month);
          v_target_hash := v_active_hash;
        END IF;

        SELECT * INTO v_target_ledger_row
        FROM public.ocr_identity_credit_ledger
        WHERE identity_hash = v_target_hash
          AND utc_month = v_orig_month
        FOR UPDATE;

        IF v_target_ledger_row.identity_hash IS NULL THEN
          IF v_binding_row.identity_hash IS NOT NULL AND NOT v_binding_matches_current THEN
            -- Key rotated AND email changed after consumption (original email unrecoverable by GDPR design)
            RETURN jsonb_build_object(
              'refunded', false,
              'reason', 'ocr_ledger_identity_mismatch',
              'error_code', 'ocr_ledger_identity_mismatch'
            );
          ELSIF v_orig_month < v_current_utc_month THEN
            RETURN jsonb_build_object(
              'refunded', false,
              'reason', 'ocr_ledger_month_expired',
              'error_code', 'ocr_ledger_month_expired',
              'original_usage_period', log_period
            );
          ELSE
            RETURN jsonb_build_object(
              'refunded', false,
              'reason', 'ocr_ledger_unavailable',
              'error_code', 'ocr_ledger_row_missing'
            );
          END IF;
        END IF;

        IF v_target_ledger_row.consumed_count <= 0 THEN
          RETURN jsonb_build_object(
            'refunded', false,
            'reason', 'counter_already_zero',
            'error_code', 'ocr_ledger_counter_zero'
          );
        END IF;
      END IF;
    END IF;

    -- All validations succeeded: perform ALL state changes atomically
    UPDATE public.feature_usage_logs
    SET
      status = 'refunded',
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'status', 'refunded',
        'refund_reason', COALESCE(NULLIF(left(btrim(COALESCE(p_reason, '')), 500), ''), 'execution_failed'),
        'refunded_at', now_ts,
        'refund_authority', CASE WHEN auth.role() = 'service_role' THEN 'server' ELSE 'ai_client' END
      )
    WHERE id = log_row.id
      AND user_id = uid
      AND COALESCE(status, 'completed') = 'completed'
    RETURNING * INTO log_row;

    IF log_row.id IS NULL THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'already_refunded',
        'error_code', 'already_refunded',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;

    IF is_ocr THEN
      v_daily_rate := 1;
      v_monthly_max_credits := v_days_in_month;

      IF is_ledger_counted THEN
        UPDATE public.ocr_identity_credit_ledger
        SET
          consumed_count = GREATEST(0, consumed_count - 1),
          updated_at = now_ts
        WHERE identity_hash = v_target_hash
          AND utc_month = v_orig_month
          AND consumed_count > 0;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'OCR_LEDGER_REFUND_FAILED' USING ERRCODE = '55000';
        END IF;

        -- Immediate data minimization: remove consumed binding once refunded
        DELETE FROM public.ocr_ledger_request_bindings
        WHERE user_id = uid
          AND request_id = clean_req_id;
      END IF;

      IF COALESCE(log_row.metadata ->> 'community_counted', 'false') = 'true' THEN
        IF to_regclass('public.community_ocr_daily_usage') IS NOT NULL AND c_day IS NOT NULL THEN
          UPDATE public.community_ocr_daily_usage
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE user_id = uid AND utc_day = c_day;
        END IF;

        IF to_regclass('public.community_ocr_monthly_usage') IS NOT NULL AND c_month IS NOT NULL THEN
          UPDATE public.community_ocr_monthly_usage
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE user_id = uid AND utc_month = c_month;
        END IF;
      END IF;

      SELECT COALESCE(used_count, 0) INTO restored_daily_used
      FROM public.community_ocr_daily_usage
      WHERE user_id = uid AND utc_day = to_char(v_utc_today, 'YYYY-MM-DD');
      restored_daily_used := GREATEST(0, COALESCE(restored_daily_used, 0));

      SELECT COALESCE(used_count, 0) INTO restored_monthly_used
      FROM public.community_ocr_monthly_usage
      WHERE user_id = uid AND utc_month = v_current_utc_month;
      restored_monthly_used := GREATEST(0, COALESCE(restored_monthly_used, 0));

      v_effective_monthly_used := restored_monthly_used;

      IF NOT caller_is_admin AND to_regprocedure('public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)') IS NOT NULL
         AND to_regprocedure('public.bf_compute_effective_ocr_credit_state(timestamptz, timestamptz, integer, boolean, integer, integer)') IS NOT NULL THEN
        -- If v_orig_month < v_current_utc_month, strictly ascending month order preserved
        -- Must run BEFORE acquiring bf_ocr_global (lock order step 3 -> step 4).
        v_curr_ledger_result := public.bf_resolve_ocr_identity_ledger_for_month(uid, v_current_utc_month);
        IF COALESCE((v_curr_ledger_result ->> 'ok')::boolean, false) THEN
          v_curr_ledger_found := COALESCE((v_curr_ledger_result ->> 'found')::boolean, false);
          IF v_curr_ledger_found THEN
            v_curr_ledger_start_day := (v_curr_ledger_result ->> 'eligible_start_day')::integer;
            v_curr_ledger_consumed := (v_curr_ledger_result ->> 'consumed_count')::integer;
          END IF;

          credit_state := public.bf_compute_effective_ocr_credit_state(
            v_registered_at,
            now_ts,
            restored_monthly_used,
            v_curr_ledger_found,
            v_curr_ledger_start_day,
            v_curr_ledger_consumed
          );

          IF COALESCE((credit_state ->> 'ok')::boolean, false) THEN
            v_earned_credits := (credit_state ->> 'earned_credits')::integer;
            v_effective_monthly_used := (credit_state ->> 'used_credits')::integer;
            v_available_credits := (credit_state ->> 'available_credits')::integer;
          ELSE
            credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, restored_monthly_used);
            v_earned_credits := (credit_state ->> 'earned_credits')::integer;
            v_available_credits := (credit_state ->> 'available_credits')::integer;
          END IF;
        ELSE
          credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, restored_monthly_used);
          v_earned_credits := (credit_state ->> 'earned_credits')::integer;
          v_available_credits := (credit_state ->> 'available_credits')::integer;
        END IF;
      ELSE
        credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, restored_monthly_used);
        v_earned_credits := (credit_state ->> 'earned_credits')::integer;
        v_available_credits := (credit_state ->> 'available_credits')::integer;
      END IF;

      IF COALESCE(log_row.metadata ->> 'global_counted', 'false') = 'true'
         AND to_regclass('public.ocr_global_usage_counters') IS NOT NULL THEN
        -- Lock order step 4: bf_ocr_global (strictly after all bf_ocr_ledger locks)
        PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_global'), 1);
        IF g_day IS NOT NULL THEN
          UPDATE public.ocr_global_usage_counters
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE bucket_type = 'daily' AND bucket_key = g_day;
        END IF;
        IF g_month IS NOT NULL THEN
          UPDATE public.ocr_global_usage_counters
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE bucket_type = 'monthly' AND bucket_key = g_month;
        END IF;
      END IF;
    ELSE
      -- AI Community refund branch (COMPLETELY UNCHANGED from Migration 020a)
      v_daily_rate := GREATEST(1, COALESCE(cfg_row.community_ai_daily_limit, 2));
      v_monthly_max_credits := v_days_in_month * v_daily_rate;

      IF COALESCE(log_row.metadata ->> 'community_counted', 'false') = 'true' THEN
        IF to_regclass('public.community_ai_daily_usage') IS NOT NULL AND c_day IS NOT NULL THEN
          UPDATE public.community_ai_daily_usage
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE user_id = uid AND utc_day = c_day;
        END IF;

        IF to_regclass('public.community_ai_monthly_usage') IS NOT NULL AND c_month IS NOT NULL THEN
          UPDATE public.community_ai_monthly_usage
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE user_id = uid AND utc_month = c_month;
        END IF;
      END IF;

      IF COALESCE(log_row.metadata ->> 'global_counted', 'false') = 'true'
         AND to_regclass('public.ai_global_usage_counters') IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('bf_ai_global'), 1);
        IF g_day IS NOT NULL THEN
          UPDATE public.ai_global_usage_counters
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE bucket_type = 'daily' AND bucket_key = g_day;
        END IF;
        IF g_month IS NOT NULL THEN
          UPDATE public.ai_global_usage_counters
          SET used_count = GREATEST(0, used_count - 1), updated_at = now_ts
          WHERE bucket_type = 'monthly' AND bucket_key = g_month;
        END IF;
      END IF;

      IF to_regclass('public.community_ai_daily_usage') IS NOT NULL THEN
        SELECT COALESCE(used_count, 0) INTO restored_daily_used
        FROM public.community_ai_daily_usage
        WHERE user_id = uid AND utc_day = to_char(v_utc_today, 'YYYY-MM-DD');
      END IF;
      restored_daily_used := GREATEST(0, COALESCE(restored_daily_used, 0));

      IF to_regclass('public.community_ai_monthly_usage') IS NOT NULL THEN
        SELECT COALESCE(used_count, 0) INTO restored_monthly_used
        FROM public.community_ai_monthly_usage
        WHERE user_id = uid AND utc_month = v_current_utc_month;
      END IF;
      restored_monthly_used := GREATEST(0, COALESCE(restored_monthly_used, 0));
      v_effective_monthly_used := restored_monthly_used;

      credit_state := public.bf_compute_community_ai_credit_state(
        v_registered_at,
        now_ts,
        restored_monthly_used,
        v_daily_rate
      );
      v_earned_credits := (credit_state ->> 'earned_credits')::integer;
      v_available_credits := (credit_state ->> 'available_credits')::integer;
    END IF;

    RETURN jsonb_build_object(
      'refunded', true,
      'free_community_mode', true,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', v_daily_rate,
      'request_id', clean_req_id,
      'feature_name', log_feature,
      'original_usage_period', log_period,
      'refunded_utc_day', c_day,
      'refunded_utc_month', c_month,
      'daily_used', restored_daily_used,
      'monthly_used', v_effective_monthly_used,
      'monthly_limit', CASE WHEN caller_is_admin THEN NULL ELSE v_monthly_max_credits END,
      'monthly_remaining', CASE WHEN caller_is_admin THEN NULL ELSE v_available_credits END,
      'earned_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_earned_credits END,
      'used_credits', v_effective_monthly_used,
      'available_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_available_credits END,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  -- Branch 2: Commercial subscription period-verified refund (Migration 012/020a semantics)
  IF to_regclass('public.usage_stats') IS NULL OR stats_row.user_id IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'usage_stats_not_found');
  END IF;

  effective_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF effective_plan = 'PRO' THEN
    effective_plan := 'PLUS';
  ELSIF effective_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    effective_plan := 'BASIC';
  END IF;

  IF effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usage_stats'
      AND column_name = 'usage_reset_date'
  ) INTO has_usage_reset_date;

  default_reset_ts := CASE
    WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
    ELSE now_ts + interval '1 month'
  END;

  IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
    UPDATE public.usage_stats
    SET usage_reset_date = default_reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  IF effective_plan = 'TRIAL' THEN
    IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
      UPDATE public.usage_stats
      SET usage_reset_date = prof_row.trial_end
      WHERE user_id = uid
      RETURNING * INTO stats_row;
    END IF;
  ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
    months_ahead := 1;
    reset_ts := stats_row.usage_reset_date + interval '1 month';
    WHILE reset_ts <= now_ts LOOP
      months_ahead := months_ahead + 1;
      reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
    END LOOP;

    UPDATE public.usage_stats
    SET
      ocr_used = 0,
      ai_requests_used = 0,
      usage_reset_date = reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  current_period := public.bf_resolve_usage_period(
    effective_plan,
    prof_row.trial_start,
    prof_row.trial_end,
    CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
    now_ts
  );

  IF log_period IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'missing_original_usage_period',
      'current_usage_period', current_period,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF log_period IS DISTINCT FROM current_period THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'usage_period_mismatch',
      'original_usage_period', log_period,
      'current_usage_period', current_period,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL THEN
    cycle_start := CASE
      WHEN effective_plan = 'TRIAL' THEN COALESCE(prof_row.trial_start, stats_row.usage_reset_date - interval '7 days')
      ELSE stats_row.usage_reset_date - interval '1 month'
    END;

    IF log_row.created_at < cycle_start OR log_row.created_at >= stats_row.usage_reset_date THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'usage_period_mismatch',
        'original_usage_period', log_period,
        'current_usage_period', current_period,
        'usage_stats', to_jsonb(stats_row)
      );
    END IF;
  END IF;

  IF (is_ocr AND COALESCE(stats_row.ocr_used, 0) <= 0)
     OR (NOT is_ocr AND COALESCE(stats_row.ai_requests_used, 0) <= 0) THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'counter_already_zero',
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  UPDATE public.feature_usage_logs
  SET
    status = 'refunded',
    metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
      'status', 'refunded',
      'refund_reason', COALESCE(NULLIF(left(btrim(COALESCE(p_reason, '')), 500), ''), 'execution_failed'),
      'refunded_at', now_ts,
      'refunded_in_period', current_period,
      'refund_authority', CASE WHEN auth.role() = 'service_role' THEN 'server' ELSE 'ai_client' END
    )
  WHERE id = log_row.id
    AND user_id = uid
    AND COALESCE(status, 'completed') = 'completed'
  RETURNING * INTO log_row;

  IF log_row.id IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'already_refunded',
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF is_ocr THEN
    UPDATE public.usage_stats
    SET ocr_used = GREATEST(0, COALESCE(ocr_used, 0) - 1)
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  ELSE
    UPDATE public.usage_stats
    SET ai_requests_used = GREATEST(0, COALESCE(ai_requests_used, 0) - 1)
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  RETURN jsonb_build_object(
    'refunded', true,
    'free_community_mode', false,
    'request_id', clean_req_id,
    'feature_name', log_feature,
    'original_usage_period', log_period,
    'current_usage_period', current_period,
    'usage_stats', to_jsonb(stats_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_execute_feature_usage_refund(uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- [atomic-cutover] removed inner COMMIT; from 023_ocr_anti_abuse_refund_integration.sql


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
