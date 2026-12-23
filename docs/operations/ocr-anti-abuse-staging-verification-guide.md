# OCR Anti-Abuse Protection — Staging Verification & Production Deployment Guide

> **Status:** `STAGING NOT AVAILABLE` inside AI Studio Build container (no `docker`, `psql`, `postgres`, or `supabase` CLI present; no staging DB credentials configured).  
> **Hard Safety Rule:** Production Supabase project is `hktgmelzlpzhmlurhzwu`. **NEVER** run staging tests against production.

---

## 1. Required Migration Chain to Reproduce Production Schema

Do **not** apply `021`–`025` alone to an empty database.

1. **Supabase base schema** (`auth.users`, `auth.uid()`, `auth.role()`, roles `anon`, `authenticated`, `service_role`, `authenticator`, plus initial pre-`001` tables: `public.profiles`, `public.usage_stats`, `public.upgrade_requests`, `public.subscription_limits`).
2. **Existing sequential migrations:** `001` through `018` *(note: `019` was never created)*, then `020a` and `020b`.
3. **Prepared OCR Anti-Abuse migrations under test:**
   - `021_ocr_anti_abuse_ledger.sql` *(auto-seeds active `key_version = 1`; deadlock-fixed)*
   - `supabase/manual/022_023_atomic_ocr_anti_abuse_cutover.sql` *(single outer `BEGIN`/`COMMIT` generated from `022` + `023`)*
   - `024_ocr_anti_abuse_current_month_backfill_tools.sql`
   - `025_ocr_anti_abuse_purge_scheduler.sql`
4. **Manual scheduler runbook (staging test only):**
   - `supabase/manual/025b_activate_ocr_anti_abuse_pg_cron.sql`

---

## 2. Isolated Staging Environment Setup Options

- **Option A — Dedicated Disposable Supabase Project (Recommended):**
  Create a temporary staging project (distinct project ref from `hktgmelzlpzhmlurhzwu`), seed zero production data, enable `pg_cron` only on staging, and delete the project after verification.
- **Option B — Local Supabase PostgreSQL via Docker:**
  Run `supabase start` locally (requires Docker Desktop / Engine + Supabase CLI) against a clean local DB (`localhost:54322`).
- **Option C — Isolated PostgreSQL Test Container:**
  Requires compatible `auth` schema, roles (`anon`, `authenticated`, `service_role`, `authenticator`), and base tables before applying `001`–`025`.

### Pre-Connection Isolation Checklist (All 10 Mandatory)
1. Confirm project ref ≠ `hktgmelzlpzhmlurhzwu`.
2. Confirm database hostname.
3. Confirm database name.
4. Confirm database role.
5. Confirm environment identity (`staging` / `local`).
6. Confirm zero production credentials in env.
7. Confirm zero production user data present.
8. Confirm disposable synthetic emails only (`*@staging.example.invalid`).
9. Confirm DB can be wiped/reset safely.
10. Confirm `pg_cron` extension availability (`SELECT * FROM pg_available_extensions WHERE name = 'pg_cron';`).

---

## 3. Running Prepared Staging Artifacts

```bash
# 1. Verify byte-exact atomic cutover artifact matches 022 + 023
npx tsx script/build-atomic-cutover-022-023.ts --check

# 2. Run fail-closed real PostgreSQL verification harness (from host with psql)
CONFIRM_ISOLATED_STAGING=YES \
STAGING_DATABASE_URL="postgres://<staging-user>:<staging-pass>@<staging-host>:5432/<staging-db>" \
npx tsx script/verify-ocr-anti-abuse-staging-pg.ts --apply-migrations --test-pg-cron
```

### Additional Staging Scenarios (Disposable Auth Users Required)
Execute using **two or more parallel `psql` connections** + staging Auth API (never production Gemini APIs):
- **022/023 Consume & Refund:** 1 credit/UTC day, month cap, no carryover, global caps, `ocr_invalid_configuration` when active key removed, mandatory `payload_digest`, idempotent refunds, cross-user refund denial, `ai_only` isolation.
- **024 Backfill:** `service_preview_ocr_identity_ledger_backfill()` (read-only, zero PII), `service_backfill_ocr_identity_ledger_current_month()` in batch sizes **`1`, `50`, `100`, `200`**, idempotent re-run, missing-email skip, `ADMIN` skip, `skipped_drift` reporting.
- **Concurrency Matrix (A–L):**
  - (A) Two simultaneous OCR reservations
  - (B) Concurrent consume + refund
  - (C) Two simultaneous refunds
  - (D) Backfill during consumption
  - (E) Purge during consumption
  - (F) Purge during refund
  - (G) Key rotation during consumption
  - (H) Key rotation during refund
  - (I) Key finalization during purge
  - (J) Account deletion during OCR
  - (K) Same-email delete → re-register continuity
  - (L) UTC expiration boundary (`expires_at <= now()`)
  Verify **zero** `40P01` deadlocks, **zero** double-spends, **zero** duplicate refunds, and **zero** negative counters using `SET lock_timeout = '5s'; SET statement_timeout = '30s';`.
