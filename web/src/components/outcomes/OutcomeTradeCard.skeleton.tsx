export function OutcomeTradeCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-panel p-5 space-y-4 animate-pulse">
      <div className="flex justify-between">
        <div className="h-5 w-24 rounded bg-hover" />
        <div className="h-5 w-16 rounded bg-hover" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="h-9 rounded-lg bg-hover" />
        <div className="h-9 rounded-lg bg-hover" />
      </div>
      <div className="h-10 rounded-lg bg-card" />
      <div className="h-10 rounded-lg bg-card" />
      <div className="h-10 rounded-lg bg-hover" />
    </div>
  );
}
