export const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/+$/, "");

// Existing strategy-permit program (trea_core)
export const PROGRAM_ID = "E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE";
export const VELOCITY_PROGRAM_ID = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
// New Liquidation-Hedged Perps + $PREDICT pm-AMM constants
export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const PM_AMM_MUSDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const PERP_PM_RESOLVER_PROGRAM_ID = "2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y";
export const RECLAIM_ORG_ID = "1c327249-574c-43f6-ba52-b60045c18957";
export const RECLAIM_WITNESS_ADDRESS = "0x244897572368eadf65bfbc5aec98d8e5443a9072";
export const NETWORK = "devnet";

export interface RpcPreset {
  id: string;
  label: string;
  rpcUrl: string;
  wsUrl: string;
}

export const RPC_PRESETS: RpcPreset[] = [
  {
    id: "localnet",
    label: "Surfpool Local",
    rpcUrl: "http://127.0.0.1:8899",
    wsUrl: "ws://127.0.0.1:8900",
  },
  {
    id: "devnet",
    label: "Solana Devnet",
    rpcUrl: "https://api.devnet.solana.com",
    wsUrl: "wss://api.devnet.solana.com",
  },
];

const RPC_STORAGE_KEY = "trea_active_rpc_preset";

export function getActiveRpcPreset(): RpcPreset {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(RPC_STORAGE_KEY);
    const match = RPC_PRESETS.find((p) => p.id === saved);
    if (match) return match;
  }
  if (import.meta.env?.VITE_SOLANA_RPC_URL) {
    return {
      id: "env",
      label: "Custom Env",
      rpcUrl: import.meta.env.VITE_SOLANA_RPC_URL,
      wsUrl: import.meta.env?.VITE_SOLANA_WS_URL || "wss://api.devnet.solana.com",
    };
  }
  return RPC_PRESETS[0];
}

export function setActiveRpcPreset(id: string): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(RPC_STORAGE_KEY, id);
  }
}

const activeRpc = getActiveRpcPreset();
export const SOLANA_RPC_URL = activeRpc.rpcUrl;
export const SOLANA_WS_URL = activeRpc.wsUrl;
export const SOLANA_EXPLORER_URL = `https://explorer.solana.com/address/${PERP_PM_RESOLVER_PROGRAM_ID}?cluster=devnet`;

export const PYTH_FEEDS = {
  SOL: {
    symbol: "SOL/USD",
    feedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    driftMarketIndex: 0,
  },
  BTC: {
    symbol: "BTC/USD",
    feedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    driftMarketIndex: 1,
  },
  ETH: {
    symbol: "ETH/USD",
    feedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
    driftMarketIndex: 2,
  },
} as const;

export const PYTH_EQUITY_FEEDS = {
  NVDA: {
    symbol: "NVDA/USD (24/7)",
    ticker: "NVDAx",
    feedId: "a470c4ac46f44b547b2cba52338f311fb642b79375ce5f0cfd5cb5b99227b852",
  },
  TSLA: {
    symbol: "TSLA/USD (24/7)",
    ticker: "TSLAx",
    feedId: "e6da44bff5b8b06897a3739dd331b440d6662595bb862e37046892c568ae3fc0",
  },
  AAPL: {
    symbol: "AAPL/USD (24/7)",
    ticker: "AAPLx",
    feedId: "aaba35e6f33fb973bb2201d48a79ae24795affa6ba8bd50a93dcaf7da0030f36",
  },
} as const;

export const DEVNET_SPL_MINTS = {
  USDC: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  USDT_MAINNET: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  USDT_DEVNET: "GqmEqYsy8EyvofDpmtFxK8zhYrgWgNokAtYoduQdL7v6",
  mUSDC: PM_AMM_MUSDC_MINT,
  dUSDC: "USDCoctVLVnvTXBEuP9s8hntucdJokbo17RwHuNXemT",
  dRAY: "DRay3aNHKdjZ4P4DoRnyxdKh6jBrf4HpjfDkQF7MFPpR",
  USDP: "USDPqRbLidFGufty2s3oizmDEKdqx7ePTqzDMbf5ZKM",
} as const;

export function getVelocityUsdtMint(): string {
  return SOLANA_RPC_URL.includes("devnet")
    ? DEVNET_SPL_MINTS.USDT_DEVNET
    : DEVNET_SPL_MINTS.USDT_MAINNET;
}
