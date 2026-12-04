export function ActivityFeedListSkeleton() {
  return (
    <div className="space-y-2 animate-pulse">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="rounded-lg border border-border bg-panel p-3 flex items-center justify-between">
          <div className="space-y-1.5">
            <div className="h-4 w-40 rounded bg-hover" />
            <div className="h-3 w-24 rounded bg-card" />
          </div>
          <div className="h-6 w-16 rounded bg-hover" />
        </div>
      ))}
    </div>
  );
}
