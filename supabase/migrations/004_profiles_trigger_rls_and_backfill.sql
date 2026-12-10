-- Supabase Profile Creation & Existing-User Recovery Migration
-- Fixes empty `public.profiles` by:
-- 1. Ensuring strict per-user RLS policies on `public.profiles` (SELECT / INSERT / UPDATE).
-- 2. Adding a SECURITY DEFINER `auth.users` trigger (`on_auth_user_created`) for automatic profile creation on Email & Google signups.
-- 3. Adding `public.ensure_current_user_profile` RPC for authenticated login recovery.
-- 4. Backfilling all existing `auth.users` rows that currently have no row in `public.profiles`.
-- Note: Does NOT modify user data tables (`user_expenses`, `user_incomes`, `home_inventory`, `user_budgets`, `user_savings`, etc.).

-- Helper expression for resolving display_name safely from auth.users metadata/email
CREATE OR REPLACE FUNCTION public.bf_resolve_auth_display_name(
  raw_meta jsonb,
  user_email text,
  preferred_name text DEFAULT NULL
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(
    NULLIF(btrim(preferred_name), ''),
    NULLIF(btrim(raw_meta->>'display_name'), ''),
    NULLIF(btrim(raw_meta->>'full_name'), ''),
    NULLIF(btrim(raw_meta->>'name'), ''),
    NULLIF(split_part(COALESCE(user_email, ''), '@', 1), ''),
    'User'
  );
$$;

-- 1. Enable RLS & ensure per-user policies exist on `public.profiles`
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'bf_profiles_select_own'
    ) THEN
      CREATE POLICY bf_profiles_select_own
        ON public.profiles
        FOR SELECT
        TO authenticated
        USING (auth.uid() = id);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'bf_profiles_insert_own'
    ) THEN
      CREATE POLICY bf_profiles_insert_own
        ON public.profiles
        FOR INSERT
        TO authenticated
        WITH CHECK (auth.uid() = id);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'bf_profiles_update_own'
    ) THEN
      CREATE POLICY bf_profiles_update_own
        ON public.profiles
        FOR UPDATE
        TO authenticated
        USING (auth.uid() = id)
        WITH CHECK (auth.uid() = id);
    END IF;
  END IF;
END $$;

-- 2. Trigger function: auto-create a TRIAL profile whenever a new row enters `auth.users`
CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  resolved_name text;
  now_ts timestamptz := now();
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
    'TRIAL',
    'ACTIVE',
    now_ts,
    now_ts + interval '7 days',
    COALESCE(NEW.created_at, now_ts)
  )
  ON CONFLICT (id) DO UPDATE
    SET
      email = COALESCE(public.profiles.email, EXCLUDED.email),
      display_name = COALESCE(NULLIF(btrim(public.profiles.display_name), ''), EXCLUDED.display_name);

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'handle_new_auth_user_profile failed for user %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user_profile();

-- 3. Authenticated recovery RPC: guarantees current signed-in user has a profile row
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
      'TRIAL',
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
       OR NULLIF(btrim(COALESCE(prof_row.display_name, '')), '') IS NULL THEN
      UPDATE public.profiles
      SET
        email = COALESCE(public.profiles.email, auth_row.email),
        display_name = COALESCE(NULLIF(btrim(public.profiles.display_name), ''), resolved_name)
      WHERE id = uid
      RETURNING * INTO prof_row;
    END IF;
  END IF;

  RETURN prof_row;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_current_user_profile(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_current_user_profile(text) TO authenticated, service_role;

-- 4. One-time idempotent backfill for ALL existing `auth.users` missing from `public.profiles`
DO $$
DECLARE
  now_ts timestamptz := now();
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    INSERT INTO public.profiles (
      id,
      email,
      display_name,
      plan,
      subscription_status,
      trial_start,
      trial_end,
      created_at
    )
    SELECT
      u.id,
      u.email,
      public.bf_resolve_auth_display_name(u.raw_user_meta_data, u.email, NULL),
      'TRIAL',
      'ACTIVE',
      now_ts,
      now_ts + interval '7 days',
      COALESCE(u.created_at, now_ts)
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE p.id IS NULL
    ON CONFLICT (id) DO NOTHING;

    -- Backfill any existing profile rows that have NULL email or blank display_name
    UPDATE public.profiles p
    SET
      email = COALESCE(p.email, u.email),
      display_name = COALESCE(
        NULLIF(btrim(p.display_name), ''),
        public.bf_resolve_auth_display_name(u.raw_user_meta_data, u.email, NULL)
      )
    FROM auth.users u
    WHERE p.id = u.id
      AND (
        (p.email IS NULL AND u.email IS NOT NULL)
        OR NULLIF(btrim(COALESCE(p.display_name, '')), '') IS NULL
      );
  END IF;
END $$;
