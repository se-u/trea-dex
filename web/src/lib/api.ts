import { API_BASE } from "../config";
import type { ExecutionMode } from "../types";
import { runDeterministicCopilot, type CopilotOnChainContext } from "./copilot";

async function postJson<T = any>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

export async function fetchPaperTrades(strategyId: string): Promise<any> {
  const res = await fetch(`${API_BASE}/strategy/${strategyId}/paper-trades`);
  return res.json();
}

export async function fetchCronLogs(strategyId: string): Promise<any> {
  const res = await fetch(`${API_BASE}/strategy/${strategyId}/cron/logs`);
  return res.json();
}

export async function initAgentWallet(ownerAddress: string): Promise<any> {
  return postJson("/agent-wallet/init", { ownerAddress });
}

export async function fetchStrategyList(): Promise<any> {
  const res = await fetch(`${API_BASE}/strategy/list`);
  return res.json();
}

export async function fetchPermit(walletAddress: string): Promise<any> {
  const res = await fetch(`${API_BASE}/permit/${walletAddress}`);
  return res.json();
}

export async function fetchNotifications(walletAddress: string): Promise<any> {
  const res = await fetch(`${API_BASE}/notifications?walletAddress=${encodeURIComponent(walletAddress)}`);
  return res.json();
}

export async function fetchCredits(walletAddress: string): Promise<any> {
  const res = await fetch(`${API_BASE}/credits/${encodeURIComponent(walletAddress)}`);
  return res.json();
}

export async function markNotificationsRead(walletAddress: string): Promise<void> {
  await postJson("/notifications/read", { walletAddress });
}

export async function setSecurityMode(walletAddress: string, mode: ExecutionMode): Promise<any> {
  return postJson("/security/mode", { walletAddress, mode });
}

export async function purchaseCreditsWithAgent(body: {
  walletAddress: string;
  packageId: string;
  paymentAsset: string;
}): Promise<any> {
  return postJson("/credits/purchase-agent", body);
}

export async function verifyCreditPurchase(body: {
  walletAddress: string;
  packageId: string;
  paymentAsset: string;
  txSignature: string;
}): Promise<any> {
  return postJson("/credits/verify-purchase", body);
}

export async function callMcpTool(name: string, args: Record<string, unknown>): Promise<any> {
  return postJson("/mcp/call", { name, arguments: args });
}

export async function grantPermit(body: {
  walletAddress: string;
  dailyBudgetUsd: number;
  slippageBps: number;
  executionMode: ExecutionMode;
}): Promise<any> {
  return postJson("/permit/grant", body);
}

export async function revokePermit(walletAddress: string): Promise<any> {
  return postJson("/permit/revoke", { walletAddress });
}

export async function sendChatMessage(body: {
  message: string;
  history: Array<{ role: string; content: string }>;
  walletAddress: string;
  tradingAddress?: string;
  model: string;
  executionMode: ExecutionMode;
  onChainContext?: Record<string, unknown>;
}): Promise<{ status: number; ok: boolean; data: any }> {
  const ctx = (body.onChainContext ?? {}) as CopilotOnChainContext;

  if (body.model === "deterministic-mcp") {
    return { status: 200, ok: true, data: runDeterministicCopilot(body.message, ctx) };
  }

  const supabaseUrl = (import.meta.env?.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "");
  const supabaseAnonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;

  if (supabaseUrl) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (supabaseAnonKey) {
        headers.apikey = supabaseAnonKey;
        headers.Authorization = `Bearer ${supabaseAnonKey}`;
      }
      const res = await fetch(`${supabaseUrl}/functions/v1/market-agent`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          mode: "chat",
          message: body.message,
          history: body.history,
          walletAddress: body.walletAddress,
          tradingAddress: body.tradingAddress,
          model: body.model,
          executionMode: body.executionMode,
          onChainContext: body.onChainContext,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 402 || res.status === 429) {
        return { status: res.status, ok: false, data };
      }
      if (res.ok && data?.reply) {
        return { status: res.status, ok: true, data };
      }
    } catch {
      // Fall through to deterministic local Copilot when edge function is unreachable.
    }
    return { status: 200, ok: true, data: runDeterministicCopilot(body.message, ctx) };
  }

  try {
    const res = await fetch(`${API_BASE}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 402 || res.status === 429) {
      return { status: res.status, ok: false, data };
    }
    if (res.ok && data?.reply) {
      return { status: res.status, ok: true, data };
    }
  } catch {
    // Fall through to deterministic local Copilot when local backend is not running.
  }

  return { status: 200, ok: true, data: runDeterministicCopilot(body.message, ctx) };
}

export async function confirmStrategy(body: Record<string, unknown>): Promise<any> {
  return postJson("/strategy/confirm", body);
}

export async function stopStrategyCron(strategyId: string): Promise<void> {
  await fetch(`${API_BASE}/strategy/${strategyId}/cron/stop`, { method: "POST" }).catch(() => {});
}

export async function startStrategyCron(strategyId: string, intervalSeconds = 60): Promise<void> {
  await postJson(`/strategy/${strategyId}/cron/start`, { intervalSeconds }).catch(() => {});
}

export async function tickStrategyCron(strategyId: string, liveExecution: boolean): Promise<any> {
  return postJson(`/strategy/${strategyId}/cron/tick`, { liveExecution });
}
