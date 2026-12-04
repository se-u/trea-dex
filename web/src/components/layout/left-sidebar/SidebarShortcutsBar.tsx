import { MetalFx } from "metal-fx";
import { SparklesIcon, TokenBadge, TextWithArrows } from "../../ui/Icons";
import { PromptShortcut } from "../../../types";

interface SidebarShortcutsBarProps {
  shortcuts: PromptShortcut[];
  onWhatCanDoClick: () => void;
  onSelectShortcut: (shortcut: PromptShortcut) => void;
}

export function SidebarShortcutsBar({
  shortcuts,
  onWhatCanDoClick,
  onSelectShortcut,
}: SidebarShortcutsBarProps) {
  return (
    <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border overflow-x-auto shrink-0">
      <MetalFx preset="chromatic" theme="dark" strength={0.95} className="inline-flex shrink-0">
        <button
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-card border border-mint/40 text-[11px] font-medium text-mint hover:bg-hover transition-colors cursor-pointer whitespace-nowrap"
          onClick={onWhatCanDoClick}
        >
          <SparklesIcon size={12} />
          <span>What can Treasol do?</span>
        </button>
      </MetalFx>
      {shortcuts.slice(0, 4).map((sc) => (
        <button
          key={sc.id}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-card border border-border text-[11px] font-medium text-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer whitespace-nowrap shrink-0"
          onClick={() => onSelectShortcut(sc)}
          title={sc.prompt}
        >
          <div className="inline-flex items-center justify-center shrink-0">
            <TokenBadge symbol={sc.iconType} />
          </div>
          <span>
            <TextWithArrows text={sc.label.split("(")[0].trim()} />
          </span>
        </button>
      ))}
    </div>
  );
}
