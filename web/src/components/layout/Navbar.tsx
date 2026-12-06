import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ActionButton } from "../ui";
import { TreasolLogo } from "../ui/Icons";
import { AgentWalletInfo, AppNotification, OnChainPermitInfo, WalletBalance } from "../../types";
import type { PollarAuthContextValue } from "./PollarAuthBridge";
import { WalletAccountMenu } from "./WalletAccountMenu";
import { NavbarNotifications } from "./NavbarNotifications";
import { DepositModal, type DepositAsset } from "../trade/DepositModal";
import {
  airdropSol,
  buildOnChainTradingAccount,
  fundTradingAccountViaSurfpool,
  getTradingKeypair,
  isSurfpoolRpc,
  touchTradingSession,
} from "../../lib/tradingAccount";
import { buildDepositVaultTx } from "../../lib/trea-core";
import { parseSolanaTxError } from "../../lib/solanaErrors";
import { SPL_MINTS, getVelocityUsdtMint, PM_AMM_COLLATERAL_MINT, SOLANA_RPC_URL } from "../../config";
import { useAppStore } from "../../store/useAppStore";
import { useToastStore } from "../../store/useToastStore";
import { AppRoute, NAV_ITEMS, ROUTES } from "../../router";

interface NavbarProps {
  activeRoute: AppRoute;
  onNavigate: (path: string) => void;
  balance?: WalletBalance | null;
  agentWallet?: AgentWalletInfo | null;
  onChainPermit?: OnChainPermitInfo | null;
  permitActive?: boolean;
  notifications?: AppNotification[];
  unreadCount?: number;
  onMarkAllNotificationsRead?: () => void;
  toastNotification?: AppNotification | null;
  onDismissToast?: () => void;
  pollarAuth?: PollarAuthContextValue;
  showBrand?: boolean;
}

