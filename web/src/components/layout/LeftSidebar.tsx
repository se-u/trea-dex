import { RefObject, useRef, useState } from "react";
import { ChevronRightIcon } from "../ui/Icons";
import { FloatingApprovalDock, FloatingApprovalItem } from "./FloatingApprovalDock";
import {
  SidebarHeader,
  ChatHistoryDrawer,
  SidebarShortcutsBar,
  ChatMessageList,
  CreditsTopUpPopover,
  ChatComposer,
  buildPendingApprovals,
} from "./left-sidebar";
import {
  AiCreditBalance,
  CreditPurchaseRecord,
  PromptShortcut,
  StrategyPreview,
  ChatMessage,
  ChatSession,
  ExecutionMode,
  PendingTradeAction,
  SplBalances,
} from "../../types";
import { PanelImperativeHandle } from "react-resizable-panels";

export interface LeftSidebarProps {
  leftSidebarPanelRef: RefObject<PanelImperativeHandle | null>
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
  extraApprovals?: FloatingApprovalItem[];
  selectedModel?: string;
  onSelectModel?: (model: string) => void;
  creditBalance?: AiCreditBalance | null;
  creditLoading?: boolean;
  agentSolBalance?: number;
  agentSplBalances?: SplBalances | null;
  canUseMainWallet?: boolean;
  onPurchaseCredits?: (
    credits: number,
    paymentSource: "agent_wallet" | "main_wallet",
    paymentAsset?: "SOL" | "USDC" | "dUSDC"
  ) => Promise<{ purchase: CreditPurchaseRecord; credits: AiCreditBalance }>;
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
  extraApprovals = [],
  selectedModel = "gpt-oss-120b",
  onSelectModel,
  creditBalance = null,
  creditLoading = false,
  agentSolBalance = 0,
  agentSplBalances = null,
  canUseMainWallet = false,
  onPurchaseCredits,
  sessions = [],
  activeSessionId,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onToggleArchiveSession,
  onDeleteSession,
}: LeftSidebarProps) {
  const creditDockRef = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [creditsModalOpen, setCreditsModalOpen] = useState(false);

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

  const pendingApprovals = buildPendingApprovals({
    messages,
    extraApprovals,
    onApproveAction,
    onCancelAction,
    onConfirmStrategy,
    onCancelStrategy,
    onOpenStrategyDrawer,
  });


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

      <SidebarShortcutsBar
        shortcuts={shortcuts}
        onWhatCanDoClick={onWhatCanDoClick}
        onSelectShortcut={onSelectShortcut}
      />

      <ChatMessageList
        messages={messages}
        loading={loading}
        onDeployStrategy={onDeployStrategy}
        onOpenStrategyDrawer={onOpenStrategyDrawer}
      />

      <div className="relative p-3 border-t border-border shrink-0" ref={creditDockRef}>
        <CreditsTopUpPopover
          open={creditsModalOpen}
          onClose={() => setCreditsModalOpen(false)}
          containerRef={creditDockRef}
          creditBalance={creditBalance}
          agentSolBalance={agentSolBalance}
          agentSplBalances={agentSplBalances}
          canUseMainWallet={canUseMainWallet}
          onPurchaseCredits={onPurchaseCredits}
        />

        <FloatingApprovalDock items={pendingApprovals} globalBusy={loading} />

        <ChatComposer
          currentPrompt={currentPrompt}
          onPromptChange={onPromptChange}
          onSend={handleSend}
          loading={loading}
          selectedModel={selectedModel}
          onSelectModel={onSelectModel}
          executionMode={executionMode}
          onChangeExecutionMode={onChangeExecutionMode}
          creditsModalOpen={creditsModalOpen}
          onToggleCreditsModal={() => setCreditsModalOpen((prev) => !prev)}
          creditBalance={creditBalance}
          creditLoading={creditLoading}
          showClearChat={messages.length > 1}
          onClearChat={onClearChat}
        />
      </div>
    </aside>
  );
}

export const LeftSidebar = Object.assign(LeftSidebarBase, {
  Header: SidebarHeader,
  HistoryDrawer: ChatHistoryDrawer,
  ShortcutsBar: SidebarShortcutsBar,
  MessageList: ChatMessageList,
  CreditsPopover: CreditsTopUpPopover,
  Composer: ChatComposer,
});
