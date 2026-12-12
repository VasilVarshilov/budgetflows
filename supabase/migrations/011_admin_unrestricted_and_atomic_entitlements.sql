-- Critical Subscription Enforcement & Admin Unrestricted Access Migration (011)
-- 1. Ensures bootstrap admin (`vasil.varshilov13@gmail.com`) and all ADMIN role profiles retain ADMIN role cleanly.
-- 2. Adds `public.get_current_user_entitlements()` RPC returning verified role, commercial plan, and effective entitlement (`ADMIN_UNRESTRICTED` vs `TRIAL|BASIC|PLUS|PREMIUM`).
-- 3. Adds concurrency-safe `public.check_and_consume_feature_usage(text, boolean, jsonb)` RPC using row-level `FOR UPDATE` locking on `public.usage_stats`:
--    - Verified ADMIN accounts resolve to `ADMIN_UNRESTRICTED`, never blocked by quotas or plan restrictions, while usage counters & telemetry are still recorded.
--    - Non-admin accounts have strict plan + monthly/trial quota enforcement verified server-side in PostgreSQL.
--    - Automatic trial expiry (TRIAL -> BASIC) and monthly period reset (`usage_reset_date <= now()`) occur atomically without touching any financial records.
-- 4. Adds trigger guard `bf_protect_usage_stats_integrity()` preventing unauthorized direct counter tampering by non-admin clients while preserving RPC & period-reset operations.

-- 1. Ensure bootstrap admin role row invariant (does NOT alter commercial plans of other users or delete data)
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    UPDATE public.profiles
    SET role = 'ADMIN'
    WHERE lower(trim(COALESCE(email, ''))) = 'vasil.varshilov13@gmail.com'
      AND upper(trim(COALESCE(role, 'USER'))) <> 'ADMIN';
  END IF;
END $$;

