import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  ColorType,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type UTCTimestamp,
} from "lightweight-charts";
import type { OpenPositionDetail } from "../../types";
import type { OrderBookRow } from "./OrderBookPanel";

export interface TokenChartCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ChartTradeBubble {
  id: string;
  kind: "long" | "short" | "swap" | "close";
  label: string;
  title: string;
  timestamp: string;
  price: number;
  sizeUsd: number;
  sizeAsset?: number;
  asset: string;
  leverage?: number;
  venue: string;
  pnlUsd?: number;
  pnlPercent?: number;
  isOpenPosition?: boolean;
  statusLabel?: string;
  subtitle?: string;
  marginUsd?: number;
  liquidationPrice?: number | null;
}

interface PositionedBubble {
  bubble: ChartTradeBubble;
  x: number;
  y: number;
  snappedTime: number;
  clampedEdge: boolean;
}

interface TokenTradingChartProps {
  symbol: string;
  candles: TokenChartCandle[];
  interval: string;
  onChangeInterval: (iv: string) => void;
  bubbles: ChartTradeBubble[];
  openPositions: OpenPositionDetail[];
  liveMarkPrice: number;
  loading?: boolean;
  highlightedId?: string | null;
  onSelectBubble?: (bubble: ChartTradeBubble) => void;
  asks?: OrderBookRow[];
  bids?: OrderBookRow[];
}

const INTERVALS = ["1m", "5m", "15m", "1h", "4h"] as const;

type BubbleFilter = "all" | "long" | "short" | "swap";

