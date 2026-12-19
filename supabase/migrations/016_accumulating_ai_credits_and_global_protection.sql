-- Budget Force 365: Accumulating Daily AI Credits & Global AI Resource Protection (016)
-- Additive & non-destructive migration built on top of Migrations 014 & 015.
-- Preserves all commercial subscription tables, plans (BASIC/TRIAL/PLUS/PREMIUM), trial history,
-- upgrade requests, admin audit logs, commercial `usage_stats`, `ADMIN_UNRESTRICTED`, and all
-- frozen OCR tables/functions untouched in behavior.
--
-- Product & Security Model (Shared Accumulating AI Credit Pool):
-- 1. Each authenticated user earns 2 AI credits per UTC calendar day (`+2 / UTC day`, configurable
--    via `community_ai_daily_limit`, default `2`).
-- 2. Unused AI credits accumulate within the current UTC calendar month and expire at 00:00 UTC
--    on the 1st of the next calendar month (no carryover; historical monthly usage rows preserved).
-- 3. Monthly maximum earned AI credits equals `days_in_month * daily_credit_rate`:
--    at the default `2/day` rate: 28d -> 56, 29d -> 58, 30d -> 60, 31d -> 62.
-- 4. Users do NOT earn AI credits for UTC days before their authoritative registration UTC date
--    (`LEAST(auth.users.created_at, profiles.created_at)` converted to UTC date).
-- 5. All AI features (`AI_CHAT`, `AI_ANALYSIS`, `AI_MONTHLY_REVIEW`, `INVENTORY_AI`, `FUTURE_AI`)
--    share ONE accumulating credit pool (`community_ai_daily_usage`, `community_ai_monthly_usage`).
--    Each logical operation consumes 1 AI credit (`request_id` idempotency preserved).
-- 6. Users may perform multiple AI requests in a single UTC day whenever `available_credits >= 1`.
--    Borrowing future days' credits is impossible (`available_credits = 0` blocks until 00:00 UTC).
-- 7. Fail-closed global AI protection (`community_ai_global_daily_limit` default 200,
--    `community_ai_global_monthly_limit` default 4000, `ai_emergency_stop` default false, and invalid/
--    missing runtime config fail-closed guard) applies strictly to ALL roles including
--    `ADMIN_UNRESTRICTED`.
-- 8. `ADMIN_UNRESTRICTED` remains exempt from personal accumulating AI credit limits while still
--    strictly subject to global caps, `ai_emergency_stop`, and fail-closed config guards.
-- 9. Commercial `public.usage_stats.ai_requests_used` remains untouched in `FREE_COMMUNITY_MODE`.

-- ============================================================================
-- 1. Extend `public.app_runtime_config` with AI Quota & Kill-Switch Controls
-- ============================================================================
ALTER TABLE public.app_runtime_config
  ADD COLUMN IF NOT EXISTS community_ai_daily_limit integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS community_ai_monthly_limit integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS community_ai_global_daily_limit integer NOT NULL DEFAULT 200,
  ADD COLUMN IF NOT EXISTS community_ai_global_monthly_limit integer NOT NULL DEFAULT 4000,
  ADD COLUMN IF NOT EXISTS ai_emergency_stop boolean NOT NULL DEFAULT false;

ALTER TABLE public.app_runtime_config
  ALTER COLUMN community_ai_daily_limit SET DEFAULT 2,
  ALTER COLUMN community_ai_monthly_limit SET DEFAULT 60,
  ALTER COLUMN community_ai_global_daily_limit SET DEFAULT 200,
  ALTER COLUMN community_ai_global_monthly_limit SET DEFAULT 4000,
  ALTER COLUMN ai_emergency_stop SET DEFAULT false;

UPDATE public.app_runtime_config
SET
  community_ai_daily_limit = CASE
    WHEN community_ai_daily_limit IS NULL OR community_ai_daily_limit < 1 THEN 2
    ELSE community_ai_daily_limit
  END,
  community_ai_monthly_limit = CASE
    WHEN community_ai_monthly_limit IS NULL OR community_ai_monthly_limit < 1 THEN
      EXTRACT(DAY FROM ((date_trunc('month', (now() AT TIME ZONE 'UTC')::date)::date + interval '1 month') - interval '1 day'))::integer * 2
    WHEN community_ai_monthly_limit = 60 THEN
      EXTRACT(DAY FROM ((date_trunc('month', (now() AT TIME ZONE 'UTC')::date)::date + interval '1 month') - interval '1 day'))::integer * GREATEST(1, COALESCE(community_ai_daily_limit, 2))
    ELSE community_ai_monthly_limit
  END,
  community_ai_global_daily_limit = CASE
    WHEN community_ai_global_daily_limit IS NULL OR community_ai_global_daily_limit < 1 THEN 200
    ELSE community_ai_global_daily_limit
  END,
  community_ai_global_monthly_limit = CASE
    WHEN community_ai_global_monthly_limit IS NULL OR community_ai_global_monthly_limit < 1 THEN 4000
    ELSE community_ai_global_monthly_limit
  END,
  ai_emergency_stop = COALESCE(ai_emergency_stop, false)
