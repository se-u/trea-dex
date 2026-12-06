import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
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
    mutationFn: async (params: { connection: Connection; signer: Keypair }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const { tx } = await buildInitializeLpVaultTx({
        adminAuthority: params.signer.publicKey,
        keeperAuthority: params.signer.publicKey,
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
      newKeeper?: PublicKey;
      paused?: boolean;
    }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildUpdateLpVaultConfigTx({
        adminAuthority: params.signer.publicKey,
        newKeeper: params.newKeeper,
        paused: params.paused,
      });
      return signAndSendTxWithKeypair(params.connection, tx, params.signer);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: vaultKeys.all }),
  });
}

export function useDepositVaultMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: { connection: Connection; signer: Keypair; amountUsdc: number }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildDepositVaultTx({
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
    mutationFn: async (params: { connection: Connection; signer: Keypair; sharesToBurn: bigint }) => {
      await assertTradingAccountSolBalance(params.connection, params.signer.publicKey, MIN_PM_AMM_SOL_LAMPORTS);
      const tx = await buildWithdrawVaultTx({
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
