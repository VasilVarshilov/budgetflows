-- ============================================================================
-- Migration 018: Harden public.profiles Role & Email Integrity (Review-Only)
-- ============================================================================
-- NOT EXECUTED AUTOMATICALLY. Review carefully and apply manually when ready.
--
-- Scope:
-- - Non-destructive, transactional hardening of `public.profiles` role/email
--   triggers, `public.is_current_user_admin()`, `handle_new_auth_user_profile()`,
--   and `ensure_current_user_profile()`.
-- - Does NOT delete rows, alter existing profiles, or demote existing ADMINs.
-- - Does NOT modify existing RLS policies (`004` / `007`).
--
-- Trusted Execution Context Model (important):
-- - `auth.uid() IS NULL` is NEVER treated as proof of privilege.
-- - Inside `SECURITY DEFINER` triggers, `current_user` is the function owner
--   (`postgres`), so `session_user` + `auth.role()` are used instead:
--     1. `service_role` API / Edge Functions: `auth.role() = 'service_role'`
--     2. Direct SQL operator / migrations: `COALESCE(auth.role(), '') = ''`
--        AND `session_user IN ('postgres', 'supabase_admin')`
--     3. Supabase Auth signup trigger (`on_auth_user_created`):
--        `COALESCE(auth.role(), '') = ''`
--        AND `session_user = 'supabase_auth_admin'`
--        (still verifies `auth.users.email_confirmed_at IS NOT NULL` before
--        allowing primary-admin bootstrap `role = 'ADMIN'`)
--     4. PostgREST `authenticated` / `anon` requests (including inside
--        `SECURITY DEFINER` RPCs): `session_user = 'authenticator'` and
--        `auth.role() IN ('authenticated', 'anon')` -> STRICTLY UNTRUSTED.
-- ============================================================================

BEGIN;

-- 1. Harden `public.is_current_user_admin()`
--    - Checks `public.profiles.role = 'ADMIN'` (protected by trigger below), OR
--    - Authoritative confirmed `auth.users.email` matching the primary admin.
--    - NEVER trusts `public.profiles.email` or unconfirmed email addresses.
CREATE OR REPLACE FUNCTION public.is_current_user_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND upper(btrim(coalesce(p.role, 'USER'))) = 'ADMIN'
    ) THEN true
    WHEN EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND u.email_confirmed_at IS NOT NULL
        AND lower(btrim(coalesce(u.email, ''))) = 'vasil.varshilov13@gmail.com'
    ) THEN true
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_admin() TO authenticated, service_role;

-- 2. Harden `public.bf_protect_profile_role_change()` for BOTH INSERT and UPDATE
CREATE OR REPLACE FUNCTION public.bf_protect_profile_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_auth_role text := COALESCE(NULLIF(auth.role(), ''), '');
  v_session_user text := session_user;
  v_is_service_or_db_operator boolean := (
    v_auth_role = 'service_role'
    OR (v_auth_role = '' AND v_session_user IN ('postgres', 'supabase_admin'))
  );
  v_is_auth_signup_trigger boolean := (
    v_auth_role = '' AND v_session_user = 'supabase_auth_admin'
  );
  v_caller_is_admin boolean := false;
  v_new_role text := upper(btrim(coalesce(NEW.role, 'USER')));
  v_old_role text := '';
  v_auth_email text := '';
  v_auth_confirmed boolean := false;
