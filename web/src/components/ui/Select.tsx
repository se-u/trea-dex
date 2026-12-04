import React from "react";

export interface SelectProps extends React.ComponentPropsWithoutRef<"select"> {
  error?: boolean | string;
}

export function Select({
  error,
  className = "",
  children,
  ...rest
}: SelectProps) {
  const hasError = Boolean(error);

  return (
    <select
      data-ui="select"
      data-error={hasError ? "true" : undefined}
      className={`cursor-pointer rounded-lg border bg-surface px-2.5 py-1.5 text-xs text-ink outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        hasError
          ? "border-red/60 focus:border-red"
          : "border-border focus:border-mint"
      } ${className}`.trim()}
      {...rest}
    >
      {children}
    </select>
  );
}

Select.displayName = "Select";
