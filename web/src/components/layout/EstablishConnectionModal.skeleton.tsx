export function EstablishConnectionModalSkeleton() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-panel p-5 space-y-4 animate-pulse">
        <div className="h-5 w-44 rounded bg-hover" />
        <div className="h-12 w-full rounded bg-card" />
        <div className="h-10 w-full rounded bg-hover" />
      </div>
    </div>
  );
}