BEGIN
  -- Normalize blank/whitespace role values cleanly.
  IF NEW.role IS NULL OR btrim(NEW.role) = '' THEN
    NEW.role := 'USER';
    v_new_role := 'USER';
  ELSE
    NEW.role := v_new_role;
  END IF;

  -- Strictly trusted service_role API or direct DB operator/migration context.
  IF v_is_service_or_db_operator THEN
    RETURN NEW;
  END IF;

  -- Restrict non-service callers to canonical application roles ('USER', 'ADMIN').
  IF v_new_role NOT IN ('USER', 'ADMIN') THEN
    IF TG_OP = 'INSERT' AND v_is_auth_signup_trigger THEN
      NEW.role := 'USER';
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Invalid account role: must be USER or ADMIN'
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_new_role <> 'USER' THEN
      -- Lookup authoritative auth.users record (never trust NEW.email or metadata).
      SELECT
        COALESCE(lower(btrim(u.email)), ''),
        (u.email_confirmed_at IS NOT NULL)
      INTO v_auth_email, v_auth_confirmed
      FROM auth.users u
      WHERE u.id = NEW.id;

      v_auth_email := COALESCE(v_auth_email, '');
      v_auth_confirmed := COALESCE(v_auth_confirmed, false);

      -- Internal GoTrue signup trigger context (`supabase_auth_admin`):
      -- Allow ADMIN ONLY for confirmed primary admin email; otherwise clamp to USER
      -- so legitimate signup never fails with an unhandled trigger exception.
      IF v_is_auth_signup_trigger THEN
        IF NOT (
          v_new_role = 'ADMIN'
          AND v_auth_confirmed
          AND v_auth_email = 'vasil.varshilov13@gmail.com'
        ) THEN
          NEW.role := 'USER';
        END IF;
        RETURN NEW;
      END IF;

      -- Ordinary PostgREST / RPC contexts: require verified admin caller
      -- OR confirmed self-bootstrap of the primary admin account (ADMIN only).
      v_caller_is_admin := public.is_current_user_admin();
      IF NOT v_caller_is_admin THEN
        IF NOT (
          auth.uid() IS NOT NULL
          AND NEW.id = auth.uid()
          AND v_new_role = 'ADMIN'
          AND v_auth_confirmed
          AND v_auth_email = 'vasil.varshilov13@gmail.com'
        ) THEN
          RAISE EXCEPTION 'Unauthorized: only administrators can assign elevated roles'
            USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  v_old_role := upper(btrim(coalesce(OLD.role, 'USER')));
  IF v_new_role IS DISTINCT FROM v_old_role THEN
    v_caller_is_admin := public.is_current_user_admin();
    IF auth.uid() IS NULL OR NOT v_caller_is_admin THEN
      RAISE EXCEPTION 'Unauthorized: only administrators can modify account roles'
        USING ERRCODE = '42501';
    END IF;

    -- Prevent admins from removing their own ADMIN role.
    IF NEW.id = auth.uid()
       AND v_new_role = 'USER'
       AND v_old_role = 'ADMIN' THEN
      RAISE EXCEPTION 'Safety guard: You cannot remove your own admin role.'
        USING ERRCODE = '42501';
    END IF;

    -- Check both authoritative auth.users.email and OLD.email to protect primary admin.
    SELECT COALESCE(lower(btrim(u.email)), '')
    INTO v_auth_email
    FROM auth.users u
    WHERE u.id = OLD.id;

    v_auth_email := COALESCE(v_auth_email, '');

    IF (
      v_auth_email = 'vasil.varshilov13@gmail.com'
      OR lower(btrim(coalesce(OLD.email, ''))) = 'vasil.varshilov13@gmail.com'
    )
    AND v_new_role = 'USER' THEN
      RAISE EXCEPTION 'Primary bootstrap administrator account cannot be demoted.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_profile_role_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_bf_protect_profile_role_change ON public.profiles;
CREATE TRIGGER trg_bf_protect_profile_role_change
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_profile_role_change();

-- 3. Harden `public.bf_protect_profile_email_change()` for BOTH INSERT and UPDATE
--    - Anchors `public.profiles.email` strictly to authoritative `auth.users.email`.
--    - Handles missing `auth.users` rows safely (fail-closed with 42501).
--    - Explicitly rejects spoofing attempts instead of silently rewriting attacker input.
--    - Preserves legitimate Supabase Auth email changes and Google/Email registration.
CREATE OR REPLACE FUNCTION public.bf_protect_profile_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_auth_role text := COALESCE(NULLIF(auth.role(), ''), '');
  v_session_user text := session_user;
  v_is_service_or_db_operator boolean := (
    v_auth_role = 'service_role'
    OR (v_auth_role = '' AND v_session_user IN ('postgres', 'supabase_admin'))
  );
  v_is_auth_signup_trigger boolean := (
    v_auth_role = '' AND v_session_user = 'supabase_auth_admin'
  );
  v_raw_auth_email text;
  v_auth_email text := '';
  v_new_email text := lower(btrim(coalesce(NEW.email, '')));
  v_old_email text := '';