-- 2. Helper: resolve effective plan state + entitlements for the signed-in caller
CREATE OR REPLACE FUNCTION public.get_current_user_entitlements()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  now_ts timestamptz := now();
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  sub_status text := 'ACTIVE';
  is_trial_expired boolean := false;
  ocr_limit integer := 0;
  ai_limit integer := 0;
  ocr_used integer := 0;
  ai_used integer := 0;
  reset_ts timestamptz;
  has_usage_reset_date boolean := false;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'role', 'USER',
      'plan', 'BASIC',
      'effective_plan', 'BASIC',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'subscription_status', 'ACTIVE',
      'ocr_used', 0,
      'ai_requests_used', 0,
      'ocr_limit', 0,
      'ai_limit', 0
    );
  END IF;

  prof_row := public.ensure_current_user_profile(NULL);
  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  sub_status := upper(trim(COALESCE(prof_row.subscription_status, 'ACTIVE')));
  is_trial_expired := (
    stored_plan = 'TRIAL'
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
      COALESCE(sl.ocr_limit, 0),
      COALESCE(sl.ai_limit, 0)
    INTO ocr_limit, ai_limit
    FROM public.subscription_limits sl
    WHERE upper(trim(COALESCE(sl.plan, ''))) = CASE WHEN effective_plan = 'PLUS' THEN 'PLUS' ELSE effective_plan END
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

    PERFORM set_config('app.bf_usage_rpc', '1', true);

    INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
    VALUES (uid, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT * INTO stats_row
    FROM public.usage_stats
    WHERE user_id = uid
    FOR UPDATE;

    IF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
      reset_ts := stats_row.usage_reset_date + interval '1 month';
      WHILE reset_ts <= now_ts LOOP
        reset_ts := reset_ts + interval '1 month';
      END LOOP;

      UPDATE public.usage_stats
      SET
        ocr_used = 0,
        ai_requests_used = 0,
        usage_reset_date = reset_ts
      WHERE user_id = uid
      RETURNING * INTO stats_row;
    END IF;

    ocr_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    ai_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
  END IF;

  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', uid,
    'role', CASE WHEN caller_is_admin THEN 'ADMIN' ELSE 'USER' END,
    'plan', effective_plan,
    'effective_plan', effective_plan,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'subscription_status', sub_status,
    'trial_used', COALESCE(prof_row.trial_used, false),
    'trial_start', prof_row.trial_start,
    'trial_end', prof_row.trial_end,
    'ocr_used', ocr_used,
    'ai_requests_used', ai_used,
    'ocr_limit', CASE WHEN caller_is_admin THEN NULL ELSE ocr_limit END,
    'ai_limit', CASE WHEN caller_is_admin THEN NULL ELSE ai_limit END,
    'usage_reset_date', CASE WHEN has_usage_reset_date THEN to_jsonb(stats_row.usage_reset_date) ELSE 'null'::jsonb END,
    'features', jsonb_build_object(
      'ocr_receipt_scanning', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'ai_chat', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'ai_analysis', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'monthly_review', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'home_inventory', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'add_from_expense', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'inventory_ai', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'archive_import', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'google_drive_backup', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'google_drive_restore', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM')
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_current_user_entitlements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_current_user_entitlements() TO authenticated, service_role;

-- 3. Atomic concurrency-safe quota check + consumption RPC
CREATE OR REPLACE FUNCTION public.check_and_consume_feature_usage(
  p_feature_name text,
  p_consume boolean DEFAULT true,
  p_metadata jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  norm_feature text := upper(trim(COALESCE(p_feature_name, '')));
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  now_ts timestamptz := now();
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  is_ocr boolean := false;
  is_allowed boolean := false;
  deny_reason text := NULL;
  ocr_limit integer := 0;
  ai_limit integer := 0;
  current_limit integer := 0;
  current_used integer := 0;
  next_used integer := 0;
  has_usage_reset_date boolean := false;
  reset_ts timestamptz;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', 'auth_required',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'used', 0,
      'limit', 0,
      'remaining', 0
    );
  END IF;

  IF norm_feature NOT IN ('OCR_SCAN', 'AI_CHAT', 'AI_MONTHLY_REVIEW', 'AI_ANALYSIS', 'INVENTORY_AI') THEN
    RAISE EXCEPTION 'Unsupported feature name: %', p_feature_name;
  END IF;

  is_ocr := (norm_feature = 'OCR_SCAN');
  prof_row := public.ensure_current_user_profile(NULL);
  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  IF stored_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL';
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
      COALESCE(sl.ocr_limit, 0),
      COALESCE(sl.ai_limit, 0)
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

  current_limit := CASE WHEN is_ocr THEN ocr_limit ELSE ai_limit END;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usage_stats'
      AND column_name = 'usage_reset_date'
  ) INTO has_usage_reset_date;

  PERFORM set_config('app.bf_usage_rpc', '1', true);

  INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
  VALUES (uid, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  -- Concurrency-safe row lock guarantees concurrent API calls cannot bypass limits
  SELECT * INTO stats_row
  FROM public.usage_stats
  WHERE user_id = uid
  FOR UPDATE;

  IF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
    reset_ts := stats_row.usage_reset_date + interval '1 month';
    WHILE reset_ts <= now_ts LOOP
      reset_ts := reset_ts + interval '1 month';
    END LOOP;

    UPDATE public.usage_stats
    SET
      ocr_used = 0,
      ai_requests_used = 0,
      usage_reset_date = reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  current_used := CASE
    WHEN is_ocr THEN GREATEST(0, COALESCE(stats_row.ocr_used, 0))
    ELSE GREATEST(0, COALESCE(stats_row.ai_requests_used, 0))
  END;

  IF caller_is_admin THEN
    -- Admin Unrestricted Access: never blocked by commercial plan or monthly/trial quota
    is_allowed := true;
    deny_reason := NULL;
  ELSE
    IF effective_plan = 'BASIC' THEN
      is_allowed := false;
      deny_reason := 'plan_restricted';
    ELSIF norm_feature = 'INVENTORY_AI' AND effective_plan = 'PLUS' THEN
      is_allowed := false;
      deny_reason := 'plan_restricted';
    ELSIF current_limit <= 0 THEN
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

  IF NOT is_allowed THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', deny_reason,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', false,
      'used', current_used,
      'limit', current_limit,
      'remaining', 0,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  next_used := current_used;

  IF p_consume THEN
    UPDATE public.usage_stats
    SET
      ocr_used = CASE WHEN is_ocr THEN GREATEST(0, COALESCE(ocr_used, 0)) + 1 ELSE GREATEST(0, COALESCE(ocr_used, 0)) END,
      ai_requests_used = CASE WHEN NOT is_ocr THEN GREATEST(0, COALESCE(ai_requests_used, 0)) + 1 ELSE GREATEST(0, COALESCE(ai_requests_used, 0)) END
    WHERE user_id = uid
    RETURNING * INTO stats_row;

    next_used := CASE
      WHEN is_ocr THEN GREATEST(0, COALESCE(stats_row.ocr_used, 0))
      ELSE GREATEST(0, COALESCE(stats_row.ai_requests_used, 0))
    END;

    IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
      INSERT INTO public.feature_usage_logs (user_id, feature_name, created_at, metadata)
      VALUES (uid, norm_feature, now_ts, p_metadata);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'consumed', p_consume,
    'reason', NULL,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'used', next_used,
    'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
    'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, current_limit - next_used) END,
    'usage_stats', to_jsonb(stats_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb) TO authenticated, service_role;

-- 4. Update `activate_current_user_trial()` to mark `app.bf_usage_rpc = '1'` cleanly when resetting trial counters
CREATE OR REPLACE FUNCTION public.activate_current_user_trial()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  prof_row public.profiles%ROWTYPE;
  now_ts timestamptz := now();
  trial_end_ts timestamptz := now_ts + interval '7 days';
  effective_plan text;
  has_usage_reset_date boolean := false;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to start free trial.';
  END IF;

  prof_row := public.ensure_current_user_profile(NULL);
  effective_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));

  IF COALESCE(prof_row.trial_used, false) THEN
    RAISE EXCEPTION 'Free 7-day trial has already been used for this account.';
  END IF;

  IF effective_plan IN ('PLUS', 'PRO', 'PREMIUM') THEN
    RAISE EXCEPTION 'Your account already has an active paid plan.';
  END IF;

  IF effective_plan = 'TRIAL' THEN
    RAISE EXCEPTION 'Free 7-day trial is already active for this account.';
  END IF;

  UPDATE public.profiles
  SET
    plan = 'TRIAL',
    subscription_status = 'ACTIVE',
    trial_used = true,
    trial_start = now_ts,
    trial_end = trial_end_ts
  WHERE id = uid
    AND COALESCE(trial_used, false) = false
  RETURNING * INTO prof_row;

  IF prof_row.id IS NULL THEN
    RAISE EXCEPTION 'Unable to activate free 7-day trial because it has already been used.';
  END IF;

  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'usage_reset_date'
    ) INTO has_usage_reset_date;

    PERFORM set_config('app.bf_usage_rpc', '1', true);

    IF has_usage_reset_date THEN
      INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
      VALUES (uid, 0, 0, trial_end_ts)
      ON CONFLICT (user_id) DO UPDATE
        SET
          ocr_used = 0,
          ai_requests_used = 0,
          usage_reset_date = EXCLUDED.usage_reset_date;
    ELSE
      INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
      VALUES (uid, 0, 0)
      ON CONFLICT (user_id) DO UPDATE
        SET
          ocr_used = 0,
          ai_requests_used = 0;
    END IF;
  END IF;

  RETURN prof_row;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_current_user_trial() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_current_user_trial() TO authenticated, service_role;

