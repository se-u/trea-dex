import { describe, expect, it } from "vitest";
import { planStableRouting } from "./stableBalance";

describe("planStableRouting", () => {
  it("case 1: both sufficient, no swap", () => {
    expect(planStableRouting({ usdt: 100, usdc: 50, requiredUsdt: 30, requiredUsdc: 10 })).toEqual({ case: 1, swap: null });
  });

  it("case 2: USDC only, swaps USDC->USDT with 0.1% buffer", () => {
    const p = planStableRouting({ usdt: 0, usdc: 200, requiredUsdt: 100, requiredUsdc: 20 });
    expect(p.case).toBe(2);
    if (p.case !== 2) throw new Error();
    expect(p.swap.from).toBe("USDC");
    expect(p.swap.to).toBe("USDT");
    expect(p.swap.outUsd).toBeCloseTo(100.1, 6);
  });

  it("case 3: USDT only, swaps USDT->USDC with 0.1% buffer", () => {
    const p = planStableRouting({ usdt: 300, usdc: 0, requiredUsdt: 100, requiredUsdc: 50 });
    expect(p.case).toBe(3);
    if (p.case !== 3) throw new Error();
    expect(p.swap.from).toBe("USDT");
    expect(p.swap.outUsd).toBeCloseTo(50.05, 6);
  });

  it("case 4: mixed partial, swaps only the deficit", () => {
    const p = planStableRouting({ usdt: 60, usdc: 100, requiredUsdt: 100, requiredUsdc: 30 });
    expect(p.case).toBe(4);
    if (p.case !== 4) throw new Error();
    expect(p.swap.from).toBe("USDC");
    expect(p.swap.deficitUsd).toBeCloseTo(40, 6);
    expect(p.swap.outUsd).toBeCloseTo(40.04, 6);
  });

  it("clamps buffer to available surplus but still covers the deficit", () => {
    const p = planStableRouting({ usdt: 0, usdc: 100, requiredUsdt: 100, requiredUsdc: 0 });
    expect(p.case).toBe(2);
    if (p.case !== 2) throw new Error();
    expect(p.swap.outUsd).toBeCloseTo(100, 6);
  });

  it("fails when combined balance is short", () => {
    const p = planStableRouting({ usdt: 10, usdc: 10, requiredUsdt: 50, requiredUsdc: 10 });
    expect(p.case).toBe("insufficient");
    if (p.case !== "insufficient") throw new Error();
    expect(p.message).toContain("Insufficient Unified USD Balance");
  });

  it("fails when both sides are in deficit", () => {
    expect(planStableRouting({ usdt: 10, usdc: 5, requiredUsdt: 20, requiredUsdc: 20 }).case).toBe("insufficient");
  });
});
