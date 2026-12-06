export const pmAmmKeys = {
  all: ["pmAmm"] as const,
  chainNow: () => [...pmAmmKeys.all, "chainNow"] as const,
  markets: () => [...pmAmmKeys.all, "markets"] as const,
  marketDetail: (marketId: string) => [...pmAmmKeys.all, "market", marketId] as const,
  marketRule: (marketId: string) => [...pmAmmKeys.all, "rule", marketId] as const,
  positions: (owner: string) => [...pmAmmKeys.all, "positions", owner] as const,
  balances: (owner: string, marketId: string) =>
    [...pmAmmKeys.all, "balances", owner, marketId] as const,
};

export const vaultKeys = {
  all: ["lpVault"] as const,
  list: () => [...vaultKeys.all, "list"] as const,
  state: (vaultId = 0) => [...vaultKeys.all, "state", vaultId] as const,
  depositor: (vault: string, owner: string) => [...vaultKeys.all, "depositor", vault, owner] as const,
  allocations: (vault: string) => [...vaultKeys.all, "allocations", vault] as const,
  directLp: (owner: string) => [...vaultKeys.all, "directLp", owner] as const,
};
