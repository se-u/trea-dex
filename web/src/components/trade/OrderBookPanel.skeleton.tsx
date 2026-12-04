export function OrderBookPanelSkeleton() {
  return (
    <div className="w-full rounded-lg border border-border bg-panel p-3 space-y-2 animate-pulse">
      <div className="h-4 w-24 rounded bg-hover mb-3" />
      {Array.from({ length: 8 }).map((_, idx) => (
        <div key={idx} className="h-4 w-full rounded bg-card" />
      ))}
    </div>
  );
}