WHERE id = 1;

ALTER TABLE public.app_runtime_config
  ALTER COLUMN community_ai_daily_limit SET NOT NULL,
  ALTER COLUMN community_ai_monthly_limit SET NOT NULL,
  ALTER COLUMN community_ai_global_daily_limit SET NOT NULL,
  ALTER COLUMN community_ai_global_monthly_limit SET NOT NULL,
  ALTER COLUMN ai_emergency_stop SET NOT NULL;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.app_runtime_config'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ~ 'community_ai_'
  LOOP
    EXECUTE format('ALTER TABLE public.app_runtime_config DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.app_runtime_config
    ADD CONSTRAINT app_runtime_config_community_ai_daily_limit_check CHECK (community_ai_daily_limit >= 1),
    ADD CONSTRAINT app_runtime_config_community_ai_monthly_limit_check CHECK (community_ai_monthly_limit >= 1),
    ADD CONSTRAINT app_runtime_config_community_ai_global_daily_limit_check CHECK (community_ai_global_daily_limit >= 1),
    ADD CONSTRAINT app_runtime_config_community_ai_global_monthly_limit_check CHECK (community_ai_global_monthly_limit >= 1);
END $$;

-- ============================================================================
-- 2. Dedicated Community AI Usage Tables, Global Counters & Blocked Telemetry
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.community_ai_daily_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  utc_day text NOT NULL CHECK (utc_day ~ '^\d{4}-\d{2}-\d{2}$'),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, utc_day)
);

CREATE INDEX IF NOT EXISTS community_ai_daily_usage_day_idx
  ON public.community_ai_daily_usage (utc_day);

ALTER TABLE public.community_ai_daily_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community_ai_daily_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.community_ai_daily_usage TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_ai_daily_usage TO service_role;

DROP POLICY IF EXISTS bf_community_ai_daily_select_own ON public.community_ai_daily_usage;
CREATE POLICY bf_community_ai_daily_select_own
  ON public.community_ai_daily_usage
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS bf_community_ai_daily_select_admin ON public.community_ai_daily_usage;
CREATE POLICY bf_community_ai_daily_select_admin
  ON public.community_ai_daily_usage
  FOR SELECT
  TO authenticated
  USING (public.is_current_user_admin());

CREATE TABLE IF NOT EXISTS public.community_ai_monthly_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  utc_month text NOT NULL CHECK (utc_month ~ '^\d{4}-\d{2}$'),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, utc_month)
);

CREATE INDEX IF NOT EXISTS community_ai_monthly_usage_month_idx
  ON public.community_ai_monthly_usage (utc_month);

ALTER TABLE public.community_ai_monthly_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community_ai_monthly_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.community_ai_monthly_usage TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_ai_monthly_usage TO service_role;

DROP POLICY IF EXISTS bf_community_ai_monthly_select_own ON public.community_ai_monthly_usage;
CREATE POLICY bf_community_ai_monthly_select_own
  ON public.community_ai_monthly_usage
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS bf_community_ai_monthly_select_admin ON public.community_ai_monthly_usage;
CREATE POLICY bf_community_ai_monthly_select_admin
  ON public.community_ai_monthly_usage
  FOR SELECT
  TO authenticated
  USING (public.is_current_user_admin());

-- Attach Migration 013 deletion lock triggers cleanly when 013 is present
DO $$
BEGIN
  IF to_regprocedure('public.bf_guard_user_table_deletion_lock()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_bf_guard_deletion_lock ON public.community_ai_daily_usage;
    CREATE TRIGGER trg_bf_guard_deletion_lock
      BEFORE INSERT OR UPDATE ON public.community_ai_daily_usage
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_guard_user_table_deletion_lock();

    DROP TRIGGER IF EXISTS trg_bf_guard_deletion_lock ON public.community_ai_monthly_usage;
    CREATE TRIGGER trg_bf_guard_deletion_lock
      BEFORE INSERT OR UPDATE ON public.community_ai_monthly_usage
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_guard_user_table_deletion_lock();
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.ai_global_usage_counters (
  bucket_type text NOT NULL CHECK (bucket_type IN ('daily', 'monthly')),
  bucket_key text NOT NULL,
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_type, bucket_key)
);

ALTER TABLE public.ai_global_usage_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_global_usage_counters FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_global_usage_counters TO service_role;

CREATE TABLE IF NOT EXISTS public.ai_blocked_usage_counters (
  bucket_type text NOT NULL CHECK (bucket_type IN ('daily', 'monthly')),
  bucket_key text NOT NULL,
  reason text NOT NULL,
  blocked_count integer NOT NULL DEFAULT 0 CHECK (blocked_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_type, bucket_key, reason)
);

ALTER TABLE public.ai_blocked_usage_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_blocked_usage_counters FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_blocked_usage_counters TO service_role;

