-- Subscription Enforcement, Admin Roles, & Admin Controls Phase 2 Migration
-- 1. Adds independent `role` ('USER' | 'ADMIN') column to `public.profiles`
-- 2. Protects `public.profiles.role` from self-escalation via client RLS updates
-- 3. Bootstraps default admin (`vasil.varshilov13@gmail.com`) as ADMIN + PREMIUM + ACTIVE
-- 4. Updates signup trigger & profile recovery RPC to assign roles cleanly
-- 5. Updates `subscription_limits` (PREMIUM OCR = 100, AI = 250; PRO = 15/50; TRIAL = 10/25; BASIC = 0/0)
-- 6. Expands `admin_audit_logs` action CHECK constraint for Phase 2 actions

-- 1. Add `role` column to `public.profiles`
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role'
    ) THEN
      ALTER TABLE public.profiles
        ADD COLUMN role text NOT NULL DEFAULT 'USER';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'profiles_role_check' AND conrelid = 'public.profiles'::regclass
    ) THEN
      ALTER TABLE public.profiles
        ADD CONSTRAINT profiles_role_check CHECK (role IN ('USER', 'ADMIN'));
    END IF;

    -- Bootstrap initial platform administrator (role = ADMIN, plan = PREMIUM, subscription_status = ACTIVE)
    UPDATE public.profiles
    SET
      role = 'ADMIN',
      plan = 'PREMIUM',
      subscription_status = 'ACTIVE'
    WHERE lower(trim(COALESCE(email, ''))) = 'vasil.varshilov13@gmail.com';
  END IF;
END $$;

-- 2. Prevent authenticated clients from self-promoting their `profiles.role` via RLS
CREATE OR REPLACE FUNCTION public.bf_protect_profile_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  jwt_role text := current_setting('request.jwt.claim.role', true);
BEGIN
  IF COALESCE(jwt_role, '') <> 'service_role' AND auth.uid() IS NOT NULL THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Unauthorized: role cannot be modified by non-service callers';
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

-- 3. Update signup trigger and recovery RPC so default admin receives ADMIN + PREMIUM automatically
CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  resolved_name text;
  now_ts timestamptz := now();
  is_default_admin boolean := lower(trim(COALESCE(NEW.email, ''))) = 'vasil.varshilov13@gmail.com';
BEGIN
  resolved_name := public.bf_resolve_auth_display_name(
    NEW.raw_user_meta_data,
    NEW.email,
    NULL
  );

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
    NEW.id,
    NEW.email,
    resolved_name,
    CASE WHEN is_default_admin THEN 'ADMIN' ELSE 'USER' END,
    CASE WHEN is_default_admin THEN 'PREMIUM' ELSE 'TRIAL' END,
    'ACTIVE',
    now_ts,
    now_ts + interval '7 days',
    COALESCE(NEW.created_at, now_ts)
  )
  ON CONFLICT (id) DO UPDATE
    SET
      email = COALESCE(public.profiles.email, EXCLUDED.email),
      display_name = COALESCE(NULLIF(btrim(public.profiles.display_name), ''), EXCLUDED.display_name),
      role = CASE WHEN is_default_admin THEN 'ADMIN' ELSE public.profiles.role END;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'handle_new_auth_user_profile failed for user %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_current_user_profile(
  preferred_display_name text DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  auth_row auth.users%ROWTYPE;
  prof_row public.profiles%ROWTYPE;
  resolved_name text;
  now_ts timestamptz := now();
  is_default_admin boolean;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to ensure user profile';
  END IF;

  SELECT * INTO auth_row
  FROM auth.users
  WHERE id = uid;

  IF auth_row.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user not found in auth.users';
  END IF;

  is_default_admin := lower(trim(COALESCE(auth_row.email, ''))) = 'vasil.varshilov13@gmail.com';

  SELECT * INTO prof_row
  FROM public.profiles
  WHERE id = uid;

  resolved_name := public.bf_resolve_auth_display_name(
    auth_row.raw_user_meta_data,
    auth_row.email,
    preferred_display_name
  );

  IF prof_row.id IS NULL THEN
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
      uid,
      auth_row.email,
      resolved_name,
      CASE WHEN is_default_admin THEN 'ADMIN' ELSE 'USER' END,
      CASE WHEN is_default_admin THEN 'PREMIUM' ELSE 'TRIAL' END,
      'ACTIVE',
      now_ts,
      now_ts + interval '7 days',
      COALESCE(auth_row.created_at, now_ts)
    )
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO prof_row
    FROM public.profiles
    WHERE id = uid;
  ELSE
    IF (prof_row.email IS NULL AND auth_row.email IS NOT NULL)
       OR NULLIF(btrim(COALESCE(prof_row.display_name, '')), '') IS NULL
       OR (is_default_admin AND COALESCE(prof_row.role, 'USER') <> 'ADMIN') THEN
      UPDATE public.profiles
      SET
        email = COALESCE(public.profiles.email, auth_row.email),
        display_name = COALESCE(NULLIF(btrim(public.profiles.display_name), ''), resolved_name),
        role = CASE WHEN is_default_admin THEN 'ADMIN' ELSE COALESCE(public.profiles.role, 'USER') END
      WHERE id = uid
      RETURNING * INTO prof_row;
    END IF;
  END IF;

  RETURN prof_row;
END;
$$;

-- 4. Update `public.subscription_limits` for Phase 2 quotas (PREMIUM OCR = 100, AI = 250)
DO $$
BEGIN
  IF to_regclass('public.subscription_limits') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'subscription_limits' AND column_name = 'plan'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'subscription_limits' AND column_name = 'ocr_limit'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'subscription_limits' AND column_name = 'ai_limit'
     ) THEN
    INSERT INTO public.subscription_limits (plan, ocr_limit, ai_limit)
    VALUES
      ('TRIAL', 10, 25),
      ('BASIC', 0, 0),
      ('PRO', 15, 50),
      ('PREMIUM', 100, 250)
    ON CONFLICT (plan) DO UPDATE
      SET
        ocr_limit = EXCLUDED.ocr_limit,
        ai_limit = EXCLUDED.ai_limit;
  END IF;
END $$;

-- 5. Expand `admin_audit_logs` action CHECK constraint for Phase 2 admin actions
DO $$
BEGIN
  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    ALTER TABLE public.admin_audit_logs
      DROP CONSTRAINT IF EXISTS admin_audit_logs_action_check;

    ALTER TABLE public.admin_audit_logs
      ADD CONSTRAINT admin_audit_logs_action_check CHECK (
        action IN (
          'PLAN_CHANGED',
          'TRIAL_EXPIRED',
          'USAGE_RESET',
          'OCR_USAGE_RESET',
          'AI_USAGE_RESET',
          'ROLE_CHANGED',
          'PROMOTED_TO_ADMIN',
          'DEMOTED_TO_USER',
          'UPGRADE_APPROVED',
          'UPGRADE_REJECTED',
          'SUBSCRIPTION_STATUS_UPDATED',
          'PROFILE_RECOVERED',
          'MANUAL_MODIFICATION'
        )
      );
  END IF;
END $$;
