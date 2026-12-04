-- 24/7 Market Agent & Call-Citation Provenance tables

create table if not exists public.api_call_logs (
  id text primary key,
  provider text not null,
  endpoint text not null,
  query_params jsonb not null default '{}'::jsonb,
  http_status int not null,
  response_excerpt jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null default now()
);

create index if not exists idx_api_call_logs_fetched
  on public.api_call_logs (fetched_at desc);

alter table public.api_call_logs enable row level security;

create policy "Allow anon read/write api_call_logs"
  on public.api_call_logs
  for all
  using (true)
  with check (true);

create table if not exists public.market_briefings (
  id text primary key,
  wallet_address text not null default 'anon',
  question text not null default 'What moved my portfolio today?',
  summary text not null,
  holdings_snapshot jsonb not null default '[]'::jsonb,
  movers_snapshot jsonb not null default '[]'::jsonb,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_market_briefings_wallet
  on public.market_briefings (wallet_address, created_at desc);

alter table public.market_briefings enable row level security;

create policy "Allow anon read/write market_briefings"
  on public.market_briefings
  for all
  using (true)
  with check (true);
