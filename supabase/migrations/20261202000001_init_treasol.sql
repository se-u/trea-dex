-- Treasol Agent initial schema
-- Stores chat sessions and UI preferences per wallet address (replacing localStorage)

create table if not exists public.chat_sessions (
  id text primary key,
  wallet_address text not null default 'anon',
  title text not null,
  messages jsonb not null default '[]'::jsonb,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_chat_sessions_wallet
  on public.chat_sessions (wallet_address, updated_at desc);

alter table public.chat_sessions enable row level security;

create policy "Allow anon read/write chat_sessions"
  on public.chat_sessions
  for all
  using (true)
  with check (true);

create table if not exists public.ui_preferences (
  wallet_address text not null default 'anon',
  key text not null,
  value text not null,
  updated_at timestamptz not null default now(),
  primary key (wallet_address, key)
);

alter table public.ui_preferences enable row level security;

create policy "Allow anon read/write ui_preferences"
  on public.ui_preferences
  for all
  using (true)
  with check (true);
