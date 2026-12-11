-- Opt-In 7-Day Trial & PRO -> PLUS Rename Migration
-- 1. Adds `trial_used boolean NOT NULL DEFAULT false` to `public.profiles`.
-- 2. Backfills `trial_used = true` ONLY for users currently on TRIAL, with trial dates set, or EXPIRED status.
-- 3. Safely migrates existing 'PRO' plan records to 'PLUS' in `profiles`, `upgrade_requests`, and `subscription_limits`.
-- 4. Updates registration trigger (`handle_new_auth_user_profile`), recovery RPC (`ensure_current_user_profile`),
--    and admin recovery RPC (`admin_recover_user_profile`) so new non-admin users start on 'BASIC' with `trial_used = false`.
-- 5. Adds `public.activate_current_user_trial()` RPC + `bf_protect_profile_trial_once` trigger for strict one-time trial activation.
-- Note: Preserves all user financial data, active trials, OCR logs, and admin privileges.

-- 1. Schema updates on `public.profiles`: `trial_used` column, default `plan = 'BASIC'`, safe backfill & PRO -> PLUS rename
DO $$
DECLARE
  c record;
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'trial_used'
    ) THEN
      ALTER TABLE public.profiles
        ADD COLUMN trial_used boolean NOT NULL DEFAULT false;
    END IF;

    -- Backfill `trial_used = true` only for users who have already used/started a trial
    UPDATE public.profiles
    SET trial_used = true
    WHERE trial_used = false
      AND (
        upper(trim(COALESCE(plan, ''))) = 'TRIAL'
        OR trial_start IS NOT NULL
        OR trial_end IS NOT NULL
        OR upper(trim(COALESCE(subscription_status, ''))) = 'EXPIRED'
      );

    -- Drop any existing CHECK constraints referencing `plan` on `public.profiles` before data/constraint update
    FOR c IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.profiles'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%plan%'
    LOOP
      EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', c.conname);
    END LOOP;

    -- Rename existing PRO plan values to PLUS without dropping user records
    UPDATE public.profiles
    SET plan = 'PLUS'
    WHERE upper(trim(COALESCE(plan, ''))) = 'PRO';

    ALTER TABLE public.profiles
      ALTER COLUMN plan SET DEFAULT 'BASIC';

    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_plan_check CHECK (plan IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM'));
  END IF;
END $$;

-- 2. Migrate `public.upgrade_requests` from PRO -> PLUS
DO $$
DECLARE
  c record;
BEGIN
  IF to_regclass('public.upgrade_requests') IS NOT NULL THEN
    FOR c IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.upgrade_requests'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%requested_plan%'
    LOOP
      EXECUTE format('ALTER TABLE public.upgrade_requests DROP CONSTRAINT IF EXISTS %I', c.conname);
    END LOOP;

    UPDATE public.upgrade_requests
    SET requested_plan = 'PLUS'
    WHERE upper(trim(COALESCE(requested_plan, ''))) = 'PRO';

    ALTER TABLE public.upgrade_requests
      ADD CONSTRAINT upgrade_requests_requested_plan_check CHECK (requested_plan IN ('PLUS', 'PREMIUM'));
  END IF;
END $$;

-- 3. Migrate `public.subscription_limits` from PRO -> PLUS (TRIAL: 10/25, BASIC: 0/0, PLUS: 15/50, PREMIUM: 100/250)
DO $$
DECLARE
  c record;
BEGIN
  IF to_regclass('public.subscription_limits') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'subscription_limits' AND column_name = 'plan'
     ) THEN
    FOR c IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.subscription_limits'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%plan%'
    LOOP
      EXECUTE format('ALTER TABLE public.subscription_limits DROP CONSTRAINT IF EXISTS %I', c.conname);
    END LOOP;

    -- Remove legacy PRO row after transferring or before upserting PLUS
    DELETE FROM public.subscription_limits
    WHERE upper(trim(COALESCE(plan, ''))) = 'PRO';

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'subscription_limits' AND column_name = 'ocr_limit'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'subscription_limits' AND column_name = 'ai_limit'
    ) THEN
      INSERT INTO public.subscription_limits (plan, ocr_limit, ai_limit)
      VALUES
        ('TRIAL', 10, 25),
        ('BASIC', 0, 0),
        ('PLUS', 15, 50),
        ('PREMIUM', 100, 250)
      ON CONFLICT (plan) DO UPDATE
        SET
          ocr_limit = EXCLUDED.ocr_limit,
          ai_limit = EXCLUDED.ai_limit;
    END IF;

    ALTER TABLE public.subscription_limits
      ADD CONSTRAINT subscription_limits_plan_check CHECK (plan IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM'));
  END IF;
END $$;

-- 4. Update signup trigger: new non-admin users register on BASIC with `trial_used = false` and NULL trial dates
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
    trial_used,
    trial_start,
    trial_end,
    created_at
  )
  VALUES (
    NEW.id,
    NEW.email,
    resolved_name,
    CASE WHEN is_default_admin THEN 'ADMIN' ELSE 'USER' END,
    CASE WHEN is_default_admin THEN 'PREMIUM' ELSE 'BASIC' END,
    'ACTIVE',
    false,
    NULL,
    NULL,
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

-- 5. Update user profile recovery RPC: default recovered non-admin users to BASIC + `trial_used = false`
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
      trial_used,
      trial_start,
      trial_end,
      created_at
    )
    VALUES (
      uid,
      auth_row.email,
      resolved_name,
      CASE WHEN is_default_admin THEN 'ADMIN' ELSE 'USER' END,
      CASE WHEN is_default_admin THEN 'PREMIUM' ELSE 'BASIC' END,
      'ACTIVE',
      false,
      NULL,
      NULL,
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

REVOKE ALL ON FUNCTION public.ensure_current_user_profile(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_current_user_profile(text) TO authenticated, service_role;

-- 6. Update admin recovery RPC so recovered missing non-admin profiles start on BASIC with `trial_used = false`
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
    trial_used,
    trial_start,
    trial_end,
    created_at
  )
  VALUES (
    auth_row.id,
    auth_row.email,
    resolved_name,
    CASE WHEN is_bootstrap THEN 'ADMIN' ELSE 'USER' END,
    CASE WHEN is_bootstrap THEN 'PREMIUM' ELSE 'BASIC' END,
    'ACTIVE',
    false,
    NULL,
    NULL,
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
        'subscription_status', prof_row.subscription_status,
        'trial_used', prof_row.trial_used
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

-- 7. Protect `trial_used` and plan self-escalation on `public.profiles` for non-admin callers
CREATE OR REPLACE FUNCTION public.bf_protect_profile_trial_once()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  jwt_role text := current_setting('request.jwt.claim.role', true);
  caller_is_admin boolean := public.is_current_user_admin();
  old_plan text := upper(trim(COALESCE(OLD.plan, 'BASIC')));
  new_plan text := upper(trim(COALESCE(NEW.plan, 'BASIC')));
  old_trial_used boolean := COALESCE(OLD.trial_used, false);
  new_trial_used boolean := COALESCE(NEW.trial_used, false);
  new_status text := upper(trim(COALESCE(NEW.subscription_status, 'ACTIVE')));
BEGIN
  IF COALESCE(jwt_role, '') = 'service_role' OR caller_is_admin THEN
    RETURN NEW;
  END IF;

  -- Never allow non-admin callers to clear trial_used once used
  IF old_trial_used AND NOT new_trial_used THEN
    RAISE EXCEPTION 'Unauthorized: trial_used flag cannot be reset once activated.';
  END IF;

  IF new_plan IS DISTINCT FROM old_plan THEN
    -- Allow valid one-time opt-in: BASIC (trial_used = false) -> TRIAL (trial_used = true)
    IF old_plan = 'BASIC' AND NOT old_trial_used AND new_plan = 'TRIAL' THEN
      NEW.trial_used := true;
      NEW.subscription_status := 'ACTIVE';
      RETURN NEW;
    END IF;

    -- Allow automatic expiration sync: TRIAL -> BASIC (EXPIRED, trial_used = true)
    IF old_plan = 'TRIAL' AND new_plan = 'BASIC' AND new_status = 'EXPIRED' THEN
      NEW.trial_used := true;
      RETURN NEW;
    END IF;

    -- Block repeat trials or self-upgrading to PLUS / PREMIUM
    IF new_plan = 'TRIAL' AND old_trial_used THEN
      RAISE EXCEPTION 'Free 7-day trial has already been used for this account.';
    END IF;

    RAISE EXCEPTION 'Unauthorized: subscription plan changes require trial activation or admin approval.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bf_protect_profile_trial_once ON public.profiles;
CREATE TRIGGER trg_bf_protect_profile_trial_once
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_profile_trial_once();

-- 8. One-time opt-in Trial activation RPC for the authenticated user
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
