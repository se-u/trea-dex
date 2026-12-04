import React, { useState } from "react";
import { Button, Tabs } from "../components/ui";
import { PlusIcon, ChevronRightIcon, SortIcon, TextWithArrows, TokenBadge } from "../components/ui/Icons";
import { AgentItem } from "../types";

interface AgentGridProps {
  loading?: boolean;
  agents: AgentItem[];
  communityAgents: AgentItem[];
  selectedAgent: AgentItem | null;
  onSelectAgent: (agent: AgentItem) => void;
  onBuildYourOwnClick: () => void;
}

function getAgentCardThemeClass(theme?: AgentItem["theme"]): string {
  switch (theme) {
    case "amber":
      return "border-amber-500/25 bg-gradient-to-br from-card to-amber-950/20 hover:border-amber-400/50";
    case "blue":
      return "border-blue-500/25 bg-gradient-to-br from-card to-blue-950/20 hover:border-blue-400/50";
    case "purple":
      return "border-purple-500/25 bg-gradient-to-br from-card to-purple-950/20 hover:border-purple-400/50";
    case "green":
      return "border-emerald-500/25 bg-gradient-to-br from-card to-emerald-950/20 hover:border-emerald-400/50";
    case "olive":
      return "border-lime-500/25 bg-gradient-to-br from-card to-lime-950/20 hover:border-lime-400/50";
    case "teal":
    default:
      return "border-border bg-gradient-to-br from-card to-mint/5 hover:border-mint/40";
  }
}

export function AgentGrid({
  loading = false,
  agents,
  communityAgents,
  selectedAgent,
  onSelectAgent,
  onBuildYourOwnClick,
}: AgentGridProps) {
  const [activeCategory, setActiveCategory] = useState<"treasol" | "community">("treasol");
  const [sortOrder, setSortOrder] = useState<"return" | "name">("name");

  const currentList = activeCategory === "community" ? communityAgents : agents;
  const sortedList = [...currentList].sort((a, b) => {
    if (sortOrder === "return") {
      return b.returnPercent - a.returnPercent;
    }
    return a.title.localeCompare(b.title);
  });

  return (
    <div className="flex flex-col gap-6">
      {loading && agents.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={`card-skel-${idx}`}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-4"
            >
              <div className="flex items-center">
                <span className="h-7 w-7 animate-pulse rounded-full bg-border" />
                <span className="-ml-1.5 h-7 w-7 animate-pulse rounded-full bg-border" />
              </div>
              <div className="flex flex-col gap-2">
                <span className="h-4 w-[68%] animate-pulse rounded bg-border" />
                <span className="h-3 w-[92%] animate-pulse rounded bg-border" />
                <span className="h-3 w-[74%] animate-pulse rounded bg-border" />
              </div>
            </div>
          ))}
        </div>
      ) : agents.length === 0 ? (
        <div className="rounded-2xl border border-border bg-panel p-6 text-center">
          <h3 className="text-[15px] font-semibold text-ink">No Active Strategies Deployed</h3>
          <p className="mt-1.5 text-[13px] text-muted">
            Describe an automated trading thesis in natural language in the sidebar
            or click &quot;Build your own&quot; below.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {agents.slice(0, 4).map((agent) => (
            <div
              key={agent.id}
              className={`group relative flex cursor-pointer flex-col justify-between gap-4 overflow-hidden rounded-2xl border p-4 transition-all duration-150 hover:bg-hover ${getAgentCardThemeClass(agent.theme)}`}
              onClick={() => onSelectAgent(agent)}
            >
              <div className="flex items-center">
                {agent.tokens.map((token, idx) => (
                  <div
                    key={idx}
                    className="-ml-1.5 h-7 w-7 overflow-hidden rounded-full border-2 border-card bg-panel first:ml-0"
                    style={{ zIndex: 10 - idx }}
                  >
                    <TokenBadge symbol={token} />
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                <h3 className="text-[15px] font-semibold tracking-tight text-ink">
                  <TextWithArrows text={agent.title} />
                </h3>
                <p className="line-clamp-2 text-[13px] leading-relaxed text-muted">
                  <TextWithArrows text={agent.description} />
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <Tabs
            variant="segmented"
            value={activeCategory}
            onChange={setActiveCategory}
            items={[
              { value: "treasol", label: "By Treasol" },
              { value: "community", label: "By Community" },
            ]}
          />

          <Button
            variant="secondary"
            size="sm"
            className="rounded-xl bg-panel text-muted hover:text-ink"
            onClick={() => setSortOrder(sortOrder === "return" ? "name" : "return")}
            title="Toggle sort order"
          >
            <SortIcon size={14} />
            <span>{sortOrder === "return" ? "Return" : "Name"} ▾</span>
          </Button>
        </div>

        <div className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border bg-panel">
          {loading && sortedList.length === 0
            ? Array.from({ length: 4 }).map((_, idx) => (
                <div key={`row-skel-${idx}`} className="flex items-center gap-3 px-4 py-3" aria-hidden="true">
                  <div className="shrink-0">
                    <span className="block h-8 w-8 animate-pulse rounded-full bg-border" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span
                      className={`h-3.5 animate-pulse rounded bg-border ${idx % 2 === 0 ? "w-[42%]" : "w-[52%]"}`}
                    />
                    <span className="h-3 w-[78%] animate-pulse rounded bg-border" />
                  </div>
                </div>
              ))
            : sortedList.map((agent) => {
            const isSelected = selectedAgent?.id === agent.id;
            return (
              <div
                key={agent.id}
                className={`flex cursor-pointer items-center gap-3 px-4 py-3 text-muted transition-colors ${
                  isSelected ? "bg-hover" : "hover:bg-card"
                }`}
                onClick={() => onSelectAgent(agent)}
              >
                <div className="shrink-0">
                  <div className="h-8 w-8 overflow-hidden rounded-full border border-border bg-card">
                    <TokenBadge symbol={agent.tokens[0] || "sol"} />
                  </div>
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="truncate text-[14px] font-medium text-ink">
                    <TextWithArrows text={agent.title} />
                  </div>
                  <div className="truncate text-[12px] text-muted">
                    <TextWithArrows text={agent.description} />
                  </div>
                </div>

                <ChevronRightIcon size={15} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
