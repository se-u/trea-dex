import React from "react";

export interface InputProps extends Omit<React.ComponentPropsWithoutRef<"input">, "prefix"> {
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  error?: boolean | string;
  wrapperClassName?: string;
}

export function Input({
  prefix,
  suffix,
  error,
  className = "",
  wrapperClassName = "",
  ...rest
}: InputProps) {
  const hasError = Boolean(error);

  if (prefix || suffix) {
    return (
      <div
        data-ui="input"
        data-error={hasError ? "true" : undefined}
        className={`flex items-center gap-2 rounded-xl border bg-surface px-3 py-2 transition-colors ${
          hasError
            ? "border-red/60 focus-within:border-red"
            : "border-border focus-within:border-mint/60"
        } ${wrapperClassName}`.trim()}
      >
        {prefix ? <span className="shrink-0 text-xs text-muted">{prefix}</span> : null}
        <input
          className={`w-full min-w-0 bg-transparent text-xs text-ink placeholder:text-muted/60 outline-none disabled:cursor-not-allowed disabled:opacity-50 ${className}`.trim()}
          {...rest}
        />
        {suffix ? <span className="shrink-0 text-xs text-muted">{suffix}</span> : null}
      </div>
    );
  }

  return (
    <input
      data-ui="input"
      data-error={hasError ? "true" : undefined}
      className={`w-full rounded-lg border bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-muted/60 outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        hasError
          ? "border-red/60 focus:border-red"
          : "border-border focus:border-mint"
      } ${className}`.trim()}
      {...rest}
    />
  );
}

Input.displayName = "Input";