export function Navbar({
  activeRoute,
  onNavigate,
  balance,
  agentWallet,
  notifications = [],
  unreadCount = 0,
  onMarkAllNotificationsRead,
  toastNotification,
  onDismissToast,
  pollarAuth,
  showBrand = true,
}: NavbarProps) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, signMessage } = useWallet();
  const setAgentWallet = useAppStore((s) => s.setAgentWallet);
  const bumpSessionVersion = useAppStore((s) => s.bumpSessionVersion);
  const showToast = useToastStore((s) => s.showToast);
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositBusy, setDepositBusy] = useState(false);
  const [airdropping, setAirdropping] = useState(false);
  const [depositStatus, setDepositStatus] = useState<string | null>(null);

  const ownerAddress = publicKey?.toBase58() || agentWallet?.ownerAddress || "anon";
  const availableSol = agentWallet?.balance?.sol ?? balance?.sol ?? 0;
  const availableUsdc = agentWallet?.splBalances?.usdc ?? balance?.usdc ?? 0;

  const handleDeposit = async (amount: number, asset: DepositAsset = "SOL") => {
    setDepositBusy(true);
    setDepositStatus(null);
    const surfpool = isSurfpoolRpc(SOLANA_RPC_URL);
    const clusterParam = "mainnet-beta";
    try {
      const kp = getTradingKeypair(ownerAddress);
      if (!kp) {
        throw new Error("Trading session locked. Click 'Establish Connection' first.");
      }
      touchTradingSession(ownerAddress);
      let sig = "";

      if (surfpool) {
        sig = await fundTradingAccountViaSurfpool(connection, kp.publicKey, amount, asset);
      } else if (asset === "USDT" || asset === "USDC") {
        if (!publicKey || !sendTransaction) {
          throw new Error(`Connect your main Solana wallet to transfer ${asset} to Trading Account.`);
        }
        const mint = new PublicKey(
          asset === "USDT" ? getVelocityUsdtMint() : PM_AMM_COLLATERAL_MINT
        );
        const fromAta = getAssociatedTokenAddressSync(mint, publicKey);
        const toAta = getAssociatedTokenAddressSync(mint, kp.publicKey);
        const rawAmt = BigInt(Math.max(1, Math.round(amount * 1_000_000)));
        const tx = new Transaction();
        tx.add(createAssociatedTokenAccountIdempotentInstruction(publicKey, toAta, kp.publicKey, mint));
        tx.add(createTransferInstruction(fromAta, toAta, publicKey, rawAmt));
        sig = await sendTransaction(tx, connection);
        await connection.confirmTransaction(sig, "confirmed");
      } else {
        const tradingBal = await connection.getBalance(kp.publicKey, "confirmed");
        const requiredLamports = Math.round(amount * LAMPORTS_PER_SOL) + 5_000_000;
        if (tradingBal < requiredLamports) {
          throw new Error(
            `Insufficient SOL in Trading Account (${(tradingBal / LAMPORTS_PER_SOL).toFixed(4)} SOL). Click 'Airdrop 1 SOL' first.`
          );
        }
        const tx = await buildDepositVaultTx(connection, kp.publicKey, amount);
        tx.feePayer = kp.publicKey;
        const latest = await connection.getLatestBlockhash("confirmed");
        tx.recentBlockhash = latest.blockhash;
        tx.sign(kp);
        sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false });
        await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
      }

      const updated = await buildOnChainTradingAccount(connection, ownerAddress);
      setAgentWallet(updated);
      const msg = surfpool
        ? `Funded ${amount} ${asset} to Trading Account via Surfpool.`
        : `Deposited ${amount} ${asset} on-chain.`;
      setDepositStatus(msg);
      showToast({
        variant: "success",
        title: surfpool ? "Surfpool Funded" : "Deposit Confirmed",
        message: msg,
        explorerUrl: surfpool ? undefined : `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
    } catch (err) {
      const msg = parseSolanaTxError(err);
      setDepositStatus(msg);
      showToast({ variant: "error", title: "Deposit Failed", message: msg });
      throw err;
    } finally {
      setDepositBusy(false);
    }
  };

  const handleAirdropSol = async () => {
    setAirdropping(true);
    setDepositStatus(null);
    const clusterParam = "mainnet-beta";
    try {
      const kp = getTradingKeypair(ownerAddress);
      if (!kp) {
        throw new Error("Trading session locked. Click 'Establish Connection' first.");
      }
      touchTradingSession(ownerAddress);
      const sig = await airdropSol(connection, kp.publicKey.toBase58(), 1);
      const updated = await buildOnChainTradingAccount(connection, ownerAddress);
      setAgentWallet(updated);
      const msg = "Airdropped 1 SOL to Trading Account.";
      setDepositStatus(msg);
      showToast({
        variant: "success",
        title: "Airdrop Confirmed",
        message: msg,
        explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Airdrop failed.";
      setDepositStatus(msg);
      showToast({ variant: "error", title: "Airdrop Failed", message: msg });
    } finally {
      setAirdropping(false);
    }
  };

  return (
    <header className="relative z-30 flex items-center justify-between px-3.5 py-1.5 bg-panel border-b border-border shrink-0">
      {showBrand && (
        <div
          className="flex items-center gap-2 cursor-pointer select-none shrink-0 mr-3"
          onClick={() => onNavigate(ROUTES.trade)}
        >
          <div className="flex items-center justify-center">
            <TreasolLogo size={28} />
          </div>
        </div>
      )}

      <nav className="hidden md:flex items-center gap-1">
        {NAV_ITEMS.filter((item) => !item.requiresAgentWallet || Boolean(agentWallet)).map((item) => (
          <a
            key={item.route}
            href={item.path}
            className={`px-3 py-1.5 rounded-lg text-[0.8rem] font-semibold transition-colors ${
              activeRoute === item.route ? "text-mint" : "text-muted hover:text-ink"
            }`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(item.path);
            }}
          >
            {item.label}
          </a>
        ))}
      </nav>

      <div className="flex items-center gap-2 ml-auto">
        <NavbarNotifications
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkAllNotificationsRead={onMarkAllNotificationsRead}
          toastNotification={toastNotification}
          onDismissToast={onDismissToast}
        />

        <ActionButton
          variant="warmGold"
          onClick={() => setDepositOpen(true)}
          className="h-9 px-4"
        >
          Deposit
        </ActionButton>

        <WalletAccountMenu
          pollarAuth={pollarAuth}
          onOpenDeposit={() => setDepositOpen(true)}
          onNavigateWallet={() => onNavigate(ROUTES.wallet)}
        />
      </div>

      <DepositModal
        open={depositOpen}
        onClose={() => setDepositOpen(false)}
        availableSol={availableSol}
        availableUsdc={availableUsdc}
        busy={depositBusy}
        airdropping={airdropping}
        statusMsg={depositStatus}
        onDeposit={handleDeposit}
        onAirdropSol={handleAirdropSol}
      />
    </header>
  );
}
