-- ============================================================================
-- Migration 020b: Revoke Legacy refund_feature_usage() Access (Cutover Phase)
-- ============================================================================
-- Part 2 of 2 of the split Migration 020 deployment sequence.
--
-- PREREQUISITES (verify ALL before executing this migration):
--   1. Migration 020a has been applied successfully.
--   2. Secret OCR_REFUND_SHARED_SECRET is configured in Supabase Edge Function
--      secrets AND Cloudflare Worker secrets.
--   3. Edge Function `refund-ocr-usage` is deployed (--no-verify-jwt).
--   4. Updated Cloudflare Worker is deployed and calling `refund-ocr-usage`
--      with mandatory SHA-256 hex `payload_digest`.
--   5. Updated frontend (routing AI refunds to `refund_ai_feature_usage` and
--      blocking client-side OCR_SCAN refunds) is deployed and active.
--   6. Updated Express API (`server/routes.ts`) is deployed (if used).
--
-- Security effect:
--   Replaces legacy public.refund_feature_usage(text, text, text) with a
--   `service_role`-only wrapper, REVOKES EXECUTE from PUBLIC, anon, and
--   authenticated, and enforces a runtime `auth.role() IS DISTINCT FROM
--   'service_role'` guard (SQLSTATE 42501).
--
--   NOTE: Because this legacy signature has no `p_expected_payload_digest`
--   parameter and passes NULL to bf_execute_feature_usage_refund(), any call
--   for OCR_SCAN (even via service_role) safely fails closed with
--   `missing_payload_digest`. Trusted backend OCR refunds MUST call
--   public.service_refund_feature_usage(...) with the SHA-256 hex digest.
-- ============================================================================

BEGIN;

-- ============================================================================
-- Restrict Legacy public.refund_feature_usage() to service_role ONLY
-- ============================================================================
CREATE OR REPLACE FUNCTION public.refund_feature_usage(
  p_request_id text,
  p_reason text DEFAULT NULL,
  p_feature_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN_SERVICE_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'target_user_required');
  END IF;

  RETURN public.bf_execute_feature_usage_refund(
    v_uid,
    p_request_id,
    p_reason,
    p_feature_name,
    'all',
    NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refund_feature_usage(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_feature_usage(text, text, text)
  TO service_role;

COMMIT;
