-- Migration 017: Fix PostgreSQL 100-argument limit in public.get_current_user_entitlements()
--
-- Root cause:
-- Migration 016 built the authenticated JSONB response in a single jsonb_build_object(...)
-- call containing 54 key-value pairs (108 arguments), exceeding PostgreSQL's hard
-- FUNC_MAX_ARGS limit of 100 arguments:
--   ERROR: cannot pass more than 100 arguments to a function (SQLSTATE 54023)
--
-- Fix:
-- Replace public.get_current_user_entitlements() using concatenated jsonb_build_object(...)
-- calls (`||`), keeping every single response key, value, calculation, advisory lock,
-- security setting, and privilege identical to Migration 016.
-- Also splits the unauthenticated branch (previously 90 args) for safe headroom.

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
  community_ai_daily_used integer := 0;
  community_ai_monthly_used integer := 0;
  auth_created_at timestamptz := NULL;
  v_registered_at timestamptz := now_ts;
  credit_state jsonb;
  v_earned_credits integer := 0;
  v_available_credits integer := 0;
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
      'runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ocr_limits_valid),
      'ai_runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ai_limits_valid),
      'ocr_used', 0,
      'ai_requests_used', 0,
      'ocr_limit', 0,
      'ai_limit', 0
    );
  END IF;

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

  credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, community_monthly_used);
  v_earned_credits := (credit_state ->> 'earned_credits')::integer;
  v_available_credits := (credit_state ->> 'available_credits')::integer;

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

  IF ocr_emergency_stop THEN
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

  -- Split across concatenated jsonb_build_object(...) calls to stay safely below
  -- PostgreSQL's 100-argument function limit (previously 54 pairs = 108 args).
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
    'community_ocr_monthly_used', community_monthly_used,
    'earned_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_earned_credits END,
    'used_credits', community_monthly_used,
    'available_credits', CASE WHEN caller_is_admin THEN NULL ELSE v_available_credits END,
    'monthly_max_credits', v_days_in_month,
    'days_in_month', v_days_in_month,
    'eligible_days', (credit_state ->> 'eligible_days')::integer
  ) || jsonb_build_object(
    -- AI Community Credits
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
    'registration_utc_date', credit_state ->> 'registration_utc_date',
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
    'runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ocr_limits_valid),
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
