import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { PROGRAM_ID } from "../config";

const VAULT_SEED = Buffer.from("vault");
const ORDER_SEED = Buffer.from("order");

export interface OnChainVaultState {
  exists: boolean;
  vaultPda: string;
  totalDepositedSol: number;
  lockedMarginSol: number;
  marginMode: "Cross" | "Isolated";
  accountType: "Default" | "Unified" | "Portfolio Margin" | "Manual";
  maxLeverage: number;
}

const ACCOUNT_TYPES = ["Default", "Unified", "Portfolio Margin", "Manual"] as const;

async function anchorDiscriminator(name: string): Promise<Buffer> {
  const preimage = new TextEncoder().encode(`global:${name}`);
  const hashBuffer = await crypto.subtle.digest("SHA-256", preimage);
  return Buffer.from(new Uint8Array(hashBuffer).slice(0, 8));
}

function deriveVaultPda(owner: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [VAULT_SEED, owner.toBuffer()],
    new PublicKey(PROGRAM_ID)
  );
  return pda;
}

export function deriveConditionalOrderPda(owner: PublicKey, orderId: bigint): PublicKey {
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64LE(orderId, 0);
  const [pda] = PublicKey.findProgramAddressSync(
    [ORDER_SEED, owner.toBuffer(), idBuf],
    new PublicKey(PROGRAM_ID)
  );
  return pda;
}

export async function fetchOnChainVaultState(
  connection: Connection,
  ownerAddress: string
): Promise<OnChainVaultState | null> {
  try {
    const owner = new PublicKey(ownerAddress);
    const vaultPda = deriveVaultPda(owner);
    const info = await connection.getAccountInfo(vaultPda, "confirmed");
    if (!info || info.data.length < 60) {
      return {
        exists: false,
        vaultPda: vaultPda.toBase58(),
        totalDepositedSol: 0,
        lockedMarginSol: 0,
        marginMode: "Cross",
        accountType: "Default",
        maxLeverage: 5,
      };
    }
    const data = info.data;
    const totalDeposited = Number(data.readBigUInt64LE(40));
    const lockedMargin = Number(data.readBigUInt64LE(48));
    const marginMode = data[56] === 1 ? "Isolated" : "Cross";
    const accountType = ACCOUNT_TYPES[data[57]] ?? "Default";
    const maxLeverage = data[58] || 5;

    return {
      exists: true,
      vaultPda: vaultPda.toBase58(),
      totalDepositedSol: totalDeposited / LAMPORTS_PER_SOL,
      lockedMarginSol: lockedMargin / LAMPORTS_PER_SOL,
      marginMode,
      accountType,
      maxLeverage,
    };
  } catch {
    return null;
  }
}

export async function buildDepositVaultTx(
  connection: Connection,
  owner: PublicKey,
  solAmount: number
): Promise<Transaction> {
  const disc = await anchorDiscriminator("deposit_vault");
  const data = Buffer.alloc(16);
  disc.copy(data, 0);
  data.writeBigUInt64LE(BigInt(Math.max(1, Math.round(solAmount * LAMPORTS_PER_SOL))), 8);

  const vaultPda = deriveVaultPda(owner);
  const ix = new TransactionInstruction({
    programId: new PublicKey(PROGRAM_ID),
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });

  const tx = new Transaction().add(ix);
  tx.feePayer = owner;
  tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
  return tx;
}

export async function buildWithdrawVaultTx(
  connection: Connection,
  owner: PublicKey,
  solAmount: number
): Promise<Transaction> {
  const disc = await anchorDiscriminator("withdraw_vault");
  const data = Buffer.alloc(16);
  disc.copy(data, 0);
  data.writeBigUInt64LE(BigInt(Math.max(1, Math.round(solAmount * LAMPORTS_PER_SOL))), 8);

  const vaultPda = deriveVaultPda(owner);
  const ix = new TransactionInstruction({
    programId: new PublicKey(PROGRAM_ID),
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
    ],
    data,
  });

  const tx = new Transaction().add(ix);
  tx.feePayer = owner;
  tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
  return tx;
}

