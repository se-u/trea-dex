import React, { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ActionButton, Button } from "../ui";
import { useAppStore } from "../../store/useAppStore";
import { useToastStore } from "../../store/useToastStore";
import { SPL_MINTS, getVelocityUsdtMint, PM_AMM_COLLATERAL_MINT, SOLANA_RPC_URL } from "../../config";
import {
  airdropSol,
  buildOnChainTradingAccount,
  fundTradingAccountViaSurfpool,
  getTradingKeypair,
  isSurfpoolRpc,
  touchTradingSession,
} from "../../lib/tradingAccount";
import { useTradingSessionGate } from "../../hooks/useTradingSessionGate";
import { parseSolanaTxError } from "../../lib/solanaErrors";
import {
  buildDepositVaultTx,
  buildWithdrawVaultTx,
  fetchOnChainVaultState,
  type OnChainVaultState,
} from "../../lib/trea-core";
import { UnifiedAccountSummary } from "./UnifiedAccountSummary";
import { DepositModal, type DepositAsset } from "./DepositModal";
import {
  buildWithdrawVelocityUsdtTx,
  fetchVelocityDepositedUsdt,
  type ActivePerpItem,
} from "../../lib/velocity-perps";

interface AccountMarginSidebarProps {
  effectiveAddress: string;
  filledPositions?: ActivePerpItem[];
  markPrices?: Record<string, number>;
}

