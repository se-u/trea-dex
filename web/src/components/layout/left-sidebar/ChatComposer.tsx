import React from "react";
import { ThinkingOrb } from "thinking-orbs";
import { ArrowUpIcon, SparklesIcon, RefreshIcon, BoltIcon } from "../../ui/Icons";
import { Select } from "../../ui";
import { ExecutionMode, WeeklyTokenUsage } from "../../../types";

function formatCompactTokens(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(n);
}

interface ChatComposerProps {
  currentPrompt: string;
  onPromptChange: (val: string) => void;
  onSend: () => void;
  loading: boolean;
  selectedModel: string;
  onSelectModel?: (model: string) => void;
  executionMode: ExecutionMode;
  onChangeExecutionMode?: (mode: ExecutionMode) => void;
  tokenUsage: WeeklyTokenUsage | null;
  tokenUsageLoading: boolean;
  showClearChat: boolean;
  onClearChat?: () => void;
}

export function ChatComposer({
  currentPrompt,
  onPromptChange,
  onSend,
  loading,
  selectedModel,
  onSelectModel,
  executionMode,
  onChangeExecutionMode,
  tokenUsage,
  tokenUsageLoading,
  showClearChat,
  onClearChat,
}: ChatComposerProps) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  return (
    <div className="w-full rounded-[14px] bg-transparent border border-border-hover shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] focus-within:border-mint/60 transition-colors p-2.5 space-y-2">
        <textarea
          className="w-full bg-transparent text-xs text-ink placeholder:text-muted resize-none outline-none leading-relaxed"
          rows={2}
          placeholder="Ask Treasol about markets, risk, or strategies..."
          value={currentPrompt}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
        />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <Select
              aria-label="Select AI model"
              value={selectedModel}
              onChange={(val) => onSelectModel?.(val)}
              size="sm"
              icon={<SparklesIcon size={11} />}
              menuMinWidth={190}
              options={[
                { value: "gpt-oss-120b", label: "GPT-OSS 120B (Cerebras)" },
                { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
                { value: "gemini-2.5-flash-lite", label: "Gemini 2.5 Lite" },
                { value: "deterministic-mcp", label: "Offline MCP (0 tok)" },
              ]}
              className="max-w-[140px] bg-panel py-1 text-[11px]"
            />

            {onChangeExecutionMode && (
              <span
                className="inline-flex items-center rounded-md bg-panel border border-border px-2 py-1 text-[10px] font-medium text-muted cursor-not-allowed opacity-75"
                title="Order execution from AI chat is not available yet — use the Trade terminal"
              >
                Order Exec: Not available yet
              </span>
            )}

            {(() => {
              const used = tokenUsage?.tokensUsed ?? 0;
              const limit = tokenUsage?.tokenLimit ?? 100_000;
              const ratio = limit > 0 ? used / limit : 0;
              const isExhausted = Boolean(tokenUsage?.limitReached || ratio >= 1);
              const isHigh = !isExhausted && ratio >= 0.8;
              return (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-mono ${
                    isExhausted
                      ? "bg-red/15 border-red/40 text-red"
                      : isHigh
                        ? "bg-amber/15 border-amber/40 text-amber"
                        : "bg-panel border-border text-muted"
                  }`}
                  title={
                    tokenUsage
                      ? `Weekly AI Token Usage: ${used.toLocaleString()} / ${limit.toLocaleString()} tokens (resets Monday UTC). Offline MCP uses 0 tokens.`
                      : "Weekly AI Token Quota: 100k tokens/week per wallet (resets Monday UTC)."
                  }
                >
                  <span className="inline-flex items-center text-mint">
                    <BoltIcon size={10} />
                  </span>
                  {tokenUsageLoading && !tokenUsage ? (
                    <span className="inline-block w-12 h-2.5 rounded bg-hover animate-pulse" />
                  ) : (
                    <span>
                      {formatCompactTokens(used)} / {formatCompactTokens(limit)}
                    </span>
                  )}
                </span>
              );
            })()}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {showClearChat && onClearChat && (
              <button
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border bg-panel text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                onClick={onClearChat}
                title="Clear chat history"
                type="button"
              >
                <RefreshIcon size={13} />
              </button>
            )}
            <button
              className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-mint text-surface hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
              onClick={onSend}
              disabled={!currentPrompt.trim() || loading}
              title={currentPrompt.trim() ? "Send to Treasol AI" : "Enter a message"}
              aria-label="Send message"
            >
              {loading ? (
                <ThinkingOrb state="working" size={20} theme="dark" color="var(--text-primary)" />
              ) : (
                <ArrowUpIcon size={15} />
              )}
            </button>
          </div>
        </div>
      </div>
  );
}
