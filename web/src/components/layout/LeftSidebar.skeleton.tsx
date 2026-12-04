export function LeftSidebarSkeleton() {
  return (
    <aside className="w-[340px] shrink-0 border-r border-border bg-panel p-3 flex flex-col justify-between animate-pulse">
      <div className="space-y-3">
        <div className="h-8 w-full rounded-md bg-hover" />
        <div className="h-20 w-full rounded-lg bg-card" />
        <div className="h-14 w-5/6 rounded-lg bg-card ml-auto" />
        <div className="h-24 w-full rounded-lg bg-card" />
      </div>
      <div className="h-20 w-full rounded-lg bg-card" />
    </aside>
  );
}