export function AccountMarginSidebar({
  effectiveAddress,
  filledPositions = [],
  markPrices = {},
}: AccountMarginSidebarProps) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, signMessage } = useWallet();
  const { walletBalance: _walletBalance, agentWallet, setAgentWallet, bumpSessionVersion } = useAppStore();
  const showToast = useToastStore((s) => s.showToast);
  const [depositInfoOpen, setDepositInfoOpen] = useState(false);
  const [airdropping, setAirdropping] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultAmountSol, setVaultAmountSol] = useState("0.1");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [vaultState, setVaultState] = useState<OnChainVaultState | null>(null);
  const [velocityUsdt, setVelocityUsdt] = useState<number>(0);

  const availableSol = agentWallet?.balance?.sol ?? 0;
  const availableUsdc = agentWallet?.splBalances?.usdc ?? 0;
  const targetAddress = agentWallet?.agentAddress || effectiveAddress;

  const refreshVault = async () => {
    if (!targetAddress) return;
    const [state, depUsdt] = await Promise.all([
      fetchOnChainVaultState(connection, targetAddress),
      fetchVelocityDepositedUsdt(connection, new PublicKey(targetAddress)).catch(() => 0),
    ]);
    setVaultState(state);
    setVelocityUsdt(depUsdt);
  };

  useEffect(() => {
    refreshVault();
  }, [connection, targetAddress, availableUsdc, filledPositions.length]);

  const handleAirdropSol = async () => {
    if (!effectiveAddress || airdropping) return;
    setAirdropping(true);
    setStatusMsg(null);
    try {
      const kp = getTradingKeypair(effectiveAddress);
      if (!kp) {
        throw new Error("Trading session locked. Click 'Establish Connection' first.");
      }
      touchTradingSession(effectiveAddress);
      const sig = await airdropSol(connection, kp.publicKey.toBase58(), 1);
      const updated = await buildOnChainTradingAccount(connection, effectiveAddress);
      setAgentWallet(updated);
      const msg = "Airdropped 1 SOL to Trading Account.";
      setStatusMsg(msg);
      showToast({
        variant: "success",
        title: "Airdrop Confirmed",
        message: msg,
        explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=mainnet-beta`,
      });
    } catch (err: any) {
      const msg = parseSolanaTxError(err);
      setStatusMsg(msg);
      showToast({ variant: "error", title: "Airdrop Failed", message: msg });
    } finally {
      setAirdropping(false);
    }
  };

  const handleVaultAction = async (
    kind: "deposit" | "withdraw",
    overrideAmount?: number,
    asset: DepositAsset = "SOL"
  ) => {
    const ownerKey = effectiveAddress || "anon";
    if (vaultBusy) return;
    const amt = overrideAmount ?? Number(vaultAmountSol);
    if (!Number.isFinite(amt) || amt <= 0) {
      const msg = "Enter a valid deposit amount.";
      setStatusMsg(msg);
      showToast({ variant: "error", title: "Invalid Amount", message: msg });
      throw new Error(msg);
    }
    setVaultBusy(true);
    setStatusMsg(null);
    const surfpool = isSurfpoolRpc(SOLANA_RPC_URL);
    const clusterParam = "mainnet-beta";
    try {
      const kp = getTradingKeypair(ownerKey);
      if (!kp) {
        throw new Error("Trading session locked. Click 'Establish Connection' first.");
      }
      touchTradingSession(ownerKey);
      let sig = "";

      if (kind === "deposit" && surfpool) {
        sig = await fundTradingAccountViaSurfpool(connection, kp.publicKey, amt, asset);
      } else if (kind === "deposit" && (asset === "USDT" || asset === "USDC")) {
        if (!publicKey || !sendTransaction) {
          throw new Error(`Connect your main Solana wallet to transfer ${asset} to Trading Account.`);
        }
        const mint = new PublicKey(
          asset === "USDT" ? getVelocityUsdtMint() : PM_AMM_COLLATERAL_MINT
        );
        const fromAta = getAssociatedTokenAddressSync(mint, publicKey);
        const toAta = getAssociatedTokenAddressSync(mint, kp.publicKey);
        const rawAmt = BigInt(Math.max(1, Math.round(amt * 1_000_000)));
        const tx = new Transaction();
        tx.add(createAssociatedTokenAccountIdempotentInstruction(publicKey, toAta, kp.publicKey, mint));
        tx.add(createTransferInstruction(fromAta, toAta, publicKey, rawAmt));
        sig = await sendTransaction(tx, connection);
        await connection.confirmTransaction(sig, "confirmed");
      } else {
        if (kind === "deposit") {
          const tradingBal = await connection.getBalance(kp.publicKey, "confirmed");
          const requiredLamports = Math.round(amt * LAMPORTS_PER_SOL) + 5_000_000;
          if (tradingBal < requiredLamports) {
            throw new Error(
              `Insufficient SOL in Trading Account (${(tradingBal / LAMPORTS_PER_SOL).toFixed(4)} SOL). Click 'Airdrop 1 SOL' first.`
            );
          }
        }
        const tx =
          kind === "deposit"
            ? await buildDepositVaultTx(connection, kp.publicKey, amt)
            : await buildWithdrawVaultTx(connection, kp.publicKey, amt);
        tx.partialSign(kp);
        sig = await connection.sendRawTransaction(tx.serialize());
        await connection.confirmTransaction(sig, "confirmed");
      }

      if (!surfpool) {
        await refreshVault();
      }
      if (effectiveAddress) {
        const updated = await buildOnChainTradingAccount(connection, effectiveAddress);
        setAgentWallet(updated);
      }
      const msg =
        kind === "deposit" && surfpool
          ? `Funded ${amt} ${asset} to Trading Account via Surfpool.`
          : `${kind === "deposit" ? "Deposited" : "Withdrew"} ${amt} ${asset} on-chain.`;
      setStatusMsg(msg);
      showToast({
        variant: "success",
        title:
          kind === "deposit" && surfpool
            ? "Surfpool Funded"
            : kind === "deposit"
              ? "Deposit Confirmed"
              : "Withdraw Confirmed",
        message: msg,
        explorerUrl: surfpool ? undefined : `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
    } catch (err: any) {
      const msg = parseSolanaTxError(err);
      setStatusMsg(msg);
      showToast({
        variant: "error",
        title: kind === "deposit" ? "Deposit Failed" : "Withdraw Failed",
        message: msg,
      });
      throw err;
    } finally {
      setVaultBusy(false);
    }
  };

  const handleSweepToMainWallet = async () => {
    if (!publicKey || !effectiveAddress || vaultBusy) {
      showToast({
        variant: "error",
        title: "Main Wallet Required",
        message: "Connect your main Solana wallet to sweep funds back.",
      });
      return;
    }
    setVaultBusy(true);
    setStatusMsg(null);
    const clusterParam = "mainnet-beta";
    try {
      const kp = getTradingKeypair(effectiveAddress);
      if (!kp) {
        throw new Error("Trading session locked. Click 'Establish Connection' first.");
      }
      touchTradingSession(effectiveAddress);

      if (filledPositions.length === 0) {
        for (const subId of [0, 1]) {
          const dep = await fetchVelocityDepositedUsdt(connection, kp.publicKey, [subId]).catch(() => 0);
          if (dep <= 0.05) continue;
          const amt = dep > 1 ? dep - 0.5 : dep * 0.85;
          const { tx: wTx } = await buildWithdrawVelocityUsdtTx({
            connection,
            walletPubkey: kp.publicKey,
            amountUsdt: Math.max(0.01, amt),
            subAccountId: subId,
            reduceOnly: true,
          });
          wTx.sign(kp);
          const wSig = await connection.sendRawTransaction(wTx.serialize());
          await connection.confirmTransaction(wSig, "confirmed");
        }
      }

      const tx = new Transaction();
      let itemsMoved = 0;

      for (const mintAddr of [getVelocityUsdtMint(), SPL_MINTS.USDC, PM_AMM_COLLATERAL_MINT]) {
        const mint = new PublicKey(mintAddr);
        const fromAta = getAssociatedTokenAddressSync(mint, kp.publicKey);
        const toAta = getAssociatedTokenAddressSync(mint, publicKey);
        const bal = await connection.getTokenAccountBalance(fromAta, "confirmed").catch(() => null);
        const rawAmt = BigInt(bal?.value?.amount || "0");
        if (rawAmt > 0n) {
          tx.add(createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, toAta, publicKey, mint));
          tx.add(createTransferInstruction(fromAta, toAta, kp.publicKey, rawAmt));
          itemsMoved++;
        }
      }

      const solBal = await connection.getBalance(kp.publicKey, "confirmed");
      const feeReserve = 10_000;
      if (solBal > feeReserve) {
        tx.add(
          SystemProgram.transfer({
            fromPubkey: kp.publicKey,
            toPubkey: publicKey,
            lamports: solBal - feeReserve,
          })
        );
        itemsMoved++;
      }

      if (itemsMoved === 0) {
        throw new Error("No sweepable SOL or SPL balance in Trading Account.");
      }

      tx.feePayer = kp.publicKey;
      tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
      tx.sign(kp);
      const sig = await connection.sendRawTransaction(tx.serialize());
      await connection.confirmTransaction(sig, "confirmed");
      const updated = await buildOnChainTradingAccount(connection, effectiveAddress);
      setAgentWallet(updated);
      const msg = "Swept Trading Account funds to Main Wallet.";
      setStatusMsg(msg);
      showToast({
        variant: "success",
        title: "Sweep Confirmed",
        message: msg,
        explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
    } catch (err: any) {
      const msg = parseSolanaTxError(err);
      setStatusMsg(msg);
      showToast({ variant: "error", title: "Sweep Failed", message: msg });
    } finally {
      setVaultBusy(false);
    }
  };

  const solPrice = markPrices.SOL ?? 0;
  const totalDeposited = vaultState?.totalDepositedSol ?? 0;
  const lockedMargin = vaultState?.lockedMarginSol ?? 0;

  const { totalNotionalUsd, unrealizedPnlUsd } = filledPositions.reduce(
    (acc, pos) => {
      const mark = markPrices[pos.asset] ?? 0;
      const notional = pos.entryNotionalUsd ?? pos.sizeUnits * mark;
      const entry =
        pos.sizeUnits > 0 ? notional / pos.sizeUnits : mark;
      const pnl =
        mark > 0
          ? pos.side === "long"
            ? (mark - entry) * pos.sizeUnits
            : (entry - mark) * pos.sizeUnits
          : 0;
      return {
        totalNotionalUsd: acc.totalNotionalUsd + pos.sizeUnits * (mark > 0 ? mark : entry),
        unrealizedPnlUsd: acc.unrealizedPnlUsd + pnl,
      };
    },
    { totalNotionalUsd: 0, unrealizedPnlUsd: 0 }
  );

  const maintenanceMarginUsd = totalNotionalUsd * 0.03125;
  const portfolioValueUsd = availableUsdc + velocityUsdt + unrealizedPnlUsd;
  const ratioPct =
    portfolioValueUsd > 0
      ? Math.min(100, (maintenanceMarginUsd / portfolioValueUsd) * 100)
      : 0;
  const accountLeverage =
    portfolioValueUsd > 0 && totalNotionalUsd > 0
      ? totalNotionalUsd / portfolioValueUsd
      : vaultState?.maxLeverage ?? 0;

  const { gateState, openConnectWallet, openEstablishModal } = useTradingSessionGate();

  return (
    <div className="flex flex-col gap-3 border border-border bg-panel rounded-xl p-3.5">
      <div className="grid grid-cols-2 gap-2">
        <ActionButton
          variant="warmGold"
          onClick={() => setDepositInfoOpen(true)}
          className="py-1.5 px-3"
        >
          Deposit
        </ActionButton>
        {gateState === "disconnected" ? (
          <Button variant="secondary" size="sm" onClick={openConnectWallet}>
            Connect
          </Button>
        ) : gateState === "locked" ? (
          <Button variant="secondary" size="sm" onClick={openEstablishModal}>
            Unlock
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={vaultBusy}
            onClick={() => handleVaultAction("withdraw")}
          >
            {vaultBusy ? "Processing..." : "Withdraw"}
          </Button>
        )}
      </div>
      {publicKey && gateState === "unlocked" && (
        <Button
          variant="secondary"
          size="sm"
          disabled={vaultBusy}
          onClick={handleSweepToMainWallet}
          className="w-full text-[11px] font-medium text-muted hover:text-ink"
        >
          Withdraw / Sweep to Main Wallet
        </Button>
      )}

      <DepositModal
        open={depositInfoOpen}
        onClose={() => setDepositInfoOpen(false)}
        availableSol={availableSol}
        availableUsdc={availableUsdc}
        busy={vaultBusy}
        airdropping={airdropping}
        statusMsg={statusMsg}
        onDeposit={async (amt, selectedAsset) => {
          setVaultAmountSol(String(amt));
          await handleVaultAction("deposit", amt, selectedAsset);
        }}
        onAirdropSol={handleAirdropSol}
      />

      {statusMsg && <div className="text-[10.5px] text-muted">{statusMsg}</div>}

      <UnifiedAccountSummary
        ratioPct={ratioPct}
        portfolioValueUsd={portfolioValueUsd}
        unrealizedPnlUsd={unrealizedPnlUsd}
        maintenanceMarginUsd={maintenanceMarginUsd}
        leverage={accountLeverage}
        usdcBalance={agentWallet?.splBalances?.usdc ?? 0}
        usdtBalance={agentWallet?.splBalances?.usdt ?? 0}
      />
    </div>
  );
}
