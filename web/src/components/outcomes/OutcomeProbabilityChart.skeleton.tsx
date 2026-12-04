export function OutcomeProbabilityChartSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-panel p-5 space-y-4 animate-pulse">
      <div className="flex gap-4">
        <div className="h-4 w-20 rounded bg-hover" />
        <div className="h-4 w-20 rounded bg-hover" />
      </div>
      <div className="h-48 w-full rounded-lg bg-card" />
      <div className="flex items-center justify-between">
        <div className="h-4 w-40 rounded bg-hover" />
        <div className="h-4 w-28 rounded bg-hover" />
      </div>
    </div>
  );
}
