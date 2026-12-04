import { useEffect, useRef, useState } from "react";
import { BellIcon, CloseIcon } from "../ui/Icons";
import type { AppNotification } from "../../types";

interface NavbarNotificationsProps {
  notifications: AppNotification[];
  unreadCount: number;
  onMarkAllNotificationsRead?: () => void;
  toastNotification?: AppNotification | null;
  onDismissToast?: () => void;
}

export function NavbarNotifications({
  notifications,
  unreadCount,
  onMarkAllNotificationsRead,
  toastNotification,
  onDismissToast,
}: NavbarNotificationsProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [notifOpen]);

  return (
    <>
      <div className="relative" ref={notifRef}>
        <button
          type="button"
          className={`relative inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer ${
            notifOpen
              ? "bg-hover border-mint/50 text-ink"
              : "bg-card border-border text-muted hover:text-ink hover:bg-hover"
          }`}
          onClick={() => setNotifOpen((prev) => !prev)}
          title="Execution notifications"
          aria-label="Execution notifications"
        >
          <BellIcon size={17} />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red text-surface text-[10px] font-bold flex items-center justify-center leading-none">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        {notifOpen && (
          <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-panel border border-border shadow-2xl overflow-hidden z-50">
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border bg-card">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink">
                Notifications
              </span>
              {unreadCount > 0 && onMarkAllNotificationsRead && (
                <button
                  type="button"
                  className="text-xs text-mint hover:underline cursor-pointer"
                  onClick={onMarkAllNotificationsRead}
                >
                  Mark all read
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted">
                No cron executions or alerts yet.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-border">
                {notifications.slice(0, 20).map((n) => (
                  <div
                    key={n.id}
                    className={`px-3.5 py-2.5 text-xs transition-colors ${
                      n.isRead ? "bg-panel" : "bg-card/80"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-medium text-ink truncate">{n.title}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wide shrink-0 ${
                          n.status === "failed"
                            ? "bg-red/15 text-red border border-red/30"
                            : "bg-mint/15 text-mint border border-mint/30"
                        }`}
                      >
                        {n.status}
                      </span>
                    </div>
                    <div className="text-muted leading-relaxed mb-1.5">{n.message}</div>
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span className="font-mono">
                        {new Date(n.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </span>
                      {n.explorerUrl && (
                        <a
                          href={n.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-mint hover:underline font-mono text-[11px]"
                        >
                          Explorer ↗
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {toastNotification && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-3 max-w-sm px-3.5 py-2.5 rounded-xl bg-panel border shadow-2xl ${
            toastNotification.status === "failed" ? "border-red/50" : "border-mint/50"
          }`}
          role="status"
        >
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-ink truncate">{toastNotification.title}</div>
            <div className="text-xs text-muted line-clamp-2">{toastNotification.message}</div>
          </div>
          {toastNotification.explorerUrl && (
            <a
              href={toastNotification.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="text-mint hover:underline font-mono text-xs shrink-0"
            >
              Tx ↗
            </a>
          )}
          {onDismissToast && (
            <button
              type="button"
              className="inline-flex items-center justify-center p-1 rounded-md text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer shrink-0"
              onClick={onDismissToast}
              aria-label="Dismiss notification"
            >
              <CloseIcon size={13} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