function formatPrice(val: number): string {
  if (!Number.isFinite(val)) return "$0.00";
  const decimals = val >= 100 ? 2 : val >= 1 ? 3 : 6;
  return `$${val.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function TokenTradingChart({
  symbol,
  candles,
  interval,
  onChangeInterval,
  bubbles,
  openPositions,
  liveMarkPrice,
  loading = false,
  highlightedId,
  onSelectBubble,
  asks = [],
  bids = [],
}: TokenTradingChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const depthContainerRef = useRef<HTMLDivElement>(null);
  const [depthSize, setDepthSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 360,
  });
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const fittedKeyRef = useRef<string>("");
  const candlesRef = useRef<TokenChartCandle[]>(candles);
  candlesRef.current = candles;

  const [bubbleFilter, setBubbleFilter] = useState<BubbleFilter>("all");
  const [chartView, setChartView] = useState<"price" | "depth">("price");
  const [depthHover, setDepthHover] = useState<{
    side: "bid" | "ask";
    price: number;
    total: number;
    xPct: number;
    yPct: number;
  } | null>(null);
  const [hoveredCandle, setHoveredCandle] = useState<TokenChartCandle | null>(null);
  const [hoveredBubbleId, setHoveredBubbleId] = useState<string | null>(null);
  const [positionedBubbles, setPositionedBubbles] = useState<PositionedBubble[]>([]);
  const [chartSize, setChartSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 410,
  });

  const visibleBubbles = useMemo(() => {
    if (bubbleFilter === "all") return bubbles;
    return bubbles.filter((b) => {
      if (bubbleFilter === "swap") return b.kind === "swap";
      return b.kind === bubbleFilter;
    });
  }, [bubbles, bubbleFilter]);

  const counts = useMemo(() => {
    return {
      all: bubbles.length,
      long: bubbles.filter((b) => b.kind === "long").length,
      short: bubbles.filter((b) => b.kind === "short").length,
      swap: bubbles.filter((b) => b.kind === "swap").length,
    };
  }, [bubbles]);

  const recalcPositions = useCallback(() => {
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    const el = containerRef.current;
    if (!chart || !series || !el || candles.length === 0) {
      setPositionedBubbles([]);
      return;
    }

    const width = el.clientWidth;
    const height = el.clientHeight;
    setChartSize({ width, height });

    const candleTimes = candles.map((c) => c.time);
    const minCandleTime = candleTimes[0];
    const maxCandleTime = candleTimes[candleTimes.length - 1];

    const rawPlaced: PositionedBubble[] = [];

    for (const bubble of visibleBubbles) {
      const parsedMs = Date.parse(bubble.timestamp);
      const targetSec = Number.isFinite(parsedMs) ? Math.floor(parsedMs / 1000) : maxCandleTime;

      let bestTime = candleTimes[0];
      let bestDiff = Math.abs(targetSec - bestTime);
      for (let i = 1; i < candleTimes.length; i++) {
        const diff = Math.abs(targetSec - candleTimes[i]);
        if (diff <= bestDiff) {
          bestDiff = diff;
          bestTime = candleTimes[i];
        }
      }

      const clampedEdge = targetSec < minCandleTime;
      const xCoord = chart.timeScale().timeToCoordinate(bestTime as UTCTimestamp);
      if (xCoord === null || xCoord < 6 || xCoord > width - 64) continue;

      const targetPrice = bubble.price > 0 ? bubble.price : liveMarkPrice;
      const yCoord = series.priceToCoordinate(targetPrice);
      if (yCoord === null) continue;

      const clampedX = Math.max(20, Math.min(width - 68, xCoord));
      const clampedY = Math.max(24, Math.min(height - 36, yCoord));

      rawPlaced.push({
        bubble,
        x: clampedX,
        y: clampedY,
        snappedTime: bestTime,
        clampedEdge,
      });
    }

    // Offset colliding bubbles so every marker remains clickable & hoverable
    const adjusted: PositionedBubble[] = [];
    for (const item of rawPlaced) {
      let x = item.x;
      let y = item.y;
      let step = 0;
      while (
        step < 8 &&
        adjusted.some((other) => Math.hypot(other.x - x, other.y - y) < 24)
      ) {
        step += 1;
        const angle = (step * Math.PI) / 3;
        x = Math.max(24, Math.min(width - 72, item.x + Math.cos(angle) * 24));
        y = Math.max(24, Math.min(height - 36, item.y + Math.sin(angle) * 20));
      }
      adjusted.push({ ...item, x, y });
    }

    setPositionedBubbles(adjusted);
  }, [candles, visibleBubbles, liveMarkPrice]);

  const recalcRef = useRef(recalcPositions);
  recalcRef.current = recalcPositions;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth || 780,
      height: el.clientHeight || 440,
      layout: {
        background: { type: ColorType.Solid, color: "#0b0c10" },
        textColor: "#9ca3af",
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.04)" },
        horzLines: { color: "rgba(255, 255, 255, 0.05)" },
      },
      crosshair: {
        vertLine: {
          color: "rgba(148, 163, 184, 0.35)",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1f2430",
        },
        horzLine: {
          color: "rgba(148, 163, 184, 0.35)",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1f2430",
        },
      },
      rightPriceScale: {
        borderColor: "#232630",
        scaleMargins: { top: 0.12, bottom: 0.2 },
      },
      timeScale: {
        borderColor: "#232630",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
      },
    });

    const cSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#2dd4bf",
      downColor: "#f43f5e",
      borderUpColor: "#2dd4bf",
      borderDownColor: "#f43f5e",
      wickUpColor: "#2dd4bf",
      wickDownColor: "#f43f5e",
    });

    const vSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      color: "rgba(45, 212, 191, 0.25)",
    });
    vSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = cSeries;
    volumeSeriesRef.current = vSeries;

    const handleRangeChange = () => {
      requestAnimationFrame(() => recalcRef.current());
    };
    const handleCrosshair = (param: any) => {
      if (!param?.time || !param?.seriesData) {
        setHoveredCandle(null);
        return;
      }
      const ohlc = param.seriesData.get(cSeries);
      if (ohlc && typeof ohlc.open === "number") {
        const matchVol = candlesRef.current.find((c) => c.time === Number(param.time))?.volume;
        setHoveredCandle({
          time: Number(param.time),
          open: ohlc.open,
          high: ohlc.high,
          low: ohlc.low,
          close: ohlc.close,
          volume: matchVol,
        });
      }
    };

    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);
    chart.subscribeCrosshairMove(handleCrosshair);

    const ro = new ResizeObserver(() => {
      if (!containerRef.current || !chartRef.current) return;
      chartRef.current.applyOptions({
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight || 440,
      });
      requestAnimationFrame(() => recalcRef.current());
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      priceLinesRef.current = [];
      fittedKeyRef.current = "";
    };
  }, []);

  // Apply candle/volume series updates; fitContent ONLY once per (symbol, interval) so user scroll/hover never resets
  useEffect(() => {
    const chart = chartRef.current;
    const cSeries = candleSeriesRef.current;
    const vSeries = volumeSeriesRef.current;
    if (!chart || !cSeries || !vSeries || candles.length === 0) return;

    cSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );
    vSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume ?? 0,
        color: c.close >= c.open ? "rgba(45, 212, 191, 0.24)" : "rgba(244, 63, 94, 0.24)",
      }))
    );

    const key = `${symbol}:${interval}`;
    if (fittedKeyRef.current !== key) {
      fittedKeyRef.current = key;
      chart.timeScale().fitContent();
    }

    const frame = requestAnimationFrame(() => recalcRef.current());
    return () => cancelAnimationFrame(frame);
  }, [candles, symbol, interval]);

  // Apply open position price lines independently without touching chart scroll position
  useEffect(() => {
    const cSeries = candleSeriesRef.current;
    if (!cSeries) return;

    for (const line of priceLinesRef.current) {
      cSeries.removePriceLine(line);
    }
    priceLinesRef.current = [];

    for (const pos of openPositions) {
      if (pos.entryPrice > 0) {
        const isShort = pos.side.toLowerCase() === "short";
        priceLinesRef.current.push(
          cSeries.createPriceLine({
            price: pos.entryPrice,
            color: isShort ? "#fb7185" : "#2dd4bf",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${pos.side.toUpperCase()} ${pos.leverage}x Entry`,
          })
        );
      }
      if (pos.liquidationPrice && pos.liquidationPrice > 0 && liveMarkPrice > 0) {
        const dist = Math.abs(pos.liquidationPrice - liveMarkPrice) / liveMarkPrice;
        if (dist < 0.45) {
          priceLinesRef.current.push(
            cSeries.createPriceLine({
              price: pos.liquidationPrice,
              color: "#f59e0b",
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: "Liq Price",
            })
          );
        }
      }
    }
  }, [openPositions, liveMarkPrice]);

  // Recalculate bubble overlay coordinates when bubble filters or visible dataset update
  useEffect(() => {
    const frame = requestAnimationFrame(() => recalcPositions());
    return () => cancelAnimationFrame(frame);
  }, [recalcPositions]);

  const activeCandle = hoveredCandle || (candles.length > 0 ? candles[candles.length - 1] : null);
  const activeCandleBull = activeCandle ? activeCandle.close >= activeCandle.open : true;
  const activeBubbleItem = positionedBubbles.find((p) => p.bubble.id === hoveredBubbleId) || null;

  useEffect(() => {
    if (chartView !== "depth") return;
    const el = depthContainerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setDepthSize({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chartView]);

  const depthData = useMemo(() => {
    const sortedBids = [...bids].sort((a, b) => a.price - b.price);
    const sortedAsks = [...asks].sort((a, b) => a.price - b.price);
    const bestBid = sortedBids.length > 0 ? sortedBids[sortedBids.length - 1].price : 0;
    const bestAsk = sortedAsks.length > 0 ? sortedAsks[0].price : 0;
    const midPrice =
      bestBid > 0 && bestAsk > 0
        ? (bestBid + bestAsk) / 2
        : liveMarkPrice || bestBid || bestAsk;
    const rawMin = sortedBids[0]?.price ?? midPrice * 0.99;
    const rawMax = sortedAsks[sortedAsks.length - 1]?.price ?? midPrice * 1.01;
    const halfBand = Math.max(midPrice - rawMin, rawMax - midPrice, midPrice * 0.002);
    const minPrice = midPrice - halfBand;
    const maxPrice = midPrice + halfBand;
    const rawMaxTotal = Math.max(
      sortedBids[0]?.total ?? 0,
      sortedAsks[sortedAsks.length - 1]?.total ?? 0,
      1
    );
    const maxTotal = Math.ceil(rawMaxTotal * 1.15);
    return { sortedBids, sortedAsks, bestBid, bestAsk, midPrice, minPrice, maxPrice, maxTotal };
  }, [bids, asks, liveMarkPrice]);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl">
      <div className="relative flex-1 h-full w-full overflow-hidden rounded-xl bg-[#0b1416]">
        <div ref={containerRef} className={chartView === "price" ? "h-full w-full" : "hidden"} />

        {chartView === "depth" && (() => {
          const { sortedBids, sortedAsks, bestBid, bestAsk, midPrice, minPrice, maxPrice, maxTotal } = depthData;
          const W = Math.max(320, depthSize.width);
          const H = Math.max(200, depthSize.height);
          const PAD_L = 16;
          const PAD_R = 54;
          const PAD_T = 46;
          const PAD_B = 26;
          const plotW = W - PAD_L - PAD_R;
          const plotH = H - PAD_T - PAD_B;
          const span = Math.max(maxPrice - minPrice, 1e-6);
          const toX = (p: number) => PAD_L + ((p - minPrice) / span) * plotW;
          const toY = (t: number) => PAD_T + plotH - (t / maxTotal) * plotH;
          const baseY = PAD_T + plotH;

          const buildStepPath = (pts: OrderBookRow[]) => {
            if (pts.length === 0) return { line: "", area: "" };
            const coords = pts.map((r) => ({ x: toX(r.price), y: toY(r.total) }));
            let line = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
            for (let i = 1; i < coords.length; i++) {
              line += ` H ${coords[i].x.toFixed(1)} V ${coords[i].y.toFixed(1)}`;
            }
            const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;
            return { line, area };
          };

          const bidPaths = buildStepPath(sortedBids);
          const askPaths = buildStepPath(sortedAsks);
          const midX = toX(midPrice);
          const yTicks = [0.25, 0.5, 0.75, 1];
          const xTicks = [minPrice, (minPrice + midPrice) / 2, midPrice, (midPrice + maxPrice) / 2, maxPrice];

          return (
            <div ref={depthContainerRef} className="relative h-full w-full select-none">
              {sortedBids.length === 0 && sortedAsks.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-muted">
                  Waiting for order book depth...
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-full w-full"
                  onMouseLeave={() => setDepthHover(null)}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * W;
                    const priceAtCursor = minPrice + ((relX - PAD_L) / plotW) * span;
                    const isBid = priceAtCursor <= midPrice;
                    const pool = isBid ? sortedBids : sortedAsks;
                    if (pool.length === 0) return;
                    let closest = pool[0];
                    let bestDist = Math.abs(pool[0].price - priceAtCursor);
                    for (const row of pool) {
                      const d = Math.abs(row.price - priceAtCursor);
                      if (d < bestDist) {
                        bestDist = d;
                        closest = row;
                      }
                    }
                    setDepthHover({
                      side: isBid ? "bid" : "ask",
                      price: closest.price,
                      total: closest.total,
                      xPct: (toX(closest.price) / W) * 100,
                      yPct: (toY(closest.total) / H) * 100,
                    });
                  }}
                >
                  <defs>
                    <linearGradient id="depthBidGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0.03" />
                    </linearGradient>
                    <linearGradient id="depthAskGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.03" />
                    </linearGradient>
                  </defs>

                  {yTicks.map((ratio) => {
                    const y = toY(maxTotal * ratio);
                    return (
                      <g key={ratio}>
                        <line x1={PAD_L} y1={y} x2={W - PAD_R} y2={y} stroke="#1a2c30" strokeWidth="1" />
                        <text x={W - PAD_R + 6} y={y + 3} fill="#7d9296" fontSize="10" fontFamily="monospace">
                          {(maxTotal * ratio).toFixed(1)}
                        </text>
                      </g>
                    );
                  })}

                  <line
                    x1={midX}
                    y1={PAD_T}
                    x2={midX}
                    y2={baseY}
                    stroke="#475569"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />

                  {bidPaths.area && <path d={bidPaths.area} fill="url(#depthBidGrad)" />}
                  {bidPaths.line && <path d={bidPaths.line} fill="none" stroke="#2dd4bf" strokeWidth="2" />}

                  {askPaths.area && <path d={askPaths.area} fill="url(#depthAskGrad)" />}
                  {askPaths.line && <path d={askPaths.line} fill="none" stroke="#f43f5e" strokeWidth="2" />}

                  {xTicks.map((p, idx) => (
                    <text
                      key={idx}
                      x={toX(p)}
                      y={H - 8}
                      textAnchor="middle"
                      fill="#7d9296"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {formatPrice(p)}
                    </text>
                  ))}

                  {bestBid > 0 && bestAsk > 0 && (
                    <text x={midX} y={PAD_T + 12} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                      Mid {formatPrice(midPrice)}
                    </text>
                  )}
                </svg>
              )}

              {depthHover && (
                <div
                  className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-panel/95 px-2.5 py-1.5 font-mono text-[10.5px] shadow-xl backdrop-blur-sm"
                  style={{ left: `${depthHover.xPct}%`, top: `${Math.max(18, depthHover.yPct - 3)}%` }}
                >
                  <div className={depthHover.side === "bid" ? "font-semibold text-[#2dd4bf]" : "font-semibold text-[#f43f5e]"}>
                    {depthHover.side === "bid" ? "Bid" : "Ask"} {formatPrice(depthHover.price)}
                  </div>
                  <div className="text-muted">
                    Depth: <span className="text-ink">{depthHover.total.toFixed(2)}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        <div className="pointer-events-none absolute left-0 top-0 z-10 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-panel px-2.5 py-1 backdrop-blur-[2px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {chartView === "price" ? (
              <>
                <div
                  className="pointer-events-auto flex items-center gap-0.5"
                  role="group"
                  aria-label="Chart timeframe"
                >
                  {INTERVALS.map((iv) => {
                    const active = interval === iv;
                    return (
                      <button
                        key={iv}
                        type="button"
                        onClick={() => onChangeInterval(iv)}
                        className={`cursor-pointer rounded px-1.5 py-0.5 text-xs font-semibold transition-colors ${
                          active
                            ? "text-[#50d2c1]"
                            : "text-[#7d9296] hover:bg-[#162629] hover:text-[#e6f1f2]"
                        }`}
                      >
                        {iv}
                      </button>
                    );
                  })}
                </div>
                {activeCandle && (
                  <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px]">
                    <span className="text-[#7d9296]">
                      O{" "}
                      <span className={activeCandleBull ? "text-[#50d2c1]" : "text-[#ed7088]"}>
                        {formatPrice(activeCandle.open)}
                      </span>
                    </span>
                    <span className="text-[#7d9296]">
                      H{" "}
                      <span className={activeCandleBull ? "text-[#50d2c1]" : "text-[#ed7088]"}>
                        {formatPrice(activeCandle.high)}
                      </span>
                    </span>
                    <span className="text-[#7d9296]">
                      L{" "}
                      <span className={activeCandleBull ? "text-[#50d2c1]" : "text-[#ed7088]"}>
                        {formatPrice(activeCandle.low)}
                      </span>
                    </span>
                    <span className="text-[#7d9296]">
                      C{" "}
                      <span className={activeCandleBull ? "text-[#50d2c1]" : "text-[#ed7088]"}>
                        {formatPrice(activeCandle.close)}
                      </span>
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center gap-3 font-mono text-[11px]">
                <span className="text-[#7d9296]">
                  Best Bid{" "}
                  <span className="text-[#2dd4bf]">
                    {depthData.bestBid > 0 ? formatPrice(depthData.bestBid) : "-"}
                  </span>
                </span>
                <span className="text-[#7d9296]">
                  Best Ask{" "}
                  <span className="text-[#f43f5e]">
                    {depthData.bestAsk > 0 ? formatPrice(depthData.bestAsk) : "-"}
                  </span>
                </span>
              </div>
            )}
          </div>

          <div
            className="pointer-events-auto ml-auto flex items-center gap-0.5 rounded-md border border-border bg-surface p-0.5"
            role="group"
            aria-label="Chart view mode"
          >
            {(["price", "depth"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setChartView(mode)}
                className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-semibold capitalize transition-colors ${
                  chartView === mode
                    ? "bg-[#162629] text-[#50d2c1]"
                    : "text-[#7d9296] hover:text-[#e6f1f2]"
                }`}
              >
                {mode === "price" ? "Price" : "Depth"}
              </button>
            ))}
          </div>
        </div>
        {loading && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-end bg-[#0b1416]/90 p-6" aria-label={`Loading ${symbol} chart`}>
            <div className="flex h-48 w-full items-end gap-2">
              {[42, 58, 52, 68, 62, 75, 70, 82, 66, 78, 86, 72, 64, 79, 88].map((h, idx) => (
                <span
                  key={idx}
                  className="flex-1 animate-pulse rounded-t bg-[#1e2f33]"
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 z-20" aria-label="Trade position bubbles">
          {positionedBubbles.map((item) => {
            const { bubble, x, y } = item;
            const isHovered = hoveredBubbleId === bubble.id || highlightedId === bubble.id;
            const kindCls =
              bubble.kind === "long"
                ? "border-[#50d2c1] bg-[#132929] text-[#50d2c1]"
                : bubble.kind === "short"
                ? "border-[#ed7088] bg-[#2a151b] text-[#ed7088]"
                : "border-[#7d9296] bg-[#121d20] text-[#e6f1f2]";
            return (
              <button
                key={bubble.id}
                type="button"
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-md transition-transform ${kindCls} ${
                  bubble.isOpenPosition ? "ring-2 ring-[#50d2c1]/30" : ""
                } ${isHovered ? "z-30 scale-110" : "z-10"}`}
                style={{ left: `${x}px`, top: `${y}px` }}
                onMouseEnter={() => setHoveredBubbleId(bubble.id)}
                onMouseLeave={() => setHoveredBubbleId((cur) => (cur === bubble.id ? null : cur))}
                onFocus={() => setHoveredBubbleId(bubble.id)}
                onBlur={() => setHoveredBubbleId((cur) => (cur === bubble.id ? null : cur))}
                onClick={() => onSelectBubble?.(bubble)}
                aria-label={`${bubble.title} at ${formatPrice(bubble.price)}`}
              >
                <span>{bubble.label}</span>
              </button>
            );
          })}

          {activeBubbleItem && (() => {
            const { bubble, x, y, clampedEdge } = activeBubbleItem;
            const openBelow = y < 145;
            const alignRight = x > chartSize.width - 260;
            const alignLeft = x < 140;
            const pnlVal = bubble.pnlUsd ?? 0;
            const hasPnl = bubble.pnlUsd !== undefined && (bubble.isOpenPosition || pnlVal !== 0);
            const isProfit = pnlVal >= 0;

            const posTransform = `${
              alignRight ? "-translate-x-full" : alignLeft ? "translate-x-0" : "-translate-x-1/2"
            } ${openBelow ? "translate-y-4" : "-translate-y-[calc(100%+16px)]"}`;

            const badgeCls =
              bubble.kind === "long"
                ? "bg-[#50d2c1]/15 text-[#50d2c1]"
                : bubble.kind === "short"
                ? "bg-[#ed7088]/15 text-[#ed7088]"
                : "bg-[#1e2f33] text-[#e6f1f2]";

            return (
              <div
                className={`pointer-events-none absolute z-40 w-64 rounded-xl border border-[#1e2f33] bg-[#0f1a1c]/95 p-3 shadow-xl backdrop-blur-sm ${posTransform}`}
                style={{ left: `${x}px`, top: `${y}px` }}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${badgeCls}`}>{bubble.title}</span>
                  <span className="text-[10.5px] text-[#7d9296]">{bubble.venue}</span>
                </div>

                <div className="flex flex-col gap-1 font-mono text-[11px]">
                  <div className="flex items-center justify-between text-[#7d9296]">
                    <span>{bubble.isOpenPosition ? "Entry Price" : "Fill Price"}</span>
                    <b className="text-[#e6f1f2]">{formatPrice(bubble.price)}</b>
                  </div>
                  <div className="flex items-center justify-between text-[#7d9296]">
                    <span>{bubble.kind === "swap" ? "Value / Size" : "Collateral"}</span>
                    <b className="text-[#e6f1f2]">
                      ${bubble.sizeUsd.toFixed(2)}
                      {bubble.leverage && bubble.leverage > 1 ? ` (${bubble.leverage}x)` : ""}
                    </b>
                  </div>
                  {bubble.sizeAsset !== undefined && bubble.sizeAsset > 0 && (
                    <div className="flex items-center justify-between text-[#7d9296]">
                      <span>Quantity</span>
                      <b className="text-[#e6f1f2]">{bubble.sizeAsset} {bubble.asset}</b>
                    </div>
                  )}
                  {hasPnl && (
                    <div className="flex items-center justify-between text-[#7d9296]">
                      <span>{bubble.isOpenPosition ? "Unrealized PnL" : "Realized PnL"}</span>
                      <b className={isProfit ? "text-[#50d2c1]" : "text-[#ed7088]"}>
                        {isProfit ? "+" : "-"}${Math.abs(pnlVal).toFixed(2)}
                        {bubble.pnlPercent !== undefined
                          ? ` (${bubble.pnlPercent >= 0 ? "+" : ""}${bubble.pnlPercent.toFixed(2)}%)`
                          : ""}
                      </b>
                    </div>
                  )}
                  {bubble.liquidationPrice && bubble.liquidationPrice > 0 && (
                    <div className="flex items-center justify-between text-[#7d9296]">
                      <span>Liq. Price</span>
                      <b className="text-amber-400">{formatPrice(bubble.liquidationPrice)}</b>
                    </div>
                  )}
                </div>

                {bubble.subtitle && (
                  <div className="mt-2 border-t border-[#1e2f33] pt-1.5 text-[10.5px] text-[#7d9296]">{bubble.subtitle}</div>
                )}

                <div className="mt-2 flex items-center justify-between border-t border-[#1e2f33] pt-1.5 font-mono text-[10px] text-[#7d9296]">
                  <span>
                    {new Date(bubble.timestamp).toLocaleString()}
                    {clampedEdge ? " · pinned left" : ""}
                  </span>
                  {bubble.statusLabel && <span className="text-[#e6f1f2]">{bubble.statusLabel}</span>}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
