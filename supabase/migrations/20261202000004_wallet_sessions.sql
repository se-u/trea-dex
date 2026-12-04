-- Gas-free Establish Connection sessions (Ed25519 off-chain signature)

create table if not exists public.wallet_sessions (
  wallet_address text primary key,
  agent_pubkey text,
  signature text not null,
  message text not null,
  verified boolean not null default false,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.wallet_sessions enable row level security;

create policy "Allow anon read/write wallet_sessions"
  on public.wallet_sessions
  for all
  using (true)
  with check (true);
