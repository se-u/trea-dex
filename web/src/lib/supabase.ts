import { createClient } from "@supabase/supabase-js";
import type { OrderHistoryItem } from "../components/trade/PerpOrderHistoryCard";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

export async function recordOrderHistory(
  walletAddress: string,
  item: OrderHistoryItem & { txSignature?: string }
): Promise<void> {
  if (!supabase || !walletAddress) return;
  try {
    await supabase.from("order_history").upsert({
      id: item.id,
      wallet_address: walletAddress,
      asset: item.asset,
      side: item.side,
      order_type: item.orderType,
      filled_amount: item.filledAmount,
      total_amount: item.totalAmount,
      avg_price: item.avgPrice,
      limit_price: item.limitPrice,
      reduce_only: item.reduceOnly,
      status: item.status,
      tx_signature: item.txSignature ?? null,
    });
  } catch {
    // Non-blocking indexer write
  }
}

export async function fetchIndexedOrderHistory(
  walletAddress: string
): Promise<OrderHistoryItem[]> {
  if (!supabase || !walletAddress) return [];
  try {
    const { data, error } = await supabase
      .from("order_history")
      .select("*")
      .eq("wallet_address", walletAddress)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error || !Array.isArray(data)) return [];
    return data.map((row: any) => ({
      id: String(row.id),
      asset: String(row.asset),
      side: row.side === "short" ? "short" : "long",
      orderType: String(row.order_type || "Market"),
      filledAmount: Number(row.filled_amount ?? 0),
      totalAmount: Number(row.total_amount ?? 0),
      avgPrice: row.avg_price !== null && row.avg_price !== undefined ? Number(row.avg_price) : null,
      limitPrice:
        row.limit_price !== null && row.limit_price !== undefined ? Number(row.limit_price) : null,
      reduceOnly: Boolean(row.reduce_only),
      status: row.status === "Cancelled" ? "Cancelled" : "Filled",
      timestamp: row.created_at ? new Date(row.created_at).toLocaleTimeString() : "Indexed",
    }));
  } catch {
    return [];
  }
}

export interface GlobalOrderHistoryRow {
  id: string;
  walletAddress: string;
  asset: string;
  side: "long" | "short";
  filledAmount: number;
  totalAmount: number;
  avgPrice: number | null;
  status: "Filled" | "Cancelled";
  txSignature: string | null;
  createdAt: string;
}

export async function fetchGlobalOrderHistory(limit = 200): Promise<GlobalOrderHistoryRow[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from("order_history")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];
    return data.map((row: any) => ({
      id: String(row.id),
      walletAddress: String(row.wallet_address || ""),
      asset: String(row.asset || ""),
      side: row.side === "short" ? "short" : "long",
      filledAmount: Number(row.filled_amount ?? 0),
      totalAmount: Number(row.total_amount ?? 0),
      avgPrice: row.avg_price !== null && row.avg_price !== undefined ? Number(row.avg_price) : null,
      status: row.status === "Cancelled" ? "Cancelled" : "Filled",
      txSignature: row.tx_signature ? String(row.tx_signature) : null,
      createdAt: String(row.created_at || ""),
    }));
  } catch {
    return [];
  }
}
