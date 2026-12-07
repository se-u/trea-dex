-- Lock down direct anonymous inserts into order_history.
-- Writes must go through the `record-order` Edge Function (service_role)
-- after verifying the transaction signature on-chain via Solana RPC.

drop policy if exists "Allow public insert order_history" on public.order_history;
