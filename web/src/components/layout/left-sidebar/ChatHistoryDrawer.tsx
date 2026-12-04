import { useState } from "react";
import {
  PlusIcon,
  MoreHorizontalIcon,
  CloseIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ArchiveIcon,
} from "../../ui/Icons";
import { ChatSession } from "../../../types";

interface ChatHistoryDrawerProps {
  sessions: ChatSession[];
  activeSessionId?: string;
  onClose: () => void;
  onSelectSession?: (sessionId: string) => void;
  onNewSession?: () => void;
  onRenameSession?: (sessionId: string, title: string) => void;
  onToggleArchiveSession?: (sessionId: string) => void;
  onDeleteSession?: (sessionId: string) => void;
}

export function ChatHistoryDrawer({
  sessions,
  activeSessionId,
  onClose,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onToggleArchiveSession,
  onDeleteSession,
}: ChatHistoryDrawerProps) {
  const [showArchived, setShowArchived] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const activeSessions = sessions.filter((s) => !s.archived);
  const archivedSessions = sessions.filter((s) => s.archived);
  const visibleSessions = showArchived ? archivedSessions : activeSessions;

  const commitRename = (sessionId: string) => {
    const cleaned = renameDraft.trim();
    if (cleaned && onRenameSession) {
      onRenameSession(sessionId, cleaned);
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col bg-panel"
      role="dialog"
      aria-label="Chat history drawer"
    >
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-border bg-card shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {showArchived && (
            <button
              type="button"
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border bg-panel text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
              onClick={() => {
                setShowArchived(false);
                setMenuOpenId(null);
              }}
              title="Back to chats"
              aria-label="Back to chats"
            >
              <ChevronLeftIcon size={14} />
            </button>
          )}  

          {!showArchived && (
          <button
            type="button"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border bg-panel text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
            onClick={onClose}
            title="Close drawer"
            aria-label="Close chat history"
          >
            <CloseIcon size={13} />
          </button>)}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!showArchived && onNewSession && (
            <button
              type="button"
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border bg-panel text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
              onClick={() => {
                onNewSession();
                onClose();
              }}
              title="New Chat"
              aria-label="New chat"
            >
              <PlusIcon size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {visibleSessions.length === 0 ? (
          <div className="px-3 py-10 text-center text-xs text-muted">
            {showArchived ? "No archived chats." : "No saved chats yet."}
          </div>
        ) : (
          visibleSessions.map((sess) => {
            const isSelected = sess.id === activeSessionId;
            return (
              <div
                key={sess.id}
                className={`relative flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                  isSelected
                    ? "bg-card border-mint/50 text-ink"
                    : "bg-transparent border-transparent hover:bg-hover text-muted hover:text-ink"
                }`}
                onClick={() => {
                  if (renamingId === sess.id) return;
                  onSelectSession?.(sess.id);
                  onClose();
                }}
              >
                {renamingId === sess.id ? (
                  <input
                    type="text"
                    className="flex-1 min-w-0 px-2 py-1 rounded bg-surface border border-mint/60 text-xs text-ink outline-none"
                    value={renameDraft}
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => commitRename(sess.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename(sess.id);
                      if (e.key === "Escape") {
                        setRenamingId(null);
                        setRenameDraft("");
                      }
                    }}
                  />
                ) : (
                  <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate text-ink">{sess.title}</span>
                    <span className="text-[10px] text-muted font-mono shrink-0">
                      {new Date(sess.updatedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                )}

                <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-muted hover:text-ink hover:bg-card transition-colors cursor-pointer"
                    onClick={() => setMenuOpenId(menuOpenId === sess.id ? null : sess.id)}
                    title="Chat options"
                    aria-label="Chat options"
                  >
                    <MoreHorizontalIcon size={14} />
                  </button>

                  {menuOpenId === sess.id && (
                    <div className="absolute right-0 mt-1 w-32 rounded-lg bg-card border border-border shadow-xl p-1 z-40">
                      <button
                        type="button"
                        className="w-full text-left px-2.5 py-1.5 rounded text-xs text-ink hover:bg-hover cursor-pointer"
                        onClick={() => {
                          setRenamingId(sess.id);
                          setRenameDraft(sess.title);
                          setMenuOpenId(null);
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="w-full text-left px-2.5 py-1.5 rounded text-xs text-ink hover:bg-hover cursor-pointer"
                        onClick={() => {
                          onToggleArchiveSession?.(sess.id);
                          setMenuOpenId(null);
                        }}
                      >
                        {sess.archived ? "Unarchive" : "Archive"}
                      </button>
                      <button
                        type="button"
                        className="w-full text-left px-2.5 py-1.5 rounded text-xs text-red hover:bg-red/10 cursor-pointer"
                        onClick={() => {
                          onDeleteSession?.(sess.id);
                          setMenuOpenId(null);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="p-2 border-t border-border bg-panel shrink-0">
        {showArchived ? (
          <button
            type="button"
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-card border border-border text-xs text-ink hover:bg-hover transition-colors cursor-pointer"
            onClick={() => {
              setShowArchived(false);
              setMenuOpenId(null);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <ChevronLeftIcon size={14} />
              <span>Back to All Chats</span>
            </span>
            <span className="text-[11px] font-mono text-muted">{activeSessions.length}</span>
          </button>
        ) : (
          <button
            type="button"
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-card border border-border text-xs text-ink hover:bg-hover transition-colors cursor-pointer"
            onClick={() => {
              setShowArchived(true);
              setMenuOpenId(null);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <ArchiveIcon size={14} />
              <span>Archive</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span className="text-[11px] font-mono">{archivedSessions.length}</span>
              <ChevronRightIcon size={13} />
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
