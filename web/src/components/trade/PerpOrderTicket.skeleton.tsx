export function PerpOrderTicketSkeleton() {
  return (
    <div className="w-full rounded-lg border border-border bg-panel p-4 space-y-3 animate-pulse">
      <div className="grid grid-cols-2 gap-2">
        <div className="h-8 rounded bg-hover" />
        <div className="h-8 rounded bg-hover" />
      </div>
      <div className="h-10 w-full rounded bg-card" />
      <div className="h-10 w-full rounded bg-card" />
      <div className="h-10 w-full rounded bg-hover" />
    </div>
  );
}
