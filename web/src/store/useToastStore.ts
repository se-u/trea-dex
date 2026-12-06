import { create } from "zustand";
import type { TradeMilestone } from "../lib/tradeMilestones";

export type ToastVariant = "success" | "error" | "info";

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  variant: ToastVariant;
  explorerUrl?: string;
}

export interface MilestoneToastItem {
  id: string;
  title?: string;
  steps: TradeMilestone[];
  onRetry?: () => void;
}

const MILESTONE_AUTO_CLOSE_MS = 4500;
const milestoneTimers = new Map<string, ReturnType<typeof setTimeout>>();

interface ToastStoreState {
  toasts: ToastItem[];
  milestoneToasts: MilestoneToastItem[];
  upsertMilestoneToast: (id: string, steps: TradeMilestone[], onRetry?: () => void, title?: string) => void;
  showToast: (toast: Omit<ToastItem, "id"> & { durationMs?: number }) => string;
  dismissToast: (id: string) => void;
}

export const useToastStore = create<ToastStoreState>((set) => ({
  toasts: [],
  milestoneToasts: [],
  upsertMilestoneToast: (id, steps, onRetry, title) => {
    const pending = milestoneTimers.get(id);
    if (pending) {
      clearTimeout(pending);
      milestoneTimers.delete(id);
    }
    set((state) => {
      const existing = state.milestoneToasts.find((t) => t.id === id);
      const next: MilestoneToastItem = {
        id,
        title: title ?? existing?.title,
        steps,
        onRetry: onRetry ?? existing?.onRetry,
      };
      return {
        milestoneToasts: existing
          ? state.milestoneToasts.map((t) => (t.id === id ? next : t))
          : [...state.milestoneToasts, next],
      };
    });
    if (steps.length > 0 && steps.every((s) => s.status === "done")) {
      milestoneTimers.set(
        id,
        setTimeout(() => {
          milestoneTimers.delete(id);
          set((state) => ({ milestoneToasts: state.milestoneToasts.filter((t) => t.id !== id) }));
        }, MILESTONE_AUTO_CLOSE_MS)
      );
    }
  },
  showToast: ({ durationMs = 5000, ...toast }) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, ...toast }] }));
    if (durationMs > 0) {
      setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      }, durationMs);
    }
    return id;
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
      milestoneToasts: state.milestoneToasts.filter((t) => t.id !== id),
    })),
}));
