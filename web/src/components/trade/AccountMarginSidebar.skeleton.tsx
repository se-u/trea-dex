export function AccountMarginSidebarSkeleton() {
  return (
    <div className="w-full rounded-lg border border-border bg-panel p-4 space-y-3 animate-pulse">
      <div className="h-4 w-32 rounded bg-hover" />
      <div className="h-8 w-full rounded bg-card" />
      <div className="h-4 w-24 rounded bg-hover" />
      <div className="h-16 w-full rounded bg-card" />
    </div>
  );
}
