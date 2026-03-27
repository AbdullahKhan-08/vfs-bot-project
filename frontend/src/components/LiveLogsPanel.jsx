import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";

const socket = io("http://localhost:4000", {
  path: "/socket.io",
  autoConnect: false
});

export default function LiveLogsPanel() {
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    socket.connect();

    socket.on("connect", () => {
      console.log("Connected to bot logs socket");
    });

    socket.on("bot-log", (payload) => {
      setLogs((prev) => {
        const next = [...prev, payload];
        if (next.length > 200) next.shift();
        return next;
      });
    });

    socket.on("disconnect", () => {
      console.log("Disconnected from bot logs socket");
    });

    return () => {
      socket.off("bot-log");
      socket.disconnect();
    };
  }, []);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 flex flex-col h-80">
      <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between">
        <h2 className="text-sm font-medium text-slate-100">Live Logs</h2>
        <span className="text-xs text-slate-500">
          Last {logs.length} events
        </span>
      </div>
      <div className="flex-1 overflow-y-auto text-xs font-mono bg-slate-950/60 live-logs-panel">
        <ul className="space-y-0.5 px-3 py-2">
          {logs.map((log, idx) => (
            <li key={idx} className="text-slate-300">
              <span className="text-slate-500 mr-1">
                [{log.timestamp || new Date().toISOString()}]
              </span>
              <span className="text-sky-300 mr-1">
                {log.level?.toUpperCase() || "INFO"}
              </span>
              <span>{log.message || String(log)}</span>
            </li>
          ))}
          {logs.length === 0 && (
            <li className="text-slate-500">Waiting for bot activity...</li>
          )}
        </ul>
      </div>
    </div>
  );
}

