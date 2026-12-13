-- Critical Subscription Usage Tracking & Feature Entitlement Repair Migration (012 - Security Hardened)
-- Non-destructive & idempotent: preserves all user financial records, profiles, trial history, subscriptions, Google Drive bindings, and usage logs.
--
-- Security & Functional Guarantees:
-- 1. `public.usage_stats` Hardening:
--    - Removes direct non-admin `UPDATE` RLS policies (`bf_usage_stats_update_own` and any legacy own-user update/delete policies).
--    - Preserves legitimate `SELECT` (`bf_usage_stats_select_own`), admin management policies (`bf_admin_usage_stats_*`),
--      and safe zero-counter cold-start initialization (`bf_usage_stats_insert_own` + `bf_protect_usage_stats_insert()` trigger + automatic profile-insert init & backfill).
--    - Hardens `bf_protect_usage_stats_integrity()` so regular authenticated users can NEVER directly modify `ocr_used`, `ai_requests_used`, `usage_reset_date`, or `user_id`.
-- 2. `public.feature_usage_logs` Hardening:
--    - Revokes `INSERT`, `UPDATE`, `DELETE` from `PUBLIC`, `anon`, and `authenticated` (keeping `SELECT` only).
--    - Drops all client `INSERT`/`UPDATE`/`DELETE` policies so usage events can ONLY be created/updated via trusted `SECURITY DEFINER` RPCs
--      (`check_and_consume_feature_usage` and `refund_feature_usage`) or `service_role`.
--    - Adds `request_id`, `usage_period`, `status` (with status check constraint) and unique partial `(user_id, request_id)` index.
-- 3. `bind_current_user_google_drive()` & `get_current_user_entitlements()`:
--    - Enforces `Archive Import` and `Google Drive Backup / Restore` strictly for `PREMIUM` and `ADMIN_UNRESTRICTED` (NOT `TRIAL`).
-- 4. Monthly Cycle & 7-Day Trial Boundary Consistency (`bf_resolve_usage_period()`):
--    - Anchors `usage_period` directly to `usage_stats.usage_reset_date` (or `trial_end`), never assuming cycles start on day 1 of calendar months.
--    - Preserves full 7-day `TRIAL` limits (`10 OCR / 25 AI` total) across calendar-month rollovers.
-- 5. Idempotency & Concurrency (`check_and_consume_feature_usage()`):
--    - Acquires per-user transaction advisory lock + `FOR UPDATE` row locks, requires valid `request_id` on consumption, prevents reuse across features or refunded IDs, and atomically increments only the matching counter.
-- 6. Refund Safety (`refund_feature_usage()`):
--    - Verifies authenticated user, valid `request_id`, original feature (and optional requested feature), `'completed'` status, exact matching `usage_period`, counter `> 0`, and absence of intervening admin usage resets; old-period refunds can NEVER decrement current-period counters.

-- ============================================================================
-- 1. Schema, Privileges, Constraints & RLS Hardening
-- ============================================================================
GRANT USAGE ON SCHEMA public TO authenticated;

DO $$
DECLARE
  pol record;
  status_check_def text;
BEGIN
  -- 1A. `public.usage_stats`: read-only for regular users; writes only via SECURITY DEFINER RPCs or verified admins
  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    ALTER TABLE public.usage_stats ENABLE ROW LEVEL SECURITY;

    -- Keep object-level UPDATE only for role `authenticated` so verified Admins in `adminApi.ts` can still
    -- execute RLS-gated admin upserts (`bf_admin_usage_stats_update`), while blocking ALL non-admin client writes in RLS & trigger.
    REVOKE ALL ON public.usage_stats FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE ON public.usage_stats TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.usage_stats TO service_role;

    -- Remove any direct user UPDATE/DELETE/ALL policies (including old `bf_usage_stats_update_own` or pre-existing legacy policies)
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'usage_stats'
        AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
        AND policyname NOT IN ('bf_admin_usage_stats_insert', 'bf_admin_usage_stats_update')
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.usage_stats', pol.policyname);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_usage_stats_select_own'
    ) THEN
      CREATE POLICY bf_usage_stats_select_own
        ON public.usage_stats FOR SELECT TO authenticated
        USING (auth.uid() = user_id);
    END IF;

    -- Safe zero-only initial row policy so cold-start client `ON CONFLICT DO NOTHING` never breaks if backfill hasn't run,
    -- while preventing clients from supplying non-zero counters or backdated reset timestamps (enforced in trigger too).
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_usage_stats_insert_own'
    ) THEN
      CREATE POLICY bf_usage_stats_insert_own
        ON public.usage_stats FOR INSERT TO authenticated
        WITH CHECK (
          auth.uid() = user_id
          AND COALESCE(ocr_used, 0) = 0
          AND COALESCE(ai_requests_used, 0) = 0
        );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_admin_usage_stats_select'
    ) THEN
      CREATE POLICY bf_admin_usage_stats_select
        ON public.usage_stats FOR SELECT TO authenticated
        USING (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_admin_usage_stats_insert'
    ) THEN
      CREATE POLICY bf_admin_usage_stats_insert
        ON public.usage_stats FOR INSERT TO authenticated
        WITH CHECK (public.is_current_user_admin());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'usage_stats' AND policyname = 'bf_admin_usage_stats_update'
    ) THEN
      CREATE POLICY bf_admin_usage_stats_update
        ON public.usage_stats FOR UPDATE TO authenticated
        USING (public.is_current_user_admin())
        WITH CHECK (public.is_current_user_admin());
    END IF;
  END IF;

  -- 1B. `public.feature_usage_logs`: strictly SELECT-only for clients; INSERT/UPDATE only via trusted SECURITY DEFINER RPCs
  IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
    ALTER TABLE public.feature_usage_logs ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'feature_usage_logs' AND column_name = 'request_id'
    ) THEN
      ALTER TABLE public.feature_usage_logs ADD COLUMN request_id text NULL;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'feature_usage_logs' AND column_name = 'usage_period'
    ) THEN
      ALTER TABLE public.feature_usage_logs ADD COLUMN usage_period text NULL;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'feature_usage_logs' AND column_name = 'status'
    ) THEN
      ALTER TABLE public.feature_usage_logs ADD COLUMN status text NOT NULL DEFAULT 'completed';
    END IF;

    UPDATE public.feature_usage_logs
    SET status = CASE
      WHEN status IS NOT NULL AND lower(btrim(status)) IN ('completed', 'refunded', 'blocked', 'failed')
        THEN lower(btrim(status))
      ELSE 'completed'
    END
    WHERE status IS NULL
       OR status NOT IN ('completed', 'refunded', 'blocked', 'failed');

    SELECT pg_catalog.pg_get_constraintdef(c.oid)
    INTO status_check_def
    FROM pg_catalog.pg_constraint c
    WHERE c.conrelid = 'public.feature_usage_logs'::regclass
      AND c.conname = 'feature_usage_logs_status_check'
    LIMIT 1;

    IF status_check_def IS NULL THEN
      ALTER TABLE public.feature_usage_logs
        ADD CONSTRAINT feature_usage_logs_status_check
        CHECK (status IN ('completed', 'refunded', 'blocked', 'failed'));
    ELSIF status_check_def NOT ILIKE '%completed%'
       OR status_check_def NOT ILIKE '%refunded%'
       OR status_check_def NOT ILIKE '%blocked%'
       OR status_check_def NOT ILIKE '%failed%' THEN
      ALTER TABLE public.feature_usage_logs
        DROP CONSTRAINT feature_usage_logs_status_check;

      ALTER TABLE public.feature_usage_logs
        ADD CONSTRAINT feature_usage_logs_status_check
        CHECK (status IN ('completed', 'refunded', 'blocked', 'failed'));
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS uidx_feature_usage_logs_user_request_id
      ON public.feature_usage_logs (user_id, request_id)
      WHERE request_id IS NOT NULL AND btrim(request_id) <> '';

    CREATE INDEX IF NOT EXISTS feature_usage_logs_status_created_at_idx
      ON public.feature_usage_logs (status, created_at DESC);

    -- Remove ALL direct client write policies (including migration 001's "Users can insert own feature usage logs")
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'feature_usage_logs'
        AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.feature_usage_logs', pol.policyname);
    END LOOP;

    REVOKE ALL ON public.feature_usage_logs FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.feature_usage_logs TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.feature_usage_logs TO service_role;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'feature_usage_logs' AND policyname = 'bf_feature_usage_logs_select_own'
    ) THEN
      CREATE POLICY bf_feature_usage_logs_select_own
        ON public.feature_usage_logs FOR SELECT TO authenticated
        USING (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'feature_usage_logs' AND policyname = 'bf_admin_select_feature_usage_logs'
    ) THEN
      CREATE POLICY bf_admin_select_feature_usage_logs
        ON public.feature_usage_logs FOR SELECT TO authenticated
        USING (public.is_current_user_admin());
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 1C. Inspect `public.usage_stats` Constraints/Indexes, Detect Duplicates,
--     and Guarantee Unconditional UNIQUE(user_id) Before `ON CONFLICT (user_id)`
-- ============================================================================
DO $$
DECLARE
  existing_constraints text := '';
  existing_indexes text := '';
  null_user_count bigint := 0;
  duplicate_group_count bigint := 0;
  duplicate_report text := '';
  has_valid_user_id_unique_index boolean := false;
