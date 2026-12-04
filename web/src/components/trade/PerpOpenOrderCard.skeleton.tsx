export function PerpOpenOrderCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 space-y-3 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-4 w-48 rounded bg-hover" />
        <div className="h-7 w-16 rounded bg-hover" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="h-8 rounded bg-panel" />
        <div className="h-8 rounded bg-panel" />
        <div className="h-8 rounded bg-panel" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="h-8 rounded bg-panel" />
        <div className="h-8 rounded bg-panel" />
        <div className="h-8 rounded bg-panel" />
      </div>
    </div>
  );
}
