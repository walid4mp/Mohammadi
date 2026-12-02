CREATE TABLE public.subscriptions (
  user_id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'inactive',
  current_period_end timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own subscription read" ON public.subscriptions FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.daily_usage (
  user_id uuid NOT NULL,
  feature text NOT NULL,
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'utc')::date,
  count int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, feature, day)
);
GRANT SELECT ON public.daily_usage TO authenticated;
GRANT ALL ON public.daily_usage TO service_role;
ALTER TABLE public.daily_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own usage read" ON public.daily_usage FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.is_premium(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.subscriptions
    WHERE user_id = _user_id AND status = 'active'
      AND (current_period_end IS NULL OR current_period_end > now()));
$$;

CREATE OR REPLACE FUNCTION public.consume_quota(_feature text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); n int;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  IF _feature NOT IN ('video','app','book') THEN RETURN false; END IF;
  IF public.is_premium(uid) THEN RETURN true; END IF;
  INSERT INTO public.daily_usage(user_id, feature, day, count)
  VALUES (uid, _feature, (now() AT TIME ZONE 'utc')::date, 1)
  ON CONFLICT (user_id, feature, day) DO UPDATE SET count = public.daily_usage.count + 1
  WHERE public.daily_usage.count < 2
  RETURNING count INTO n;
  RETURN n IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.consume_quota(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.consume_quota(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_premium(uuid) TO authenticated;