export async function buildPlaceConditionalOrderTx(params: {
  connection: Connection;
  owner: PublicKey;
  orderId: bigint;
  orderType: "market" | "limit";
  orderTypeCode?: number;
  side: "long" | "short";
  sizeLamports: bigint;
  triggerPriceUsd: number;
  isReduceOnly?: boolean;
  executeImmediately?: boolean;
}): Promise<Transaction> {
  const vaultPda = deriveVaultPda(params.owner);
  const orderPda = deriveConditionalOrderPda(params.owner, params.orderId);
  const programId = new PublicKey(PROGRAM_ID);

  const tx = new Transaction();
  const vaultInfo = await params.connection.getAccountInfo(vaultPda);
  let topUpLamports = 0n;
  if (!vaultInfo) {
    topUpLamports = params.sizeLamports;
  } else if (vaultInfo.data.length >= 56) {
    const totalDeposited = vaultInfo.data.readBigUInt64LE(40);
    const lockedMargin = vaultInfo.data.readBigUInt64LE(48);
    const available = totalDeposited > lockedMargin ? totalDeposited - lockedMargin : 0n;
    if (available < params.sizeLamports) {
      topUpLamports = params.sizeLamports - available;
    }
  }

  if (topUpLamports > 0n) {
    const depDisc = await anchorDiscriminator("deposit_vault");
    const depData = Buffer.alloc(16);
    depDisc.copy(depData, 0);
    depData.writeBigUInt64LE(topUpLamports, 8);
    tx.add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: vaultPda, isSigner: false, isWritable: true },
          { pubkey: params.owner, isSigner: true, isWritable: true },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ],
        data: depData,
      })
    );
  }

  const placeDisc = await anchorDiscriminator("place_conditional_order");
  const placeData = Buffer.alloc(8 + 8 + 1 + 1 + 8 + 8 + 1);
  let o = 0;
  placeDisc.copy(placeData, o); o += 8;
  placeData.writeBigUInt64LE(params.orderId, o); o += 8;
  placeData[o++] = params.orderTypeCode ?? (params.orderType === "limit" ? 0 : 0);
  placeData[o++] = params.side === "short" ? 1 : 0;
  placeData.writeBigUInt64LE(params.sizeLamports, o); o += 8;
  const priceE6 = BigInt(Math.max(1, Math.round(params.triggerPriceUsd * 1_000_000)));
  placeData.writeBigUInt64LE(priceE6, o); o += 8;
  placeData[o++] = params.isReduceOnly ? 1 : 0;

  tx.add(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: vaultPda, isSigner: false, isWritable: true },
        { pubkey: orderPda, isSigner: false, isWritable: true },
        { pubkey: params.owner, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: placeData,
    })
  );

  if (params.executeImmediately) {
    const execDisc = await anchorDiscriminator("execute_conditional_order");
    const execData = Buffer.alloc(16);
    execDisc.copy(execData, 0);
    execData.writeBigUInt64LE(priceE6, 8);
    tx.add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: vaultPda, isSigner: false, isWritable: true },
          { pubkey: orderPda, isSigner: false, isWritable: true },
          { pubkey: params.owner, isSigner: true, isWritable: false },
        ],
        data: execData,
      })
    );
  }

  tx.feePayer = params.owner;
  tx.recentBlockhash = (await params.connection.getLatestBlockhash("confirmed")).blockhash;
  return tx;
}

export async function buildCancelConditionalOrderTx(params: {
  connection: Connection;
  owner: PublicKey;
  orderId: bigint;
}): Promise<Transaction> {
  const vaultPda = deriveVaultPda(params.owner);
  const orderPda = deriveConditionalOrderPda(params.owner, params.orderId);
  const disc = await anchorDiscriminator("cancel_conditional_order");
  const tx = new Transaction().add(
    new TransactionInstruction({
      programId: new PublicKey(PROGRAM_ID),
      keys: [
        { pubkey: vaultPda, isSigner: false, isWritable: true },
        { pubkey: orderPda, isSigner: false, isWritable: true },
        { pubkey: params.owner, isSigner: true, isWritable: false },
      ],
      data: disc,
    })
  );
  tx.feePayer = params.owner;
  tx.recentBlockhash = (await params.connection.getLatestBlockhash("confirmed")).blockhash;
  return tx;
}
