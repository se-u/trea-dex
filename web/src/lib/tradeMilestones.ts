export type MilestoneStatus = "pending" | "active" | "done" | "error";

export interface TradeMilestone {
  id: string;
  label: string;
  status: MilestoneStatus;
  txSignature?: string;
  error?: string;
}

export function makeMilestones(labels: string[]): TradeMilestone[] {
  return labels.map((label, i) => ({ id: `step-${i}`, label, status: i === 0 ? "active" : "pending" }));
}

export function patchMilestone(
  steps: TradeMilestone[],
  index: number,
  patch: Partial<TradeMilestone>,
  activateNext = false
): TradeMilestone[] {
  const next = steps.map((s, i) => (i === index ? { ...s, ...patch } : s));
  if (activateNext && patch.status === "done" && next[index + 1]?.status === "pending") {
    next[index + 1] = { ...next[index + 1], status: "active" };
  }
  return next;
}
