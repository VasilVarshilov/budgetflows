-- ============================================================================
-- Stage B Manual Runbook: Activate pg_cron for OCR Anti-Abuse Cleanup
-- ============================================================================
-- IMPORTANT:
--   - Located OUTSIDE `supabase/migrations/` intentionally so migration
--     runners NEVER execute this automatically.
--   - DO NOT run until ALL prerequisites are approved and verified:
--       1. Manual LIA approval & Privacy Policy active (all 7 languages).
--       2. Migrations 021, 022, 023 (deadlock-fixed), 024, and 025 applied.
--       3. Full staging PostgreSQL concurrency + pg_cron role test passed.
--       4. `SHOW cron.timezone;` confirmed to be UTC (or schedule adjusted).
--   - Statements that modify database state are COMMENTED OUT by default.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- STEP 1: Read-Only Preflight Checks (Safe to run anytime)
-- ----------------------------------------------------------------------------
SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name = 'pg_cron';

SELECT current_user AS current_db_user, session_user AS session_db_user;

-- Verify Migration 025 functions exist and hold zero anon/authenticated grants
SELECT
  p.proname,
  pg_get_function_identity_arguments(p.oid) AS args,
  pg_get_userbyid(p.proowner) AS owner,
  p.prosecdef AS is_security_definer,
  p.proacl
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'bf_purge_expired_ocr_identity_ledger_internal',
    'bf_finalize_retired_ocr_keys_internal',
    'bf_cron_purge_expired_ocr_identity_ledger',
    'bf_cron_finalize_retired_ocr_keys',
    'service_purge_expired_ocr_identity_ledger',
    'service_finalize_retired_ocr_keys',
    'bf_ocr_anti_abuse_cleanup_status'
  )
ORDER BY p.proname;

-- ----------------------------------------------------------------------------
-- STEP 2: Enable pg_cron (MANUAL — Uncomment only after explicit approval)
-- ----------------------------------------------------------------------------
-- CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ----------------------------------------------------------------------------
-- STEP 3: Verify pg_cron Timezone & Existing Jobs (Do NOT overwrite others)
-- ----------------------------------------------------------------------------
-- SHOW cron.timezone;
-- Expected: 'UTC' or 'GMT'. If another timezone is set, adjust cron schedules
-- before scheduling so execution occurs at 02:15 UTC and 02:25 UTC.
--
-- SELECT jobid, jobname, schedule, command, active, username
-- FROM cron.job
-- ORDER BY jobid;

-- ----------------------------------------------------------------------------
-- STEP 4: Schedule Two SEPARATE Independent Jobs (MANUAL — Run separately!)
-- ----------------------------------------------------------------------------
-- Confirm exact live `pg_cron` job execution role on staging first!
-- Each job runs in its own independent PostgreSQL transaction.
-- Idempotent guard ensures duplicate jobs are never created and existing
-- unrelated jobs are never modified or removed.

-- JOB A: Daily bounded purge at 02:15 UTC (up to 10 x 1000 rows, max 30s)
-- DO $$
-- BEGIN
--   IF NOT EXISTS (
--     SELECT 1 FROM cron.job WHERE jobname = 'bf_ocr_anti_abuse_purge'
--   ) THEN
--     PERFORM cron.schedule(
--       'bf_ocr_anti_abuse_purge',
--       '15 2 * * *',
--       $cmd$SELECT public.bf_cron_purge_expired_ocr_identity_ledger();$cmd$
--     );
--   END IF;
-- END $$;

-- JOB B: Daily retired-key finalization at 02:25 UTC (separate transaction)
-- DO $$
-- BEGIN
--   IF NOT EXISTS (
--     SELECT 1 FROM cron.job WHERE jobname = 'bf_ocr_anti_abuse_finalize_keys'
--   ) THEN
--     PERFORM cron.schedule(
--       'bf_ocr_anti_abuse_finalize_keys',
--       '25 2 * * *',
--       $cmd$SELECT public.bf_cron_finalize_retired_ocr_keys();$cmd$
--     );
--   END IF;
-- END $$;

-- ----------------------------------------------------------------------------
-- STEP 5: Read-Only Monitoring Queries (Aggregate Only — Zero PII / Secrets)
-- ----------------------------------------------------------------------------
-- Check scheduled jobs and exact execution role (`username`):
-- SELECT jobid, jobname, schedule, username, active
-- FROM cron.job
-- WHERE jobname IN ('bf_ocr_anti_abuse_purge', 'bf_ocr_anti_abuse_finalize_keys')
-- ORDER BY jobname;
--
-- Check recent runs & failures (last 30 executions):
-- SELECT
--   j.jobname,
--   d.status,
--   d.start_time,
--   d.end_time,
--   d.return_message
-- FROM cron.job_run_details d
-- JOIN cron.job j ON j.jobid = d.jobid
-- WHERE j.jobname IN ('bf_ocr_anti_abuse_purge', 'bf_ocr_anti_abuse_finalize_keys')
-- ORDER BY d.start_time DESC
-- LIMIT 30;
--
-- Check aggregate expired backlog & retiring key counts (invoke with service_role):
-- SELECT public.bf_ocr_anti_abuse_cleanup_status();

-- ----------------------------------------------------------------------------
-- STEP 6: Safe Disable / Rollback (Leaves Tables, Data & Service RPCs Intact)
-- ----------------------------------------------------------------------------
-- SELECT cron.unschedule('bf_ocr_anti_abuse_purge');
-- SELECT cron.unschedule('bf_ocr_anti_abuse_finalize_keys');
--
-- Note: Do NOT drop `ocr_identity_credit_ledger`, `ocr_ledger_request_bindings`,
-- or `ocr_anti_abuse_config`. While cron jobs are disabled, run manual catch-up
-- via service_role RPCs (`service_purge_expired_ocr_identity_ledger(1000)` and
-- separately `service_finalize_retired_ocr_keys()`) to avoid retaining expired
-- pseudonymized personal data past the disclosed retention window.
