-- Admin Support Improvement
-- Creates read-only support views joining user-owned tables with `public.profiles`.
-- Uses `public.profiles` as the single source of truth (zero email/profile duplication in data tables).
-- Applies `WITH (security_invoker = true)` and restricts grants to owner (`postgres`) and `service_role`
-- so admins can filter/investigate by email in Supabase Table Editor without weakening RLS or public API isolation.

-- Optional read indexes on `public.profiles(email)` for fast admin email filtering
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS profiles_email_idx
      ON public.profiles (email);
    CREATE INDEX IF NOT EXISTS profiles_email_lower_idx
      ON public.profiles (lower(email));
  END IF;
END $$;

-- ============================================================================
-- 1. Core Financial & Inventory Support Views
-- ============================================================================

-- Expenses joined with user profile (`expenses_with_users`)
DROP VIEW IF EXISTS public.expenses_with_users;
CREATE VIEW public.expenses_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  e.*
FROM public.user_expenses e
LEFT JOIN public.profiles p ON p.id = e.user_id;

-- Incomes joined with user profile (`income_with_users`)
DROP VIEW IF EXISTS public.income_with_users;
CREATE VIEW public.income_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  i.*
FROM public.user_incomes i
LEFT JOIN public.profiles p ON p.id = i.user_id;

-- Home Inventory joined with user profile (`inventory_with_users`)
DROP VIEW IF EXISTS public.inventory_with_users;
CREATE VIEW public.inventory_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  inv.*
FROM public.home_inventory inv
LEFT JOIN public.profiles p ON p.id = inv.user_id;

-- Budgets joined with user profile (`budgets_with_users`)
DROP VIEW IF EXISTS public.budgets_with_users;
CREATE VIEW public.budgets_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  b.*
FROM public.user_budgets b
LEFT JOIN public.profiles p ON p.id = b.user_id;

-- Savings transactions joined with user profile (`savings_with_users`)
DROP VIEW IF EXISTS public.savings_with_users;
CREATE VIEW public.savings_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  s.*
FROM public.user_savings s
LEFT JOIN public.profiles p ON p.id = s.user_id;

-- ============================================================================
-- 2. Additional Domain Support Views (All Remaining User-Owned Tables)
-- ============================================================================

-- Monthly container records joined with user profile (`monthly_records_with_users`)
DROP VIEW IF EXISTS public.monthly_records_with_users;
CREATE VIEW public.monthly_records_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  m.*
FROM public.user_monthly_records m
LEFT JOIN public.profiles p ON p.id = m.user_id;

-- Recurring income templates joined with user profile (`recurring_incomes_with_users`)
DROP VIEW IF EXISTS public.recurring_incomes_with_users;
CREATE VIEW public.recurring_incomes_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  r.*
FROM public.recurring_incomes r
LEFT JOIN public.profiles p ON p.id = r.user_id;

-- Savings goals joined with user profile (`savings_goals_with_users`)
DROP VIEW IF EXISTS public.savings_goals_with_users;
CREATE VIEW public.savings_goals_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  sg.*
FROM public.savings_goals sg
LEFT JOIN public.profiles p ON p.id = sg.user_id;

-- Categories joined with user profile (`categories_with_users`)
DROP VIEW IF EXISTS public.categories_with_users;
CREATE VIEW public.categories_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  c.*
FROM public.user_categories c
LEFT JOIN public.profiles p ON p.id = c.user_id;

-- Inventory movements joined with user profile & inventory item name (`inventory_movements_with_users`)
DROP VIEW IF EXISTS public.inventory_movements_with_users;
CREATE VIEW public.inventory_movements_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  hi.name AS item_name,
  im.*
FROM public.inventory_movements im
LEFT JOIN public.profiles p ON p.id = im.user_id
LEFT JOIN public.home_inventory hi ON hi.user_id = im.user_id AND hi.id = im.item_id;

-- Shopping checklists joined with user profile (`shopping_checklists_with_users`)
DROP VIEW IF EXISTS public.shopping_checklists_with_users;
CREATE VIEW public.shopping_checklists_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  sc.*
FROM public.shopping_checklists sc
LEFT JOIN public.profiles p ON p.id = sc.user_id;

-- Electricity history records joined with user profile (`electricity_records_with_users`)
DROP VIEW IF EXISTS public.electricity_records_with_users;
CREATE VIEW public.electricity_records_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  er.*
FROM public.electricity_records er
LEFT JOIN public.profiles p ON p.id = er.user_id;

