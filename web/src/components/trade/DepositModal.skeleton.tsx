export function DepositModalSkeleton() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-panel p-6 space-y-4 animate-pulse">
        <div className="mx-auto h-10 w-10 rounded-full bg-hover" />
        <div className="mx-auto h-5 w-48 rounded bg-hover" />
        <div className="h-11 w-full rounded-xl bg-card" />
        <div className="h-11 w-full rounded-xl bg-card" />
        <div className="h-11 w-full rounded-xl bg-card" />
        <div className="h-11 w-full rounded-xl bg-hover" />
      </div>
    </div>
  );
}
