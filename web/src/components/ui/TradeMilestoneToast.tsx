import type { TradeMilestone } from "../../lib/tradeMilestones";

interface TradeMilestoneToastProps {
  title?: string;
  steps: TradeMilestone[];
  onRetry?: () => void;
  onDismiss: () => void;
  clusterParam?: string;
}

const ACCENT = "#50d2c1";
const OK = "#3ecf8e";
const ERR = "#ef5350";

function StepIcon({ status }: { status: TradeMilestone["status"] }) {
  if (status === "active") {
    return (
      <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-label="In progress">
        <circle cx="12" cy="12" r="9" stroke="#1e2f33" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "done") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke={OK} strokeWidth="3" aria-label="Done">
        <circle cx="12" cy="12" r="10" fill={OK} fillOpacity="0.15" stroke="none" />
        <path d="m7 12.5 3.2 3.2L17 9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "error") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke={ERR} strokeWidth="3" aria-label="Failed">
        <circle cx="12" cy="12" r="10" fill={ERR} fillOpacity="0.15" stroke="none" />
        <path d="m8.5 8.5 7 7m0-7-7 7" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-label="Pending">
      <circle cx="12" cy="12" r="8" stroke="#1e2f33" strokeWidth="2.5" />
    </svg>
  );
}

export function TradeMilestoneToast({
  title = "Trade Progress",
  steps,
  onRetry,
  onDismiss,
  clusterParam = "mainnet-beta",
}: TradeMilestoneToastProps) {
  const failed = steps.find((s) => s.status === "error");

  return (
    <div
      role="status"
      className="pointer-events-auto rounded-xl bg-gradient-to-br from-[#20262a]/85 via-[#13181b]/82 to-[#090c0e]/90 px-4 py-3 backdrop-blur-xl shadow-[0_14px_38px_rgba(0,0,0,0.68),0_2px_10px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)]"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wide" style={{ color: ACCENT }}>
          {title}
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss trade progress"
          className="cursor-pointer text-muted hover:text-ink"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <ol className="flex flex-col">
        {steps.map((step, i) => (
          <li key={step.id} className="flex gap-3">
            <div className="flex flex-col items-center">
              <StepIcon status={step.status} />
              {i < steps.length - 1 && (
                <span
                  className="my-0.5 w-px flex-1"
                  style={{ backgroundColor: step.status === "done" ? OK : "#1e2f33", minHeight: 14 }}
                />
              )}
            </div>
            <div className="min-w-0 flex-1 pb-2">
              <div
                className="text-xs font-medium"
                style={{
                  color: step.status === "active" ? ACCENT : step.status === "error" ? ERR : step.status === "pending" ? "#6b8186" : "#d6e4e6",
                }}
              >
                {step.label}
              </div>
              {step.status === "done" && step.txSignature && (
                <a
                  href={`https://explorer.solana.com/tx/${step.txSignature}?cluster=${clusterParam}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[10.5px] hover:underline"
                  style={{ color: ACCENT }}
                >
                  {step.txSignature.slice(0, 8)}...{step.txSignature.slice(-6)} ↗
                </a>
              )}
              {step.status === "error" && step.error && (
                <div className="mt-0.5 line-clamp-3 break-words text-[11px]" style={{ color: ERR }}>
                  {step.error}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {failed && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 w-full cursor-pointer rounded-lg border border-[#1e2f33] px-3 py-1.5 text-[11px] font-semibold hover:bg-[#1e2f33]"
          style={{ color: ACCENT }}
        >
          Retry
        </button>
      )}
    </div>
  );
}