BEGIN
  IF to_regclass('public.usage_stats') IS NULL THEN
    RETURN;
  END IF;

  -- 1. Inspect existing constraints and indexes on `public.usage_stats`
  SELECT COALESCE(
    string_agg(
      format('%s (%s): %s', c.conname, c.contype, pg_catalog.pg_get_constraintdef(c.oid)),
      '; '
      ORDER BY c.conname
    ),
    '(none)'
  )
  INTO existing_constraints
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.usage_stats'::regclass;

  SELECT COALESCE(
    string_agg(
      format(
        '%s [unique=%s, valid=%s, ready=%s, partial=%s]: %s',
        ic.relname,
        idx.indisunique,
        idx.indisvalid,
        idx.indisready,
        (idx.indpred IS NOT NULL),
        pg_catalog.pg_get_indexdef(idx.indexrelid)
      ),
      '; '
      ORDER BY ic.relname
    ),
    '(none)'
  )
  INTO existing_indexes
  FROM pg_catalog.pg_index idx
  JOIN pg_catalog.pg_class ic ON ic.oid = idx.indexrelid
  WHERE idx.indrelid = 'public.usage_stats'::regclass;

  RAISE NOTICE '[Migration 012] Existing constraints on public.usage_stats: %', existing_constraints;
  RAISE NOTICE '[Migration 012] Existing indexes on public.usage_stats: %', existing_indexes;

  -- 2. Detect NULL `user_id` records (never delete or alter rows automatically)
  SELECT count(*)
  INTO null_user_count
  FROM public.usage_stats
  WHERE user_id IS NULL;

  IF null_user_count > 0 THEN
    RAISE EXCEPTION
      'Migration 012 halted safely (zero usage records modified/deleted): found % row(s) in public.usage_stats with NULL user_id. Resolve NULL user_id rows manually before re-running. Existing constraints=[%] Existing indexes=[%]',
      null_user_count,
      left(existing_constraints, 600),
      left(existing_indexes, 600);
  END IF;

  -- 3. Detect duplicate `user_id` records (never delete or merge duplicates automatically)
  SELECT
    count(*),
    COALESCE(
      string_agg(
        format(
          'user_id=%s (rows=%s, ocr_used=[%s], ai_requests_used=[%s])',
          d.user_id,
          d.row_count,
          d.ocr_values,
          d.ai_values
        ),
        '; '
        ORDER BY d.row_count DESC, d.user_id::text
      ),
      ''
    )
  INTO duplicate_group_count, duplicate_report
  FROM (
    SELECT
      u.user_id,
      count(*) AS row_count,
      string_agg(COALESCE(u.ocr_used::text, 'NULL'), ',' ORDER BY u.ocr_used DESC NULLS LAST) AS ocr_values,
      string_agg(COALESCE(u.ai_requests_used::text, 'NULL'), ',' ORDER BY u.ai_requests_used DESC NULLS LAST) AS ai_values
    FROM public.usage_stats u
    GROUP BY u.user_id
    HAVING count(*) > 1
  ) d;

  IF duplicate_group_count > 0 THEN
    RAISE EXCEPTION
      'Migration 012 halted safely (zero duplicates deleted or merged; all OCR/AI counters preserved): detected % duplicate user_id group(s) in public.usage_stats: %. Reconcile duplicate rows manually while preserving intended counters, then re-run Migration 012.',
      duplicate_group_count,
      left(duplicate_report, 2000);
  END IF;

  -- 4. Verify whether an unconditional, valid, non-partial single-column UNIQUE index exists on `(user_id)`
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index idx
    JOIN pg_catalog.pg_attribute att
      ON att.attrelid = idx.indrelid
     AND att.attnum = idx.indkey[0]
    WHERE idx.indrelid = 'public.usage_stats'::regclass
      AND idx.indisunique
      AND idx.indisvalid
      AND idx.indisready
      AND idx.indpred IS NULL
      AND idx.indexprs IS NULL
      AND idx.indnkeyatts = 1
      AND att.attname = 'user_id'
      AND NOT att.attisdropped
  ) INTO has_valid_user_id_unique_index;

  -- 5. Preserve existing valid UNIQUE(user_id) constraint/index; only add if missing
  IF NOT has_valid_user_id_unique_index THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = 'public.usage_stats'::regclass
        AND c.conname = 'bf_usage_stats_user_id_unique'
    ) AND to_regclass('public.bf_usage_stats_user_id_unique') IS NULL THEN
      ALTER TABLE public.usage_stats
        ADD CONSTRAINT bf_usage_stats_user_id_unique UNIQUE (user_id);

      RAISE NOTICE '[Migration 012] Added UNIQUE constraint bf_usage_stats_user_id_unique on public.usage_stats(user_id).';
    ELSE
      EXECUTE format(
        'ALTER TABLE public.usage_stats ADD CONSTRAINT %I UNIQUE (user_id)',
        'bf_usage_stats_user_id_' || substr(md5(clock_timestamp()::text), 1, 8)
      );

      RAISE NOTICE '[Migration 012] Added UNIQUE constraint on public.usage_stats(user_id).';
    END IF;
  ELSE
    RAISE NOTICE '[Migration 012] Preserved existing valid single-column UNIQUE constraint/index on public.usage_stats(user_id).';
  END IF;

  -- 6. Post-check guarantee before Section 2 executes ON CONFLICT (user_id)
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index idx
    JOIN pg_catalog.pg_attribute att
      ON att.attrelid = idx.indrelid
     AND att.attnum = idx.indkey[0]
    WHERE idx.indrelid = 'public.usage_stats'::regclass
      AND idx.indisunique
      AND idx.indisvalid
      AND idx.indisready
      AND idx.indpred IS NULL
      AND idx.indexprs IS NULL
      AND idx.indnkeyatts = 1
      AND att.attname = 'user_id'
      AND NOT att.attisdropped
  ) INTO has_valid_user_id_unique_index;

  IF NOT has_valid_user_id_unique_index THEN
    RAISE EXCEPTION
      'Migration 012 halted: unable to verify a valid non-partial UNIQUE index on public.usage_stats(user_id) required for ON CONFLICT (user_id).';
  END IF;
