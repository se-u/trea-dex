export function PerpOrderHistoryCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-4 w-44 rounded bg-hover" />
        <div className="h-3 w-20 rounded bg-hover" />
      </div>
      <div className="h-4 w-3/4 rounded bg-panel" />
      <div className="h-4 w-2/3 rounded bg-panel" />
    </div>
  );
}
