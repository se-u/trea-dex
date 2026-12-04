create table if not exists public.order_history (
  id text primary key,
  wallet_address text not null,
  asset text not null,
  side text not null check (side in ('long', 'short')),
  order_type text not null,
  filled_amount double precision not null default 0,
  total_amount double precision not null default 0,
  avg_price double precision,
  limit_price double precision,
  reduce_only boolean not null default false,
  status text not null check (status in ('Filled', 'Cancelled')),
  tx_signature text,
  created_at timestamptz not null default now()
);

create index if not exists idx_order_history_wallet_created
  on public.order_history (wallet_address, created_at desc);

alter table public.order_history enable row level security;

create policy "Allow public read order_history"
  on public.order_history for select
  using (true);

create policy "Allow public insert order_history"
  on public.order_history for insert
  with check (true);
