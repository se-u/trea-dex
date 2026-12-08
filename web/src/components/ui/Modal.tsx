import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./Icons";
import { IconButton } from "./IconButton";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "2xl";

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-3xl",
  "2xl": "max-w-5xl",
};

export interface ModalProps extends React.ComponentPropsWithoutRef<"div"> {
  open: boolean;
  onClose: () => void;
  size?: ModalSize;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
  backdropBlur?: boolean;
}

export function Modal({
  open,
  onClose,
  size = "md",
  closeOnBackdrop = true,
  closeOnEsc = true,
  backdropBlur = true,
  className = "",
  children,
  ...rest
}: ModalProps) {
  useEffect(() => {
    if (!open || !closeOnEsc) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, closeOnEsc, onClose]);

  if (!open) return null;

  const content = (
    <div
      data-ui="modal"
      role="presentation"
      onClick={closeOnBackdrop ? onClose : undefined}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 ${
        backdropBlur ? "backdrop-blur-xs" : ""
      }`.trim()}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`w-full rounded-2xl border border-border bg-panel p-5 text-ink shadow-2xl ${SIZE_CLASSES[size]} ${className}`.trim()}
        {...rest}
      >
        {children}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
}

Modal.displayName = "Modal";

export interface ModalHeaderProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  onClose?: () => void;
  closeDisabled?: boolean;
  closeLabel?: string;
}

export function ModalHeader({
  title,
  subtitle,
  icon,
  onClose,
  closeDisabled = false,
  closeLabel = "Close dialog",
  className = "",
  ...rest
}: ModalHeaderProps) {
  return (
    <div
      data-ui="modal-header"
      className={`flex items-start justify-between gap-3 ${className}`.trim()}
      {...rest}
    >
      <div className="flex items-center gap-3 min-w-0">
        {icon ? <div className="shrink-0">{icon}</div> : null}
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {subtitle ? <div className="mt-0.5 text-[11px] text-muted">{subtitle}</div> : null}
        </div>
      </div>
      {onClose ? (
        <IconButton
          variant="bordered"
          size="md"
          label={closeLabel}
          onClick={onClose}
          disabled={closeDisabled}
        >
          <CloseIcon size={15} />
        </IconButton>
      ) : null}
    </div>
  );
}

ModalHeader.displayName = "ModalHeader";

export interface ModalBodyProps extends React.ComponentPropsWithoutRef<"div"> {}

export function ModalBody({ className = "", children, ...rest }: ModalBodyProps) {
  return (
    <div data-ui="modal-body" className={`mt-4 space-y-3 ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

ModalBody.displayName = "ModalBody";

export interface ModalFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function ModalFooter({ className = "", children, ...rest }: ModalFooterProps) {
  return (
    <div
      data-ui="modal-footer"
      className={`mt-4 flex items-center justify-end gap-2 pt-1 ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

ModalFooter.displayName = "ModalFooter";
