-- Production Readiness Security Remediation Migration (013):
-- 1. Legal Terms Configuration (`public.terms_config`) & Immutable Audit History (`public.terms_acceptance_history`)
-- 2. Legal Terms Columns (`terms_version`, `terms_accepted_at`) on `public.profiles` + Trigger Integrity Protection
-- 3. Trusted `accept_current_user_terms(text)` SECURITY DEFINER RPC (strict version validation + append-only history)
-- 4. Durable Account Deletion State Machine (`public.account_deletion_requests`) & Resurrection/Write Lock Triggers
-- 5. Keyed Unlinkable Non-PII Tombstone (`public.account_deletion_logs` + `public.deletion_audit_config` HMAC-SHA256 pepper)
-- 6. Persistent Reauth Brute-Force Limiter & Strictly `service_role`-Only Atomic Erasure Lifecycle RPCs

-- ============================================================================
-- 1. Terms Acceptance Columns on `public.profiles`
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'terms_version'
    ) THEN
      ALTER TABLE public.profiles ADD COLUMN terms_version text NULL;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'terms_accepted_at'
    ) THEN
      ALTER TABLE public.profiles ADD COLUMN terms_accepted_at timestamptz NULL;
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 2. Authoritative Terms Version Config & Immutable Consent Audit Trail
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.terms_config (
  version text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT false,
  released_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.terms_config (version, is_active, released_at)
VALUES ('2.0-community', true, now())
ON CONFLICT (version) DO UPDATE
  SET is_active = EXCLUDED.is_active;

ALTER TABLE public.terms_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.terms_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.terms_config TO service_role;

CREATE TABLE IF NOT EXISTS public.terms_acceptance_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'rpc',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS terms_acceptance_history_user_accepted_idx
  ON public.terms_acceptance_history (user_id, accepted_at DESC);

CREATE INDEX IF NOT EXISTS terms_acceptance_history_user_version_idx
  ON public.terms_acceptance_history (user_id, terms_version);

ALTER TABLE public.terms_acceptance_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.terms_acceptance_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.terms_acceptance_history TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.terms_acceptance_history TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'terms_acceptance_history'
      AND policyname = 'bf_terms_history_select_own'
  ) THEN
    CREATE POLICY bf_terms_history_select_own
      ON public.terms_acceptance_history
      FOR SELECT
      TO authenticated
      USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'terms_acceptance_history'
      AND policyname = 'bf_terms_history_select_admin'
  ) THEN
    CREATE POLICY bf_terms_history_select_admin
      ON public.terms_acceptance_history
      FOR SELECT
      TO authenticated
      USING (public.is_current_user_admin());
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.bf_protect_terms_history_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  via_deletion_rpc text := current_setting('app.bf_deletion_rpc', true);
  jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Unauthorized: terms_acceptance_history is append-only and immutable'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF COALESCE(via_deletion_rpc, '') = '1'
       OR jwt_role = 'service_role'
       OR current_user IN ('supabase_auth_admin', 'supabase_admin', 'service_role') THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Unauthorized: terms_acceptance_history records cannot be deleted by clients'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_terms_history_immutable() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_bf_protect_terms_history_immutable ON public.terms_acceptance_history;
CREATE TRIGGER trg_bf_protect_terms_history_immutable
  BEFORE UPDATE OR DELETE ON public.terms_acceptance_history
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_terms_history_immutable();

-- ============================================================================
-- 3. Durable Account Deletion State Machine & Lock Helpers
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  user_id uuid PRIMARY KEY,
  status text NOT NULL CHECK (
    status IN ('ACTIVE', 'DELETION_PENDING', 'DELETING', 'FAILED_RETRYABLE', 'COMPLETED')
  ),
  auth_method text NULL,
  had_trial boolean NOT NULL DEFAULT false,
  last_error text NULL,
  failed_password_attempts integer NOT NULL DEFAULT 0,
  last_failed_attempt_at timestamptz NULL,
  locked_until timestamptz NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS account_deletion_requests_status_idx
  ON public.account_deletion_requests (status, updated_at DESC);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_deletion_requests TO service_role;

CREATE OR REPLACE FUNCTION public.bf_is_user_deletion_locked(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_locked boolean := false;
BEGIN
  IF p_user_id IS NULL OR to_regclass('public.account_deletion_requests') IS NULL THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.account_deletion_requests r
    WHERE r.user_id = p_user_id
      AND r.status IN ('DELETION_PENDING', 'DELETING', 'FAILED_RETRYABLE', 'COMPLETED')
  ) INTO v_locked;

  RETURN COALESCE(v_locked, false);
