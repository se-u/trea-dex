create table if not exists public.user_favorites (
  wallet_address text primary key,
  symbols text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.user_favorites enable row level security;

create policy "Allow public read user_favorites"
  on public.user_favorites for select
  using (true);

create policy "Allow public insert user_favorites"
  on public.user_favorites for insert
  with check (true);

create policy "Allow public update user_favorites"
  on public.user_favorites for update
  using (true)
  with check (true);
