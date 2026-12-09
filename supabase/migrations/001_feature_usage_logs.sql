-- Phase 1 Usage Analytics Foundation
-- Only creates the new `feature_usage_logs` table.
-- Existing tables (`profiles`, `usage_stats`, `upgrade_requests`, `subscription_limits`) are NOT modified or recreated.

CREATE TABLE IF NOT EXISTS public.feature_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb
);

CREATE INDEX IF NOT EXISTS feature_usage_logs_user_id_created_at_idx
  ON public.feature_usage_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS feature_usage_logs_feature_name_created_at_idx
  ON public.feature_usage_logs (feature_name, created_at DESC);

ALTER TABLE public.feature_usage_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'feature_usage_logs'
      AND policyname = 'Users can insert own feature usage logs'
  ) THEN
    CREATE POLICY "Users can insert own feature usage logs"
      ON public.feature_usage_logs
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'feature_usage_logs'
      AND policyname = 'Users can read own feature usage logs'
  ) THEN
    CREATE POLICY "Users can read own feature usage logs"
      ON public.feature_usage_logs
      FOR SELECT
      TO authenticated
      USING (auth.uid() = user_id);
  END IF;
END $$;
