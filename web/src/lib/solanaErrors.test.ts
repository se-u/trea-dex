import { describe, expect, it } from "vitest";
import { parseSolanaTxError } from "./solanaErrors";

describe("parseSolanaTxError", () => {
  it("maps MarketExpired (6002 / 0x1772) from logs to a readable message", () => {
    const logs = [
      "Program ComputeBudget111111111111111111111111111111 invoke [1]",
      "Program ComputeBudget111111111111111111111111111111 success",
      "Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y invoke [1]",
      "Program log: Instruction: Swap",
      "Program log: AnchorError occurred. Error Code: MarketExpired. Error Number: 6002. Error Message: Market has expired.",
      "Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y failed: custom program error: 0x1772",
    ];
    expect(parseSolanaTxError(new Error("Simulation failed"), logs)).toBe(
      "Market has expired on-chain. Trading is closed."
    );
  });

  it("maps InsufficientLiquidity (6004 / 0x1774) to a pool depth message", () => {
    const logs = [
      "Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y invoke [1]",
      "Program log: AnchorError occurred. Error Code: InsufficientLiquidity. Error Number: 6004.",
      "Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y failed: custom program error: 0x1774",
    ];
    expect(parseSolanaTxError(new Error("Simulation failed"), logs)).toBe(
      "Pool liquidity is too low for this trade size. Try a smaller amount."
    );
  });

  it("maps SlippageExceeded (6007) and InsufficientOutput (6005)", () => {
    expect(parseSolanaTxError("custom program error: 0x1777")).toContain("Slippage tolerance exceeded");
    expect(parseSolanaTxError("Error Code: InsufficientOutput. Error Number: 6005.")).toContain(
      "Slippage tolerance exceeded"
    );
  });

  it("extracts AnchorError or failed line instead of dumping ComputeBudget boilerplate", () => {
    const logs = [
      "Program ComputeBudget111111111111111111111111111111 invoke [1]",
      "Program ComputeBudget111111111111111111111111111111 success",
      "Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y invoke [1]",
      "Program log: AnchorError occurred. Error Code: CustomUnknown. Error Number: 6999.",
      "Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y failed: custom program error: 0x1b57",
    ];
    expect(parseSolanaTxError(new Error("Simulation failed"), logs)).toBe(
      "AnchorError occurred. Error Code: CustomUnknown. Error Number: 6999."
    );
  });
});
