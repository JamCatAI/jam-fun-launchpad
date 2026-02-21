"use client";

import { useEffect, useRef } from "react";
import type { CandleRecord } from "@/lib/api";

interface PriceChartProps {
  candles: CandleRecord[];
  height?: number;
}

export function PriceChart({ candles, height = 300 }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current || candles.length === 0) return;

    let chart: ReturnType<typeof import("lightweight-charts").createChart> | null = null;

    const init = async () => {
      const { createChart, ColorType } = await import("lightweight-charts");

      chart = createChart(containerRef.current!, {
        layout: {
          background: { type: ColorType.Solid, color: "#0a0a0a" },
          textColor: "#666666",
        },
        grid: {
          vertLines: { color: "#1a1a1a" },
          horzLines: { color: "#1a1a1a" },
        },
        crosshair: {
          mode: 1,
        },
        width: containerRef.current!.clientWidth,
        height,
        timeScale: {
          borderColor: "#2a2a2a",
        },
        rightPriceScale: {
          borderColor: "#2a2a2a",
        },
      });

      const candleSeries = chart.addCandlestickSeries({
        upColor: "#00ff88",
        downColor: "#ff4444",
        borderVisible: false,
        wickUpColor: "#00ff88",
        wickDownColor: "#ff4444",
      });

      const data = candles
        .map((c) => ({
          time: (Number(c.openTime) as unknown) as import("lightweight-charts").UTCTimestamp,
          open: Number(c.open) / 1e18,
          high: Number(c.high) / 1e18,
          low: Number(c.low) / 1e18,
          close: Number(c.close) / 1e18,
        }))
        .sort((a, b) => (a.time as number) - (b.time as number));

      candleSeries.setData(data);
      chart.timeScale().fitContent();
    };

    init().catch(console.error);

    const handleResize = () => {
      if (chart && containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart?.remove();
    };
  }, [candles, height]);

  if (candles.length === 0) {
    return (
      <div
        className="flex items-center justify-center bg-jam-bg border border-jam-border rounded-lg text-jam-muted text-sm"
        style={{ height }}
      >
        No price data yet
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="w-full rounded-lg overflow-hidden"
      style={{ height }}
    />
  );
}