END $$;

-- ============================================================================
-- 2. Non-Destructive Backfill & Active Trial Reset-Date Alignment
-- ============================================================================
DO $$
DECLARE
  has_usage_reset_date boolean := false;
BEGIN
  IF to_regclass('public.usage_stats') IS NOT NULL
     AND to_regclass('public.profiles') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'usage_stats' AND column_name = 'usage_reset_date'
    ) INTO has_usage_reset_date;

    -- Non-destructively initialize missing `usage_stats` rows for existing profiles (never overwrites existing counters)
    IF has_usage_reset_date THEN
      INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
      SELECT
        p.id,
        0,
        0,
        CASE
          WHEN upper(trim(COALESCE(p.plan, ''))) = 'TRIAL' AND p.trial_end IS NOT NULL THEN p.trial_end
          ELSE now() + interval '1 month'
        END
      FROM public.profiles p
      WHERE NOT EXISTS (
        SELECT 1 FROM public.usage_stats u WHERE u.user_id = p.id
      )
      ON CONFLICT (user_id) DO NOTHING;

      -- Align active Trial `usage_reset_date` to `profiles.trial_end` without modifying `ocr_used` / `ai_requests_used`
      UPDATE public.usage_stats u
      SET usage_reset_date = p.trial_end
      FROM public.profiles p
      WHERE u.user_id = p.id
        AND upper(trim(COALESCE(p.plan, ''))) = 'TRIAL'
        AND p.trial_end IS NOT NULL
        AND p.trial_end > now()
        AND u.usage_reset_date IS DISTINCT FROM p.trial_end;
    ELSE
      INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
      SELECT p.id, 0, 0
      FROM public.profiles p
      WHERE NOT EXISTS (
        SELECT 1 FROM public.usage_stats u WHERE u.user_id = p.id
      )
      ON CONFLICT (user_id) DO NOTHING;
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 3. Automatic Initial `usage_stats` Creation on New Profiles
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bf_init_usage_stats_for_new_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  has_usage_reset_date boolean := false;
  default_reset_ts timestamptz;
