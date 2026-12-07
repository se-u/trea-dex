import { Separator } from "react-resizable-panels";

interface ResizeHandleProps {
  orientation?: "horizontal" | "vertical";
  className?: string;
}

/** Thin terminal-styled drag handle between resizable panels. */
export function ResizeHandle({
  orientation = "horizontal",
  className = "",
}: ResizeHandleProps) {
  const isHorizontal = orientation === "horizontal";
  return (
    <Separator
      data-ui="resize-handle"
      className={`group relative flex shrink-0 items-center justify-center bg-transparent transition-colors hover:bg-mint/60 focus:outline-none data-[resize-handle-active]:bg-mint ${
        isHorizontal ? "w-[3px] cursor-col-resize" : "h-[3px] cursor-row-resize"
      } ${className}`.trim()}
    >
      <div
        className={`rounded-full bg-handle transition-colors group-hover:bg-mint ${
          isHorizontal ? "h-6 w-[1px]" : "h-[1px] w-6"
        }`}
      />
    </Separator>
  );
}

ResizeHandle.displayName = "ResizeHandle";
