import { describe, expect, it, beforeEach } from "vitest";
import {
  buildTradingSessionMessage,
  clearTradingKeypair,
  deriveTradingKeypairFromSignature,
  getTradingKeypair,
  getTradingSessionMeta,
  isSurfpoolRpc,
  lockTradingSession,
} from "./tradingAccount";
import { RPC_PRESETS, SURFPOOL_PRESET_IDS } from "../config";
import {
  isSessionExpired,
  SESSION_IDLE_TIMEOUT_MS,
  SESSION_TTL_MS,
} from "./sessionVault";

describe("tradingAccount v2 session", () => {
  const owner = "2RbqvvSQXQRWVVpDYfNfJTZoML4LbyykSWL7oxL5A1kU";

  beforeEach(async () => {
    await lockTradingSession(undefined, false);
  });

  it("binds session message to v2 and domain", () => {
    const msgA = buildTradingSessionMessage(owner, "app.treasol.io");
    const msgB = buildTradingSessionMessage(owner, "evil.example.com");
    expect(msgA).toContain("Trea Non-Custodial Trading Session v2");
    expect(msgA).toContain("Domain: app.treasol.io");
    expect(msgA).toContain(`Owner: ${owner}`);
    expect(msgA).not.toEqual(msgB);
  });

  it("derives deterministic keypair and tracks session metadata", async () => {
    const fakeSig = new Uint8Array(64).fill(7);
    const kp1 = await deriveTradingKeypairFromSignature(owner, fakeSig, "localhost:5173");
    expect(getTradingKeypair(owner)?.publicKey.toBase58()).toBe(kp1.publicKey.toBase58());

    const meta = getTradingSessionMeta(owner);
    expect(meta?.domain).toBe("localhost:5173");
    expect(meta?.expiresAt).toBeGreaterThan(Date.now());

    clearTradingKeypair(owner);
    expect(getTradingKeypair(owner)).toBeNull();

    const kp2 = await deriveTradingKeypairFromSignature(owner, fakeSig, "localhost:5173");
    expect(kp2.publicKey.toBase58()).toBe(kp1.publicKey.toBase58());
  });

  it("enforces hard TTL and idle timeout", () => {
    const now = 1_700_000_000_000;
    expect(
      isSessionExpired(
        { expiresAt: now + SESSION_TTL_MS, lastActiveAt: now },
        now + 1000
      )
    ).toBe(false);

    // Idle timeout exceeded
    expect(
      isSessionExpired(
        { expiresAt: now + SESSION_TTL_MS, lastActiveAt: now },
        now + SESSION_IDLE_TIMEOUT_MS
      )
    ).toBe(true);

    // Hard TTL exceeded
    expect(
      isSessionExpired(
        { expiresAt: now + SESSION_TTL_MS, lastActiveAt: now + SESSION_TTL_MS - 10 },
        now + SESSION_TTL_MS
      )
    ).toBe(true);
  });

  it("detects Surfpool RPCs via whitelisted preset IDs in config.ts", () => {
    for (const preset of RPC_PRESETS) {
      expect(isSurfpoolRpc(preset.rpcUrl)).toBe(SURFPOOL_PRESET_IDS.has(preset.id));
    }
    expect(isSurfpoolRpc("http://localhost:8899")).toBe(true);
    expect(isSurfpoolRpc("https://api.mainnet-beta.solana.com")).toBe(false);
  });
});
