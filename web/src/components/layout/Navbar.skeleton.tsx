export function NavbarSkeleton() {
  return (
    <header className="h-12 border-b border-border bg-panel px-4 flex items-center justify-between animate-pulse">
      <div className="flex items-center gap-6">
        <div className="h-5 w-24 rounded bg-hover" />
        <div className="hidden md:flex items-center gap-3">
          <div className="h-4 w-14 rounded bg-hover" />
          <div className="h-4 w-16 rounded bg-hover" />
          <div className="h-4 w-14 rounded bg-hover" />
          <div className="h-4 w-14 rounded bg-hover" />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="h-7 w-24 rounded-md bg-hover" />
        <div className="h-7 w-28 rounded-md bg-hover" />
      </div>
    </header>
  );
}
