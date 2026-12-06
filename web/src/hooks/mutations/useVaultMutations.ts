import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  buildClaimOperatorFeesTx,
  buildDepositVaultTx,
  buildInitializeLpVaultTx,
  buildUpdateLpVaultConfigTx,
  buildWithdrawVaultTx,
} from "../../lib/lpVault";
import {
  assertTradingAccountSolBalance,
  createTradingKeypairPmClient,
  executePmAmmDepositLiquidityWithKeypair,
  MIN_PM_AMM_SOL_LAMPORTS,
  PM_AMM_HEAVY_CU,
  signAndSendTxWithKeypair,
} from "../../lib/pmAmmExec";
import { pmAmmKeys, vaultKeys } from "../../lib/queryKeys";

export function useInitializeLpVaultMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      connection: Connection;
      signer: Keypair;
      vaultId?: number;
      name?: string;
      operatorFeeBps?: number;
      keeperAuthority?: PublicKey;
      maxAllocationPerMarketBps?: number;
      minIdleBufferBps?: number;
    }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const { tx } = await buildInitializeLpVaultTx({
        vaultId: params.vaultId ?? 0,
        name: params.name,
        operatorFeeBps: params.operatorFeeBps,
        adminAuthority: params.signer.publicKey,
        keeperAuthority: params.keeperAuthority ?? params.signer.publicKey,
        maxAllocationPerMarketBps: params.maxAllocationPerMarketBps,
        minIdleBufferBps: params.minIdleBufferBps,
      });
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: vaultKeys.all }),
  });
}

export function useUpdateLpVaultConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      connection: Connection;
      signer: Keypair;
      vaultId?: number;
      newKeeper?: PublicKey;
      paused?: boolean;
    }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildUpdateLpVaultConfigTx({
        vaultId: params.vaultId ?? 0,
        adminAuthority: params.signer.publicKey,
        newKeeper: params.newKeeper,
        paused: params.paused,
      });
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: vaultKeys.all }),
  });
}

export function useClaimOperatorFeesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: { connection: Connection; signer: Keypair; vaultId?: number }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildClaimOperatorFeesTx({
        vaultId: params.vaultId ?? 0,
        adminAuthority: params.signer.publicKey,
      });
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: vaultKeys.all }),
  });
}

export function useDepositVaultMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      connection: Connection;
      signer: Keypair;
      vaultId?: number;
      amountUsdc: number;
    }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildDepositVaultTx({
        vaultId: params.vaultId ?? 0,
        owner: params.signer.publicKey,
        amountUsdc: params.amountUsdc,
      });
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: vaultKeys.all });
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}

export function useWithdrawVaultMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      connection: Connection;
      signer: Keypair;
      vaultId?: number;
      sharesToBurn: bigint;
    }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildWithdrawVaultTx({
        vaultId: params.vaultId ?? 0,
        owner: params.signer.publicKey,
        sharesToBurn: params.sharesToBurn,
      });
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: vaultKeys.all });
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}

export function useDirectDepositLiquidityMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: executePmAmmDepositLiquidityWithKeypair,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: vaultKeys.all });
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}

export function useDirectWithdrawLiquidityMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      connection: Connection;
      signer: Keypair;
      market: PublicKey;
      sharesToBurn: bigint;
      collateralMint: PublicKey;
    }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const pmClient = createTradingKeypairPmClient(params.connection, params.signer);
      const ix = await pmClient.ix.withdrawLiquidity({
        signer: params.signer.publicKey,
        market: params.market,
        sharesToBurn: params.sharesToBurn.toString(),
        collateralMint: params.collateralMint,
      });
      const tx = new Transaction().add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: PM_AMM_HEAVY_CU }),
        ix
      );
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: vaultKeys.all });
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}
