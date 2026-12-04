export function PositionsOrdersTableSkeleton() {
  return (
    <div className="w-full rounded-lg border border-border bg-panel p-4 space-y-2 animate-pulse">
      <div className="flex gap-4 mb-3">
        <div className="h-5 w-20 rounded bg-hover" />
        <div className="h-5 w-24 rounded bg-hover" />
        <div className="h-5 w-20 rounded bg-hover" />
      </div>
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="h-8 w-full rounded bg-card" />
      ))}
    </div>
  );
}
