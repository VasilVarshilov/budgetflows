-- Full Supabase Cloud Storage Migration
-- Creates cloud persistence tables with strict per-user Row Level Security (`auth.uid() = user_id`).
-- Existing auth/subscription/analytics tables (`profiles`, `usage_stats`, `upgrade_requests`,
-- `subscription_limits`, `feature_usage_logs`) are NOT modified or recreated.

CREATE OR REPLACE FUNCTION public.bf_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Monthly records container (calculator inputs/results + saved_em2_eur)
CREATE TABLE IF NOT EXISTS public.user_monthly_records (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month_key text NOT NULL,
  tab text NOT NULL DEFAULT 'expenses',
  saved_em2_eur numeric NOT NULL DEFAULT 0,
  inputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  results jsonb NOT NULL DEFAULT '{}'::jsonb,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, month_key)
);

CREATE INDEX IF NOT EXISTS user_monthly_records_user_updated_idx
  ON public.user_monthly_records (user_id, updated_at DESC);

-- 2. Expenses (fixed + additional per month)
CREATE TABLE IF NOT EXISTS public.user_expenses (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  month_key text NOT NULL,
  expense_group text NOT NULL CHECK (expense_group IN ('fixed', 'additional')),
  category_id text NOT NULL DEFAULT '',
  category_name text NOT NULL DEFAULT '',
  amount numeric NOT NULL DEFAULT 0,
  date text,
  expected_date text,
  completed boolean,
  repeat text,
  merchant_name text,
  note text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS user_expenses_user_month_idx
  ON public.user_expenses (user_id, month_key, updated_at DESC);

-- 3. Per-month Income records
CREATE TABLE IF NOT EXISTS public.user_incomes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  month_key text NOT NULL,
  category_id text NOT NULL DEFAULT '',
  category_name text NOT NULL DEFAULT '',
  amount numeric NOT NULL DEFAULT 0,
  date text,
  expected_date text,
  completed boolean,
  repeat text,
  type text,
  note text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS user_incomes_user_month_idx
  ON public.user_incomes (user_id, month_key, updated_at DESC);

-- 4. Recurring Income Templates
CREATE TABLE IF NOT EXISTS public.recurring_incomes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  category_name text NOT NULL DEFAULT '',
  amount numeric NOT NULL DEFAULT 0,
  frequency text NOT NULL DEFAULT 'monthly',
  active boolean NOT NULL DEFAULT true,
  start_date text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS recurring_incomes_user_updated_idx
  ON public.recurring_incomes (user_id, updated_at DESC);

-- 5. Calendar / Recurrence tombstones and event metadata
CREATE TABLE IF NOT EXISTS public.calendar_events (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  event_type text NOT NULL DEFAULT 'recurrence_dismissal',
  source_id text,
  occurrence_key text,
  status text NOT NULL DEFAULT 'dismissed',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_key)
);

CREATE INDEX IF NOT EXISTS calendar_events_user_updated_idx
  ON public.calendar_events (user_id, updated_at DESC);

