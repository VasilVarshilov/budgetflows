-- Admin Portal Phase 1 Migration
-- Adds `admin_audit_logs` and `user_devices` tables plus read-only `*_with_users` admin views.
-- Existing tables (`profiles`, `usage_stats`, `upgrade_requests`, `subscription_limits`,
-- `feature_usage_logs`, `user_expenses`, `user_incomes`, `user_budgets`, `user_savings`,
-- `home_inventory`, `shopping_checklists`, `cloud_sync_metadata`) are NOT modified or recreated.

-- 1. Admin Audit Logs (immutable platform administration trail)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_email text NOT NULL,
  action text NOT NULL CHECK (
    action IN (
      'PLAN_CHANGED',
      'UPGRADE_APPROVED',
      'UPGRADE_REJECTED',
      'SUBSCRIPTION_STATUS_UPDATED',
      'PROFILE_RECOVERED',
      'MANUAL_MODIFICATION'
    )
  ),
  target_user_id uuid,
  target_email text,
  previous_value jsonb,
  new_value jsonb,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx
  ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS admin_audit_logs_target_user_idx
  ON public.admin_audit_logs (target_user_id, created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.admin_audit_logs TO service_role;

-- 2. User Devices (lightweight device tracking for sync support & debugging)
CREATE TABLE IF NOT EXISTS public.user_devices (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id text NOT NULL,
  device_label text NOT NULL DEFAULT 'Desktop',
  platform text NOT NULL DEFAULT 'web',
  browser_info text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS user_devices_user_last_seen_idx
  ON public.user_devices (user_id, last_seen_at DESC);

ALTER TABLE public.user_devices ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_devices' AND policyname = 'bf_devices_select_own'
  ) THEN
    CREATE POLICY bf_devices_select_own
      ON public.user_devices FOR SELECT TO authenticated
      USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_devices' AND policyname = 'bf_devices_insert_own'
  ) THEN
    CREATE POLICY bf_devices_insert_own
      ON public.user_devices FOR INSERT TO authenticated
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_devices' AND policyname = 'bf_devices_update_own'
  ) THEN
    CREATE POLICY bf_devices_update_own
      ON public.user_devices FOR UPDATE TO authenticated
      USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_devices' AND policyname = 'bf_devices_delete_own'
  ) THEN
    CREATE POLICY bf_devices_delete_own
      ON public.user_devices FOR DELETE TO authenticated
      USING (auth.uid() = user_id);
  END IF;
END $$;

-- 3. Admin Support Views for the two new Admin Portal tables
DROP VIEW IF EXISTS public.user_devices_with_users;
CREATE VIEW public.user_devices_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  ud.*
FROM public.user_devices ud
LEFT JOIN public.profiles p ON p.id = ud.user_id;

REVOKE ALL ON public.user_devices_with_users FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_devices_with_users TO service_role;

DROP VIEW IF EXISTS public.admin_audit_logs_with_users;
CREATE VIEW public.admin_audit_logs_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS current_target_email,
  p.display_name AS target_display_name,
  p.plan AS current_target_plan,
  aal.*
FROM public.admin_audit_logs aal
LEFT JOIN public.profiles p ON p.id = aal.target_user_id;

REVOKE ALL ON public.admin_audit_logs_with_users FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_audit_logs_with_users TO service_role;
