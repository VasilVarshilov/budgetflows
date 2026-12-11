-- Admin Portal Schema Reconciliation Migration
-- Fixes live schema mismatches between Admin Portal / Subscription usage resets and Supabase tables:
-- 1. Adds `usage_reset_date` and `updated_at` cleanly to `public.usage_stats` (backfilling NULL reset dates to +1 month).
-- 2. Adds optional `updated_at` cleanly to `public.profiles` with automatic update trigger parity.
-- 3. Refreshes `public.usage_stats_with_users` (since PostgreSQL captures `us.*` columns at view creation time).
-- All statements are idempotent and preserve existing user records.

CREATE OR REPLACE FUNCTION public.bf_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Reconcile `public.usage_stats` columns required for monthly quota reset cycles
DO $$
BEGIN
  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'usage_reset_date'
    ) THEN
      ALTER TABLE public.usage_stats
        ADD COLUMN usage_reset_date timestamptz NOT NULL DEFAULT (now() + interval '1 month');
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'updated_at'
    ) THEN
      ALTER TABLE public.usage_stats
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
    END IF;

    UPDATE public.usage_stats
    SET usage_reset_date = now() + interval '1 month'
    WHERE usage_reset_date IS NULL;

    DROP TRIGGER IF EXISTS bf_set_updated_at_trigger ON public.usage_stats;
    CREATE TRIGGER bf_set_updated_at_trigger
      BEFORE UPDATE ON public.usage_stats
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_set_updated_at();
  END IF;
END $$;

-- 2. Reconcile optional `updated_at` column on `public.profiles`
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'updated_at'
    ) THEN
      ALTER TABLE public.profiles
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
    END IF;

    DROP TRIGGER IF EXISTS bf_set_updated_at_trigger ON public.profiles;
    CREATE TRIGGER bf_set_updated_at_trigger
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_set_updated_at();
  END IF;
END $$;

-- 3. Refresh `public.usage_stats_with_users` view so `usage_reset_date` and `updated_at` are exposed
DO $$
BEGIN
  IF to_regclass('public.usage_stats') IS NOT NULL AND to_regclass('public.profiles') IS NOT NULL THEN
    EXECUTE 'DROP VIEW IF EXISTS public.usage_stats_with_users';
    EXECUTE $v$
      CREATE VIEW public.usage_stats_with_users
      WITH (security_invoker = true) AS
      SELECT
        p.email AS user_email,
        p.display_name AS display_name,
        p.plan AS user_plan,
        p.subscription_status AS user_subscription_status,
        us.*
      FROM public.usage_stats us
      LEFT JOIN public.profiles p ON p.id = us.user_id
    $v$;

    EXECUTE 'REVOKE ALL ON public.usage_stats_with_users FROM PUBLIC, anon';
    EXECUTE 'GRANT SELECT ON public.usage_stats_with_users TO authenticated, service_role';
  END IF;
END $$;