-- 6. Savings Transactions (GlobalSavings)
CREATE TABLE IF NOT EXISTS public.user_savings (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  tx_type text NOT NULL DEFAULT 'income',
  category_id text NOT NULL DEFAULT '',
  category_name text NOT NULL DEFAULT '',
  date text,
  note text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS user_savings_user_updated_idx
  ON public.user_savings (user_id, updated_at DESC);

-- 7. Savings Goals & Emergency Fund allocations
CREATE TABLE IF NOT EXISTS public.savings_goals (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  target_amount numeric NOT NULL DEFAULT 0,
  allocated_amount numeric NOT NULL DEFAULT 0,
  is_emergency_fund boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS savings_goals_user_updated_idx
  ON public.savings_goals (user_id, updated_at DESC);

-- 8. Monthly & Category Budgets (including total_monthly)
CREATE TABLE IF NOT EXISTS public.user_budgets (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  category_name text NOT NULL,
  monthly_limit numeric NOT NULL DEFAULT 0,
  is_total_monthly boolean NOT NULL DEFAULT false,
  period text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS user_budgets_user_updated_idx
  ON public.user_budgets (user_id, updated_at DESC);

-- 9. Categories (expense, income, inventory)
CREATE TABLE IF NOT EXISTS public.user_categories (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('expense', 'income', 'inventory')),
  id text NOT NULL,
  name text NOT NULL,
  icon_name text NOT NULL DEFAULT 'Tag',
  color_class text NOT NULL DEFAULT 'bg-slate-100 text-slate-600',
  is_custom boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, id)
);

CREATE INDEX IF NOT EXISTS user_categories_user_scope_idx
  ON public.user_categories (user_id, scope, updated_at DESC);

-- 10. Home Inventory Items
CREATE TABLE IF NOT EXISTS public.home_inventory (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  category_id text,
  quantity numeric NOT NULL DEFAULT 0,
  min_quantity numeric,
  unit text NOT NULL DEFAULT 'pcs',
  expiration_date text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS home_inventory_user_updated_idx
  ON public.home_inventory (user_id, updated_at DESC);

-- 11. Inventory Movement History
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  item_id text NOT NULL,
  action text NOT NULL,
  date text NOT NULL,
  date_key text NOT NULL,
  quantity_before numeric,
  quantity_delta numeric NOT NULL DEFAULT 0,
  quantity_after numeric NOT NULL DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS inventory_movements_user_date_idx
  ON public.inventory_movements (user_id, date DESC);

-- 12. Shopping Checklists
CREATE TABLE IF NOT EXISTS public.shopping_checklists (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS shopping_checklists_user_updated_idx
  ON public.shopping_checklists (user_id, updated_at DESC);

-- 13. Electricity Calculator History Records
CREATE TABLE IF NOT EXISTS public.electricity_records (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  month text NOT NULL DEFAULT '',
  year text NOT NULL DEFAULT '',
  period_label text NOT NULL DEFAULT '',
  total_cost numeric NOT NULL DEFAULT 0,
  consumption numeric NOT NULL DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS electricity_records_user_updated_idx
  ON public.electricity_records (user_id, updated_at DESC);

-- 14. Notifications Store (per-user document)
CREATE TABLE IF NOT EXISTS public.user_notifications (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  suppressed_keys jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 15. User Settings, Theme, Language, Dashboard Layout & Selected Months
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  currency text NOT NULL DEFAULT 'EUR',
  language text NOT NULL DEFAULT 'en',
  theme text NOT NULL DEFAULT 'system',
  auto_save_electricity boolean NOT NULL DEFAULT true,
  default_price_t1 text NOT NULL DEFAULT '0.15458',
  default_price_t2 text NOT NULL DEFAULT '0.09226',
  notification_reminder boolean NOT NULL DEFAULT true,
  savings_target_percent numeric NOT NULL DEFAULT 20,
  dashboard_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  electricity_last_readings jsonb,
  deleted_electricity_expense_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  selected_months jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 16. Cloud Synchronization Metadata
CREATE TABLE IF NOT EXISTS public.cloud_sync_metadata (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  last_device_id text,
  schema_version integer NOT NULL DEFAULT 2,
  records_synced integer NOT NULL DEFAULT 0,
  migrated_from_local_at timestamptz,
  domain_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS + apply strict per-user policies (`auth.uid() = user_id`) across all 16 tables
DO $$
DECLARE
  tbl text;
  tbls text[] := ARRAY[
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
    'cloud_sync_metadata'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'bf_select_own'
    ) THEN
      EXECUTE format(
        'CREATE POLICY bf_select_own ON public.%I FOR SELECT TO authenticated USING (auth.uid() = user_id)',
        tbl
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'bf_insert_own'
    ) THEN
      EXECUTE format(
        'CREATE POLICY bf_insert_own ON public.%I FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id)',
        tbl
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'bf_update_own'
    ) THEN
      EXECUTE format(
        'CREATE POLICY bf_update_own ON public.%I FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)',
        tbl
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'bf_delete_own'
    ) THEN
      EXECUTE format(
        'CREATE POLICY bf_delete_own ON public.%I FOR DELETE TO authenticated USING (auth.uid() = user_id)',
        tbl
      );
    END IF;

    EXECUTE format('DROP TRIGGER IF EXISTS bf_set_updated_at_trigger ON public.%I', tbl);
    EXECUTE format(
      'CREATE TRIGGER bf_set_updated_at_trigger BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bf_set_updated_at()',
      tbl
    );
  END LOOP;
END $$;
