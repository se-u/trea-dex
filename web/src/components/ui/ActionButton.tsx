import React from "react";
import { Button } from "./Button";

export type ActionButtonVariant = "warmGold" | "subtle";

interface ActionButtonProps extends React.ComponentPropsWithoutRef<"button"> {
  variant?: ActionButtonVariant;
}

/** Compatibility alias for Button during incremental migration. */
export function ActionButton({
  variant = "warmGold",
  className = "",
  ...rest
}: ActionButtonProps) {
  return (
    <Button
      variant={variant === "subtle" ? "secondary" : "warmGold"}
      size={variant === "subtle" ? "sm" : "pill"}
      className={className}
      {...rest}
    />
  );
}

ActionButton.displayName = "ActionButton";