CREATE OR REPLACE FUNCTION public.bf_record_ai_blocked_event(
  p_reason text,
  p_utc_day text,
  p_utc_month text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reason text := left(lower(btrim(COALESCE(p_reason, 'unknown'))), 64);
  v_now timestamptz := now();
BEGIN
  IF to_regclass('public.ai_blocked_usage_counters') IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_ai_global'), 1);

  INSERT INTO public.ai_blocked_usage_counters (bucket_type, bucket_key, reason, blocked_count, updated_at)
  VALUES
    ('daily', p_utc_day, v_reason, 1, v_now),
    ('monthly', p_utc_month, v_reason, 1, v_now)
  ON CONFLICT (bucket_type, bucket_key, reason) DO UPDATE
  SET
    blocked_count = public.ai_blocked_usage_counters.blocked_count + 1,
    updated_at = v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_record_ai_blocked_event(text, text, text) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. Authoritative UTC Calendar-Month Accumulating AI Credit Helper
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bf_compute_community_ai_credit_state(
  p_registered_at timestamptz,
  p_now_ts timestamptz DEFAULT now(),
  p_used_count integer DEFAULT 0,
  p_daily_rate integer DEFAULT 2
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now_ts, now());
  v_reg_ts timestamptz := COALESCE(p_registered_at, v_now);
  v_daily_rate integer := GREATEST(1, COALESCE(p_daily_rate, 2));
  v_utc_today date := (v_now AT TIME ZONE 'UTC')::date;
  v_month_start date := date_trunc('month', v_utc_today)::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM ((date_trunc('month', v_utc_today)::date + interval '1 month') - interval '1 day'))::integer;
  v_monthly_max integer := v_days_in_month * v_daily_rate;
  v_reg_utc_date date := (v_reg_ts AT TIME ZONE 'UTC')::date;
  v_eligible_start date := GREATEST(v_month_start, v_reg_utc_date);
  v_eligible_days integer := 0;
  v_earned_credits integer := 0;
  v_used_credits integer := GREATEST(0, COALESCE(p_used_count, 0));
  v_available_credits integer := 0;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
