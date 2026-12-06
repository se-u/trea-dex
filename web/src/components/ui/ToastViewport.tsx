import { useState } from "react";
import { CloseIcon } from "./Icons";
import { useToastStore } from "../../store/useToastStore";
import { TradeMilestoneToast } from "./TradeMilestoneToast";

export function ToastViewport() {
  const { toasts, milestoneToasts, dismissToast } = useToastStore();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (toasts.length === 0 && milestoneToasts.length === 0) return null;

  const handleCopyError = (id: string, title: string, message?: string) => {
    const fullText = message ? `${title}: ${message}` : title;
    navigator.clipboard?.writeText(fullText);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1200);
  };

  return (
    <div className="fixed top-16 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {milestoneToasts.map((m) => (
        <TradeMilestoneToast
          key={m.id}
          title={m.title}
          steps={m.steps}
          onRetry={m.onRetry}
          onDismiss={() => dismissToast(m.id)}
        />
      ))}
      {toasts.map((toast) => {
        const isError = toast.variant === "error";
        return (
          <div
            key={toast.id}
            role="status"
            onClick={isError ? () => handleCopyError(toast.id, toast.title, toast.message) : undefined}
            title={isError ? "Click to copy full error message" : undefined}
            className={`pointer-events-auto flex items-start gap-3 px-3.5 py-2.5 rounded-xl bg-gradient-to-br from-[#20262a]/85 via-[#13181b]/82 to-[#090c0e]/90 backdrop-blur-xl shadow-[0_14px_38px_rgba(0,0,0,0.68),0_2px_10px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] ${
              isError ? "cursor-pointer hover:brightness-110 transition-all duration-150" : ""
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`text-xs font-semibold truncate ${
                    isError ? "text-red" : toast.variant === "success" ? "text-mint" : "text-ink"
                  }`}
                >
                  {toast.title}
                </div>
                {isError && copiedId === toast.id && (
                  <span className="text-[10px] font-medium text-mint shrink-0">Copied</span>
                )}
              </div>
              {toast.message && (
                <div className="text-xs text-muted line-clamp-2 mt-0.5">{toast.message}</div>
              )}
              {toast.explorerUrl && (
                <a
                  href={toast.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-block mt-1 text-mint hover:underline font-mono text-[11px]"
                >
                  View on Solana Explorer ↗
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dismissToast(toast.id);
              }}
              className="inline-flex items-center justify-center p-1 rounded-md text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer shrink-0"
              aria-label="Dismiss toast"
            >
              <CloseIcon size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
