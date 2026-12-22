-- ============================================================================
-- Migration 020a: Prepare Secure Feature Usage Refund RPCs (Additive Phase)
-- ============================================================================
-- Part 1 of 2 of the split Migration 020 deployment sequence.
--
-- Purpose:
--   Add the new hardened refund functions WITHOUT modifying or revoking
--   existing `authenticated` access to legacy public.refund_feature_usage().
--   This allows deploying the Edge Function, Cloudflare Worker, Express API,
--   and frontend BEFORE revoking legacy client access in Migration 020b.
--
-- Objects created/updated:
--   1. public.bf_execute_feature_usage_refund(uuid, text, text, text, text, text)
--        Internal helper preserving exact Migration 016 accounting, idempotency,
--        advisory lock ordering (bf_usage -> bf_ocr_global / bf_ai_global),
--        cross-month bucket restoration, admin-reset guard, and commercial
--        usage_stats semantics.
--        HARDENING: For OCR_SCAN refunds, `p_expected_payload_digest` is now
--        MANDATORY and MUST be a valid 64-character lowercase SHA-256 hex
--        string matching `feature_usage_logs.metadata->>'payload_digest'`.
--        Passing NULL/empty/malformed digest for OCR_SCAN is rejected so no
--        caller (including service_role) can bypass digest verification.
--        AI refund behavior (non-OCR features) is unchanged.
--        Execution is REVOKED from PUBLIC, anon, authenticated, and service_role.
--   2. public.service_refund_feature_usage(uuid, text, text, text, text)
--        Strictly `service_role` only. Used by trusted backend callers
--        (supabase/functions/refund-ocr-usage for Cloudflare Worker, and
--        server/routes.ts for Express API).
--   3. public.refund_ai_feature_usage(text, text, text)
--        Narrowly scoped user-callable RPC for existing client-side AI features
--        ONLY (AI_CHAT, AI_MONTHLY_REVIEW, AI_ANALYSIS, INVENTORY_AI, FUTURE_AI).
--        Explicitly rejects OCR_SCAN on BOTH requested feature and stored log
--        feature so OCR refunds remain strictly server-authoritative.
--
-- Explicitly NOT changed in 020a:
--   - public.refund_feature_usage(text, text, text) and its existing GRANTs
--     are left intact here for backward compatibility during rollout.
--     Revocation happens in Migration 020b AFTER backend/frontend rollout.
--
-- Safety:
--   - Does NOT modify historical migrations.
--   - Does NOT reset or mutate existing usage counters or financial data.
--   - Does NOT change OCR/AI credit formulas or global limits (100/day, 2000/month).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Internal Refund Execution Helper (NOT directly callable by any API role)
-- ============================================================================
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
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
  effective_plan text := 'BASIC';
  caller_is_admin boolean := false;
  auth_created_at timestamptz := NULL;
  v_registered_at timestamptz := now_ts;
  credit_state jsonb;
  v_daily_rate integer := 1;
  v_monthly_max_credits integer := v_days_in_month;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
  has_usage_reset_date boolean := false;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  cycle_start timestamptz;
  is_ocr boolean := false;
  is_community_log boolean := false;
  reset_logged_after boolean := false;
  c_day text;
  c_month text;
  g_day text;
  g_month text;
  restored_daily_used integer := 0;
  restored_monthly_used integer := 0;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'auth_required');
  END IF;

  IF allowed_scope NOT IN ('all', 'ocr_only', 'ai_only') THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_scope');
  END IF;

  IF clean_req_id IS NULL
     OR char_length(clean_req_id) < 3
     OR char_length(clean_req_id) > 128
     OR clean_req_id !~ '^[A-Za-z0-9._:-]+$' THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_request');
  END IF;

  IF clean_expected_digest IS NOT NULL AND char_length(clean_expected_digest) > 256 THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_payload_digest');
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
      RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_feature');
    END IF;

    IF allowed_scope = 'ai_only' AND requested_feature = 'OCR_SCAN' THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'ocr_refund_server_only');
    END IF;

    IF allowed_scope = 'ocr_only' AND requested_feature <> 'OCR_SCAN' THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'feature_scope_mismatch');
    END IF;
  END IF;

  IF to_regclass('public.feature_usage_logs') IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'tables_missing');
  END IF;

  -- Preserve strict global advisory lock ordering: bf_usage ALWAYS before bf_ocr_global / bf_ai_global
  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;

  -- Load profile directly by target uid so service_role calls (where auth.uid() is NULL) work safely
  IF auth.uid() = uid THEN
    prof_row := public.ensure_current_user_profile(NULL);
    caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';
  ELSE
    SELECT * INTO prof_row
    FROM public.profiles
    WHERE id = uid;
    caller_is_admin := upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';
  END IF;

  SELECT u.created_at INTO auth_created_at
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
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'not_found',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF COALESCE(log_row.status, 'completed') = 'refunded' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'already_refunded',
      'request_id', clean_req_id,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF COALESCE(log_row.status, 'completed') <> 'completed' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'not_refundable_status',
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
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  -- Enforce scope against the authoritative STORED feature type (prevents spoofing p_feature_name)
  IF allowed_scope = 'ai_only' AND log_feature = 'OCR_SCAN' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'ocr_refund_server_only',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF allowed_scope = 'ocr_only' AND log_feature <> 'OCR_SCAN' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'feature_scope_mismatch',
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  IF requested_feature IS NOT NULL AND requested_feature <> log_feature THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'feature_mismatch',
      'original_feature', log_feature,
      'requested_feature', requested_feature,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  is_ocr := (log_feature = 'OCR_SCAN');

  -- OCR refunds MUST provide a valid 64-char lowercase SHA-256 hex digest matching
  -- the reserved feature_usage_logs entry. Passing NULL cannot bypass verification.
  -- AI refunds remain unchanged (digest only checked when explicitly supplied).
  IF is_ocr THEN
    IF clean_expected_digest IS NULL THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'missing_payload_digest',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;

    IF clean_expected_digest !~ '^[a-f0-9]{64}$' THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'invalid_payload_digest',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;

    stored_payload_digest := NULLIF(btrim(COALESCE(log_row.metadata ->> 'payload_digest', '')), '');
    IF stored_payload_digest IS DISTINCT FROM clean_expected_digest THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'payload_digest_mismatch',
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;
  ELSIF clean_expected_digest IS NOT NULL THEN
    stored_payload_digest := NULLIF(btrim(COALESCE(log_row.metadata ->> 'payload_digest', '')), '');
    IF stored_payload_digest IS DISTINCT FROM clean_expected_digest THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'payload_digest_mismatch',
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
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;
  END IF;

  log_period := COALESCE(
    NULLIF(btrim(COALESCE(log_row.usage_period, '')), ''),
    NULLIF(btrim(COALESCE(log_row.metadata ->> 'usage_period', '')), '')
  );

  -- Branch 1: Community Mode refund (restores ONLY exact original UTC day/month & global day/month buckets)
  IF is_community_log THEN
    c_day := NULLIF(btrim(COALESCE(log_row.metadata ->> 'community_utc_day', '')), '');
    c_month := NULLIF(btrim(COALESCE(log_row.metadata ->> 'community_utc_month', '')), '');
    g_day := NULLIF(btrim(COALESCE(log_row.metadata ->> 'global_utc_day', '')), '');
    g_month := NULLIF(btrim(COALESCE(log_row.metadata ->> 'global_utc_month', '')), '');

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
        'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
      );
    END IF;

    IF is_ocr THEN
      v_daily_rate := 1;
      v_monthly_max_credits := v_days_in_month;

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

      IF COALESCE(log_row.metadata ->> 'global_counted', 'false') = 'true'
         AND to_regclass('public.ocr_global_usage_counters') IS NOT NULL THEN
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

      SELECT COALESCE(used_count, 0) INTO restored_daily_used
      FROM public.community_ocr_daily_usage
      WHERE user_id = uid AND utc_day = to_char(v_utc_today, 'YYYY-MM-DD');
      restored_daily_used := GREATEST(0, COALESCE(restored_daily_used, 0));

      SELECT COALESCE(used_count, 0) INTO restored_monthly_used
      FROM public.community_ocr_monthly_usage
      WHERE user_id = uid AND utc_month = to_char(v_utc_today, 'YYYY-MM');
      restored_monthly_used := GREATEST(0, COALESCE(restored_monthly_used, 0));

      credit_state := public.bf_compute_community_ocr_credit_state(
        v_registered_at,
        now_ts,
        restored_monthly_used
      );
    ELSE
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
        WHERE user_id = uid AND utc_month = to_char(v_utc_today, 'YYYY-MM');
      END IF;
      restored_monthly_used := GREATEST(0, COALESCE(restored_monthly_used, 0));

      credit_state := public.bf_compute_community_ai_credit_state(
        v_registered_at,
        now_ts,
        restored_monthly_used,
        v_daily_rate
      );
    END IF;

    v_earned_credits := (credit_state ->> 'earned_credits')::integer;
    v_available_credits := (credit_state ->> 'available_credits')::integer;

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
      'monthly_used', restored_monthly_used,
      'monthly_limit', CASE WHEN caller_is_admin THEN NULL ELSE v_monthly_max_credits END,
      'monthly_remaining', CASE WHEN caller_is_admin THEN NULL ELSE v_available_credits END,
      'earned_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_earned_credits END,
      'used_credits', restored_monthly_used,
      'available_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_available_credits END,
      'monthly_max_credits', v_monthly_max_credits,
      'days_in_month', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'usage_stats', CASE WHEN stats_row.user_id IS NOT NULL THEN to_jsonb(stats_row) ELSE NULL END
    );
  END IF;

  -- Branch 2: Commercial subscription period-verified refund (Migration 012 semantics)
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

-- ============================================================================
-- 2. Trusted Backend Refund RPC (service_role ONLY)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.service_refund_feature_usage(
  p_target_user_id uuid,
  p_request_id text,
  p_reason text DEFAULT NULL,
  p_feature_name text DEFAULT NULL,
  p_expected_payload_digest text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'target_user_required');
  END IF;

  RETURN public.bf_execute_feature_usage_refund(
    p_target_user_id,
    p_request_id,
    p_reason,
    p_feature_name,
    'all',
    p_expected_payload_digest
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_refund_feature_usage(uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_refund_feature_usage(uuid, text, text, text, text)
  TO service_role;

-- ============================================================================
-- 3. Scoped AI-Only Refund RPC (preserves client-side AI refund compatibility;
--    STRICTLY rejects OCR_SCAN on both input and stored feature_usage_logs row)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.refund_ai_feature_usage(
  p_request_id text,
  p_reason text DEFAULT NULL,
  p_feature_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'auth_required');
  END IF;

  RETURN public.bf_execute_feature_usage_refund(
    v_uid,
    p_request_id,
    p_reason,
    p_feature_name,
    'ai_only',
    NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refund_ai_feature_usage(text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_ai_feature_usage(text, text, text)
  TO authenticated, service_role;

COMMIT;
