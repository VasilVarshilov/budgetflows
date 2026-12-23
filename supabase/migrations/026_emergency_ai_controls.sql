-- ============================================================================
-- Migration 026: Secure Emergency AI Controls RPC & Audit Logging (Phase E2-A)
--                (PREPARED ONLY — DO NOT EXECUTE OR DEPLOY YET)
-- ============================================================================
-- DEPENDENCIES:
--   - Current production schema containing:
--       * Migration 005 / 006 / 010 (`public.admin_audit_logs`)
--       * Migration 014 (`public.app_runtime_config`, `ocr_emergency_stop`)
--       * Migration 016 (`ai_emergency_stop`)
--       * Migration 007 / 018 (`public.is_current_user_admin()`)
--   - Completely INDEPENDENT of Migrations 021–025 (OCR Anti-Abuse Ledger).
--   - Compatible with existing Migrations 020a / 020b (Secure Refunds).
--
-- PURPOSE:
--   Provide a minimal, atomic, administrator-only SECURITY DEFINER RPC to
--   STOP and RESUME OCR and AI services independently or together without
--   touching quota limits, Free Community mode, credit counters, global
--   counters, subscriptions, or OCR processing logic.
--
-- PRESERVATION GUARANTEES:
--   - Strictly additive inside a single BEGIN ... COMMIT transaction.
--   - Does NOT modify historical migrations (001–025).
--   - Does NOT recreate `public.admin_audit_logs` or delete audit history.
--   - Does NOT modify `public.app_runtime_config` rows or existing flag values.
--   - Does NOT modify `admin_update_runtime_ocr_config()` or
--     `admin_update_runtime_ai_config()`.
--   - Does NOT modify credit counters, global limits, or usage logs.
--   - Does NOT grant direct UPDATE on `public.app_runtime_config` to API roles.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 0. Fail-Fast Dependency Verification (Requires ONLY Current Schema; NOT 021–025)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.app_runtime_config') IS NULL THEN
    RAISE EXCEPTION 'DEPENDENCY_MISSING: public.app_runtime_config is required before Migration 026.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'app_runtime_config'
      AND column_name = 'ocr_emergency_stop'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'app_runtime_config'
      AND column_name = 'ai_emergency_stop'
  ) THEN
    RAISE EXCEPTION 'DEPENDENCY_MISSING: ocr_emergency_stop and ai_emergency_stop columns are required (Migrations 014 and 016).'
      USING ERRCODE = '55000';
  END IF;

  IF to_regclass('public.admin_audit_logs') IS NULL THEN
    RAISE EXCEPTION 'DEPENDENCY_MISSING: public.admin_audit_logs is required before Migration 026.'
      USING ERRCODE = '55000';
  END IF;

  IF to_regprocedure('public.is_current_user_admin()') IS NULL THEN
    RAISE EXCEPTION 'DEPENDENCY_MISSING: public.is_current_user_admin() is required before Migration 026.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- ============================================================================
-- 1. Expand `admin_audit_logs_action_check` (Preserves All 14 Existing Actions)
-- ============================================================================
-- Adds: STOP_ALL_AI, RESUME_ALL_AI, STOP_OCR, RESUME_OCR, STOP_AI, RESUME_AI.
-- Does NOT recreate the table, drop data, or alter existing RLS policies.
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
      'MANUAL_MODIFICATION',
      'STOP_ALL_AI',
      'RESUME_ALL_AI',
      'STOP_OCR',
      'RESUME_OCR',
      'STOP_AI',
      'RESUME_AI'
    )
  );

