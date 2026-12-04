import React, { useEffect } from "react";

export type DrawerSide = "right" | "left";

export interface DrawerProps extends React.ComponentPropsWithoutRef<"div"> {
  open: boolean;
  onClose: () => void;
  side?: DrawerSide;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
}

export function Drawer({
  open,
  onClose,
  side = "right",
  closeOnBackdrop = true,
  closeOnEsc = true,
  className = "",
  children,
  ...rest
}: DrawerProps) {
  useEffect(() => {
    if (!open || !closeOnEsc) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, closeOnEsc, onClose]);

  if (!open) return null;

  const isRight = side === "right";

  return (
    <div
      data-ui="drawer"
      data-variant={side}
      role="presentation"
      onClick={closeOnBackdrop ? onClose : undefined}
      className={`fixed inset-0 z-50 flex bg-black/60 backdrop-blur-xs ${
        isRight ? "justify-end" : "justify-start"
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`h-full w-full max-w-[540px] overflow-y-auto bg-panel shadow-2xl ${
          isRight ? "border-l border-border" : "border-r border-border"
        } ${className}`.trim()}
        {...rest}
      >
        {children}
      </div>
    </div>
  );
}

Drawer.displayName = "Drawer";
