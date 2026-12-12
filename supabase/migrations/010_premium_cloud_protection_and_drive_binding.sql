-- Premium Cloud Protection Strategy & Google Drive Single-Account Binding Migration
-- 1. Adds `google_drive_account_identifier`, `google_drive_email`, and `google_drive_connected_at` to `public.profiles`.
-- 2. Enforces 1:1 uniqueness of `google_drive_account_identifier` across Budget Force accounts via partial unique index.
-- 3. Expands `admin_audit_logs` CHECK constraint with `'GOOGLE_DRIVE_UNBOUND'` for safe admin recovery audit logging.
-- 4. Adds trigger guard preventing unauthorized non-admin reassignment of Drive identifiers.
-- 5. Adds `public.bind_current_user_google_drive(text, text)` RPC for entitlement-verified, race-safe binding.
-- 6. Adds `public.admin_unbind_google_drive_account(uuid, text)` RPC for admin/support recovery.
-- Note: Preserves all financial records, profiles, trials, and existing RLS isolation.

-- 1. Schema updates on `public.profiles`
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'google_drive_account_identifier'
    ) THEN
      ALTER TABLE public.profiles
        ADD COLUMN google_drive_account_identifier text NULL;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'google_drive_email'
    ) THEN
      ALTER TABLE public.profiles
        ADD COLUMN google_drive_email text NULL;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'google_drive_connected_at'
    ) THEN
      ALTER TABLE public.profiles
        ADD COLUMN google_drive_connected_at timestamptz NULL;
    END IF;

    -- Enforce unique ownership: one Google Drive account can only belong to one Budget Force account
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_profiles_google_drive_account_identifier
      ON public.profiles (lower(btrim(google_drive_account_identifier)))
      WHERE google_drive_account_identifier IS NOT NULL
        AND btrim(google_drive_account_identifier) <> '';
  END IF;
END $$;

-- 2. Expand `admin_audit_logs` action CHECK constraint to allow GOOGLE_DRIVE_UNBOUND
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
          'GOOGLE_DRIVE_UNBOUND',
          'MANUAL_MODIFICATION'
        )
      );
  END IF;
END $$;

-- 3. Trigger guard on `public.profiles` protecting Drive binding integrity
CREATE OR REPLACE FUNCTION public.bf_protect_profile_drive_binding()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  jwt_role text := current_setting('request.jwt.claim.role', true);
  via_rpc text := current_setting('app.bf_drive_rpc', true);
  norm_new text := NULLIF(lower(btrim(COALESCE(NEW.google_drive_account_identifier, ''))), '');
  norm_old text := NULLIF(lower(btrim(COALESCE(OLD.google_drive_account_identifier, ''))), '');
  conflict_exists boolean := false;
BEGIN
  IF COALESCE(jwt_role, '') = 'service_role'
     OR COALESCE(via_rpc, '') = '1'
     OR public.is_current_user_admin() THEN
    RETURN NEW;
  END IF;

  IF norm_new IS DISTINCT FROM norm_old THEN
    -- Prevent non-admin users from manually clearing an existing binding via raw REST update
    IF norm_old IS NOT NULL AND norm_new IS NULL THEN
      RAISE EXCEPTION 'Google Drive account unbinding requires administrator support recovery.';
    END IF;

    -- Prevent non-admin users from hijacking a Drive identifier linked to another profile
    IF norm_new IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id <> NEW.id
          AND lower(btrim(COALESCE(p.google_drive_account_identifier, ''))) = norm_new
      ) INTO conflict_exists;

      IF conflict_exists THEN
        RAISE EXCEPTION 'This Google Drive account is already connected to another Budget Force account.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bf_protect_profile_drive_binding ON public.profiles;
CREATE TRIGGER trg_bf_protect_profile_drive_binding
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bf_protect_profile_drive_binding();