- **`pg_cron` Live Execution:** Verify `SHOW cron.timezone;`, `cron.job.username`, real execution (not just `cron.schedule()`), separate transactions for `bf_ocr_anti_abuse_purge` and `bf_ocr_anti_abuse_finalize_keys`, and `cron.job_run_details` output contains zero secrets/hashes.

---

## 4. Production Deployment Checklist (DO NOT EXECUTE YET)

*(Not zero-downtime — uses a brief `ocr_emergency_stop = true` maintenance window.)*

1. Final manual **LIA approval** (`docs/legal/ocr-anti-abuse-legitimate-interests-assessment.md`).
2. Update **Privacy Policy** wording from *"planned / not yet active"* to active across all 7 languages (including daily scheduled cleanup timing).
3. Update **`LEGAL_LAST_UPDATED_DATE`** and deploy frontend (`pages.yml`) so transparency is live **before** any pseudonymized identifier is created.
4. Run production encrypted **database backup** (`supabase-backup.yml`).
5. Confirm **verified restore procedure** (`supabase-restore-test.yml`).
6. Set **`ocr_emergency_stop = true`** in `public.app_runtime_config` (verify new OCR requests stop cleanly).
7. Apply **Migration `021`** (verify exactly 1 active key `key_version = 1` without printing `hmac_secret`).
8. Apply **atomic `022 + 023` cutover** (`supabase/manual/022_023_atomic_ocr_anti_abuse_cutover.sql`) as **one transaction**.
9. Apply **Migration `024`** (backfill tools).
10. Apply **Migration `025`** (internal cleanup helpers, delegating RPCs, cron entry points, monitoring).
11. Activate **`pg_cron`** manually via `supabase/manual/025b_activate_ocr_anti_abuse_pg_cron.sql` (verify `SHOW cron.timezone;` and `cron.job.username`).
12. Verify **automated purge** executes cleanly in `cron.job_run_details` and `bf_ocr_anti_abuse_cleanup_status()` returns `ok: true` *(before storing any HMAC identifiers)*.
13. Run **`024` preview**, then bounded **current-month backfill**; inspect any `skipped_drift`.
14. Run **disposable-account smoke tests** (consume + refund + zero leaks).
15. Test **disposable-account deletion & same-email re-registration**.
16. Set **`ocr_emergency_stop = false`**.
17. **Post-deployment monitoring** (48h watch + first month-end + 24h rollover check on the 3rd UTC day confirming `expired_ledger_count = 0`, `expired_bindings_count = 0`, and zero failed cron jobs).

---

## 5. Safe Rollback & Incident Recovery

**NEVER** reset production financial data, drop usage tables, reopen `authenticated` access to `refund_feature_usage`, disable global OCR limits, or expose `service_role` credentials. Keep `ocr_emergency_stop = true` whenever balance integrity or API spend is uncertain.

- **Migration `021`/`024`/`025` failure:** Wrapped in `BEGIN`/`COMMIT` — Postgres rolls back atomically.
- **Atomic `022+023` cutover failure:** Single outer `BEGIN`/`COMMIT` — rolls back both `022` and `023` together cleanly; `020a`/`020b` remain intact.
- **Incorrect ledger balance / `skipped_drift`:** Pause OCR (`ocr_emergency_stop = true`), reconcile specific user's `community_ocr_monthly_usage` vs. `ocr_identity_credit_ledger` via audited `service_role` SQL only.
- **Missing HMAC key:** Fails closed automatically; inspect `SELECT key_version, status FROM ocr_anti_abuse_config;` (never print secrets). Call `service_rotate_ocr_anti_abuse_key()` only if active key was corrupted.
- **Failed OCR refund:** Keep `020b` locked; inspect `refund-ocr-usage` error code and retry via `service_role` only after verifying original failed log + binding.
- **`pg_cron` failure:** Unschedule (`cron.unschedule(...)`) safely without dropping tables; run manual catch-up via `service_purge_expired_ocr_identity_ledger(1000)` and separately `service_finalize_retired_ocr_keys()`.
- **Key rotation failure:** Keep retiring key intact (`service_finalize_retired_ocr_keys()` refuses to shred while referenced); ensure exactly 1 `active` key exists before retrying.