-- 5. Protect `public.usage_stats` from non-admin direct counter tampering via client REST updates
CREATE OR REPLACE FUNCTION public.bf_protect_usage_stats_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  jwt_role text := current_setting('request.jwt.claim.role', true);
  via_rpc text := current_setting('app.bf_usage_rpc', true);
  period_due boolean := false;
  has_usage_reset_date boolean := false;
BEGIN
  IF COALESCE(jwt_role, '') = 'service_role'
     OR COALESCE(via_rpc, '') = '1'
     OR public.is_current_user_admin() THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usage_stats'
      AND column_name = 'usage_reset_date'
  ) INTO has_usage_reset_date;

  IF has_usage_reset_date AND OLD.usage_reset_date IS NOT NULL AND OLD.usage_reset_date <= now() THEN
    period_due := true;
  END IF;

  IF NOT period_due THEN
    IF NEW.ocr_used < OLD.ocr_used OR NEW.ai_requests_used < OLD.ai_requests_used THEN
      RAISE EXCEPTION 'Unauthorized: usage counters cannot be decremented directly by client.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_bf_protect_usage_stats_integrity ON public.usage_stats;
    CREATE TRIGGER trg_bf_protect_usage_stats_integrity
      BEFORE UPDATE ON public.usage_stats
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_protect_usage_stats_integrity();
  END IF;
END $$;
