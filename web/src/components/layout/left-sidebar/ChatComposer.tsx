import React, { useRef } from "react";
import { ThinkingOrb } from "thinking-orbs";
import { BorderBeam } from "border-beam";
import { MetalFx, useMetalBend } from "metal-fx";
import { ArrowUpIcon, SparklesIcon, RefreshIcon, BoltIcon } from "../../ui/Icons";
import { AiCreditBalance, ExecutionMode } from "../../../types";

interface ChatComposerProps {
  currentPrompt: string;
  onPromptChange: (val: string) => void;
  onSend: () => void;
  loading: boolean;
  selectedModel: string;
  onSelectModel?: (model: string) => void;
  executionMode: ExecutionMode;
  onChangeExecutionMode?: (mode: ExecutionMode) => void;
  creditsModalOpen: boolean;
  onToggleCreditsModal: () => void;
  creditBalance: AiCreditBalance | null;
  creditLoading: boolean;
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
  creditsModalOpen,
  onToggleCreditsModal,
  creditBalance,
  creditLoading,
  showClearChat,
  onClearChat,
}: ChatComposerProps) {
  const sendMetalRef = useRef<HTMLDivElement>(null);
  useMetalBend(sendMetalRef);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  return (
    <BorderBeam
      size="md"
      colorVariant="colorful"
      strength={0.7}
      theme="dark"
      borderRadius={14}
      className="w-full"
    >
      <div className="rounded-[14px] bg-card border border-border p-2.5 space-y-2">
        <textarea
          className="w-full bg-transparent text-xs text-ink placeholder:text-muted resize-none outline-none leading-relaxed"
          rows={2}
          placeholder="Ask Treasol or execute via MCP... (e.g. swap 5 dollar dari sol ke dusdc)"
          value={currentPrompt}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
        />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <div className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-panel border border-border text-[11px] text-ink">
              <SparklesIcon size={11} />
              <select
                className="bg-transparent text-[11px] text-ink outline-none cursor-pointer max-w-[115px] truncate"
                value={selectedModel}
                onChange={(e) => onSelectModel?.(e.target.value)}
                aria-label="Select AI model"
              >
                <option value="gpt-oss-120b" className="bg-panel text-ink">
                  GPT-OSS 120B (2 cr)
                </option>
                <option value="qwen-3.8-27b" className="bg-panel text-ink">
                  Qwen 3.8 27B (1 cr)
                </option>
                <option value="gemini-3-flash-preview" className="bg-panel text-ink">
                  Gemini 3 Flash (2 cr)
                </option>
                <option value="gemini-2.5-flash" className="bg-panel text-ink">
                  Gemini 2.5 Flash (2 cr)
                </option>
                <option value="gemini-2.5-flash-lite" className="bg-panel text-ink">
                  Gemini 2.5 Lite (1 cr)
                </option>
                <option value="deterministic-mcp" className="bg-panel text-ink">
                  Offline MCP (Free)
                </option>
              </select>
            </div>

            {onChangeExecutionMode && (
              <div
                className="inline-flex items-center rounded-md bg-panel border border-border p-0.5"
                role="group"
                aria-label="Execution permission mode"
              >
                <button
                  type="button"
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                    executionMode === "ask" ? "bg-card text-ink" : "text-muted hover:text-ink"
                  }`}
                  onClick={() => onChangeExecutionMode("ask")}
                  title="Ask mode: requires Approve click before trading"
                >
                  Ask
                </button>
                <button
                  type="button"
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                    executionMode === "auto"
                      ? "bg-mint/20 text-mint"
                      : "text-muted hover:text-ink"
                  }`}
                  onClick={() => onChangeExecutionMode("auto")}
                  title="Auto mode: executes within Security Settings limits"
                >
                  Auto
                </button>
              </div>
            )}

            <button
              type="button"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] transition-colors cursor-pointer ${
                creditsModalOpen
                  ? "bg-hover border-mint/60 text-mint"
                  : creditBalance && creditBalance.credits === 0
                    ? "bg-red/15 border-red/40 text-red"
                    : creditBalance && creditBalance.credits <= 3
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                      : "bg-panel border-border text-muted hover:text-ink"
              }`}
              onClick={onToggleCreditsModal}
              aria-expanded={creditsModalOpen}
              title={
                creditBalance
                  ? `AI Credits: ${creditBalance.credits} cr. Top up with SOL, dUSDC, or USDC.`
                  : "AI Credits"
              }
            >
              <span className="inline-flex items-center text-mint">
                <BoltIcon size={10} />
              </span>
              {creditLoading && !creditBalance ? (
                <span className="inline-block w-7 h-2.5 rounded bg-hover animate-pulse" />
              ) : (
                <span className="font-mono">
                  {creditBalance ? `${creditBalance.credits} cr` : "10 cr"}
                </span>
              )}
            </button>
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
            <MetalFx
              ref={sendMetalRef}
              preset="chromatic"
              variant="circle"
              theme="dark"
              innerShadow
              strength={currentPrompt.trim() || loading ? 0.95 : 0.4}
              paused={!currentPrompt.trim() && !loading}
              className="rounded-full"
            >
              <button
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-mint text-surface hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                onClick={onSend}
                disabled={!currentPrompt.trim() || loading}
                title={currentPrompt.trim() ? "Send to Treasol AI" : "Enter a message"}
                aria-label="Send message"
              >
                {loading ? (
                  <ThinkingOrb state="working" size={20} theme="dark" color="#e4e4e7" />
                ) : (
                  <ArrowUpIcon size={15} />
                )}
              </button>
            </MetalFx>
          </div>
        </div>
      </div>
    </BorderBeam>
  );
}
