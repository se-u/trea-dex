export function TokenTradingChartSkeleton() {
  return (
    <div className="h-[360px] w-full rounded-lg border border-border bg-panel p-4 flex flex-col justify-between animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-5 w-36 rounded bg-hover" />
        <div className="flex gap-2">
          <div className="h-6 w-10 rounded bg-hover" />
          <div className="h-6 w-10 rounded bg-hover" />
          <div className="h-6 w-10 rounded bg-hover" />
        </div>
      </div>
      <div className="flex-1 my-4 rounded bg-card" />
      <div className="h-4 w-full rounded bg-hover" />
    </div>
  );
}