BEGIN
  IF v_utc_today >= v_eligible_start THEN
    v_eligible_days := LEAST(v_days_in_month, (v_utc_today - v_eligible_start) + 1);
  ELSE
    v_eligible_days := 0;
  END IF;

  v_earned_credits := LEAST(v_monthly_max, GREATEST(0, v_eligible_days * v_daily_rate));
  v_available_credits := GREATEST(0, v_earned_credits - v_used_credits);

  RETURN jsonb_build_object(
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', v_daily_rate,
    'utc_day_key', to_char(v_utc_today, 'YYYY-MM-DD'),
    'utc_month_key', to_char(v_utc_today, 'YYYY-MM'),
    'registration_utc_date', to_char(v_reg_utc_date, 'YYYY-MM-DD'),
    'eligible_start_utc_date', to_char(v_eligible_start, 'YYYY-MM-DD'),
    'days_in_month', v_days_in_month,
    'eligible_days', v_eligible_days,
    'earned_credits', v_earned_credits,
    'used_credits', v_used_credits,
    'available_credits', v_available_credits,
    'monthly_max_credits', v_monthly_max,
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_compute_community_ai_credit_state(timestamptz, timestamptz, integer, integer) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. Updated Public Runtime Config RPC (Preserves OCR Fields + Exposes AI Config)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_public_runtime_config()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  now_ts timestamptz := now();
  cfg_row public.app_runtime_config%ROWTYPE;
  ocr_limits_valid boolean := false;
  ai_limits_valid boolean := false;
  v_utc_today date := (now_ts AT TIME ZONE 'UTC')::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_ai_daily_rate integer := 2;
  v_ai_monthly_max integer := v_days_in_month * 2;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
BEGIN
  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'runtime_config_available', false,
      'ai_runtime_config_available', false,
      'free_community_mode', false,
      'credit_model', 'accumulating_daily_utc',
      'daily_credit_rate', 1,
      'community_ocr_daily_limit', NULL,
      'community_ocr_monthly_limit', NULL,
      'monthly_max_credits', NULL,
      'ai_credit_model', 'accumulating_daily_utc',
      'ai_daily_credit_rate', 2,
      'community_ai_daily_limit', NULL,
      'community_ai_monthly_limit', NULL,
      'ai_monthly_max_credits', NULL,
      'utc_month_days', v_days_in_month,
      'next_credit_at', v_next_credit_at,
      'monthly_reset_at', v_monthly_reset_at,
      'ocr_emergency_stop', true,
      'ai_emergency_stop', true
    );
  END IF;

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

  RETURN jsonb_build_object(
    'runtime_config_available', (NOT COALESCE(cfg_row.free_community_mode, false)) OR ocr_limits_valid,
    'ai_runtime_config_available', (NOT COALESCE(cfg_row.free_community_mode, false)) OR ai_limits_valid,
    'free_community_mode', COALESCE(cfg_row.free_community_mode, false) AND (ocr_limits_valid OR ai_limits_valid),
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', 1,
    'community_ocr_daily_limit', CASE WHEN (NOT COALESCE(cfg_row.free_community_mode, false)) OR ocr_limits_valid THEN cfg_row.community_ocr_daily_limit ELSE NULL END,
    'community_ocr_monthly_limit', CASE WHEN (NOT COALESCE(cfg_row.free_community_mode, false)) OR ocr_limits_valid THEN v_days_in_month ELSE NULL END,
    'monthly_max_credits', CASE WHEN (NOT COALESCE(cfg_row.free_community_mode, false)) OR ocr_limits_valid THEN v_days_in_month ELSE NULL END,
    'ai_credit_model', 'accumulating_daily_utc',
    'ai_daily_credit_rate', CASE WHEN ai_limits_valid THEN v_ai_daily_rate ELSE NULL END,
    'community_ai_daily_limit', CASE WHEN (NOT COALESCE(cfg_row.free_community_mode, false)) OR ai_limits_valid THEN cfg_row.community_ai_daily_limit ELSE NULL END,
    'community_ai_monthly_limit', CASE WHEN (NOT COALESCE(cfg_row.free_community_mode, false)) OR ai_limits_valid THEN v_ai_monthly_max ELSE NULL END,
    'ai_monthly_max_credits', CASE WHEN (NOT COALESCE(cfg_row.free_community_mode, false)) OR ai_limits_valid THEN v_ai_monthly_max ELSE NULL END,
    'utc_month_days', v_days_in_month,
    'utc_day_key', to_char(v_utc_today, 'YYYY-MM-DD'),
    'utc_month_key', to_char(v_utc_today, 'YYYY-MM'),
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at,
    'ocr_emergency_stop', COALESCE(cfg_row.ocr_emergency_stop, false) OR (COALESCE(cfg_row.free_community_mode, false) AND NOT ocr_limits_valid),
    'ai_emergency_stop', COALESCE(cfg_row.ai_emergency_stop, false) OR (COALESCE(cfg_row.free_community_mode, false) AND NOT ai_limits_valid),
    'updated_at', cfg_row.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_runtime_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_runtime_config() TO anon, authenticated, service_role;

-- ============================================================================
-- 5. Updated Admin Runtime OCR & AI Monitoring RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_get_runtime_ocr_monitoring()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  now_ts timestamptz := now();
  cfg_row public.app_runtime_config%ROWTYPE;
  config_found boolean := false;
  ocr_limits_valid boolean := false;
  ai_limits_valid boolean := false;
  v_utc_today date := (now_ts AT TIME ZONE 'UTC')::date;
  v_next_month_start date := (date_trunc('month', v_utc_today)::date + interval '1 month')::date;
  v_days_in_month integer := EXTRACT(DAY FROM (v_next_month_start - interval '1 day'))::integer;
  v_ai_daily_rate integer := 2;
  v_ai_monthly_max integer := v_days_in_month * 2;
  v_next_credit_at timestamptz := ((v_utc_today + 1)::timestamp AT TIME ZONE 'UTC');
  v_monthly_reset_at timestamptz := (v_next_month_start::timestamp AT TIME ZONE 'UTC');
  utc_day_key text := to_char(v_utc_today, 'YYYY-MM-DD');
  utc_month_key text := to_char(v_utc_today, 'YYYY-MM');
  daily_used integer := 0;
  monthly_used integer := 0;
  blocked_daily integer := 0;
  blocked_monthly integer := 0;
  blocked_daily_breakdown jsonb := '{}'::jsonb;
  blocked_monthly_breakdown jsonb := '{}'::jsonb;
  per_user_community jsonb := '[]'::jsonb;
  ai_daily_used integer := 0;
  ai_monthly_used integer := 0;
  ai_blocked_daily integer := 0;
  ai_blocked_monthly integer := 0;
  ai_blocked_daily_breakdown jsonb := '{}'::jsonb;
  ai_blocked_monthly_breakdown jsonb := '{}'::jsonb;
  per_user_community_ai jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required.' USING ERRCODE = '42501';
  END IF;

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

  -- OCR global counters & blocked events
  SELECT COALESCE(used_count, 0) INTO daily_used
  FROM public.ocr_global_usage_counters
  WHERE bucket_type = 'daily' AND bucket_key = utc_day_key;

  SELECT COALESCE(used_count, 0) INTO monthly_used
  FROM public.ocr_global_usage_counters
  WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key;

  IF to_regclass('public.ocr_blocked_usage_counters') IS NOT NULL THEN
    SELECT COALESCE(sum(blocked_count), 0)::integer INTO blocked_daily
    FROM public.ocr_blocked_usage_counters
    WHERE bucket_type = 'daily' AND bucket_key = utc_day_key;

    SELECT COALESCE(sum(blocked_count), 0)::integer INTO blocked_monthly
    FROM public.ocr_blocked_usage_counters
    WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key;

    SELECT COALESCE(jsonb_object_agg(reason, blocked_count), '{}'::jsonb) INTO blocked_daily_breakdown
    FROM public.ocr_blocked_usage_counters
    WHERE bucket_type = 'daily' AND bucket_key = utc_day_key;

    SELECT COALESCE(jsonb_object_agg(reason, blocked_count), '{}'::jsonb) INTO blocked_monthly_breakdown
    FROM public.ocr_blocked_usage_counters
    WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key;
  END IF;

  IF to_regclass('public.community_ocr_daily_usage') IS NOT NULL
     AND to_regclass('public.community_ocr_monthly_usage') IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(u_row), '[]'::jsonb) INTO per_user_community
    FROM (
      SELECT jsonb_build_object(
        'user_id', au.id,
        'daily_used', GREATEST(0, COALESCE(d.used_count, 0)),
        'monthly_used', GREATEST(0, COALESCE(m.used_count, 0)),
        'used_credits', GREATEST(0, COALESCE(m.used_count, 0)),
        'earned_credits', (cs.credit_state ->> 'earned_credits')::integer,
        'available_credits', (cs.credit_state ->> 'available_credits')::integer,
        'monthly_max_credits', (cs.credit_state ->> 'monthly_max_credits')::integer,
        'registration_utc_date', cs.credit_state ->> 'registration_utc_date'
      ) AS u_row
      FROM auth.users au
      LEFT JOIN public.profiles p ON p.id = au.id
      LEFT JOIN (
        SELECT user_id, used_count
        FROM public.community_ocr_daily_usage
        WHERE utc_day = utc_day_key
      ) d ON d.user_id = au.id
      LEFT JOIN (
        SELECT user_id, used_count
        FROM public.community_ocr_monthly_usage
        WHERE utc_month = utc_month_key
      ) m ON m.user_id = au.id
      CROSS JOIN LATERAL (
        SELECT public.bf_compute_community_ocr_credit_state(
          LEAST(COALESCE(au.created_at, p.created_at, now_ts), COALESCE(p.created_at, au.created_at, now_ts)),
          now_ts,
          GREATEST(0, COALESCE(m.used_count, 0))
        ) AS credit_state
      ) cs
    ) combined;
  END IF;

  -- AI global counters & blocked events
  IF to_regclass('public.ai_global_usage_counters') IS NOT NULL THEN
    SELECT COALESCE(used_count, 0) INTO ai_daily_used
    FROM public.ai_global_usage_counters
    WHERE bucket_type = 'daily' AND bucket_key = utc_day_key;

    SELECT COALESCE(used_count, 0) INTO ai_monthly_used
    FROM public.ai_global_usage_counters
    WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key;
  END IF;

  IF to_regclass('public.ai_blocked_usage_counters') IS NOT NULL THEN
    SELECT COALESCE(sum(blocked_count), 0)::integer INTO ai_blocked_daily
    FROM public.ai_blocked_usage_counters
    WHERE bucket_type = 'daily' AND bucket_key = utc_day_key;

    SELECT COALESCE(sum(blocked_count), 0)::integer INTO ai_blocked_monthly
    FROM public.ai_blocked_usage_counters
    WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key;

    SELECT COALESCE(jsonb_object_agg(reason, blocked_count), '{}'::jsonb) INTO ai_blocked_daily_breakdown
    FROM public.ai_blocked_usage_counters
    WHERE bucket_type = 'daily' AND bucket_key = utc_day_key;

    SELECT COALESCE(jsonb_object_agg(reason, blocked_count), '{}'::jsonb) INTO ai_blocked_monthly_breakdown
    FROM public.ai_blocked_usage_counters
    WHERE bucket_type = 'monthly' AND bucket_key = utc_month_key;
  END IF;

  IF to_regclass('public.community_ai_daily_usage') IS NOT NULL
     AND to_regclass('public.community_ai_monthly_usage') IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(u_row), '[]'::jsonb) INTO per_user_community_ai
    FROM (
      SELECT jsonb_build_object(
        'user_id', au.id,
        'daily_used', GREATEST(0, COALESCE(d.used_count, 0)),
        'monthly_used', GREATEST(0, COALESCE(m.used_count, 0)),
        'used_credits', GREATEST(0, COALESCE(m.used_count, 0)),
        'earned_credits', (cs.credit_state ->> 'earned_credits')::integer,
        'available_credits', (cs.credit_state ->> 'available_credits')::integer,
        'monthly_max_credits', (cs.credit_state ->> 'monthly_max_credits')::integer,
        'registration_utc_date', cs.credit_state ->> 'registration_utc_date'
      ) AS u_row
      FROM auth.users au
      LEFT JOIN public.profiles p ON p.id = au.id
      LEFT JOIN (
        SELECT user_id, used_count
        FROM public.community_ai_daily_usage
        WHERE utc_day = utc_day_key
      ) d ON d.user_id = au.id
      LEFT JOIN (
        SELECT user_id, used_count
        FROM public.community_ai_monthly_usage
        WHERE utc_month = utc_month_key
      ) m ON m.user_id = au.id
      CROSS JOIN LATERAL (
        SELECT public.bf_compute_community_ai_credit_state(
          LEAST(COALESCE(au.created_at, p.created_at, now_ts), COALESCE(p.created_at, au.created_at, now_ts)),
          now_ts,
          GREATEST(0, COALESCE(m.used_count, 0)),
          v_ai_daily_rate
        ) AS credit_state
      ) cs
    ) combined_ai;
  END IF;

  daily_used := GREATEST(0, COALESCE(daily_used, 0));
  monthly_used := GREATEST(0, COALESCE(monthly_used, 0));
  ai_daily_used := GREATEST(0, COALESCE(ai_daily_used, 0));
  ai_monthly_used := GREATEST(0, COALESCE(ai_monthly_used, 0));

  RETURN jsonb_build_object(
    'runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ocr_limits_valid),
    'ai_runtime_config_available', config_found AND (NOT COALESCE(cfg_row.free_community_mode, false) OR ai_limits_valid),
    'free_community_mode', CASE WHEN config_found THEN COALESCE(cfg_row.free_community_mode, false) ELSE false END,
    'credit_model', 'accumulating_daily_utc',
    'daily_credit_rate', 1,
    'community_ocr_daily_limit', CASE WHEN config_found THEN cfg_row.community_ocr_daily_limit ELSE NULL END,
    'community_ocr_monthly_limit', v_days_in_month,
    'monthly_max_credits', v_days_in_month,
    'utc_month_days', v_days_in_month,
    'next_credit_at', v_next_credit_at,
    'monthly_reset_at', v_monthly_reset_at,
    'community_ocr_global_daily_limit', CASE WHEN config_found THEN cfg_row.community_ocr_global_daily_limit ELSE NULL END,
    'community_ocr_global_monthly_limit', CASE WHEN config_found THEN cfg_row.community_ocr_global_monthly_limit ELSE NULL END,
    'ocr_emergency_stop', CASE WHEN config_found THEN COALESCE(cfg_row.ocr_emergency_stop, false) ELSE true END,
    'global_daily_ocr_used', daily_used,
    'global_monthly_ocr_used', monthly_used,
    'global_daily_ocr_remaining', CASE
      WHEN config_found AND cfg_row.community_ocr_global_daily_limit IS NOT NULL
        THEN GREATEST(0, cfg_row.community_ocr_global_daily_limit - daily_used)
      ELSE NULL
    END,
    'global_monthly_ocr_remaining', CASE
      WHEN config_found AND cfg_row.community_ocr_global_monthly_limit IS NOT NULL
        THEN GREATEST(0, cfg_row.community_ocr_global_monthly_limit - monthly_used)
      ELSE NULL
    END,
    'blocked_daily_count', GREATEST(0, COALESCE(blocked_daily, 0)),
    'blocked_monthly_count', GREATEST(0, COALESCE(blocked_monthly, 0)),
    'blocked_daily_by_reason', blocked_daily_breakdown,
    'blocked_monthly_by_reason', blocked_monthly_breakdown,
    'per_user_community_ocr', per_user_community,
    -- AI Monitoring Fields
    'ai_credit_model', 'accumulating_daily_utc',
    'ai_daily_credit_rate', v_ai_daily_rate,
    'community_ai_daily_limit', CASE WHEN config_found THEN cfg_row.community_ai_daily_limit ELSE NULL END,
    'community_ai_monthly_limit', v_ai_monthly_max,
    'ai_monthly_max_credits', v_ai_monthly_max,
    'ai_next_credit_at', v_next_credit_at,
    'ai_monthly_reset_at', v_monthly_reset_at,
    'community_ai_global_daily_limit', CASE WHEN config_found THEN cfg_row.community_ai_global_daily_limit ELSE NULL END,
    'community_ai_global_monthly_limit', CASE WHEN config_found THEN cfg_row.community_ai_global_monthly_limit ELSE NULL END,
    'ai_emergency_stop', CASE WHEN config_found THEN COALESCE(cfg_row.ai_emergency_stop, false) ELSE true END,
    'global_daily_ai_used', ai_daily_used,
    'global_monthly_ai_used', ai_monthly_used,
    'global_daily_ai_remaining', CASE
      WHEN config_found AND cfg_row.community_ai_global_daily_limit IS NOT NULL
        THEN GREATEST(0, cfg_row.community_ai_global_daily_limit - ai_daily_used)
      ELSE NULL
    END,
    'global_monthly_ai_remaining', CASE
      WHEN config_found AND cfg_row.community_ai_global_monthly_limit IS NOT NULL
        THEN GREATEST(0, cfg_row.community_ai_global_monthly_limit - ai_monthly_used)
      ELSE NULL
    END,
    'ai_blocked_daily_count', GREATEST(0, COALESCE(ai_blocked_daily, 0)),
    'ai_blocked_monthly_count', GREATEST(0, COALESCE(ai_blocked_monthly, 0)),
    'ai_blocked_daily_by_reason', ai_blocked_daily_breakdown,
    'ai_blocked_monthly_by_reason', ai_blocked_monthly_breakdown,
    'per_user_community_ai', per_user_community_ai,
    'utc_day_key', utc_day_key,
    'utc_month_key', utc_month_key,
    'updated_at', CASE WHEN config_found THEN cfg_row.updated_at ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_runtime_ocr_monitoring() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_runtime_ocr_monitoring() TO authenticated, service_role;

-- ============================================================================
-- 6. Admin Runtime AI Configuration RPC (Audit-Logged)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_update_runtime_ai_config(
  p_free_community_mode boolean,
  p_ai_daily_limit integer,
  p_ai_monthly_limit integer,
  p_ai_global_daily_limit integer,
  p_ai_global_monthly_limit integer,
  p_ai_emergency_stop boolean,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_admin_uid uuid := auth.uid();
  v_admin_email text;
  v_prev public.app_runtime_config%ROWTYPE;
  v_next public.app_runtime_config%ROWTYPE;
  v_note text := NULLIF(left(btrim(COALESCE(p_note, '')), 300), '');
BEGIN
  IF v_admin_uid IS NULL OR NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required.' USING ERRCODE = '42501';
  END IF;

  IF p_free_community_mode IS NULL OR p_ai_emergency_stop IS NULL THEN
    RAISE EXCEPTION 'Boolean flags free_community_mode and ai_emergency_stop are required.' USING ERRCODE = '22023';
  END IF;

  IF p_ai_daily_limit IS NULL OR p_ai_daily_limit < 1 OR p_ai_daily_limit > 1000
     OR p_ai_monthly_limit IS NULL OR p_ai_monthly_limit < 1 OR p_ai_monthly_limit > 100000
     OR p_ai_global_daily_limit IS NULL OR p_ai_global_daily_limit < 1 OR p_ai_global_daily_limit > 1000000
     OR p_ai_global_monthly_limit IS NULL OR p_ai_global_monthly_limit < 1 OR p_ai_global_monthly_limit > 10000000 THEN
    RAISE EXCEPTION 'All AI quota limits must be positive integers within safe bounds.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_prev
  FROM public.app_runtime_config
  WHERE id = 1
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.app_runtime_config (
      id,
      free_community_mode,
      community_ai_daily_limit,
      community_ai_monthly_limit,
      community_ai_global_daily_limit,
      community_ai_global_monthly_limit,
      ai_emergency_stop,
      updated_by
    )
    VALUES (
      1,
      p_free_community_mode,
      p_ai_daily_limit,
      p_ai_monthly_limit,
      p_ai_global_daily_limit,
      p_ai_global_monthly_limit,
      p_ai_emergency_stop,
      v_admin_uid
    )
    RETURNING * INTO v_next;
  ELSE
    UPDATE public.app_runtime_config
    SET
      free_community_mode = p_free_community_mode,
      community_ai_daily_limit = p_ai_daily_limit,
      community_ai_monthly_limit = p_ai_monthly_limit,
      community_ai_global_daily_limit = p_ai_global_daily_limit,
      community_ai_global_monthly_limit = p_ai_global_monthly_limit,
      ai_emergency_stop = p_ai_emergency_stop,
      updated_by = v_admin_uid
    WHERE id = 1
    RETURNING * INTO v_next;
  END IF;

  SELECT email INTO v_admin_email
  FROM auth.users
  WHERE id = v_admin_uid;

  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    INSERT INTO public.admin_audit_logs (
      admin_user_id,
      admin_email,
      action,
      target_user_id,
      target_email,
      previous_value,
      new_value,
      details
    )
    VALUES (
      v_admin_uid,
      COALESCE(v_admin_email, 'admin'),
      'MANUAL_MODIFICATION',
      NULL,
      NULL,
      CASE WHEN v_prev.id IS NOT NULL THEN jsonb_build_object(
        'free_community_mode', v_prev.free_community_mode,
        'community_ai_daily_limit', v_prev.community_ai_daily_limit,
        'community_ai_monthly_limit', v_prev.community_ai_monthly_limit,
        'community_ai_global_daily_limit', v_prev.community_ai_global_daily_limit,
        'community_ai_global_monthly_limit', v_prev.community_ai_global_monthly_limit,
        'ai_emergency_stop', v_prev.ai_emergency_stop
      ) ELSE NULL END,
      jsonb_build_object(
        'free_community_mode', v_next.free_community_mode,
        'community_ai_daily_limit', v_next.community_ai_daily_limit,
        'community_ai_monthly_limit', v_next.community_ai_monthly_limit,
        'community_ai_global_daily_limit', v_next.community_ai_global_daily_limit,
        'community_ai_global_monthly_limit', v_next.community_ai_global_monthly_limit,
        'ai_emergency_stop', v_next.ai_emergency_stop
      ),
      jsonb_build_object(
        'original_action', 'RUNTIME_AI_CONFIG_UPDATED',
        'note', v_note
      )
    );
  END IF;

  RETURN public.admin_get_runtime_ocr_monitoring();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_runtime_ai_config(boolean, integer, integer, integer, integer, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_runtime_ai_config(boolean, integer, integer, integer, integer, boolean, text) TO authenticated, service_role;

-- ============================================================================
-- 7. Updated Entitlements RPC (Exposes Real OCR + AI Accumulating Credits)
-- ============================================================================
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
      'eligible_days', 0,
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
    'eligible_days', (credit_state ->> 'eligible_days')::integer,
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
    'utc_month_key', utc_month_key,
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

-- ============================================================================
-- 8. Atomic Usage Check & Consume RPC (OCR + Shared Accumulating AI Credits)
-- ============================================================================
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
  ocr_limit integer := NULL;
  ai_limit integer := NULL;
  current_limit integer := 0;
  current_used integer := 0;
  next_used integer := 0;
  community_daily_used integer := 0;
  community_monthly_used integer := 0;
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

  -- Strict global lock hierarchy: per-user `bf_usage` ALWAYS before `bf_ocr_global` or `bf_ai_global`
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

    credit_state := public.bf_compute_community_ocr_credit_state(v_registered_at, now_ts, community_monthly_used);
    v_earned_credits := (credit_state ->> 'earned_credits')::integer;
    v_available_credits := (credit_state ->> 'available_credits')::integer;

    current_limit := v_earned_credits;
    current_used := community_monthly_used;
    usage_period := 'community:' || utc_month_key;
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
            'monthly_used', community_monthly_used,
            'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
            'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
            'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
            'used_credits', community_monthly_used,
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
            'monthly_used', community_monthly_used,
            'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
            'used_credits', community_monthly_used,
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

  -- Fail-closed checks for runtime config & emergency kill switch (APPLIES TO ALL USERS INCLUDING ADMIN)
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

  -- Authorization & quota evaluation
  IF feature_free_mode_active THEN
    IF is_ocr THEN
      -- Global OCR protection (daily & monthly UTC caps) — APPLIES TO EVERYONE INCLUDING ADMIN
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
      -- Global AI protection (daily & monthly UTC caps) — APPLIES TO EVERYONE INCLUDING ADMIN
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
    ELSIF global_monthly_used >= global_monthly_limit THEN
      is_allowed := false;
      deny_reason := 'global_monthly_limit_reached';
    ELSIF caller_is_admin THEN
      is_allowed := true;
      deny_reason := NULL;
    ELSIF v_available_credits <= 0 THEN
      is_allowed := false;
      deny_reason := 'no_credits_remaining';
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
      'monthly_used', community_monthly_used,
      'monthly_limit', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_monthly_max_credits END,
      'monthly_remaining', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_available_credits END,
      'earned_credits', CASE WHEN caller_is_admin OR NOT feature_free_mode_active THEN NULL ELSE v_earned_credits END,
      'used_credits', community_monthly_used,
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
  next_community_monthly_used := community_monthly_used;
  v_next_available_credits := v_available_credits;

  IF COALESCE(p_consume, true) THEN
    IF feature_free_mode_active AND is_ocr THEN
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
      next_used := next_community_monthly_used;

      next_credit_state := public.bf_compute_community_ocr_credit_state(
        v_registered_at,
        now_ts,
        next_community_monthly_used
      );
      v_earned_credits := (next_credit_state ->> 'earned_credits')::integer;
      v_next_available_credits := (next_credit_state ->> 'available_credits')::integer;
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

    clean_meta := (COALESCE(p_metadata, '{}'::jsonb) - 'status' - 'user_id')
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
-- 9. Cross-Boundary Atomic Refund RPC (OCR + Shared AI Pool Community & Commercial)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.refund_feature_usage(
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
  uid uuid := auth.uid();
  clean_req_id text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  raw_requested_feature text := NULLIF(upper(trim(COALESCE(p_feature_name, ''))), '');
  requested_feature text := NULL;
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

  IF clean_req_id IS NULL
     OR char_length(clean_req_id) < 3
     OR char_length(clean_req_id) > 128
     OR clean_req_id !~ '^[A-Za-z0-9._:-]+$' THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_request');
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
  END IF;

  IF to_regclass('public.feature_usage_logs') IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'tables_missing');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  SELECT * INTO cfg_row
  FROM public.app_runtime_config
  WHERE id = 1
  LIMIT 1;

  prof_row := public.ensure_current_user_profile(NULL);
  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';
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
  -- Cross-month refund restores ONLY `c_month` row so historical expired credits NEVER spill into current month.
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
        'refunded_at', now_ts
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
      'refunded_in_period', current_period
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

REVOKE ALL ON FUNCTION public.refund_feature_usage(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_feature_usage(text, text, text) TO authenticated, service_role;
