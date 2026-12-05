import React, { useEffect, useMemo, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import {
  PM_AMM_COLLATERAL_MINT,
  PM_AMM_PROGRAM_ID,
  SOLANA_RPC_URL,
} from "../config";
import { Badge, Card, StatCard } from "../components/ui";
import { fetchAllPmAmmMarkets, marketState, type MarketListItem } from "../lib/predictive";

const READONLY_WALLET = {
  publicKey: PublicKey.default,
  signTransaction: async <T,>(tx: T) => tx,
  signAllTransactions: async <T,>(txs: T[]) => txs,
} as unknown as Wallet;

export const StatsView: React.FC = () => {
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const client = useMemo(() => {
    const provider = new AnchorProvider(connection, READONLY_WALLET, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, new PublicKey(PM_AMM_PROGRAM_ID), new PublicKey(PM_AMM_COLLATERAL_MINT));
  }, [connection]);

  const [markets, setMarkets] = useState<MarketListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAllPmAmmMarkets(client)
      .catch(() => [])
      .then((mList) => {
        setMarkets(mList);
        setLoading(false);
      });
  }, [client]);

  const totalLiquidityUsd = markets.reduce((acc, m) => {
    const st = marketState(m.account);
    return acc + (st.x + st.y) / 2_000_000;
  }, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5 text-ink">
      <div>
        <Badge variant="mint" className="uppercase">
          On-Chain Telemetry
        </Badge>
        <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-ink">
          Live On-Chain Traction (/stats)
        </h1>
        <p className="mt-1 text-sm text-muted">
          Direct Solana Mainnet state via Surfpool RPC · Zero mock metrics.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <StatCard label="pm-AMM Markets" value={loading ? "..." : markets.length} />
        <StatCard
          label="Est. Pool Liquidity"
          value={loading ? "..." : `$${totalLiquidityUsd.toFixed(2)}`}
        />
        <Card variant="card" className="p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            pm-AMM Program
          </div>
          <a
            href={`https://explorer.solana.com/address/${PM_AMM_PROGRAM_ID}`}
            target="_blank"
            rel="noreferrer"
            className="mt-2 block font-mono text-xs text-mint hover:underline break-all"
          >
            {PM_AMM_PROGRAM_ID}
          </a>
        </Card>
      </div>
    </div>
  );
};
