-- Static Deployment (GitHub Pages) Admin Portal Migration
-- Removes dependency on Express /api/admin/* endpoints by enabling RLS-secured
-- direct Supabase queries and admin role/profile management via Supabase RPC & policies.
-- Existing data tables remain strictly isolated per user (`auth.uid() = user_id`) for non-admins.

-- 1. Helper function: verify whether the signed-in caller has ADMIN role
CREATE OR REPLACE FUNCTION public.is_current_user_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND upper(coalesce(p.role, 'USER')) = 'ADMIN'
    ) THEN true
    WHEN lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vasil.varshilov13@gmail.com' THEN true
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.is_current_user_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_current_user_admin() TO authenticated, service_role;

-- 2. Update role protection trigger:
--    Allow `service_role` OR verified `ADMIN` callers to update another user's role,
--    while strictly blocking non-admin self-escalation, self-demotion, and primary admin demotion.
CREATE OR REPLACE FUNCTION public.bf_protect_profile_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  jwt_role text := current_setting('request.jwt.claim.role', true);
  caller_is_admin boolean := public.is_current_user_admin();
BEGIN
  IF COALESCE(jwt_role, '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF auth.uid() IS NULL OR NOT caller_is_admin THEN
      RAISE EXCEPTION 'Unauthorized: only administrators can modify account roles';
    END IF;

    IF NEW.id = auth.uid() AND upper(coalesce(NEW.role, 'USER')) = 'USER' AND upper(coalesce(OLD.role, 'USER')) = 'ADMIN' THEN
      RAISE EXCEPTION 'Safety guard: You cannot remove your own admin role.';
    END IF;

    IF lower(trim(coalesce(OLD.email, ''))) = 'vasil.varshilov13@gmail.com' AND upper(coalesce(NEW.role, 'USER')) = 'USER' THEN
      RAISE EXCEPTION 'Primary bootstrap administrator account cannot be demoted.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bf_protect_profile_role_change ON public.profiles;
CREATE TRIGGER trg_bf_protect_profile_role_change
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_profile_role_change();

-- 3. Admin RLS Policies across all platform telemetry & management tables
DO $$
DECLARE
  tbl text;
  select_only_tables text[] := ARRAY[
    'feature_usage_logs',
    'user_devices',
    'cloud_sync_metadata',
    'user_monthly_records',
    'user_expenses',
    'user_incomes',
    'home_inventory',
    'user_budgets',
    'shopping_checklists',
    'savings_goals',
    'user_savings'
  ];
BEGIN
  -- profiles (Admin can view/insert/update user plans, statuses, trials, and roles)
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'bf_admin_profiles_select'
    ) THEN
      CREATE POLICY bf_admin_profiles_select
        ON public.profiles FOR SELECT TO authenticated
        USING (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'bf_admin_profiles_insert'
    ) THEN
      CREATE POLICY bf_admin_profiles_insert
        ON public.profiles FOR INSERT TO authenticated
        WITH CHECK (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'bf_admin_profiles_update'
    ) THEN
      CREATE POLICY bf_admin_profiles_update
        ON public.profiles FOR UPDATE TO authenticated
        USING (public.is_current_user_admin())
        WITH CHECK (public.is_current_user_admin());
    END IF;
  END IF;

  -- usage_stats (Admin can inspect and reset user monthly counters)
  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    ALTER TABLE public.usage_stats ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_admin_usage_stats_select'
    ) THEN
      CREATE POLICY bf_admin_usage_stats_select
        ON public.usage_stats FOR SELECT TO authenticated
        USING (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_admin_usage_stats_insert'
    ) THEN
      CREATE POLICY bf_admin_usage_stats_insert
        ON public.usage_stats FOR INSERT TO authenticated
        WITH CHECK (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_admin_usage_stats_update'
    ) THEN
      CREATE POLICY bf_admin_usage_stats_update
        ON public.usage_stats FOR UPDATE TO authenticated
        USING (public.is_current_user_admin())
        WITH CHECK (public.is_current_user_admin());
    END IF;
  END IF;

  -- upgrade_requests (Admin can read and approve/reject pending requests)
  IF to_regclass('public.upgrade_requests') IS NOT NULL THEN
    ALTER TABLE public.upgrade_requests ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'upgrade_requests' AND policyname = 'bf_admin_upgrade_requests_select'
    ) THEN
      CREATE POLICY bf_admin_upgrade_requests_select
        ON public.upgrade_requests FOR SELECT TO authenticated
        USING (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'upgrade_requests' AND policyname = 'bf_admin_upgrade_requests_update'
    ) THEN
      CREATE POLICY bf_admin_upgrade_requests_update
        ON public.upgrade_requests FOR UPDATE TO authenticated
        USING (public.is_current_user_admin())
        WITH CHECK (public.is_current_user_admin());
    END IF;
  END IF;

  -- admin_audit_logs (Admins can read & append audit logs; non-admins remain strictly denied by RLS)
  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT ON public.admin_audit_logs TO authenticated;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'admin_audit_logs' AND policyname = 'bf_admin_audit_logs_select'
    ) THEN
      CREATE POLICY bf_admin_audit_logs_select
        ON public.admin_audit_logs FOR SELECT TO authenticated
        USING (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'admin_audit_logs' AND policyname = 'bf_admin_audit_logs_insert'
    ) THEN
      CREATE POLICY bf_admin_audit_logs_insert
        ON public.admin_audit_logs FOR INSERT TO authenticated
        WITH CHECK (public.is_current_user_admin());
    END IF;
  END IF;

  -- Read-only Admin SELECT access on usage logs, devices, cloud sync metadata & domain tables
  FOREACH tbl IN ARRAY select_only_tables
  LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = tbl
          AND policyname = format('bf_admin_select_%s', tbl)
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_current_user_admin())',
          format('bf_admin_select_%s', tbl),
          tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;

-- 4. Grant SELECT to authenticated on `*_with_users` security_invoker support views
-- Because all support views use `WITH (security_invoker = true)`, regular users remain restricted
-- to only their own underlying rows, while authenticated Admins can query all rows directly.
DO $$
DECLARE
  v text;
  support_views text[] := ARRAY[
    'expenses_with_users',
    'income_with_users',
    'inventory_with_users',
    'budgets_with_users',
    'savings_with_users',
    'monthly_records_with_users',
    'shopping_checklists_with_users',
    'savings_goals_with_users',
    'feature_usage_logs_with_users',
    'usage_stats_with_users',
    'upgrade_requests_with_users',
    'user_devices_with_users',
    'admin_audit_logs_with_users'
  ];
BEGIN
  FOREACH v IN ARRAY support_views
  LOOP
    IF to_regclass(format('public.%I', v)) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated', v);
    END IF;
  END LOOP;
END $$;

-- 5. Admin RPC: Read Auth User Directory (last_sign_in_at, auth_provider, missing-profile detection)
-- Strictly verifies `public.is_current_user_admin()` before querying `auth.users`.
CREATE OR REPLACE FUNCTION public.admin_list_auth_users()
RETURNS TABLE (
  id uuid,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  auth_provider text,
  display_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator access required.';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    u.email::text,
    u.created_at,
    u.last_sign_in_at,
    lower(coalesce(u.raw_app_meta_data ->> 'provider', 'email'))::text AS auth_provider,
    public.bf_resolve_auth_display_name(u.raw_user_meta_data, u.email, NULL)::text AS display_name
  FROM auth.users u
  ORDER BY u.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_auth_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_auth_users() TO authenticated, service_role;

-- 6. Admin RPC: Recover Missing Profile from `auth.users` & Write Audit Entry
CREATE OR REPLACE FUNCTION public.admin_recover_user_profile(
  target_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  caller_id uuid := auth.uid();
  caller_email text := coalesce(nullif(auth.jwt() ->> 'email', ''), 'admin');
  auth_row auth.users%ROWTYPE;
  prof_row public.profiles%ROWTYPE;
  resolved_name text;
  now_ts timestamptz := now();
  is_bootstrap boolean := false;
  was_created boolean := false;
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator access required.';
  END IF;

  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user ID is required.';
  END IF;

  SELECT * INTO prof_row
  FROM public.profiles
  WHERE id = target_user_id;

  IF prof_row.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'created', false,
      'profile', to_jsonb(prof_row)
    );
  END IF;

  SELECT * INTO auth_row
  FROM auth.users
  WHERE id = target_user_id;

  IF auth_row.id IS NULL THEN
    RAISE EXCEPTION 'Target authentication user not found.';
  END IF;

  resolved_name := public.bf_resolve_auth_display_name(
    auth_row.raw_user_meta_data,
    auth_row.email,
    NULL
  );
  is_bootstrap := lower(trim(coalesce(auth_row.email, ''))) = 'vasil.varshilov13@gmail.com';

  INSERT INTO public.profiles (
    id,
    email,
    display_name,
    role,
    plan,
    subscription_status,
    trial_start,
    trial_end,
    created_at
  )
  VALUES (
    auth_row.id,
    auth_row.email,
    resolved_name,
    CASE WHEN is_bootstrap THEN 'ADMIN' ELSE 'USER' END,
    CASE WHEN is_bootstrap THEN 'PREMIUM' ELSE 'TRIAL' END,
    'ACTIVE',
    now_ts,
    now_ts + interval '7 days',
    coalesce(auth_row.created_at, now_ts)
  )
  ON CONFLICT (id) DO NOTHING;

  was_created := FOUND;

  SELECT * INTO prof_row
  FROM public.profiles
  WHERE id = target_user_id;

  IF was_created THEN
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
      caller_id,
      caller_email,
      'PROFILE_RECOVERED',
      target_user_id,
      auth_row.email,
      jsonb_build_object('profile_exists', false),
      jsonb_build_object(
        'profile_exists', true,
        'plan', prof_row.plan,
        'subscription_status', prof_row.subscription_status
      ),
      jsonb_build_object('source', 'supabase_admin_portal_recovery')
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'created', was_created,
    'profile', to_jsonb(prof_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_recover_user_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_recover_user_profile(uuid) TO authenticated, service_role;
