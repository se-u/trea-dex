import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  executeCreateMarketBundleWithKeypair,
  executePmAmmClaimWinningsWithKeypair,
  executePmAmmSwapWithKeypair,
  topUpTradingAccountSolFromMainWallet,
} from "../../lib/pmAmmExec";
import { pmAmmKeys } from "../../lib/queryKeys";

export function useCreatePredictionMarketMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: executeCreateMarketBundleWithKeypair,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}

export function usePmAmmSwapMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: executePmAmmSwapWithKeypair,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}

export function usePmAmmClaimWinningsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: executePmAmmClaimWinningsWithKeypair,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}

export function useTopUpTradingSolMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: topUpTradingAccountSolFromMainWallet,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: pmAmmKeys.all });
    },
  });
}
