import React from "react";

export interface SectionHeaderProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  eyebrow?: string;
  title: React.ReactNode;
  description?: string;
  rightSlot?: React.ReactNode;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  rightSlot,
  className = "",
  ...rest
}: SectionHeaderProps) {
  return (
    <div
      data-ui="section-header"
      className={`flex flex-wrap items-start justify-between gap-4 ${className}`.trim()}
      {...rest}
    >
      <div>
        {eyebrow ? (
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-mint">
            {eyebrow}
          </div>
        ) : null}
        <h1 className="mt-1 text-xl font-bold tracking-tight text-ink sm:text-2xl">
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {rightSlot ? <div className="flex items-center gap-2">{rightSlot}</div> : null}
    </div>
  );
}

SectionHeader.displayName = "SectionHeader";