BEGIN
  IF v_is_service_or_db_operator THEN
    RETURN NEW;
  END IF;

  SELECT NULLIF(btrim(u.email), '')
  INTO v_raw_auth_email
  FROM auth.users u
  WHERE u.id = NEW.id;

  v_auth_email := lower(coalesce(v_raw_auth_email, ''));

  IF TG_OP = 'INSERT' THEN
    -- Fail closed if no authoritative auth.users record exists.
    IF v_auth_email = '' THEN
      RAISE EXCEPTION 'Unauthorized: matching authentication account not found'
        USING ERRCODE = '42501';
    END IF;

    -- If email is omitted on a legitimate insert, populate from auth.users.email.
    IF v_new_email = '' THEN
      NEW.email := v_raw_auth_email;
      RETURN NEW;
    END IF;

    IF v_new_email <> v_auth_email THEN
      IF v_is_auth_signup_trigger THEN
        NEW.email := v_raw_auth_email;
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Unauthorized: profile email must match authenticated account email'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  v_old_email := lower(btrim(coalesce(OLD.email, '')));
  IF v_new_email IS DISTINCT FROM v_old_email THEN
    -- Only allow changing profiles.email to strictly match the user's authoritative
    -- auth.users.email (supports legitimate Supabase Auth email changes & NULL backfill).
    IF v_auth_email = '' OR v_new_email <> v_auth_email THEN
      RAISE EXCEPTION 'Unauthorized: profile email must match authenticated account email'
        USING ERRCODE = '42501';
    END IF;
    NEW.email := v_raw_auth_email;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_profile_email_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_bf_protect_profile_email_change ON public.profiles;
CREATE TRIGGER trg_bf_protect_profile_email_change
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_profile_email_change();

-- 4. Update `handle_new_auth_user_profile()` to require confirmed email for
--    primary-admin bootstrap while preserving migration 013 deletion lock logic verbatim.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  resolved_name text;
  now_ts timestamptz := now();
  is_default_admin boolean := (
    NEW.email_confirmed_at IS NOT NULL
    AND lower(btrim(COALESCE(NEW.email, ''))) = 'vasil.varshilov13@gmail.com'
  );
BEGIN
  IF public.bf_is_user_deletion_locked(NEW.id) THEN
    RETURN NEW;
  END IF;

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

REVOKE ALL ON FUNCTION public.handle_new_auth_user_profile() FROM PUBLIC, anon, authenticated;

-- 5. Update `ensure_current_user_profile()` to require confirmed email for
--    primary-admin bootstrap and safely sync confirmed auth email changes,
--    while preserving migration 013 deletion lock logic verbatim.
CREATE OR REPLACE FUNCTION public.ensure_current_user_profile(
  preferred_display_name text DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  auth_row auth.users%ROWTYPE;
  prof_row public.profiles%ROWTYPE;
  resolved_name text;
  now_ts timestamptz := now();
  is_default_admin boolean;
  email_needs_sync boolean;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to ensure user profile' USING ERRCODE = '42501';
  END IF;

  IF public.bf_is_user_deletion_locked(uid) THEN
    RAISE EXCEPTION 'ACCOUNT_DELETION_IN_PROGRESS' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO auth_row
  FROM auth.users
  WHERE id = uid;

  IF auth_row.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user not found in auth.users' USING ERRCODE = 'P0002';
  END IF;

  is_default_admin := (
    auth_row.email_confirmed_at IS NOT NULL
    AND lower(btrim(COALESCE(auth_row.email, ''))) = 'vasil.varshilov13@gmail.com'
  );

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
    email_needs_sync := (
      auth_row.email IS NOT NULL
      AND (
        prof_row.email IS NULL
        OR (
          auth_row.email_confirmed_at IS NOT NULL
          AND lower(btrim(COALESCE(prof_row.email, ''))) IS DISTINCT FROM lower(btrim(auth_row.email))
        )
      )
    );

    IF email_needs_sync
       OR NULLIF(btrim(COALESCE(prof_row.display_name, '')), '') IS NULL
       OR (is_default_admin AND upper(btrim(COALESCE(prof_row.role, 'USER'))) <> 'ADMIN') THEN
      UPDATE public.profiles
      SET
        email = CASE
          WHEN auth_row.email IS NOT NULL AND auth_row.email_confirmed_at IS NOT NULL THEN auth_row.email
          ELSE COALESCE(public.profiles.email, auth_row.email)
        END,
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

COMMIT;

-- ============================================================================
-- Optional Read-Only Pre-Deployment Audit Query (run manually before applying):
-- ============================================================================
-- SELECT p.id, p.email AS profile_email, u.email AS auth_email, p.role, u.email_confirmed_at
-- FROM public.profiles p
-- LEFT JOIN auth.users u ON u.id = p.id
-- WHERE u.id IS NULL
--    OR lower(btrim(coalesce(p.email, ''))) IS DISTINCT FROM lower(btrim(coalesce(u.email, '')))
--    OR upper(btrim(coalesce(p.role, 'USER'))) = 'ADMIN';
-- ============================================================================