-- Calendar & recurrence events joined with user profile (`calendar_events_with_users`)
DROP VIEW IF EXISTS public.calendar_events_with_users;
CREATE VIEW public.calendar_events_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  ce.*
FROM public.calendar_events ce
LEFT JOIN public.profiles p ON p.id = ce.user_id;

-- Notifications joined with user profile (`notifications_with_users`)
DROP VIEW IF EXISTS public.notifications_with_users;
CREATE VIEW public.notifications_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  n.*
FROM public.user_notifications n
LEFT JOIN public.profiles p ON p.id = n.user_id;

-- User settings & preferences joined with user profile (`settings_with_users`)
DROP VIEW IF EXISTS public.settings_with_users;
CREATE VIEW public.settings_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  us.*
FROM public.user_settings us
LEFT JOIN public.profiles p ON p.id = us.user_id;

-- Cloud sync metadata joined with user profile (`cloud_sync_metadata_with_users`)
DROP VIEW IF EXISTS public.cloud_sync_metadata_with_users;
CREATE VIEW public.cloud_sync_metadata_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  csm.*
FROM public.cloud_sync_metadata csm
LEFT JOIN public.profiles p ON p.id = csm.user_id;

-- Feature usage logs joined with user profile (`feature_usage_logs_with_users`)
DROP VIEW IF EXISTS public.feature_usage_logs_with_users;
CREATE VIEW public.feature_usage_logs_with_users
WITH (security_invoker = true) AS
SELECT
  p.email AS user_email,
  p.display_name AS display_name,
  p.plan AS user_plan,
  p.subscription_status AS user_subscription_status,
  ful.*
FROM public.feature_usage_logs ful
LEFT JOIN public.profiles p ON p.id = ful.user_id;

-- ============================================================================
-- 3. Pre-existing Subscription & Usage Support Views
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.usage_stats') IS NOT NULL THEN
    EXECUTE 'DROP VIEW IF EXISTS public.usage_stats_with_users';
    EXECUTE $v$
      CREATE VIEW public.usage_stats_with_users
      WITH (security_invoker = true) AS
      SELECT
        p.email AS user_email,
        p.display_name AS display_name,
        p.plan AS user_plan,
        p.subscription_status AS user_subscription_status,
        us.*
      FROM public.usage_stats us
      LEFT JOIN public.profiles p ON p.id = us.user_id
    $v$;
  END IF;

  IF to_regclass('public.upgrade_requests') IS NOT NULL THEN
    EXECUTE 'DROP VIEW IF EXISTS public.upgrade_requests_with_users';
    EXECUTE $v$
      CREATE VIEW public.upgrade_requests_with_users
      WITH (security_invoker = true) AS
      SELECT
        p.email AS user_email,
        p.display_name AS display_name,
        p.plan AS user_plan,
        p.subscription_status AS user_subscription_status,
        ur.*
      FROM public.upgrade_requests ur
      LEFT JOIN public.profiles p ON p.id = ur.user_id
    $v$;
  END IF;
END $$;

-- ============================================================================
-- 4. Least-Privilege Access Controls on Support Views
-- ============================================================================
-- Restrict support views from public/client API roles (`anon`, `authenticated`).
-- Supabase Studio Table Editor (`postgres`) and backend `service_role` retain full query access.

DO $$
DECLARE
  v text;
  support_views text[] := ARRAY[
    'expenses_with_users',
    'income_with_users',
    'inventory_with_users',
    'budgets_with_users',
    'savings_with_users',
    'monthly_records_with_users',
    'recurring_incomes_with_users',
    'savings_goals_with_users',
    'categories_with_users',
    'inventory_movements_with_users',
    'shopping_checklists_with_users',
    'electricity_records_with_users',
    'calendar_events_with_users',
    'notifications_with_users',
    'settings_with_users',
    'cloud_sync_metadata_with_users',
    'feature_usage_logs_with_users',
    'usage_stats_with_users',
    'upgrade_requests_with_users'
  ];
BEGIN
  FOREACH v IN ARRAY support_views
  LOOP
    IF to_regclass(format('public.%I', v)) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', v);
      EXECUTE format('GRANT SELECT ON public.%I TO service_role', v);
    END IF;
  END LOOP;
END $$;
