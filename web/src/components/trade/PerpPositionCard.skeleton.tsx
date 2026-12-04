export function PerpPositionCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 space-y-3 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-5 w-40 rounded bg-hover" />
        <div className="h-4 w-16 rounded bg-hover" />
      </div>
      <div className="flex items-center justify-between">
        <div className="h-6 w-20 rounded bg-hover" />
        <div className="h-6 w-20 rounded bg-hover" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="h-8 rounded bg-panel" />
        <div className="h-8 rounded bg-panel" />
        <div className="h-8 rounded bg-panel" />
      </div>
      <div className="grid grid-cols-3 gap-2 pt-1">
        <div className="h-8 rounded bg-hover" />
        <div className="h-8 rounded bg-hover" />
        <div className="h-8 rounded bg-hover" />
      </div>
    </div>
  );
}
