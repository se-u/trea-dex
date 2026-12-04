export function PmAmmOutcomeCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-panel p-4 space-y-3 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-4 w-20 rounded bg-hover" />
        <div className="h-4 w-16 rounded bg-hover" />
      </div>
      <div className="h-5 w-4/5 rounded bg-card" />
      <div className="grid grid-cols-2 gap-2 pt-2">
        <div className="h-9 rounded-lg bg-hover" />
        <div className="h-9 rounded-lg bg-hover" />
      </div>
    </div>
  );
}