BEGIN
  IF to_regclass('public.usage_stats') IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usage_stats'
      AND column_name = 'usage_reset_date'
  ) INTO has_usage_reset_date;

  IF has_usage_reset_date THEN
    default_reset_ts := CASE
      WHEN upper(trim(COALESCE(NEW.plan, ''))) = 'TRIAL' AND NEW.trial_end IS NOT NULL THEN NEW.trial_end
      ELSE now() + interval '1 month'
    END;

    INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
    VALUES (NEW.id, 0, 0, default_reset_ts)
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
    VALUES (NEW.id, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'bf_init_usage_stats_for_new_profile failed for %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_init_usage_stats_for_new_profile() FROM PUBLIC, anon;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_bf_init_usage_stats_on_profile_insert ON public.profiles;
    CREATE TRIGGER trg_bf_init_usage_stats_on_profile_insert
      AFTER INSERT ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_init_usage_stats_for_new_profile();
  END IF;
END $$;

-- ============================================================================
-- 4. Canonical Billing / Usage Period Resolution Helper
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bf_resolve_usage_period(
  p_plan text,
  p_trial_start timestamptz,
  p_trial_end timestamptz,
  p_usage_reset_date timestamptz,
  p_now timestamptz DEFAULT now()
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  norm_plan text := upper(trim(COALESCE(p_plan, 'BASIC')));
  ref_now timestamptz := COALESCE(p_now, now());
  trial_end_anchor timestamptz;
  trial_start_anchor timestamptz;
  cycle_end timestamptz;
  cycle_start timestamptz;
BEGIN
  IF norm_plan = 'PRO' THEN
    norm_plan := 'PLUS';
  END IF;

  -- Active 7-day Trial window spans across calendar months and anchors strictly to trial boundaries
  IF norm_plan = 'TRIAL' THEN
    trial_end_anchor := COALESCE(
      p_trial_end,
      p_usage_reset_date,
      COALESCE(p_trial_start, ref_now) + interval '7 days'
    );
    trial_start_anchor := COALESCE(p_trial_start, trial_end_anchor - interval '7 days');
    RETURN 'trial_7_days:'
      || to_char(trial_start_anchor AT TIME ZONE 'UTC', 'YYYY-MM-DD')
      || '..'
      || to_char(trial_end_anchor AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  END IF;

  -- Monthly plans anchor directly to `usage_reset_date` (arbitrary billing anchor day, NOT calendar month 1st)
  IF p_usage_reset_date IS NOT NULL THEN
    cycle_end := p_usage_reset_date;
    cycle_start := cycle_end - interval '1 month';
    RETURN 'monthly:'
      || to_char(cycle_start AT TIME ZONE 'UTC', 'YYYY-MM-DD')
      || '..'
      || to_char(cycle_end AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  END IF;

  -- Defensive fallback only if `usage_reset_date` is completely absent
  RETURN 'monthly:' || to_char(ref_now AT TIME ZONE 'UTC', 'YYYY-MM');
END;
$$;

REVOKE ALL ON FUNCTION public.bf_resolve_usage_period(text, timestamptz, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bf_resolve_usage_period(text, timestamptz, timestamptz, timestamptz, timestamptz) TO authenticated, service_role;

-- ============================================================================
-- 5. Lock Google Drive Binding RPC Strictly to PREMIUM and Verified ADMIN
-- ============================================================================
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
  IF effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
  END IF;

  is_entitled := (
    effective_plan = 'PREMIUM'
    OR public.is_current_user_admin()
  );

  IF NOT is_entitled THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'PREMIUM_REQUIRED',
      'message', 'Google Drive Backup is available with Premium.'
    );
  END IF;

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

-- ============================================================================
-- 6. Authoritative Entitlements & Usage-Period Resolution RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_current_user_entitlements()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  now_ts timestamptz := now();
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  sub_status text := 'ACTIVE';
  is_trial_expired boolean := false;
  ocr_limit integer := NULL;
  ai_limit integer := NULL;
  ocr_used integer := 0;
  ai_used integer := 0;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  has_usage_reset_date boolean := false;
  resolved_usage_period text;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'role', 'USER',
      'plan', 'BASIC',
      'effective_plan', 'BASIC',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'subscription_status', 'ACTIVE',
      'ocr_used', 0,
      'ai_requests_used', 0,
      'ocr_limit', 0,
      'ai_limit', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  prof_row := public.ensure_current_user_profile(NULL);
  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  sub_status := upper(trim(COALESCE(prof_row.subscription_status, 'ACTIVE')));
  is_trial_expired := (
    stored_plan = 'TRIAL'
    AND prof_row.trial_end IS NOT NULL
    AND prof_row.trial_end <= now_ts
  );

  IF is_trial_expired THEN
    effective_plan := 'BASIC';
    sub_status := CASE WHEN sub_status = 'ACTIVE' THEN 'EXPIRED' ELSE sub_status END;

    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  ELSE
    effective_plan := stored_plan;
  END IF;

  IF caller_is_admin THEN
    effective_entitlement := 'ADMIN_UNRESTRICTED';
  ELSE
    effective_entitlement := effective_plan;
  END IF;

  IF to_regclass('public.subscription_limits') IS NOT NULL THEN
    SELECT
      sl.ocr_limit,
      sl.ai_limit
    INTO ocr_limit, ai_limit
    FROM public.subscription_limits sl
    WHERE upper(trim(COALESCE(sl.plan, ''))) = effective_plan
    LIMIT 1;
  END IF;

  IF ocr_limit IS NULL OR ai_limit IS NULL THEN
    CASE effective_plan
      WHEN 'TRIAL' THEN ocr_limit := 10; ai_limit := 25;
      WHEN 'PLUS' THEN ocr_limit := 15; ai_limit := 50;
      WHEN 'PREMIUM' THEN ocr_limit := 100; ai_limit := 250;
      ELSE ocr_limit := 0; ai_limit := 0;
    END CASE;
  END IF;

  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'usage_stats'
        AND column_name = 'usage_reset_date'
    ) INTO has_usage_reset_date;

    default_reset_ts := CASE
      WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
      ELSE now_ts + interval '1 month'
    END;

    IF has_usage_reset_date THEN
      INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
      VALUES (uid, 0, 0, default_reset_ts)
      ON CONFLICT (user_id) DO NOTHING;
    ELSE
      INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
      VALUES (uid, 0, 0)
      ON CONFLICT (user_id) DO NOTHING;
    END IF;

    SELECT * INTO stats_row
    FROM public.usage_stats
    WHERE user_id = uid
    FOR UPDATE;

    IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
      UPDATE public.usage_stats
      SET usage_reset_date = default_reset_ts
      WHERE user_id = uid
      RETURNING * INTO stats_row;
    END IF;

    -- Trial quota (10 OCR / 25 AI) spans the full 7-day window and NEVER resets at calendar month transitions
    IF effective_plan = 'TRIAL' THEN
      IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
        UPDATE public.usage_stats
        SET usage_reset_date = prof_row.trial_end
        WHERE user_id = uid
        RETURNING * INTO stats_row;
      END IF;
    ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
      months_ahead := 1;
      reset_ts := stats_row.usage_reset_date + interval '1 month';
      WHILE reset_ts <= now_ts LOOP
        months_ahead := months_ahead + 1;
        reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
      END LOOP;

      UPDATE public.usage_stats
      SET
        ocr_used = 0,
        ai_requests_used = 0,
        usage_reset_date = reset_ts
      WHERE user_id = uid
      RETURNING * INTO stats_row;
    END IF;

    ocr_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    ai_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
  END IF;

  resolved_usage_period := public.bf_resolve_usage_period(
    effective_plan,
    prof_row.trial_start,
    prof_row.trial_end,
    CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
    now_ts
  );

  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', uid,
    'role', CASE WHEN caller_is_admin THEN 'ADMIN' ELSE 'USER' END,
    'plan', effective_plan,
    'effective_plan', effective_plan,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'subscription_status', sub_status,
    'trial_used', COALESCE(prof_row.trial_used, false),
    'trial_start', prof_row.trial_start,
    'trial_end', prof_row.trial_end,
    'ocr_used', ocr_used,
    'ai_requests_used', ai_used,
    'ocr_limit', CASE WHEN caller_is_admin THEN NULL ELSE ocr_limit END,
    'ai_limit', CASE WHEN caller_is_admin THEN NULL ELSE ai_limit END,
    'usage_period', resolved_usage_period,
    'usage_reset_date', CASE WHEN has_usage_reset_date THEN to_jsonb(stats_row.usage_reset_date) ELSE 'null'::jsonb END,
    'features', jsonb_build_object(
      'ocr_receipt_scanning', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'ai_chat', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'ai_analysis', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'monthly_review', caller_is_admin OR effective_plan IN ('TRIAL', 'PLUS', 'PREMIUM'),
      'home_inventory', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'add_from_expense', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'inventory_ai', caller_is_admin OR effective_plan IN ('TRIAL', 'PREMIUM'),
      'archive_import', caller_is_admin OR effective_plan = 'PREMIUM',
      'google_drive_backup', caller_is_admin OR effective_plan = 'PREMIUM',
      'google_drive_restore', caller_is_admin OR effective_plan = 'PREMIUM'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_current_user_entitlements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_current_user_entitlements() TO authenticated, service_role;

-- ============================================================================
-- 7. Atomic, Idempotent, Concurrency-Safe Feature Usage RPC
-- ============================================================================
-- Drop ONLY superseded legacy 3-arg overload from migration 011 to avoid SQL overload ambiguity (42725).
-- Keep canonical 4-arg function updated in-place via CREATE OR REPLACE FUNCTION.
DROP FUNCTION IF EXISTS public.check_and_consume_feature_usage(text, boolean, jsonb);

CREATE OR REPLACE FUNCTION public.check_and_consume_feature_usage(
  p_feature_name text,
  p_consume boolean DEFAULT true,
  p_metadata jsonb DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  raw_feature text := upper(trim(COALESCE(p_feature_name, '')));
  norm_feature text;
  param_req_id text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  meta_req_id text := NULLIF(btrim(COALESCE(p_metadata ->> 'request_id', '')), '');
  req_id text;
  prof_row public.profiles%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  existing_log public.feature_usage_logs%ROWTYPE;
  now_ts timestamptz := now();
  caller_is_admin boolean := false;
  stored_plan text := 'BASIC';
  effective_plan text := 'BASIC';
  effective_entitlement text := 'BASIC';
  is_ocr boolean := false;
  is_allowed boolean := false;
  deny_reason text := NULL;
  ocr_limit integer := NULL;
  ai_limit integer := NULL;
  current_limit integer := 0;
  current_used integer := 0;
  next_used integer := 0;
  has_usage_reset_date boolean := false;
  has_request_id_col boolean := false;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  usage_period text;
  clean_meta jsonb;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', 'auth_required',
      'effective_entitlement', 'BASIC',
      'is_admin_unrestricted', false,
      'used', 0,
      'limit', 0,
      'remaining', 0
    );
  END IF;

  norm_feature := CASE
    WHEN raw_feature IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
    WHEN raw_feature IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
    WHEN raw_feature IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
    WHEN raw_feature IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
    WHEN raw_feature IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
    ELSE NULL
  END;

  IF norm_feature IS NULL THEN
    RAISE EXCEPTION 'Unsupported feature name: %', p_feature_name;
  END IF;

  IF param_req_id IS NOT NULL AND meta_req_id IS NOT NULL AND param_req_id <> meta_req_id THEN
    RAISE EXCEPTION 'Mismatched request_id between parameter and metadata.';
  END IF;

  req_id := COALESCE(param_req_id, meta_req_id);

  IF COALESCE(p_consume, true) THEN
    IF req_id IS NULL THEN
      RAISE EXCEPTION 'A valid request_id is required when consuming feature usage.';
    END IF;
    IF char_length(req_id) < 3 OR char_length(req_id) > 128 OR req_id !~ '^[A-Za-z0-9._:-]+$' THEN
      RAISE EXCEPTION 'Invalid request_id format.';
    END IF;
  END IF;

  IF p_metadata IS NOT NULL AND pg_catalog.length(p_metadata::text) > 8192 THEN
    RAISE EXCEPTION 'Metadata payload too large.';
  END IF;

  is_ocr := (norm_feature = 'OCR_SCAN');

  -- Per-user transaction advisory lock guarantees concurrency safety even across cold-start rows & refunds
  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  prof_row := public.ensure_current_user_profile(NULL);
  caller_is_admin := public.is_current_user_admin() OR upper(trim(COALESCE(prof_row.role, 'USER'))) = 'ADMIN';

  stored_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF stored_plan = 'PRO' THEN
    stored_plan := 'PLUS';
  ELSIF stored_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    stored_plan := 'BASIC';
  END IF;

  IF stored_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  ELSE
    effective_plan := stored_plan;
  END IF;

  IF caller_is_admin THEN
    effective_entitlement := 'ADMIN_UNRESTRICTED';
  ELSE
    effective_entitlement := effective_plan;
  END IF;

  IF to_regclass('public.subscription_limits') IS NOT NULL THEN
    SELECT
      sl.ocr_limit,
      sl.ai_limit
    INTO ocr_limit, ai_limit
    FROM public.subscription_limits sl
    WHERE upper(trim(COALESCE(sl.plan, ''))) = effective_plan
    LIMIT 1;
  END IF;

  IF ocr_limit IS NULL OR ai_limit IS NULL THEN
    CASE effective_plan
      WHEN 'TRIAL' THEN ocr_limit := 10; ai_limit := 25;
      WHEN 'PLUS' THEN ocr_limit := 15; ai_limit := 50;
      WHEN 'PREMIUM' THEN ocr_limit := 100; ai_limit := 250;
      ELSE ocr_limit := 0; ai_limit := 0;
    END CASE;
  END IF;

  current_limit := CASE WHEN is_ocr THEN ocr_limit ELSE ai_limit END;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usage_stats'
      AND column_name = 'usage_reset_date'
  ) INTO has_usage_reset_date;

  default_reset_ts := CASE
    WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
    ELSE now_ts + interval '1 month'
  END;

  IF has_usage_reset_date THEN
    INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used, usage_reset_date)
    VALUES (uid, 0, 0, default_reset_ts)
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    INSERT INTO public.usage_stats (user_id, ocr_used, ai_requests_used)
    VALUES (uid, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  SELECT * INTO stats_row
  FROM public.usage_stats
  WHERE user_id = uid
  FOR UPDATE;

  IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
    UPDATE public.usage_stats
    SET usage_reset_date = default_reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  -- Active 7-day Trial counters span the entire trial and NEVER reset at calendar month transitions
  IF effective_plan = 'TRIAL' THEN
    IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
      UPDATE public.usage_stats
      SET usage_reset_date = prof_row.trial_end
      WHERE user_id = uid
      RETURNING * INTO stats_row;
    END IF;
  ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
    months_ahead := 1;
    reset_ts := stats_row.usage_reset_date + interval '1 month';
    WHILE reset_ts <= now_ts LOOP
      months_ahead := months_ahead + 1;
      reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
    END LOOP;

    UPDATE public.usage_stats
    SET
      ocr_used = 0,
      ai_requests_used = 0,
      usage_reset_date = reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  current_used := CASE
    WHEN is_ocr THEN GREATEST(0, COALESCE(stats_row.ocr_used, 0))
    ELSE GREATEST(0, COALESCE(stats_row.ai_requests_used, 0))
  END;

  usage_period := public.bf_resolve_usage_period(
    effective_plan,
    prof_row.trial_start,
    prof_row.trial_end,
    CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
    now_ts
  );

  -- Strict idempotency check BEFORE quota enforcement or counter updates
  IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'feature_usage_logs'
        AND column_name = 'request_id'
    ) INTO has_request_id_col;

    IF COALESCE(p_consume, true) AND req_id IS NOT NULL AND has_request_id_col THEN
      SELECT * INTO existing_log
      FROM public.feature_usage_logs l
      WHERE l.user_id = uid
        AND l.request_id = req_id
      FOR UPDATE;

      IF existing_log.id IS NOT NULL THEN
        IF upper(trim(COALESCE(existing_log.feature_name, ''))) IS DISTINCT FROM norm_feature THEN
          RAISE EXCEPTION 'request_id "%" is already bound to feature %.', req_id, existing_log.feature_name;
        END IF;

        IF COALESCE(existing_log.status, 'completed') = 'completed' THEN
          RETURN jsonb_build_object(
            'allowed', true,
            'consumed', true,
            'idempotent_replay', true,
            'reason', NULL,
            'request_id', req_id,
            'usage_period', COALESCE(existing_log.usage_period, usage_period),
            'effective_entitlement', effective_entitlement,
            'is_admin_unrestricted', caller_is_admin,
            'used', current_used,
            'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
            'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, current_limit - current_used) END,
            'usage_stats', to_jsonb(stats_row)
          );
        ELSE
          -- Do not re-consume or increment on an already refunded/blocked/failed request_id
          RETURN jsonb_build_object(
            'allowed', false,
            'consumed', false,
            'idempotent_replay', true,
            'reason', 'request_already_' || COALESCE(existing_log.status, 'refunded'),
            'request_id', req_id,
            'usage_period', COALESCE(existing_log.usage_period, usage_period),
            'effective_entitlement', effective_entitlement,
            'is_admin_unrestricted', caller_is_admin,
            'used', current_used,
            'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
            'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, current_limit - current_used) END,
            'usage_stats', to_jsonb(stats_row)
          );
        END IF;
      END IF;
    END IF;
  END IF;

  IF caller_is_admin THEN
    -- ADMIN_UNRESTRICTED: no commercial limits block execution, while usage is still recorded accurately
    is_allowed := true;
    deny_reason := NULL;
  ELSE
    IF effective_plan = 'BASIC' THEN
      is_allowed := false;
      deny_reason := 'plan_restricted';
    ELSIF norm_feature = 'INVENTORY_AI' AND effective_plan = 'PLUS' THEN
      is_allowed := false;
      deny_reason := 'plan_restricted';
    ELSIF current_limit <= 0 THEN
      is_allowed := false;
      deny_reason := 'plan_restricted';
    ELSIF current_used >= current_limit THEN
      is_allowed := false;
      deny_reason := 'limit_reached';
    ELSE
      is_allowed := true;
      deny_reason := NULL;
    END IF;
  END IF;

  IF NOT is_allowed THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'reason', deny_reason,
      'request_id', req_id,
      'usage_period', usage_period,
      'effective_entitlement', effective_entitlement,
      'is_admin_unrestricted', false,
      'used', current_used,
      'limit', current_limit,
      'remaining', GREATEST(0, current_limit - current_used),
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  next_used := current_used;

  IF COALESCE(p_consume, true) THEN
    clean_meta := (COALESCE(p_metadata, '{}'::jsonb) - 'status' - 'user_id')
      || jsonb_build_object(
        'request_id', req_id,
        'usage_period', usage_period,
        'status', 'completed',
        'recorded_via', 'rpc'
      );

    IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
      IF has_request_id_col THEN
        INSERT INTO public.feature_usage_logs (
          user_id,
          feature_name,
          created_at,
          request_id,
          usage_period,
          status,
          metadata
        )
        VALUES (
          uid,
          norm_feature,
          now_ts,
          req_id,
          usage_period,
          'completed',
          clean_meta
        );
      ELSE
        INSERT INTO public.feature_usage_logs (user_id, feature_name, created_at, metadata)
        VALUES (uid, norm_feature, now_ts, clean_meta);
      END IF;
    END IF;

    -- Strict single-column atomic increment: NEVER modifies sibling counter or usage_reset_date
    IF is_ocr THEN
      UPDATE public.usage_stats
      SET ocr_used = GREATEST(0, COALESCE(ocr_used, 0)) + 1
      WHERE user_id = uid
      RETURNING * INTO stats_row;
      next_used := GREATEST(0, COALESCE(stats_row.ocr_used, 0));
    ELSE
      UPDATE public.usage_stats
      SET ai_requests_used = GREATEST(0, COALESCE(ai_requests_used, 0)) + 1
      WHERE user_id = uid
      RETURNING * INTO stats_row;
      next_used := GREATEST(0, COALESCE(stats_row.ai_requests_used, 0));
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'consumed', COALESCE(p_consume, true),
    'reason', NULL,
    'request_id', req_id,
    'usage_period', usage_period,
    'effective_entitlement', effective_entitlement,
    'is_admin_unrestricted', caller_is_admin,
    'used', next_used,
    'limit', CASE WHEN caller_is_admin THEN NULL ELSE current_limit END,
    'remaining', CASE WHEN caller_is_admin THEN NULL ELSE GREATEST(0, current_limit - next_used) END,
    'usage_stats', to_jsonb(stats_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_and_consume_feature_usage(text, boolean, jsonb, text) TO authenticated, service_role;

-- ============================================================================
-- 8. Period-Verified Atomic Refund RPC
-- ============================================================================
-- Drop ONLY superseded legacy 2-arg overload (if present) so 2-arg client calls resolve cleanly to 3-arg DEFAULT NULL signature.
-- Keep canonical 3-arg function updated in-place via CREATE OR REPLACE FUNCTION.
DROP FUNCTION IF EXISTS public.refund_feature_usage(text, text);

CREATE OR REPLACE FUNCTION public.refund_feature_usage(
  p_request_id text,
  p_reason text DEFAULT NULL,
  p_feature_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  clean_req_id text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  raw_requested_feature text := NULLIF(upper(trim(COALESCE(p_feature_name, ''))), '');
  requested_feature text := NULL;
  log_feature text;
  log_period text;
  current_period text;
  prof_row public.profiles%ROWTYPE;
  log_row public.feature_usage_logs%ROWTYPE;
  stats_row public.usage_stats%ROWTYPE;
  now_ts timestamptz := now();
  effective_plan text := 'BASIC';
  has_usage_reset_date boolean := false;
  reset_ts timestamptz;
  default_reset_ts timestamptz;
  months_ahead integer := 1;
  cycle_start timestamptz;
  is_ocr boolean := false;
  reset_logged_after boolean := false;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'auth_required');
  END IF;

  IF clean_req_id IS NULL
     OR char_length(clean_req_id) < 3
     OR char_length(clean_req_id) > 128
     OR clean_req_id !~ '^[A-Za-z0-9._:-]+$' THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_request');
  END IF;

  IF raw_requested_feature IS NOT NULL THEN
    requested_feature := CASE
      WHEN raw_requested_feature IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
      WHEN raw_requested_feature IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
      WHEN raw_requested_feature IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
      WHEN raw_requested_feature IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
      WHEN raw_requested_feature IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
      ELSE NULL
    END;
    IF requested_feature IS NULL THEN
      RETURN jsonb_build_object('refunded', false, 'reason', 'invalid_feature');
    END IF;
  END IF;

  IF to_regclass('public.feature_usage_logs') IS NULL OR to_regclass('public.usage_stats') IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'tables_missing');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bf_usage'), hashtext(uid::text));

  prof_row := public.ensure_current_user_profile(NULL);
  effective_plan := upper(trim(COALESCE(prof_row.plan, 'BASIC')));
  IF effective_plan = 'PRO' THEN
    effective_plan := 'PLUS';
  ELSIF effective_plan NOT IN ('TRIAL', 'BASIC', 'PLUS', 'PREMIUM') THEN
    effective_plan := 'BASIC';
  END IF;

  IF effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL AND prof_row.trial_end <= now_ts THEN
    effective_plan := 'BASIC';
    UPDATE public.profiles
    SET
      plan = 'BASIC',
      subscription_status = 'EXPIRED',
      trial_used = true
    WHERE id = uid
      AND upper(trim(COALESCE(plan, ''))) = 'TRIAL'
    RETURNING * INTO prof_row;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usage_stats'
      AND column_name = 'usage_reset_date'
  ) INTO has_usage_reset_date;

  SELECT * INTO stats_row
  FROM public.usage_stats
  WHERE user_id = uid
  FOR UPDATE;

  IF stats_row.user_id IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'reason', 'usage_stats_not_found');
  END IF;

  default_reset_ts := CASE
    WHEN effective_plan = 'TRIAL' AND prof_row.trial_end IS NOT NULL THEN prof_row.trial_end
    ELSE now_ts + interval '1 month'
  END;

  IF has_usage_reset_date AND stats_row.usage_reset_date IS NULL THEN
    UPDATE public.usage_stats
    SET usage_reset_date = default_reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  -- Synchronize current usage period BEFORE evaluating refund eligibility so expired-cycle requests are always rejected
  IF effective_plan = 'TRIAL' THEN
    IF has_usage_reset_date AND prof_row.trial_end IS NOT NULL AND stats_row.usage_reset_date IS DISTINCT FROM prof_row.trial_end THEN
      UPDATE public.usage_stats
      SET usage_reset_date = prof_row.trial_end
      WHERE user_id = uid
      RETURNING * INTO stats_row;
    END IF;
  ELSIF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL AND stats_row.usage_reset_date <= now_ts THEN
    months_ahead := 1;
    reset_ts := stats_row.usage_reset_date + interval '1 month';
    WHILE reset_ts <= now_ts LOOP
      months_ahead := months_ahead + 1;
      reset_ts := stats_row.usage_reset_date + make_interval(months => months_ahead);
    END LOOP;

    UPDATE public.usage_stats
    SET
      ocr_used = 0,
      ai_requests_used = 0,
      usage_reset_date = reset_ts
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  current_period := public.bf_resolve_usage_period(
    effective_plan,
    prof_row.trial_start,
    prof_row.trial_end,
    CASE WHEN has_usage_reset_date THEN stats_row.usage_reset_date ELSE NULL END,
    now_ts
  );

  -- Lock and verify original usage event before mutating anything
  SELECT * INTO log_row
  FROM public.feature_usage_logs
  WHERE user_id = uid
    AND request_id = clean_req_id
  FOR UPDATE;

  IF log_row.id IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'not_found',
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF COALESCE(log_row.status, 'completed') = 'refunded' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'already_refunded',
      'request_id', clean_req_id,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF COALESCE(log_row.status, 'completed') <> 'completed' THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'not_refundable_status',
      'status', log_row.status,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  log_feature := CASE
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('OCR_SCAN', 'OCR', 'RECEIPT_OCR') THEN 'OCR_SCAN'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('AI_CHAT', 'CHAT') THEN 'AI_CHAT'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('AI_MONTHLY_REVIEW', 'MONTHLY_REVIEW', 'MONTHLY_FINANCIAL_REVIEW') THEN 'AI_MONTHLY_REVIEW'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('AI_ANALYSIS', 'FINANCIAL_ANALYSIS') THEN 'AI_ANALYSIS'
    WHEN upper(trim(COALESCE(log_row.feature_name, ''))) IN ('INVENTORY_AI', 'HOME_INVENTORY_AI') THEN 'INVENTORY_AI'
    ELSE NULL
  END;

  IF log_feature IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'invalid_original_feature',
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF requested_feature IS NOT NULL AND requested_feature <> log_feature THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'feature_mismatch',
      'original_feature', log_feature,
      'requested_feature', requested_feature,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  log_period := COALESCE(
    NULLIF(btrim(COALESCE(log_row.usage_period, '')), ''),
    NULLIF(btrim(COALESCE(log_row.metadata ->> 'usage_period', '')), '')
  );

  -- Enforce strict same-period match so an old period request NEVER decreases a new period counter
  IF log_period IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'missing_original_usage_period',
      'current_usage_period', current_period,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF log_period IS DISTINCT FROM current_period THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'usage_period_mismatch',
      'original_usage_period', log_period,
      'current_usage_period', current_period,
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  -- Timestamp sanity check against current cycle window
  IF has_usage_reset_date AND stats_row.usage_reset_date IS NOT NULL THEN
    cycle_start := CASE
      WHEN effective_plan = 'TRIAL' THEN COALESCE(prof_row.trial_start, stats_row.usage_reset_date - interval '7 days')
      ELSE stats_row.usage_reset_date - interval '1 month'
    END;

    IF log_row.created_at < cycle_start OR log_row.created_at >= stats_row.usage_reset_date THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'usage_period_mismatch',
        'original_usage_period', log_period,
        'current_usage_period', current_period,
        'usage_stats', to_jsonb(stats_row)
      );
    END IF;
  END IF;

  is_ocr := (log_feature = 'OCR_SCAN');

  -- Reject refunds for requests logged before an intervening manual Admin usage reset
  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.admin_audit_logs a
      WHERE a.target_user_id = uid
        AND a.created_at > log_row.created_at
        AND (
          a.action = 'USAGE_RESET'
          OR (is_ocr AND a.action = 'OCR_USAGE_RESET')
          OR (NOT is_ocr AND a.action = 'AI_USAGE_RESET')
        )
    ) INTO reset_logged_after;

    IF reset_logged_after THEN
      RETURN jsonb_build_object(
        'refunded', false,
        'reason', 'counter_reset_after_request',
        'usage_stats', to_jsonb(stats_row)
      );
    END IF;
  END IF;

  IF (is_ocr AND COALESCE(stats_row.ocr_used, 0) <= 0)
     OR (NOT is_ocr AND COALESCE(stats_row.ai_requests_used, 0) <= 0) THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'counter_already_zero',
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  UPDATE public.feature_usage_logs
  SET
    status = 'refunded',
    metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
      'status', 'refunded',
      'refund_reason', COALESCE(NULLIF(left(btrim(COALESCE(p_reason, '')), 500), ''), 'execution_failed'),
      'refunded_at', now_ts,
      'refunded_in_period', current_period
    )
  WHERE id = log_row.id
    AND user_id = uid
    AND COALESCE(status, 'completed') = 'completed'
  RETURNING * INTO log_row;

  IF log_row.id IS NULL THEN
    RETURN jsonb_build_object(
      'refunded', false,
      'reason', 'already_refunded',
      'usage_stats', to_jsonb(stats_row)
    );
  END IF;

  IF is_ocr THEN
    UPDATE public.usage_stats
    SET ocr_used = GREATEST(0, COALESCE(ocr_used, 0) - 1)
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  ELSE
    UPDATE public.usage_stats
    SET ai_requests_used = GREATEST(0, COALESCE(ai_requests_used, 0) - 1)
    WHERE user_id = uid
    RETURNING * INTO stats_row;
  END IF;

  RETURN jsonb_build_object(
    'refunded', true,
    'request_id', clean_req_id,
    'feature_name', log_feature,
    'original_usage_period', log_period,
    'current_usage_period', current_period,
    'usage_stats', to_jsonb(stats_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refund_feature_usage(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_feature_usage(text, text, text) TO authenticated, service_role;

-- ============================================================================
-- 9. Strict Integrity Triggers on `public.usage_stats` & `public.feature_usage_logs`
--    Uses SECURITY INVOKER so triggers inspect the true PostgreSQL execution role
--    (`current_user` / table owner / superuser / `service_role`) rather than any
--    session GUC (`set_config`), making session-variable spoofing impossible.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bf_protect_usage_stats_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  is_trusted_db_executor boolean := false;
  now_ts timestamptz := now();
  prof_plan text := NULL;
  prof_trial_end timestamptz := NULL;
  has_usage_reset_date boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles r
    WHERE r.rolname = current_user
      AND (
        r.rolname IN ('postgres', 'supabase_admin', 'service_role', 'cli_login_postgres')
        OR r.rolsuper
        OR r.oid = (
          SELECT c.relowner
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.usage_stats'::regclass
        )
      )
  ) INTO is_trusted_db_executor;

  IF is_trusted_db_executor OR public.is_current_user_admin() THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Unauthorized: usage_stats can only be initialized for the signed-in user.';
  END IF;

  IF COALESCE(NEW.ocr_used, 0) <> 0 OR COALESCE(NEW.ai_requests_used, 0) <> 0 THEN
    RAISE EXCEPTION 'Unauthorized: initial usage counters must start at 0.';
  END IF;

  NEW.ocr_used := 0;
  NEW.ai_requests_used := 0;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.usage_stats'::regclass
      AND a.attname = 'usage_reset_date'
      AND a.attnum > 0
      AND NOT a.attisdropped
  ) INTO has_usage_reset_date;

  IF has_usage_reset_date THEN
    IF to_regclass('public.profiles') IS NOT NULL THEN
      SELECT upper(trim(COALESCE(p.plan, 'BASIC'))), p.trial_end
      INTO prof_plan, prof_trial_end
      FROM public.profiles p
      WHERE p.id = NEW.user_id
      LIMIT 1;
    END IF;

    IF prof_plan = 'TRIAL' AND prof_trial_end IS NOT NULL THEN
      NEW.usage_reset_date := prof_trial_end;
    ELSE
      NEW.usage_reset_date := now_ts + interval '1 month';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_usage_stats_insert() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bf_protect_usage_stats_insert() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bf_protect_usage_stats_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  is_trusted_db_executor boolean := false;
  has_usage_reset_date boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles r
    WHERE r.rolname = current_user
      AND (
        r.rolname IN ('postgres', 'supabase_admin', 'service_role', 'cli_login_postgres')
        OR r.rolsuper
        OR r.oid = (
          SELECT c.relowner
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.usage_stats'::regclass
        )
      )
  ) INTO is_trusted_db_executor;

  IF is_trusted_db_executor OR public.is_current_user_admin() THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.usage_stats'::regclass
      AND a.attname = 'usage_reset_date'
      AND a.attnum > 0
      AND NOT a.attisdropped
  ) INTO has_usage_reset_date;

  -- Strictly block ALL direct client changes to counters, reset date, or ownership
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.ocr_used IS DISTINCT FROM OLD.ocr_used
     OR NEW.ai_requests_used IS DISTINCT FROM OLD.ai_requests_used THEN
    RAISE EXCEPTION 'Unauthorized: usage counters can only be modified by trusted SECURITY DEFINER RPC functions or administrators.';
  END IF;

  IF has_usage_reset_date AND NEW.usage_reset_date IS DISTINCT FROM OLD.usage_reset_date THEN
    RAISE EXCEPTION 'Unauthorized: usage_reset_date can only be modified by trusted SECURITY DEFINER RPC functions or administrators.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_usage_stats_integrity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bf_protect_usage_stats_integrity() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bf_protect_feature_usage_logs_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  is_trusted_db_executor boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles r
    WHERE r.rolname = current_user
      AND (
        r.rolname IN ('postgres', 'supabase_admin', 'service_role', 'cli_login_postgres')
        OR r.rolsuper
        OR r.oid = (
          SELECT c.relowner
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.feature_usage_logs'::regclass
        )
      )
  ) INTO is_trusted_db_executor;

  IF is_trusted_db_executor THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized: feature_usage_logs can only be created or updated through trusted usage RPCs.';
END;
$$;

REVOKE ALL ON FUNCTION public.bf_protect_feature_usage_logs_integrity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bf_protect_feature_usage_logs_integrity() TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_bf_protect_usage_stats_insert ON public.usage_stats;
    CREATE TRIGGER trg_bf_protect_usage_stats_insert
      BEFORE INSERT ON public.usage_stats
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_protect_usage_stats_insert();

    DROP TRIGGER IF EXISTS trg_bf_protect_usage_stats_integrity ON public.usage_stats;
    CREATE TRIGGER trg_bf_protect_usage_stats_integrity
      BEFORE UPDATE ON public.usage_stats
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_protect_usage_stats_integrity();
  END IF;

  IF to_regclass('public.feature_usage_logs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_bf_protect_feature_usage_logs_integrity ON public.feature_usage_logs;
    CREATE TRIGGER trg_bf_protect_feature_usage_logs_integrity
      BEFORE INSERT OR UPDATE ON public.feature_usage_logs
      FOR EACH ROW
      EXECUTE FUNCTION public.bf_protect_feature_usage_logs_integrity();
  END IF;
END $$;
