import React from "react";

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
}

export function PageContainer({ children, className = "" }: PageContainerProps) {
  return (
    <div
      className={`mx-auto flex w-full max-w-360 flex-col gap-5 px-4 py-6 text-ink sm:px-6 lg:px-8 ${className}`}
    >
      {children}
    </div>
  );
}
