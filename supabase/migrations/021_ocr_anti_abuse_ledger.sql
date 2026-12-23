-- ============================================================================
-- Migration 021: OCR Anti-Abuse Ledger Foundation (Phase B2-A)
-- ============================================================================
-- PURPOSE (FOUNDATION ONLY — NO ENFORCEMENT ACTIVE):
--   Prepare a minimal, privacy-conscious PostgreSQL foundation to preserve
--   monthly OCR credit continuity across account deletion and re-registration
--   in a future Phase B2-B activation migration.
--
-- PRIVACY NOTICE:
--   HMAC-SHA256 email identifiers stored in `public.ocr_identity_credit_ledger`
--   remain PSEUDONYMIZED personal data (NOT anonymous). This schema enforces
--   strict data minimization:
--     - NO plaintext email addresses
--     - NO user names or profile fields
--     - NO financial data or receipt content
--     - NO IP addresses or device fingerprints
--     - NO foreign key to auth.users or public.profiles
--     - Automatic retention expiration at end of UTC month + 24 hours
--     - Physical deletion via bounded cleanup RPC
--     - Cryptographic shredding of retired HMAC secrets once all dependent
--       ledger records have expired and been purged
--
-- DOMAIN SEPARATION:
--   Uses a dedicated secret store (`public.ocr_anti_abuse_config`) and prefix
--   `'bf_ocr_id_v1:'`, completely independent from `public.deletion_audit_config`
--   (`'bf_del_v1:'` in Migration 013).
--
-- FOUNDATION GUARANTEES:
--   - Strictly ADDITIVE inside a single BEGIN ... COMMIT transaction.
--   - Does NOT modify historical migrations (001–020b).
--   - Does NOT modify existing usage records, credit balances, or financial data.
--   - Does NOT replace or alter check_and_consume_feature_usage(),
--     get_current_user_entitlements(), refund RPCs, or deletion RPCs.
--   - Does NOT enable pg_cron or create scheduled jobs automatically.
--   - Anti-abuse enforcement is NOT active after applying this migration.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Pure Deterministic Calendar & Validation Helpers (IMMUTABLE)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bf_ocr_days_in_utc_month(p_utc_month text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
DECLARE
  v_year integer;
  v_month integer;
BEGIN
  IF p_utc_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RETURN 0;
  END IF;

  v_year := pg_catalog.substring(p_utc_month FROM 1 FOR 4)::integer;
  v_month := pg_catalog.substring(p_utc_month FROM 6 FOR 2)::integer;

  RETURN CASE v_month
    WHEN 1, 3, 5, 7, 8, 10, 12 THEN 31
    WHEN 4, 6, 9, 11 THEN 30
    WHEN 2 THEN CASE
      WHEN (v_year % 400 = 0) OR (v_year % 4 = 0 AND v_year % 100 <> 0) THEN 29
      ELSE 28
    END
    ELSE 0
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_ocr_days_in_utc_month(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bf_is_valid_ocr_ledger_month_day(
  p_utc_month text,
  p_day smallint
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog, public
AS $$
  SELECT p_day >= 1
     AND public.bf_ocr_days_in_utc_month(p_utc_month) > 0
     AND p_day <= public.bf_ocr_days_in_utc_month(p_utc_month);
$$;

REVOKE ALL ON FUNCTION public.bf_is_valid_ocr_ledger_month_day(text, smallint)
  FROM PUBLIC, anon, authenticated, service_role;

-- End of the given UTC calendar month plus a 24-hour safety grace window
-- (i.e., 2nd day of the following UTC month at 00:00:00+00).
CREATE OR REPLACE FUNCTION public.bf_ocr_utc_month_expires_at(p_utc_month text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
DECLARE
  v_year integer;
  v_month integer;
  v_month_start date;
BEGIN
  IF p_utc_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'INVALID_UTC_MONTH_FORMAT' USING ERRCODE = '22023';
  END IF;

  v_year := pg_catalog.substring(p_utc_month FROM 1 FOR 4)::integer;
  v_month := pg_catalog.substring(p_utc_month FROM 6 FOR 2)::integer;
  v_month_start := pg_catalog.make_date(v_year, v_month, 1);

  RETURN (((v_month_start + interval '1 month')::timestamp AT TIME ZONE 'UTC') + interval '24 hours');
END;
$$;

REVOKE ALL ON FUNCTION public.bf_ocr_utc_month_expires_at(text)
  FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 2. Dedicated HMAC Key Configuration Table (NO direct client or API access)
-- ============================================================================
-- Supports safe key rotation lifecycle:
--   - 'active'   : exactly one active key used for new writes/migrations.
--   - 'retiring' : previous key retained ONLY until retire_after passes AND
--                  all ledger records referencing it are migrated or purged.
--   - 'retired'  : finalized inactive key; hmac_secret is shredded to NULL.
--
-- Initial secret is generated inside PostgreSQL using built-in CSPRNG-backed
-- gen_random_uuid() entropy hashed with SHA-256 (64 lowercase hex chars).
-- Secrets are NEVER hardcoded, NEVER printed, and NEVER returned by any RPC.
CREATE TABLE IF NOT EXISTS public.ocr_anti_abuse_config (
  key_version integer PRIMARY KEY CHECK (key_version >= 1),
  hmac_secret text NULL,
  status text NOT NULL CHECK (status IN ('active', 'retiring', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  retire_after timestamptz NULL,
  CONSTRAINT ocr_anti_abuse_config_secret_check CHECK (
    (status = 'retired' AND hmac_secret IS NULL)
    OR (status IN ('active', 'retiring') AND hmac_secret IS NOT NULL AND char_length(hmac_secret) >= 64)
  ),
  CONSTRAINT ocr_anti_abuse_config_retire_window_check CHECK (
    (status = 'active' AND retire_after IS NULL)
    OR (status IN ('retiring', 'retired') AND retire_after IS NOT NULL)
  )
);

-- Physically guarantee at most ONE active HMAC key at any point in time
CREATE UNIQUE INDEX IF NOT EXISTS idx_ocr_anti_abuse_config_single_active
  ON public.ocr_anti_abuse_config (status)
  WHERE status = 'active';

-- Seed initial key_version = 1 idempotently (no secret printed or returned)
INSERT INTO public.ocr_anti_abuse_config (key_version, hmac_secret, status, retire_after)
VALUES (
  1,
  pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text
        || ':' || pg_catalog.clock_timestamp()::text
        || ':' || pg_catalog.gen_random_uuid()::text,
        'UTF8'
      )
    ),
    'hex'
  ),
  'active',
  NULL
)
ON CONFLICT (key_version) DO NOTHING;

-- Lock down secret table completely: RLS enabled with ZERO permissive policies,
-- and ALL table privileges revoked from PUBLIC, anon, authenticated, and service_role.
-- Access is permitted ONLY through the SECURITY DEFINER PostgreSQL helpers below.
ALTER TABLE public.ocr_anti_abuse_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ocr_anti_abuse_config FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 3. Minimal Pseudonymized Monthly OCR Anti-Abuse Ledger
-- ============================================================================
-- Intentionally has NO foreign key to auth.users or public.profiles so
-- account deletion removes all user data and Auth identity cleanly while
-- preserving ONLY the monthly OCR usage count until end of month + 24h.
CREATE TABLE IF NOT EXISTS public.ocr_identity_credit_ledger (
  identity_hash text NOT NULL CHECK (identity_hash ~ '^[a-f0-9]{64}$'),
  key_version integer NOT NULL REFERENCES public.ocr_anti_abuse_config(key_version) ON DELETE RESTRICT,
  utc_month text NOT NULL CHECK (utc_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  eligible_start_day smallint NOT NULL,
  consumed_count integer NOT NULL DEFAULT 0 CHECK (consumed_count >= 0 AND consumed_count <= 31),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (identity_hash, utc_month),
  CONSTRAINT ocr_identity_credit_ledger_valid_day_check
    CHECK (public.bf_is_valid_ocr_ledger_month_day(utc_month, eligible_start_day)),
  CONSTRAINT ocr_identity_credit_ledger_consumed_within_month_check
    CHECK (consumed_count <= public.bf_ocr_days_in_utc_month(utc_month)),
  CONSTRAINT ocr_identity_credit_ledger_expiry_after_month_start_check
    CHECK (
      CASE
        WHEN utc_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
          expires_at > (
            pg_catalog.make_date(
              pg_catalog.substring(utc_month FROM 1 FOR 4)::integer,
              pg_catalog.substring(utc_month FROM 6 FOR 2)::integer,
              1
            )::timestamp AT TIME ZONE 'UTC'
          )
        ELSE false
      END
    )
);

-- Index for bounded physical expiration cleanup
CREATE INDEX IF NOT EXISTS idx_ocr_identity_credit_ledger_expires_at
  ON public.ocr_identity_credit_ledger (expires_at);

-- Index for safe key-version retirement checks
CREATE INDEX IF NOT EXISTS idx_ocr_identity_credit_ledger_key_version
  ON public.ocr_identity_credit_ledger (key_version);

-- Lock down ledger completely: RLS enabled with ZERO permissive policies,
-- denying all direct client reads, inserts, updates, and deletes.
ALTER TABLE public.ocr_identity_credit_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ocr_identity_credit_ledger FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 4. Internal RFC 2104 HMAC-SHA256 Identity Helpers (NOT directly callable)
-- ============================================================================
-- Pure built-in pg_catalog.sha256 implementation (matches Migration 013 pattern;
-- zero dependency on optional pgcrypto extension).
-- Domain separation prefix: 'bf_ocr_id_v1:' (distinct from 'bf_del_v1:').
CREATE OR REPLACE FUNCTION public.bf_compute_ocr_identity_hmac(
  p_secret text,
  p_normalized_email text
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  v_clean_email text := lower(btrim(COALESCE(p_normalized_email, '')));
  v_key_bytes bytea;
  v_ipad bytea := ''::bytea;
  v_opad bytea := ''::bytea;
  v_byte integer;
  v_idx integer;
  v_inner bytea;
BEGIN
  IF p_secret IS NULL OR char_length(p_secret) < 64 THEN
    RAISE EXCEPTION 'INVALID_HMAC_SECRET' USING ERRCODE = '22023';
  END IF;

  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'INVALID_IDENTITY_EMAIL' USING ERRCODE = '22023';
  END IF;

  v_key_bytes := pg_catalog.convert_to(p_secret, 'UTF8');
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
    v_ipad || pg_catalog.convert_to('bf_ocr_id_v1:' || v_clean_email, 'UTF8')
  );
  RETURN pg_catalog.encode(pg_catalog.sha256(v_opad || v_inner), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.bf_compute_ocr_identity_hmac(text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Derives the pseudonymized identifier strictly from authoritative auth.users.email.
-- NEVER accepts an email parameter from client code.
-- NEVER returns hmac_secret.
CREATE OR REPLACE FUNCTION public.bf_derive_ocr_identity_hash_for_user(
  p_user_id uuid,
  p_key_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_email text;
  v_key_row public.ocr_anti_abuse_config%ROWTYPE;
  v_hash text;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  SELECT lower(btrim(COALESCE(u.email, '')))
  INTO v_email
  FROM auth.users u
  WHERE u.id = p_user_id;

  IF v_email IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'authoritative_email_missing');
  END IF;

  IF p_key_version IS NULL THEN
    SELECT * INTO v_key_row
    FROM public.ocr_anti_abuse_config
    WHERE status = 'active'
    LIMIT 1;
  ELSE
    SELECT * INTO v_key_row
    FROM public.ocr_anti_abuse_config
    WHERE key_version = p_key_version
      AND status IN ('active', 'retiring');
  END IF;

  IF v_key_row.key_version IS NULL OR v_key_row.hmac_secret IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'hmac_key_unavailable');
  END IF;

  v_hash := public.bf_compute_ocr_identity_hmac(v_key_row.hmac_secret, v_email);

  RETURN jsonb_build_object(
    'ok', true,
    'key_version', v_key_row.key_version,
    'identity_hash', v_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_derive_ocr_identity_hash_for_user(uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- Internal rotation-safe monthly ledger resolver (FOUNDATION ONLY — NOT wired
-- into any live OCR RPC in Phase B2-A).
--
-- Guarantees ONE logical monthly balance per real identity during key rotation:
--   1. Derives hashes for the single `active` key AND any `retiring` keys
--      strictly from authoritative `auth.users.email`.
--   2. Acquires advisory locks in deterministic sorted hash order to avoid deadlocks.
--   3. If a `retiring`-key row exists for `p_utc_month`:
--        - If no `active`-key row exists: re-keys the row in place to the
--          `active` key version, preserving exact eligible_start_day and
--          exact consumed_count (NO duplication, NO GREATEST()).
--        - If an `active`-key row ALSO exists (e.g., concurrent rotation edge):
--          merges exact disjoint counts (consumed_count = old + active,
--          clamped strictly to days in month; eligible_start_day = LEAST) and
--          deletes the `retiring`-key row inside the same transaction.
--   4. Returns the single canonical active-key ledger state (or NULL if none).
CREATE OR REPLACE FUNCTION public.bf_resolve_ocr_identity_ledger_for_month(
  p_user_id uuid,
  p_utc_month text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_email text;
  v_active_key public.ocr_anti_abuse_config%ROWTYPE;
  v_active_hash text;
  v_retiring_rec record;
  v_old_hash text;
  v_old_row public.ocr_identity_credit_ledger%ROWTYPE;
  v_active_row public.ocr_identity_credit_ledger%ROWTYPE;
  v_days_in_month integer;
  v_lock_keys text[] := ARRAY[]::text[];
  v_lock_key text;
  v_merged_count integer;
  v_merged_start smallint;
  v_expires_at timestamptz;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = '22023';
  END IF;

  v_days_in_month := public.bf_ocr_days_in_utc_month(p_utc_month);
  IF v_days_in_month <= 0 THEN
    RAISE EXCEPTION 'INVALID_UTC_MONTH_FORMAT' USING ERRCODE = '22023';
  END IF;

  SELECT lower(btrim(COALESCE(u.email, '')))
  INTO v_email
  FROM auth.users u
  WHERE u.id = p_user_id;

  IF v_email IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'authoritative_email_missing');
  END IF;

  -- Acquire SHARED key advisory lock so distinct identities execute concurrently
  -- while key rotation & retirement (EXCLUSIVE lock) remain strictly serialized.
  PERFORM pg_advisory_xact_lock_shared(hashtext('bf_ocr_anti_abuse_key'), 1);

  SELECT * INTO v_active_key
  FROM public.ocr_anti_abuse_config
  WHERE status = 'active'
  LIMIT 1;

  IF v_active_key.key_version IS NULL OR v_active_key.hmac_secret IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'hmac_key_unavailable');
  END IF;

  v_active_hash := public.bf_compute_ocr_identity_hmac(v_active_key.hmac_secret, v_email);
  v_lock_keys := array_append(v_lock_keys, v_active_hash);

  FOR v_retiring_rec IN
    SELECT key_version, hmac_secret
    FROM public.ocr_anti_abuse_config
    WHERE status = 'retiring'
      AND hmac_secret IS NOT NULL
    ORDER BY key_version ASC
  LOOP
    v_old_hash := public.bf_compute_ocr_identity_hmac(v_retiring_rec.hmac_secret, v_email);
    v_lock_keys := array_append(v_lock_keys, v_old_hash);
  END LOOP;

  -- Acquire identity advisory locks in strictly sorted order to prevent deadlocks
  FOR v_lock_key IN
    SELECT DISTINCT k
    FROM unnest(v_lock_keys) AS k
    ORDER BY k ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_ledger'), hashtext(v_lock_key || ':' || p_utc_month));
  END LOOP;

  v_expires_at := public.bf_ocr_utc_month_expires_at(p_utc_month);

  -- Migrate any retiring-key rows for this identity/month into the single active-key row
  FOR v_retiring_rec IN
    SELECT key_version, hmac_secret
    FROM public.ocr_anti_abuse_config
    WHERE status = 'retiring'
      AND hmac_secret IS NOT NULL
    ORDER BY key_version ASC
  LOOP
    v_old_hash := public.bf_compute_ocr_identity_hmac(v_retiring_rec.hmac_secret, v_email);

    -- Guard against self-merge / self-delete if a retiring key ever produced the active hash
    IF v_old_hash = v_active_hash THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_old_row
    FROM public.ocr_identity_credit_ledger
    WHERE identity_hash = v_old_hash
      AND utc_month = p_utc_month
    FOR UPDATE;

    IF v_old_row.identity_hash IS NOT NULL THEN
      SELECT * INTO v_active_row
      FROM public.ocr_identity_credit_ledger
      WHERE identity_hash = v_active_hash
        AND utc_month = p_utc_month
      FOR UPDATE;

      IF v_active_row.identity_hash IS NULL THEN
        -- Exact in-place re-key (zero duplication, zero GREATEST())
        UPDATE public.ocr_identity_credit_ledger
        SET
          identity_hash = v_active_hash,
          key_version = v_active_key.key_version,
          expires_at = GREATEST(expires_at, v_expires_at),
          updated_at = now()
        WHERE identity_hash = v_old_hash
          AND utc_month = p_utc_month;
      ELSE
        -- Disjoint-increment merge: sum exact counts written to separate rows,
        -- keep earliest eligible_start_day, delete retiring row atomically.
        v_merged_count := LEAST(v_days_in_month, v_active_row.consumed_count + v_old_row.consumed_count);
        v_merged_start := LEAST(v_active_row.eligible_start_day, v_old_row.eligible_start_day);

        UPDATE public.ocr_identity_credit_ledger
        SET
          eligible_start_day = v_merged_start,
          consumed_count = v_merged_count,
          expires_at = GREATEST(v_active_row.expires_at, v_old_row.expires_at, v_expires_at),
          updated_at = now()
        WHERE identity_hash = v_active_hash
          AND utc_month = p_utc_month;

        DELETE FROM public.ocr_identity_credit_ledger
        WHERE identity_hash = v_old_hash
          AND utc_month = p_utc_month;
      END IF;
    END IF;
  END LOOP;

  SELECT * INTO v_active_row
  FROM public.ocr_identity_credit_ledger
  WHERE identity_hash = v_active_hash
    AND utc_month = p_utc_month;

  IF v_active_row.identity_hash IS NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'found', false,
      'key_version', v_active_key.key_version,
      'utc_month', p_utc_month
    );
  END IF;

  -- Never expose identity_hash to callers from this helper metadata envelope
  RETURN jsonb_build_object(
    'ok', true,
    'found', true,
    'key_version', v_active_row.key_version,
    'utc_month', v_active_row.utc_month,
    'eligible_start_day', v_active_row.eligible_start_day,
    'consumed_count', v_active_row.consumed_count,
    'expires_at', v_active_row.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bf_resolve_ocr_identity_ledger_for_month(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- ============================================================================
-- 5. Privileged Maintenance RPCs (service_role ONLY — NEVER client-callable)
-- ============================================================================
-- Safely rotates the active HMAC key:
--   - Marks the outgoing active key 'retiring' with retire_after = end of current
--     UTC month + 24 hours.
--   - Generates a fresh 256-bit key inside PostgreSQL as the new 'active' key.
--   - NEVER accepts a secret from callers and NEVER returns any secret value.
CREATE OR REPLACE FUNCTION public.service_rotate_ocr_anti_abuse_key()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now timestamptz := now();
  v_current_utc_month text := to_char((v_now AT TIME ZONE 'UTC')::date, 'YYYY-MM');
  v_retire_after timestamptz := public.bf_ocr_utc_month_expires_at(v_current_utc_month);
  v_prev_version integer;
  v_new_version integer;
  v_new_secret text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_anti_abuse_key'), 1);

  SELECT key_version INTO v_prev_version
  FROM public.ocr_anti_abuse_config
  WHERE status = 'active'
  FOR UPDATE;

  IF v_prev_version IS NOT NULL THEN
    UPDATE public.ocr_anti_abuse_config
    SET
      status = 'retiring',
      retire_after = v_retire_after
    WHERE key_version = v_prev_version;
  END IF;

  SELECT COALESCE(MAX(key_version), 0) + 1 INTO v_new_version
  FROM public.ocr_anti_abuse_config;

  v_new_secret := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text
        || ':' || pg_catalog.clock_timestamp()::text
        || ':' || pg_catalog.gen_random_uuid()::text
        || ':' || v_new_version::text,
        'UTF8'
      )
    ),
    'hex'
  );

  INSERT INTO public.ocr_anti_abuse_config (key_version, hmac_secret, status, retire_after)
  VALUES (v_new_version, v_new_secret, 'active', NULL);

  RETURN jsonb_build_object(
    'ok', true,
    'previous_key_version', v_prev_version,
    'new_key_version', v_new_version,
    'previous_retire_after', CASE WHEN v_prev_version IS NOT NULL THEN v_retire_after ELSE NULL END,
    'status', 'active'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_rotate_ocr_anti_abuse_key()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_rotate_ocr_anti_abuse_key()
  TO service_role;

-- Finalizes retiring keys ONLY after retire_after has elapsed AND zero ledger
-- records reference them. Shreds hmac_secret to NULL upon retirement.
CREATE OR REPLACE FUNCTION public.service_finalize_retired_ocr_keys()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_finalized_count integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_ocr_anti_abuse_key'), 1);

  UPDATE public.ocr_anti_abuse_config cfg
  SET
    status = 'retired',
    hmac_secret = NULL
  WHERE cfg.status = 'retiring'
    AND cfg.retire_after IS NOT NULL
    AND cfg.retire_after <= now()
    AND NOT EXISTS (
      SELECT 1
      FROM public.ocr_identity_credit_ledger l
      WHERE l.key_version = cfg.key_version
    );

  GET DIAGNOSTICS v_finalized_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'finalized_retired_keys', v_finalized_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_finalize_retired_ocr_keys()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_finalize_retired_ocr_keys()
  TO service_role;

-- Bounded physical purge of expired ledger rows (expires_at <= now()).
-- Current-month rows (expires_at > now()) are never deleted.
-- Intentionally does NOT call service_finalize_retired_ocr_keys() inside this
-- transaction: acquiring the EXCLUSIVE bf_ocr_anti_abuse_key advisory lock after
-- taking row-level DELETE locks creates an AB-BA deadlock risk against concurrent
-- OCR consumption/refund operations holding bf_ocr_anti_abuse_key (SHARED).
-- Schedule purge and key finalization as separate, independent transactions.
-- NOTE: No pg_cron schedule is created automatically.
CREATE OR REPLACE FUNCTION public.service_purge_expired_ocr_identity_ledger(
  p_batch_limit integer DEFAULT 1000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_batch_limit, 1000), 1), 10000);
  v_deleted_count integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  WITH expired AS (
    SELECT identity_hash, utc_month
    FROM public.ocr_identity_credit_ledger
    WHERE expires_at <= now()
    ORDER BY expires_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.ocr_identity_credit_ledger l
  USING expired e
  WHERE l.identity_hash = e.identity_hash
    AND l.utc_month = e.utc_month;

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_count', v_deleted_count,
    'batch_limit', v_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_purge_expired_ocr_identity_ledger(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_purge_expired_ocr_identity_ledger(integer)
  TO service_role;

COMMIT;
