export function UnifiedAccountSummarySkeleton() {
  return (
    <div className="w-full rounded-lg border border-border bg-panel p-4 grid grid-cols-2 md:grid-cols-4 gap-3 animate-pulse">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="space-y-2">
          <div className="h-3 w-20 rounded bg-hover" />
          <div className="h-6 w-28 rounded bg-card" />
        </div>
      ))}
    </div>
  );
}
