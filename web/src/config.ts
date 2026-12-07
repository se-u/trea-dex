export const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/+$/, "");

// Deployed program ids. Each one must be executable on the cluster the RPC preset
// points at, otherwise the runtime rejects the tx with InvalidProgramForExecution
// ("This program may not be used for executing instructions") and returns no logs.

// trea_core (permit + vault + conditional orders). Declared in
// programs/trea-core/src/lib.rs, present on devnet and mainnet.
export const PROGRAM_ID = "E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE";
export const VELOCITY_PROGRAM_ID = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
// pm-AMM curve. Found on mainnet and devnet.
export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const PM_AMM_COLLATERAL_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// trea_hedge (market rules, hedge policies, zkTLS resolver). Declared in
// programs/trea-hedge/src/lib.rs. Absent from mainnet-beta and devnet as of writing,
// and deployed on hosted Surfpool (https://rpc.fokas.id) as well as local Surfpool.
export const PERP_PM_RESOLVER_PROGRAM_ID = "2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y";
export const RECLAIM_ORG_ID = "1c327249-574c-43f6-ba52-b60045c18957";
export const RECLAIM_WITNESS_ADDRESS = "0x244897572368eadf65bfbc5aec98d8e5443a9072";
export const NETWORK = "mainnet-beta";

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
    id: "trea-demo",
    label: "Trea Surfpool Demo",
    rpcUrl: "https://rpc.fokas.id",
    wsUrl: "wss://rpc.fokas.id",
  },
];

export const SURFPOOL_PRESET_IDS = new Set(["localnet", "trea-demo"]);

const RPC_STORAGE_KEY = "trea_active_rpc_preset";

export function getActiveRpcPreset(): RpcPreset {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(RPC_STORAGE_KEY);
    const match = RPC_PRESETS.find((p) => p.id === saved);
    if (match) return match;
  }
  if (import.meta.env?.VITE_SOLANA_RPC_URL) {
    const envUrl = import.meta.env.VITE_SOLANA_RPC_URL;
    // When the env value is one of the presets, return the preset so the RPC
    // switcher still has a matching option instead of an unmapped "env" id.
    const samePreset = RPC_PRESETS.find((p) => p.rpcUrl === envUrl);
    if (samePreset) return samePreset;
    return {
      id: "env",
      label: "Surfpool RPC",
      rpcUrl: envUrl,
      wsUrl:
        import.meta.env?.VITE_SOLANA_WS_URL ||
        envUrl.replace(/^http/, "ws").replace(/:8899(\/|$)/, ":8900$1"),
    };
  }
  if (typeof window !== "undefined") {
    const isLocalHost =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    return isLocalHost ? RPC_PRESETS[0] : RPC_PRESETS[1];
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

export function getExplorerClusterQuery(rpcUrl = SOLANA_RPC_URL): string {
  if (rpcUrl.includes("mainnet-beta.solana.com")) {
    return "?cluster=mainnet-beta";
  }
  if (rpcUrl.includes("devnet.solana.com")) {
    return "?cluster=devnet";
  }
  return `?cluster=custom&customUrl=${encodeURIComponent(rpcUrl)}`;
}

export function getExplorerTxUrl(signature: string, rpcUrl = SOLANA_RPC_URL): string {
  return `https://explorer.solana.com/tx/${signature}${getExplorerClusterQuery(rpcUrl)}`;
}

export function getExplorerAddressUrl(address: string, rpcUrl = SOLANA_RPC_URL): string {
  return `https://explorer.solana.com/address/${address}${getExplorerClusterQuery(rpcUrl)}`;
}

export const SOLANA_EXPLORER_URL = getExplorerAddressUrl(PERP_PM_RESOLVER_PROGRAM_ID);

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

export const SPL_MINTS = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  dUSDC: "USDCoctVLVnvTXBEuP9s8hntucdJokbo17RwHuNXemT",
  dRAY: "DRay3aNHKdjZ4P4DoRnyxdKh6jBrf4HpjfDkQF7MFPpR",
  USDP: "USDPqRbLidFGufty2s3oizmDEKdqx7ePTqzDMbf5ZKM",
} as const;

export function getVelocityUsdtMint(): string {
  return SPL_MINTS.USDT;
}
