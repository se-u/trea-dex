import React from "react";

interface CoinGeckoAttributionProps {
  prefix?: string;
  className?: string;
}

export function CoinGeckoAttribution({
  prefix = "Data provided by",
  className = "",
}: CoinGeckoAttributionProps) {
  return (
    <span className={`inline-flex items-center gap-1 text-[10.5px] leading-tight text-muted ${className}`.trim()}>
      <span>{prefix}</span>
      <a
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noreferrer"
        className="font-medium text-ink/90 underline decoration-border-hover underline-offset-2 transition-colors hover:text-mint"
      >
        CoinGecko
      </a>
    </span>
  );
}