END;
$$;

REVOKE ALL ON FUNCTION public.bf_is_user_deletion_locked(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bf_is_user_deletion_locked(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_current_user_deletion_status()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT r.status INTO v_status
  FROM public.account_deletion_requests r
  WHERE r.user_id = v_uid;

  RETURN COALESCE(v_status, 'ACTIVE');
END;
$$;

REVOKE ALL ON FUNCTION public.get_current_user_deletion_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_current_user_deletion_status() TO authenticated, service_role;

-- ============================================================================
-- 4. Server-Keyed Unlinkable Tombstone Config & Account Deletion Logs
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.deletion_audit_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  hmac_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.deletion_audit_config (id, hmac_secret)
VALUES (
  1,
  pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text || ':' || pg_catalog.clock_timestamp()::text || ':' || pg_catalog.gen_random_uuid()::text,
        'UTF8'
      )
    ),
    'hex'
  )
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.deletion_audit_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.deletion_audit_config FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.deletion_audit_config TO service_role;

CREATE OR REPLACE FUNCTION public.bf_compute_deletion_tombstone_hash(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_secret text;
  v_key_bytes bytea;
  v_ipad bytea := ''::bytea;
  v_opad bytea := ''::bytea;
  v_byte integer;
  v_idx integer;
  v_inner bytea;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.deletion_audit_config (id, hmac_secret)
  VALUES (
    1,
    pg_catalog.encode(
      pg_catalog.sha256(
        pg_catalog.convert_to(
          pg_catalog.gen_random_uuid()::text || ':' || pg_catalog.clock_timestamp()::text || ':' || pg_catalog.gen_random_uuid()::text,
          'UTF8'
        )
      ),
      'hex'
    )
  )
  ON CONFLICT (id) DO NOTHING;

  SELECT hmac_secret INTO v_secret
  FROM public.deletion_audit_config
  WHERE id = 1;

  -- RFC 2104 HMAC-SHA256 implemented strictly with built-in pg_catalog.sha256
  v_key_bytes := pg_catalog.convert_to(v_secret, 'UTF8');
  IF pg_catalog.octet_length(v_key_bytes) > 64 THEN
    v_key_bytes := pg_catalog.sha256(v_key_bytes);
  END IF;

  FOR v_idx IN 0..63 LOOP
    v_byte := CASE
      WHEN v_idx < pg_catalog.octet_length(v_key_bytes)
        THEN pg_catalog.get_byte(v_key_bytes, v_idx)
      ELSE 0
    END;
    v_ipad := v_ipad || pg_catalog.set_byte(E'\\x00'::bytea, 0, (v_byte # 54));
    v_opad := v_opad || pg_catalog.set_byte(E'\\x00'::bytea, 0, (v_byte # 92));
  END LOOP;

  v_inner := pg_catalog.sha256(
    v_ipad || pg_catalog.convert_to('bf_del_v1:' || p_user_id::text, 'UTF8')
  );
  RETURN pg_catalog.encode(pg_catalog.sha256(v_opad || v_inner), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.bf_compute_deletion_tombstone_hash(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bf_compute_deletion_tombstone_hash(uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.account_deletion_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_hash text NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  auth_method text NULL,
  had_trial boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'self_service'
);

CREATE INDEX IF NOT EXISTS account_deletion_logs_deleted_at_idx
  ON public.account_deletion_logs (deleted_at DESC);

DROP INDEX IF EXISTS public.account_deletion_logs_user_hash_idx;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_account_deletion_logs_user_hash
  ON public.account_deletion_logs (user_hash);

ALTER TABLE public.account_deletion_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.account_deletion_logs TO service_role;

-- ============================================================================
-- 5. Profiles Terms Integrity & Resurrection-Protection Triggers
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bf_protect_profile_terms_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  via_terms_rpc text := current_setting('app.bf_terms_rpc', true);
  jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_active boolean := false;
BEGIN
  IF COALESCE(via_terms_rpc, '') = '1' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF jwt_role <> 'service_role' THEN
      -- Prevent direct client REST inserts from claiming Terms acceptance or forging timestamps
      NEW.terms_version := NULL;
      NEW.terms_accepted_at := NULL;
      RETURN NEW;
    END IF;

    IF NEW.terms_version IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.terms_config tc
        WHERE tc.version = btrim(NEW.terms_version)
          AND tc.is_active = true
      ) INTO v_active;

      IF NOT v_active THEN
        RAISE EXCEPTION 'Invalid or inactive terms version' USING ERRCODE = '22023';
      END IF;
      NEW.terms_version := btrim(NEW.terms_version);
      NEW.terms_accepted_at := now();
    ELSE
      NEW.terms_accepted_at := NULL;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.terms_version IS DISTINCT FROM OLD.terms_version
     OR NEW.terms_accepted_at IS DISTINCT FROM OLD.terms_accepted_at THEN
    IF jwt_role <> 'service_role' THEN
      RAISE EXCEPTION 'Unauthorized: Terms acceptance must be recorded via accept_current_user_terms RPC'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.terms_version IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.terms_config tc
        WHERE tc.version = btrim(NEW.terms_version)
          AND tc.is_active = true
      ) INTO v_active;

      IF NOT v_active THEN
        RAISE EXCEPTION 'Invalid or inactive terms version' USING ERRCODE = '22023';
      END IF;
      NEW.terms_version := btrim(NEW.terms_version);
      NEW.terms_accepted_at := now();
    ELSE
      NEW.terms_accepted_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_profile_terms_integrity() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_bf_protect_profile_terms_integrity ON public.profiles;
CREATE TRIGGER trg_bf_protect_profile_terms_integrity
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_profile_terms_integrity();

CREATE OR REPLACE FUNCTION public.bf_guard_profile_deletion_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  via_deletion_rpc text := current_setting('app.bf_deletion_rpc', true);
  jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
BEGIN
  IF jwt_role = 'service_role' OR COALESCE(via_deletion_rpc, '') = '1' THEN
    RETURN NEW;
  END IF;

  IF public.bf_is_user_deletion_locked(NEW.id) THEN
    RAISE EXCEPTION 'ACCOUNT_DELETION_IN_PROGRESS' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_guard_profile_deletion_lock() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_bf_guard_profile_deletion_lock ON public.profiles;
CREATE TRIGGER trg_bf_guard_profile_deletion_lock
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_guard_profile_deletion_lock();

CREATE OR REPLACE FUNCTION public.bf_guard_user_table_deletion_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  via_deletion_rpc text := current_setting('app.bf_deletion_rpc', true);
  jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
BEGIN
  IF jwt_role = 'service_role' OR COALESCE(via_deletion_rpc, '') = '1' THEN
    RETURN NEW;
  END IF;

  IF public.bf_is_user_deletion_locked(NEW.user_id) THEN
    RAISE EXCEPTION 'ACCOUNT_DELETION_IN_PROGRESS' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_guard_user_table_deletion_lock() FROM PUBLIC, anon;

DO $$
DECLARE
  v_user_tables text[] := ARRAY[
    'user_monthly_records',
    'user_expenses',
    'user_incomes',
    'recurring_incomes',
    'calendar_events',
    'user_savings',
    'savings_goals',
    'user_budgets',
    'user_categories',
    'home_inventory',
    'inventory_movements',
    'shopping_checklists',
    'electricity_records',
    'user_notifications',
    'user_settings',
    'cloud_sync_metadata',
    'user_devices',
    'feature_usage_logs',
    'upgrade_requests',
    'usage_stats'
  ];
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY v_user_tables
  LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_bf_guard_deletion_lock ON public.%I', v_tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_bf_guard_deletion_lock BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bf_guard_user_table_deletion_lock()',
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 6. Guarded Auth Trigger & Profile Recovery RPC (No Resurrection During Deletion)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  resolved_name text;
  now_ts timestamptz := now();
  is_default_admin boolean := lower(btrim(COALESCE(NEW.email, ''))) = 'vasil.varshilov13@gmail.com';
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

  is_default_admin := lower(btrim(COALESCE(auth_row.email, ''))) = 'vasil.varshilov13@gmail.com';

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

-- ============================================================================
-- 7. Authenticated User Terms Acceptance RPC (Validated + Append-Only History)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.accept_current_user_terms(accepted_version text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_version text := btrim(coalesce(accepted_version, ''));
  v_now timestamptz := now();
  v_is_valid boolean := false;
  v_prev_version text;
  v_prev_accepted_at timestamptz;
  v_updated public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF public.bf_is_user_deletion_locked(v_uid) THEN
    RAISE EXCEPTION 'ACCOUNT_DELETION_IN_PROGRESS' USING ERRCODE = 'P0001';
  END IF;

  IF v_clean_version = '' OR char_length(v_clean_version) > 32 THEN
    RAISE EXCEPTION 'Invalid terms version' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.terms_config tc
    WHERE tc.version = v_clean_version
      AND tc.is_active = true
  ) INTO v_is_valid;

  IF NOT v_is_valid THEN
    RAISE EXCEPTION 'Inactive or unknown terms version' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.bf_terms_rpc', '1', true);

  SELECT p.terms_version, p.terms_accepted_at
  INTO v_prev_version, v_prev_accepted_at
  FROM public.profiles p
  WHERE p.id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.profiles
  SET
    terms_version = v_clean_version,
    terms_accepted_at = CASE
      WHEN v_prev_version IS DISTINCT FROM v_clean_version OR v_prev_accepted_at IS NULL
        THEN v_now
      ELSE v_prev_accepted_at
    END
  WHERE id = v_uid
  RETURNING * INTO v_updated;

  IF v_prev_version IS DISTINCT FROM v_clean_version OR v_prev_accepted_at IS NULL THEN
    INSERT INTO public.terms_acceptance_history (
      user_id,
      terms_version,
      accepted_at,
      source
    )
    VALUES (
      v_uid,
      v_clean_version,
      v_now,
      'rpc'
    );
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_current_user_terms(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_current_user_terms(text) TO authenticated, service_role;

-- ============================================================================
-- 8. Service-Role Password Reauth Rate Limiting & Deletion State Lifecycle RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.service_check_and_record_reauth_attempt(
  p_target_user_id uuid,
  p_action text DEFAULT 'check'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_action text := lower(btrim(coalesce(p_action, 'check')));
  v_now timestamptz := now();
  v_row public.account_deletion_requests%ROWTYPE;
  v_attempts integer := 0;
  v_locked_until timestamptz := NULL;
  v_retry_after integer := 0;
  v_max_attempts constant integer := 5;
  v_lock_interval constant interval := interval '15 minutes';
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  IF v_action NOT IN ('check', 'record_failure', 'clear') THEN
    RAISE EXCEPTION 'INVALID_RATE_LIMIT_ACTION' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_reauth'), hashtext(p_target_user_id::text));

  INSERT INTO public.account_deletion_requests (user_id, status, requested_at, updated_at)
  VALUES (p_target_user_id, 'ACTIVE', v_now, v_now)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.account_deletion_requests
  WHERE user_id = p_target_user_id
  FOR UPDATE;

  IF v_action = 'clear' THEN
    UPDATE public.account_deletion_requests
    SET
      failed_password_attempts = 0,
      last_failed_attempt_at = NULL,
      locked_until = NULL,
      updated_at = v_now
    WHERE user_id = p_target_user_id;

    RETURN jsonb_build_object(
      'allowed', true,
      'locked', false,
      'failed_attempts', 0,
      'retry_after_seconds', 0
    );
  END IF;

  -- Expire previous lockout window or stale failure counter automatically after 15 minutes
  IF v_row.locked_until IS NOT NULL AND v_row.locked_until <= v_now THEN
    v_attempts := 0;
    v_locked_until := NULL;
  ELSIF v_row.last_failed_attempt_at IS NOT NULL
        AND v_row.last_failed_attempt_at <= (v_now - v_lock_interval) THEN
    v_attempts := 0;
    v_locked_until := NULL;
  ELSE
    v_attempts := GREATEST(0, COALESCE(v_row.failed_password_attempts, 0));
    v_locked_until := v_row.locked_until;
  END IF;

  IF v_action = 'check' THEN
    IF v_locked_until IS NOT NULL AND v_locked_until > v_now THEN
      v_retry_after := GREATEST(1, ceil(extract(epoch FROM (v_locked_until - v_now)))::integer);
      RETURN jsonb_build_object(
        'allowed', false,
        'locked', true,
        'failed_attempts', v_attempts,
        'retry_after_seconds', v_retry_after
      );
    END IF;

    RETURN jsonb_build_object(
      'allowed', true,
      'locked', false,
      'failed_attempts', v_attempts,
      'retry_after_seconds', 0
    );
  END IF;

  -- v_action = 'record_failure'
  v_attempts := v_attempts + 1;
  IF v_attempts >= v_max_attempts THEN
    v_locked_until := v_now + v_lock_interval;
    v_retry_after := GREATEST(1, ceil(extract(epoch FROM (v_locked_until - v_now)))::integer);
  ELSE
    v_locked_until := NULL;
    v_retry_after := 0;
  END IF;

  UPDATE public.account_deletion_requests
  SET
    failed_password_attempts = v_attempts,
    last_failed_attempt_at = v_now,
    locked_until = v_locked_until,
    updated_at = v_now
  WHERE user_id = p_target_user_id;

  RETURN jsonb_build_object(
    'allowed', v_locked_until IS NULL,
    'locked', v_locked_until IS NOT NULL,
    'failed_attempts', v_attempts,
    'retry_after_seconds', v_retry_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_check_and_record_reauth_attempt(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_check_and_record_reauth_attempt(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.service_begin_account_deletion(
  p_target_user_id uuid,
  p_auth_method text DEFAULT 'email'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_role text := '';
  v_email text := '';
  v_auth_email text := '';
  v_had_trial boolean := false;
  v_existing_had_trial boolean := false;
  v_now timestamptz := now();
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(p_target_user_id::text));

  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT
      upper(btrim(coalesce(role, 'USER'))),
      lower(btrim(coalesce(email, ''))),
      coalesce(trial_used, false)
    INTO v_role, v_email, v_had_trial
    FROM public.profiles
    WHERE id = p_target_user_id
    FOR UPDATE;
  END IF;

  SELECT lower(btrim(coalesce(email, '')))
  INTO v_auth_email
  FROM auth.users
  WHERE id = p_target_user_id;

  IF v_role = 'ADMIN'
     OR v_email = 'vasil.varshilov13@gmail.com'
     OR v_auth_email = 'vasil.varshilov13@gmail.com' THEN
    RAISE EXCEPTION 'ADMIN_ACCOUNT_PROTECTED' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(had_trial, false) INTO v_existing_had_trial
  FROM public.account_deletion_requests
  WHERE user_id = p_target_user_id;

  v_had_trial := COALESCE(v_had_trial, false) OR COALESCE(v_existing_had_trial, false);

  INSERT INTO public.account_deletion_requests (
    user_id,
    status,
    auth_method,
    had_trial,
    last_error,
    requested_at,
    updated_at
  )
  VALUES (
    p_target_user_id,
    'DELETION_PENDING',
    left(coalesce(nullif(btrim(p_auth_method), ''), 'unknown'), 32),
    v_had_trial,
    NULL,
    v_now,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE
    SET
      status = 'DELETION_PENDING',
      auth_method = EXCLUDED.auth_method,
      had_trial = public.account_deletion_requests.had_trial OR EXCLUDED.had_trial,
      last_error = NULL,
      updated_at = v_now;

  UPDATE public.account_deletion_requests
  SET
    status = 'DELETING',
    updated_at = v_now
  WHERE user_id = p_target_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'DELETING',
    'had_trial', v_had_trial
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_begin_account_deletion(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_begin_account_deletion(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.service_mark_account_deletion_failed(
  p_target_user_id uuid,
  p_error text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.account_deletion_requests (
    user_id,
    status,
    last_error,
    requested_at,
    updated_at
  )
  VALUES (
    p_target_user_id,
    'FAILED_RETRYABLE',
    left(coalesce(nullif(btrim(p_error), ''), 'Account deletion failed cleanly; retry allowed'), 500),
    v_now,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE
    SET
      status = 'FAILED_RETRYABLE',
      last_error = EXCLUDED.last_error,
      updated_at = v_now;

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'FAILED_RETRYABLE'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_mark_account_deletion_failed(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_mark_account_deletion_failed(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.service_finalize_account_deletion(p_target_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.account_deletion_requests
  WHERE user_id = p_target_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'COMPLETED'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_finalize_account_deletion(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_finalize_account_deletion(uuid) TO service_role;

-- ============================================================================
-- 9. Strictly Service-Role Atomic Account Data Erasure RPC
--    (Explicit Table List Only — Zero Dynamic Schema Reflection)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.service_delete_user_account_data(
  p_target_user_id uuid,
  p_auth_method text DEFAULT 'email'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_role text := '';
  v_email text := '';
  v_auth_email text := '';
  v_had_trial boolean := false;
  v_req_had_trial boolean := false;
  v_user_hash text;
  v_deleted_counts jsonb := '{}'::jsonb;
  v_row_count bigint := 0;
  v_explicit_tables text[] := ARRAY[
    'inventory_movements',
    'home_inventory',
    'shopping_checklists',
    'user_expenses',
    'user_incomes',
    'user_monthly_records',
    'recurring_incomes',
    'calendar_events',
    'user_savings',
    'savings_goals',
    'user_budgets',
    'user_categories',
    'electricity_records',
    'user_notifications',
    'user_settings',
    'cloud_sync_metadata',
    'user_devices',
    'feature_usage_logs',
    'upgrade_requests',
    'usage_stats',
    'terms_acceptance_history'
  ];
  v_tbl_name text;
BEGIN
  -- Trust boundary: callable ONLY by trusted backend / Edge Function using service_role
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(p_target_user_id::text));

  -- Check protected administrator identity in both public.profiles and auth.users
  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT
      upper(btrim(coalesce(role, 'USER'))),
      lower(btrim(coalesce(email, ''))),
      coalesce(trial_used, false)
    INTO v_role, v_email, v_had_trial
    FROM public.profiles
    WHERE id = p_target_user_id
    FOR UPDATE;
  END IF;

  SELECT lower(btrim(coalesce(email, '')))
  INTO v_auth_email
  FROM auth.users
  WHERE id = p_target_user_id;

  IF v_role = 'ADMIN'
     OR v_email = 'vasil.varshilov13@gmail.com'
     OR v_auth_email = 'vasil.varshilov13@gmail.com' THEN
    RAISE EXCEPTION 'ADMIN_ACCOUNT_PROTECTED' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(had_trial, false) INTO v_req_had_trial
  FROM public.account_deletion_requests
  WHERE user_id = p_target_user_id;

  v_had_trial := COALESCE(v_had_trial, false) OR COALESCE(v_req_had_trial, false);

  PERFORM set_config('app.bf_deletion_rpc', '1', true);

  -- 1. Delete explicit FK-ordered user-owned tables only
  FOREACH v_tbl_name IN ARRAY v_explicit_tables
  LOOP
    IF to_regclass(format('public.%I', v_tbl_name)) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I WHERE user_id = $1', v_tbl_name)
        USING p_target_user_id;
      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      v_deleted_counts := v_deleted_counts || jsonb_build_object(v_tbl_name, v_row_count);
    END IF;
  END LOOP;

  -- Clean optional per-user usage tables if deployed in future migrations
  IF to_regclass('public.community_ocr_daily_usage') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.community_ocr_daily_usage WHERE user_id = $1'
      USING p_target_user_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_deleted_counts := v_deleted_counts || jsonb_build_object('community_ocr_daily_usage', v_row_count);
  END IF;

  IF to_regclass('public.community_ocr_monthly_usage') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.community_ocr_monthly_usage WHERE user_id = $1'
      USING p_target_user_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_deleted_counts := v_deleted_counts || jsonb_build_object('community_ocr_monthly_usage', v_row_count);
  END IF;

  -- 2. Anonymize PII in immutable admin_audit_logs while preserving integrity trail
  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    UPDATE public.admin_audit_logs
    SET
      target_email = NULL,
      previous_value = NULL,
      new_value = NULL,
      details = jsonb_build_object('anonymized', true, 'reason', 'account_deleted')
    WHERE target_user_id = p_target_user_id;

    UPDATE public.admin_audit_logs
    SET admin_email = '[deleted]'
    WHERE admin_user_id = p_target_user_id;
  END IF;

  -- 3. Delete primary profile row
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DELETE FROM public.profiles WHERE id = p_target_user_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_deleted_counts := v_deleted_counts || jsonb_build_object('profiles', v_row_count);
  END IF;

  -- 4. Record idempotent keyed HMAC-SHA256 deletion tombstone (unlinkable from admin_audit_logs)
  v_user_hash := public.bf_compute_deletion_tombstone_hash(p_target_user_id);
  INSERT INTO public.account_deletion_logs (user_hash, auth_method, had_trial, source)
  VALUES (
    v_user_hash,
    left(coalesce(nullif(btrim(p_auth_method), ''), 'unknown'), 32),
    v_had_trial,
    'self_service'
  )
  ON CONFLICT (user_hash) DO NOTHING;

  RETURN jsonb_build_object(
    'ok', true,
    'user_hash', v_user_hash,
    'deleted_counts', v_deleted_counts,
    'deleted_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_delete_user_account_data(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_delete_user_account_data(uuid, text) TO service_role;
