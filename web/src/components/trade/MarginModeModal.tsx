import { Button, ChipGroup, Modal } from "../ui";

export type MarginMode = "Cross" | "Isolated";
export type AccountType = "Default" | "Unified" | "Portfolio Margin" | "Manual";

interface MarginModeDialogProps {
  open: boolean;
  mode: MarginMode;
  onSelect: (mode: MarginMode) => void;
  onClose: () => void;
}

export function MarginModeDialog({ open, mode, onSelect, onClose }: MarginModeDialogProps) {
  return (
    <Modal open={open} onClose={onClose} size="sm" className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">Margin Mode</h3>
        <button type="button" onClick={onClose} className="cursor-pointer text-xs text-muted hover:text-ink">
          Esc
        </button>
      </div>
      <div className="flex flex-col gap-2">
        {(["Cross", "Isolated"] as const).map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => {
              onSelect(opt);
              onClose();
            }}
            className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
              mode === opt
                ? "border-mint bg-mint/10"
                : "border-border bg-card hover:border-border-hover"
            }`}
          >
            <div className="text-xs font-bold text-ink">{opt}</div>
            <div className="mt-1 text-[11px] leading-relaxed text-muted">
              {opt === "Cross"
                ? "All cross positions share the same collateral balance to reduce liquidation risk."
                : "Margin is isolated to this position only. Risk is capped to allocated collateral."}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

interface LeverageDialogProps {
  open: boolean;
  leverage: number;
  onChange: (val: number) => void;
  onClose: () => void;
}

export function LeverageDialog({ open, leverage, onChange, onClose }: LeverageDialogProps) {
  return (
    <Modal open={open} onClose={onClose} size="sm" className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">Adjust Leverage</h3>
        <span className="font-mono text-sm font-bold text-mint">{leverage}x</span>
      </div>
      <input
        type="range"
        min={1}
        max={20}
        value={leverage}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-mint"
      />
      <ChipGroup
        className="mt-2 justify-between"
        options={[1, 5, 10, 15, 20].map((preset) => ({ value: preset, label: `${preset}x` }))}
        value={leverage}
        onChange={onChange}
      />
      <Button variant="primary" size="md" onClick={onClose} className="mt-4 w-full font-bold">
        Confirm
      </Button>
    </Modal>
  );
}

const ACCOUNT_TYPE_INFO: Record<AccountType, string> = {
  Default:
    "The default account setting where each collateral asset has a separate balance. Perps can only use the settlement asset as collateral, and margining is only shared across cross margin assets with the same collateral asset.",
  Unified:
    "For advanced users who want greater flexibility and capital efficiency. All trading is unified across spot and perps. Eligible collateral assets such as SOL and BTC can be used directly as collateral for perp positions without converting to the settlement asset. Collateral assets earn or pay interest depending on whether they are at rest or actively borrowed to open positions.",
  "Portfolio Margin":
    "Cross-asset risk offsetting across spot, perps, and pm-AMM hedge legs for maximum capital efficiency.",
  Manual:
    "Only recommended for automated traders. All DEXs have separate balances and cross margin applies separately within each DEX.",
};

interface AccountTypeDialogProps {
  open: boolean;
  accountType: AccountType;
  onSelect: (type: AccountType) => void;
  onClose: () => void;
}

export function AccountTypeDialog({ open, accountType, onSelect, onClose }: AccountTypeDialogProps) {
  return (
    <Modal open={open} onClose={onClose} size="md" className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">Account Type</h3>
        <button type="button" onClick={onClose} className="cursor-pointer text-xs text-muted hover:text-ink">
          Esc
        </button>
      </div>
      <div className="flex max-h-[65vh] flex-col gap-2 overflow-y-auto">
        {(Object.keys(ACCOUNT_TYPE_INFO) as AccountType[]).map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => {
              onSelect(type);
              onClose();
            }}
            className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
              accountType === type
                ? "border-mint bg-mint/10"
                : "border-border bg-card hover:border-border-hover"
            }`}
          >
            <div className="text-xs font-bold text-ink">{type}</div>
            <div className="mt-1 text-[11px] leading-relaxed text-muted">
              {ACCOUNT_TYPE_INFO[type]}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}
