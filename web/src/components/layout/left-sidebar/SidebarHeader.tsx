import { MenuIcon, PlusIcon, ChevronLeftIcon } from "../../ui/Icons";

interface SidebarHeaderProps {
  title?: string;
  historyOpen: boolean;
  onOpenHistory: () => void;
  onNewSession?: () => void;
}

export function SidebarHeader({
  title,
  historyOpen,
  onOpenHistory,
  onNewSession,
}: SidebarHeaderProps) {
  return (
    <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border bg-panel shrink-0">
      <button
        type="button"
        className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border transition-colors cursor-pointer shrink-0 ${
          historyOpen
            ? "bg-mint text-surface border-mint"
            : "bg-card border-border text-muted hover:text-ink hover:bg-hover"
        }`}
        onClick={onOpenHistory}
        title="Saved Chat History"
        aria-label="Open chat history"
      >
        <MenuIcon size={14} />
      </button>

      <span className="flex-1 min-w-0 truncate text-xs font-medium text-ink" title={title || " "}>
        {title || "New Chat"}
      </span>

      {onNewSession && (
        <button
          type="button"
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border bg-card text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer shrink-0"
          onClick={onNewSession}
          title="New Chat"
          aria-label="New chat"
        >
          <PlusIcon size={13} />
        </button>
      )}
    </div>
  );
}
