export function AgentDetailPanelSkeleton() {
  return (
    <div className="h-full w-full p-5 space-y-4 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-6 w-44 rounded bg-hover" />
        <div className="h-7 w-7 rounded bg-hover" />
      </div>
      <div className="h-24 w-full rounded-lg bg-card" />
      <div className="h-40 w-full rounded-lg bg-card" />
      <div className="h-10 w-full rounded-lg bg-hover" />
    </div>
  );
}
