# Budget Force 365 — Secure Supabase Database Backup & Restore Guide

> **Safety Notice:** This guide restores into a **separate test or recovery PostgreSQL/Supabase database** first. Never run restore commands against production unless you have verified the restored test database and explicitly intend a full recovery.

---

## Overview

The manual backup workflow `.github/workflows/supabase-backup.yml` runs on-demand (`workflow_dispatch`) in GitHub Actions:

1. Connects read-only to Supabase using the `SUPABASE_DB_URL` GitHub Secret.
2. Uses the official Supabase CLI (`supabase db dump`) to create three separate SQL dumps in an isolated temporary directory (`chmod 700`):
   - `roles.sql` (`--role-only`)
   - `schema.sql` (`public` tables, RLS policies, functions, views, triggers including `auth.users` signup triggers, constraints, and indexes)
   - `data.sql` (`--data-only --use-copy --schema public,auth -x auth.schema_migrations`) covering profiles, auth users/identities, financial tables, subscriptions, OCR/AI usage counters & logs, audit logs, and devices
3. Packages the three files into `backup.tar.gz` and encrypts them with **AES-256-GCM authenticated encryption** (scrypt key derivation + random 32-byte salt + random 12-byte IV + header-bound AAD + 16-byte GCM authentication tag) using `SUPABASE_BACKUP_ENCRYPTION_KEY`.
4. Deletes all plaintext `.sql` and `.tar.gz` temporary files immediately after encryption.
5. Verifies authenticated decryption and archive entries (`roles.sql`, `schema.sql`, `data.sql`) via an in-memory stream pipe before uploading **only** the encrypted `.tar.gz.enc` file as artifact `budget-force-365-supabase-backup` (7-day retention).

---

## 1. Download the Encrypted Backup Artifact

### Option A: GitHub Web UI
1. Open the repository on GitHub and click **Actions**.
2. Select the **Secure Supabase Database Backup** workflow and open the successful run you want to restore.
3. Under **Artifacts**, download **`budget-force-365-supabase-backup`** (a `.zip` containing `budget-force-365-supabase-backup-<UTC_TIMESTAMP>.tar.gz.enc`).
4. Unzip the downloaded wrapper `.zip` into an empty local recovery folder outside your code working tree (for example `/tmp/bf365-restore`).

### Option B: GitHub CLI (`gh`)
```bash
mkdir -p /tmp/bf365-restore && chmod 700 /tmp/bf365-restore
gh run list --workflow=supabase-backup.yml --limit 5
gh run download <RUN_ID> --name budget-force-365-supabase-backup --dir /tmp/bf365-restore
```

---

## 2. Decrypt and Extract the Backup Locally

Set your passphrase via an environment variable (never pass secrets as command-line arguments) and run the helper script from the repository:

```bash
cd /tmp/bf365-restore
read -rsp "Enter SUPABASE_BACKUP_ENCRYPTION_KEY: " SUPABASE_BACKUP_ENCRYPTION_KEY
export SUPABASE_BACKUP_ENCRYPTION_KEY
echo

node /path/to/repo/.github/scripts/backup-crypto.mjs decrypt \
  ./budget-force-365-supabase-backup-*.tar.gz.enc \
  ./backup.tar.gz

tar -xzf ./backup.tar.gz
ls -lh roles.sql schema.sql data.sql
```

- If the key is wrong or any byte of the header/ciphertext/tag was altered, decryption fails immediately with an authentication tag error and leaves no decrypted output file behind.

---

## 3. Restore Into a Separate Test Database

Always restore into a **separate test/staging Supabase project** or **isolated local PostgreSQL instance** (never your live production project during verification).

1. Prepare a clean target test database (for example, a dedicated Supabase test project or local `supabase start` instance). Obtain its **Session Pooler** or direct PostgreSQL URL (`TEST_DB_URL`).
2. Store the target connection string in a shell variable (prompted silently so it stays out of shell history):

```bash
read -rsp "Enter TEST_DB_URL: " TEST_DB_URL
echo
```

3. Apply `roles.sql`, `schema.sql`, and `data.sql` in a single atomic transaction (using `session_replication_role = 'replica'` while loading `data.sql` so cross-table foreign keys and triggers do not conflict during `COPY`):

```bash
psql "$TEST_DB_URL" \
  --single-transaction \
  --variable ON_ERROR_STOP=1 \
  --file ./roles.sql \
  --file ./schema.sql \
  --command "SET session_replication_role = 'replica';" \
  --file ./data.sql
```

*(Note: When restoring onto an existing Supabase test project that already contains baseline Supabase system roles, `roles.sql` may include `CREATE ROLE` statements for custom roles; review `roles.sql` first if your target test database already has matching roles.)*

---

## 4. Verify Restored Data & Cleanup

Run read-only checks against the test database to confirm schema, policies, functions, triggers, users, financial records, usage counters, and audit logs restored cleanly:

```bash
psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) AS auth_users_count FROM auth.users;
SELECT count(*) AS profiles_count FROM public.profiles;
SELECT count(*) AS expenses_count FROM public.user_expenses;
SELECT count(*) AS incomes_count FROM public.user_incomes;
SELECT count(*) AS inventory_count FROM public.home_inventory;
SELECT count(*) AS usage_stats_count FROM public.usage_stats;
SELECT count(*) AS usage_logs_count FROM public.feature_usage_logs;
SELECT count(*) AS admin_audit_count FROM public.admin_audit_logs;
SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;
SQL
```

After verification, securely wipe your temporary local restore directory and unset credentials from your shell:

```bash
unset SUPABASE_BACKUP_ENCRYPTION_KEY TEST_DB_URL
rm -rf /tmp/bf365-restore
```