-- ============================================================================
-- 2. Dedicated Atomic Admin Emergency Control RPC
-- ============================================================================
-- Updates ONLY `ocr_emergency_stop` and/or `ai_emergency_stop` on singleton
-- row `id = 1` inside a single transaction with mandatory audit logging.
-- Never inserts default configuration if row `id = 1` is missing (fails closed).
-- Never touches `free_community_mode`, quota limits, global limits, credits,
-- usage counters, subscriptions, or OCR anti-abuse ledger tables.
-- Intentionally omits calling `admin_get_runtime_ocr_monitoring()` inside this
-- write transaction to keep the `FOR UPDATE` row lock minimal and avoid
-- coupling emergency stop/resume to unrelated monitoring table scans.
CREATE OR REPLACE FUNCTION public.admin_set_ai_emergency_controls(
  p_action text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_admin_uid uuid := auth.uid();
  v_admin_email text;
  v_action text := upper(btrim(COALESCE(p_action, '')));
  v_note text := NULLIF(left(btrim(COALESCE(p_note, '')), 300), '');
  v_now timestamptz := now();
  v_prev public.app_runtime_config%ROWTYPE;
  v_next public.app_runtime_config%ROWTYPE;
  v_target_ocr boolean;
  v_target_ai boolean;
  v_changed boolean := false;
BEGIN
  -- Strict server-side administrator verification (never trusts client roles or IDs)
  IF v_admin_uid IS NULL OR NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required.' USING ERRCODE = '42501';
  END IF;

  -- Strict action whitelist
  IF v_action NOT IN (
    'STOP_ALL_AI',
    'RESUME_ALL_AI',
    'STOP_OCR',
    'RESUME_OCR',
    'STOP_AI',
    'RESUME_AI'
  ) THEN
    RAISE EXCEPTION 'Invalid emergency control action.' USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent admin updates atomically on singleton row id = 1
  SELECT * INTO v_prev
  FROM public.app_runtime_config
  WHERE id = 1
  FOR UPDATE;

  -- Fail closed if runtime configuration row is missing (never insert defaults)
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Runtime configuration row is missing.' USING ERRCODE = '55000';
  END IF;

  -- Compute exact next emergency flags while preserving untouched service flag
  CASE v_action
    WHEN 'STOP_ALL_AI' THEN
      v_target_ocr := true;
      v_target_ai := true;
    WHEN 'RESUME_ALL_AI' THEN
      v_target_ocr := false;
      v_target_ai := false;
    WHEN 'STOP_OCR' THEN
      v_target_ocr := true;
      v_target_ai := v_prev.ai_emergency_stop;
    WHEN 'RESUME_OCR' THEN
      v_target_ocr := false;
      v_target_ai := v_prev.ai_emergency_stop;
    WHEN 'STOP_AI' THEN
      v_target_ocr := v_prev.ocr_emergency_stop;
      v_target_ai := true;
    WHEN 'RESUME_AI' THEN
      v_target_ocr := v_prev.ocr_emergency_stop;
      v_target_ai := false;
  END CASE;

  v_changed := (
    v_target_ocr IS DISTINCT FROM v_prev.ocr_emergency_stop
    OR v_target_ai IS DISTINCT FROM v_prev.ai_emergency_stop
  );

  IF v_changed THEN
    UPDATE public.app_runtime_config
    SET
      ocr_emergency_stop = v_target_ocr,
      ai_emergency_stop = v_target_ai,
      updated_at = v_now,
      updated_by = v_admin_uid
    WHERE id = 1
    RETURNING * INTO v_next;
  ELSE
    -- Idempotent no-op: keep existing row & updated_at untouched; still audit-log below
    v_next := v_prev;
  END IF;

  -- Authoritative admin email lookup (no secrets, no unrelated PII)
  SELECT email INTO v_admin_email
  FROM auth.users
  WHERE id = v_admin_uid;

  -- Mandatory transactional audit log entry.
  -- Intentionally NOT wrapped in IF to_regclass(...) or exception handler:
  -- if audit insertion fails, PostgreSQL rolls back the flag update atomically.
  INSERT INTO public.admin_audit_logs (
    admin_user_id,
    admin_email,
    action,
    target_user_id,
    target_email,
    previous_value,
    new_value,
    details,
    created_at
  )
  VALUES (
    v_admin_uid,
    COALESCE(NULLIF(btrim(v_admin_email), ''), 'admin'),
    v_action,
    NULL,
    NULL,
    jsonb_build_object(
      'ocr_emergency_stop', v_prev.ocr_emergency_stop,
      'ai_emergency_stop', v_prev.ai_emergency_stop
    ),
    jsonb_build_object(
      'ocr_emergency_stop', v_next.ocr_emergency_stop,
      'ai_emergency_stop', v_next.ai_emergency_stop
    ),
    jsonb_build_object(
      'source', 'emergency_ai_controls',
      'changed', v_changed,
      'note', v_note
    ),
    v_now
  );

  -- Authoritative committed state only (never returns updated_by, emails, or secrets)
  RETURN jsonb_build_object(
    'ok', true,
    'action', v_action,
    'changed', v_changed,
    'previous_state', jsonb_build_object(
      'ocr_emergency_stop', v_prev.ocr_emergency_stop,
      'ai_emergency_stop', v_prev.ai_emergency_stop
    ),
    'new_state', jsonb_build_object(
      'ocr_emergency_stop', v_next.ocr_emergency_stop,
      'ai_emergency_stop', v_next.ai_emergency_stop
    ),
    'updated_at', v_next.updated_at,
    'recorded_at', v_now
  );
END;
$$;

-- Least-privilege execution ACLs:
-- Authenticated admins only (server-side verified via auth.uid() + is_current_user_admin()).
-- PUBLIC, anon, and service_role are not granted execute (service_role has no auth.uid()
-- admin context and is not required by the Admin Portal).
REVOKE ALL ON FUNCTION public.admin_set_ai_emergency_controls(text, text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_ai_emergency_controls(text, text)
  TO authenticated;

COMMIT;
