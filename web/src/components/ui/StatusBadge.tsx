import { Badge, type BadgeProps, type BadgeVariant } from "./Badge";

export type StatusBadgeVariant = BadgeVariant;

/** Compatibility alias for Badge during incremental migration. */
export function StatusBadge(props: BadgeProps) {
  return <Badge {...props} />;
}

StatusBadge.displayName = "StatusBadge";
