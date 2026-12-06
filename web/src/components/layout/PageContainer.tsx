import React from "react";

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
}

export function PageContainer({ children, className = "" }: PageContainerProps) {
  return (
    <div className="w-full p-2 sm:p-3">
      <div
        className={`mx-auto flex w-full max-w-360 flex-col gap-5 rounded-xl border border-border bg-panel px-4 py-5 text-ink sm:px-6 lg:px-8 ${className}`}
      >
        {children}
      </div>
    </div>
  );
}
