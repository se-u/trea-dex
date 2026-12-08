CREATE TABLE IF NOT EXISTS public.ai_token_usage (
  wallet_address TEXT NOT NULL,
  usage_date DATE NOT NULL DEFAULT (timezone('utc', now()))::date,
  prompt_tokens BIGINT NOT NULL DEFAULT 0,
  completion_tokens BIGINT NOT NULL DEFAULT 0,
  total_tokens BIGINT NOT NULL DEFAULT 0,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet_address, usage_date)
);

CREATE INDEX IF NOT EXISTS ai_token_usage_wallet_date_idx
  ON public.ai_token_usage (wallet_address, usage_date DESC);

ALTER TABLE public.ai_token_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read ai_token_usage" ON public.ai_token_usage;
CREATE POLICY "Allow public read ai_token_usage"
  ON public.ai_token_usage
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.get_weekly_ai_token_usage(p_wallet TEXT)
RETURNS TABLE (
  tokens_used BIGINT,
  prompt_tokens BIGINT,
  completion_tokens BIGINT,
  request_count BIGINT,
  week_start DATE
)
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  WITH bounds AS (
    SELECT date_trunc('week', timezone('utc', now()))::date AS ws
  )
  SELECT
    COALESCE(SUM(u.total_tokens), 0)::BIGINT AS tokens_used,
    COALESCE(SUM(u.prompt_tokens), 0)::BIGINT AS prompt_tokens,
    COALESCE(SUM(u.completion_tokens), 0)::BIGINT AS completion_tokens,
    COALESCE(SUM(u.request_count), 0)::BIGINT AS request_count,
    b.ws AS week_start
  FROM bounds b
  LEFT JOIN public.ai_token_usage u
    ON u.wallet_address = p_wallet
   AND u.usage_date >= b.ws
  GROUP BY b.ws;
$$;

CREATE OR REPLACE FUNCTION public.record_ai_token_usage(
  p_wallet TEXT,
  p_prompt_tokens BIGINT,
  p_completion_tokens BIGINT,
  p_total_tokens BIGINT
)
RETURNS TABLE (
  tokens_used BIGINT,
  week_start DATE
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_today DATE := (timezone('utc', now()))::date;
  v_ws DATE := date_trunc('week', timezone('utc', now()))::date;
  v_used BIGINT;
BEGIN
  INSERT INTO public.ai_token_usage (
    wallet_address,
    usage_date,
    prompt_tokens,
    completion_tokens,
    total_tokens,
    request_count,
    updated_at
  )
  VALUES (
    p_wallet,
    v_today,
    GREATEST(0, COALESCE(p_prompt_tokens, 0)),
    GREATEST(0, COALESCE(p_completion_tokens, 0)),
    GREATEST(0, COALESCE(p_total_tokens, 0)),
    1,
    now()
  )
  ON CONFLICT (wallet_address, usage_date) DO UPDATE SET
    prompt_tokens = public.ai_token_usage.prompt_tokens + EXCLUDED.prompt_tokens,
    completion_tokens = public.ai_token_usage.completion_tokens + EXCLUDED.completion_tokens,
    total_tokens = public.ai_token_usage.total_tokens + EXCLUDED.total_tokens,
    request_count = public.ai_token_usage.request_count + 1,
    updated_at = now();

  SELECT COALESCE(SUM(total_tokens), 0)::BIGINT
    INTO v_used
    FROM public.ai_token_usage
   WHERE wallet_address = p_wallet
     AND usage_date >= v_ws;

  RETURN QUERY SELECT v_used, v_ws;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_token_usage(TEXT, BIGINT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ai_token_usage(TEXT, BIGINT, BIGINT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_weekly_ai_token_usage(TEXT) TO anon, authenticated, service_role;
