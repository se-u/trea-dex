import { RefObject, useState } from "react";
import {
  SidebarHeader,
  ChatHistoryDrawer,
  SidebarShortcutsBar,
  ChatMessageList,
  ChatComposer,
} from "./left-sidebar";
import {
  PromptShortcut,
  StrategyPreview,
  ChatMessage,
  ChatSession,
  ExecutionMode,
  PendingTradeAction,
  WeeklyTokenUsage,
} from "../../types";
import { PanelImperativeHandle } from "react-resizable-panels";
import { ConnectWalletPrompt } from "../ui";
import { useTradingSessionGate } from "../../hooks/useTradingSessionGate";

export interface LeftSidebarProps {
  leftSidebarPanelRef: RefObject<PanelImperativeHandle | null>;
  walletConnected?: boolean;
  shortcuts: PromptShortcut[];
  currentPrompt: string;
  onPromptChange: (val: string) => void;
  onSubmitPrompt?: () => void;
  onSubmitMessage?: (msg: string) => void;
  onSelectShortcut: (shortcut: PromptShortcut) => void;
  onWhatCanDoClick: () => void;
  loading: boolean;
  strategyPreview?: StrategyPreview | null;
  messages?: ChatMessage[];
  onClearChat?: () => void;
  onDeployStrategy?: (strategy: StrategyPreview) => void;
  onOpenStrategyDrawer?: (
    strategy: StrategyPreview,
    messageId: string,
    status?: "pending" | "confirmed" | "cancelled"
  ) => void;
  onConfirmStrategy?: (messageId: string, strategy: StrategyPreview) => void;
  onCancelStrategy?: (messageId: string) => void;
  onApproveAction?: (messageId: string, action: PendingTradeAction) => void;
  onCancelAction?: (messageId: string, actionId: string) => void;
  executionMode?: ExecutionMode;
  onChangeExecutionMode?: (mode: ExecutionMode) => void;
  selectedModel?: string;
  onSelectModel?: (model: string) => void;
  tokenUsage?: WeeklyTokenUsage | null;
  tokenUsageLoading?: boolean;
  sessions?: ChatSession[];
  activeSessionId?: string;
  onSelectSession?: (sessionId: string) => void;
  onNewSession?: () => void;
  onRenameSession?: (sessionId: string, title: string) => void;
  onToggleArchiveSession?: (sessionId: string) => void;
  onDeleteSession?: (sessionId: string) => void;
}

function LeftSidebarBase({
  leftSidebarPanelRef,
  walletConnected = false,
  shortcuts,
  currentPrompt,
  onPromptChange,
  onSubmitPrompt,
  onSubmitMessage,
  onSelectShortcut,
  onWhatCanDoClick,
  loading,
  messages = [],
  onClearChat,
  onDeployStrategy,
  onOpenStrategyDrawer,
  onConfirmStrategy,
  onCancelStrategy,
  onApproveAction,
  onCancelAction,
  executionMode = "ask",
  onChangeExecutionMode,
  selectedModel = "gpt-oss-120b",
  onSelectModel,
  tokenUsage = null,
  tokenUsageLoading = false,
  sessions = [],
  activeSessionId,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onToggleArchiveSession,
  onDeleteSession,
}: LeftSidebarProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const { openConnectWallet } = useTradingSessionGate();

  const handleSend = () => {
    const trimmed = currentPrompt.trim();
    if (!trimmed || loading) return;

    if (onSubmitMessage) {
      onSubmitMessage(trimmed);
    } else if (onSubmitPrompt) {
      onSubmitPrompt();
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  if (leftSidebarPanelRef.current?.isCollapsed()) {
    return (
     <></>
    );
  }
  return (
    <aside className="relative flex flex-col w-full h-full min-h-0 bg-panel border-r border-border shrink-0">
      <SidebarHeader
        title={activeSession?.title}
        historyOpen={historyOpen}
        onOpenHistory={() => setHistoryOpen(true)}
        onNewSession={
          onNewSession
            ? () => {
                onNewSession();
                setHistoryOpen(false);
              }
            : undefined
        }
      />

      {historyOpen && (
        <ChatHistoryDrawer
          sessions={sessions}
          activeSessionId={activeSessionId}
          onClose={() => setHistoryOpen(false)}
          onSelectSession={onSelectSession}
          onNewSession={onNewSession}
          onRenameSession={onRenameSession}
          onToggleArchiveSession={onToggleArchiveSession}
          onDeleteSession={onDeleteSession}
        />
      )}

      {!walletConnected ? (
        <div className="flex-1 min-h-0 flex items-center justify-center px-4">
          <ConnectWalletPrompt onConnectWallet={openConnectWallet} className="py-8" />
        </div>
      ) : (
        <>
          <SidebarShortcutsBar
            shortcuts={shortcuts}
            onWhatCanDoClick={onWhatCanDoClick}
            onSelectShortcut={onSelectShortcut}
          />

          <ChatMessageList
            messages={messages}
            loading={loading}
            shortcuts={shortcuts}
            onSelectShortcut={onSelectShortcut}
            onDeployStrategy={onDeployStrategy}
            onOpenStrategyDrawer={onOpenStrategyDrawer}
          />

          <div className="relative p-3 border-t border-border shrink-0">
            <ChatComposer
              currentPrompt={currentPrompt}
              onPromptChange={onPromptChange}
              onSend={handleSend}
              loading={loading}
              selectedModel={selectedModel}
              onSelectModel={onSelectModel}
              executionMode={executionMode}
              onChangeExecutionMode={onChangeExecutionMode}
              tokenUsage={tokenUsage}
              tokenUsageLoading={tokenUsageLoading}
              showClearChat={messages.length > 1}
              onClearChat={onClearChat}
            />
          </div>
        </>
      )}
    </aside>
  );
}

export const LeftSidebar = Object.assign(LeftSidebarBase, {
  Header: SidebarHeader,
  HistoryDrawer: ChatHistoryDrawer,
  ShortcutsBar: SidebarShortcutsBar,
  MessageList: ChatMessageList,
  Composer: ChatComposer,
});