-- 4. RPC: Bind current authenticated user's Google Drive account (Premium or active Trial only)
CREATE OR REPLACE FUNCTION public.bind_current_user_google_drive(
  drive_identifier text,
  drive_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  prof_row public.profiles%ROWTYPE;
  norm_id text := NULLIF(lower(btrim(COALESCE(drive_identifier, ''))), '');
  norm_email text := NULLIF(lower(btrim(COALESCE(drive_email, ''))), '');
  now_ts timestamptz := now();
  effective_plan text;
  trial_still_active boolean := false;
  is_entitled boolean := false;
  other_owner_id uuid;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'AUTH_REQUIRED',
      'message', 'Authentication required to bind Google Drive backup account.'
    );
  END IF;

  IF norm_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_IDENTIFIER',
      'message', 'Google Drive account identifier is required.'
    );
  END IF;

  prof_row := public.ensure_current_user_profile(NULL);
  effective_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  trial_still_active := (
    effective_plan = 'TRIAL'
    AND (prof_row.trial_end IS NULL OR prof_row.trial_end > now_ts)
  );
  is_entitled := (
    effective_plan = 'PREMIUM'
    OR trial_still_active
    OR public.is_current_user_admin()
  );

  IF NOT is_entitled THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'PREMIUM_REQUIRED',
      'message', 'Google Drive Backup is available with Premium.'
    );
  END IF;

  -- Reject if another Budget Force account owns this Google Drive identifier (do NOT auto-reassign)
  SELECT p.id INTO other_owner_id
  FROM public.profiles p
  WHERE p.id <> uid
    AND lower(btrim(COALESCE(p.google_drive_account_identifier, ''))) = norm_id
  LIMIT 1;

  IF other_owner_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'DRIVE_ACCOUNT_ALREADY_CONNECTED',
      'message', 'This Google Drive account is already connected to another Budget Force account.'
    );
  END IF;

  PERFORM set_config('app.bf_drive_rpc', '1', true);

  UPDATE public.profiles
  SET
    google_drive_account_identifier = norm_id,
    google_drive_email = COALESCE(norm_email, public.profiles.google_drive_email),
    google_drive_connected_at = COALESCE(public.profiles.google_drive_connected_at, now_ts)
  WHERE id = uid
  RETURNING * INTO prof_row;

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'BOUND',
    'profile', to_jsonb(prof_row)
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'DRIVE_ACCOUNT_ALREADY_CONNECTED',
      'message', 'This Google Drive account is already connected to another Budget Force account.'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.bind_current_user_google_drive(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bind_current_user_google_drive(text, text) TO authenticated, service_role;

-- 5. Admin RPC: Unbind Google Drive account for support recovery (with audit trail)
CREATE OR REPLACE FUNCTION public.admin_unbind_google_drive_account(
  target_user_id uuid,
  support_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  caller_id uuid := auth.uid();
  caller_email text := COALESCE(NULLIF(auth.jwt() ->> 'email', ''), 'admin');
  prof_row public.profiles%ROWTYPE;
  updated_row public.profiles%ROWTYPE;
  old_identifier text;
  old_email text;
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

  IF prof_row.id IS NULL THEN
    RAISE EXCEPTION 'Target user profile not found.';
  END IF;

  old_identifier := prof_row.google_drive_account_identifier;
  old_email := prof_row.google_drive_email;

  PERFORM set_config('app.bf_drive_rpc', '1', true);

  UPDATE public.profiles
  SET
    google_drive_account_identifier = NULL,
    google_drive_email = NULL,
    google_drive_connected_at = NULL
  WHERE id = target_user_id
  RETURNING * INTO updated_row;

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
      caller_id,
      caller_email,
      'GOOGLE_DRIVE_UNBOUND',
      target_user_id,
      prof_row.email,
      jsonb_build_object(
        'google_drive_account_identifier', old_identifier,
        'google_drive_email', old_email
      ),
      jsonb_build_object(
        'google_drive_account_identifier', NULL,
        'google_drive_email', NULL
      ),
      jsonb_build_object(
        'source', 'admin_portal_support_recovery',
        'support_note', NULLIF(btrim(COALESCE(support_note, '')), '')
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'unbound_identifier', old_identifier,
    'profile', to_jsonb(updated_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_unbind_google_drive_account(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_unbind_google_drive_account(uuid, text) TO authenticated, service_role;
