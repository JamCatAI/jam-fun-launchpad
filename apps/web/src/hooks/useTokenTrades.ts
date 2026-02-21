"use client";

import { useEffect, useRef, useState } from "react";
import { TradeRecord } from "@/lib/api";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:3001/ws";

export function useTokenTrades(mint: string | null) {
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!mint) return;

    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ action: "subscribe", mint }));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "trade" && data.trade) {
            setTrades((prev) => [data.trade, ...prev].slice(0, 200));
          }
          if (data.type === "history" && Array.isArray(data.trades)) {
            setTrades(data.trades);
          }
        } catch {
          // Ignore parse errors
        }
      };

      ws.onerror = () => {
        ws.close();
      };

      ws.onclose = () => {
        // Reconnect after 3s
        setTimeout(connect, 3_000);
      };
    };

    connect();

    return () => {
      wsRef.current?.close();
    };
  }, [mint]);

  return trades;
}
