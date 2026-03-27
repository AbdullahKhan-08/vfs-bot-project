import React, { useEffect, useState, useRef } from "react";
import { io } from "socket.io-client";
import api from "../apiClient";

const socket = io("http://localhost:4000", {
  path: "/socket.io",
  autoConnect: true,
  transports: ["websocket", "polling"],
});

export default function Logs() {
  const [logs, setLogs] = useState([]);
  const [filterText, setFilterText] = useState("");
  const [filterLevel, setFilterLevel] = useState("ALL");
  const bottomRef = useRef(null);

  useEffect(() => {
    document.title = "Logs - VFS Automation";
    // Load existing logs on mount
    api.get("/logs").then((res) => {
      const raw = res.data?.logs || [];
      setLogs(raw.map((l) => parseLine(l.message)));
    }).catch(() => {});

    // Live tail via socket
    socket.on("bot-log", (entry) => {
      setLogs((prev) => [
        ...prev,
        { timestamp: entry.timestamp, level: entry.level || "INFO", message: entry.message },
      ]);
    });

    return () => {
      socket.off("bot-log");
    };
  }, []);

  // Auto-scroll to bottom on new logs
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  function parseLine(raw) {
    // Format: [2026-03-26T10:00:00.000Z] LEVEL message
    const match = raw?.match(/^\[(.+?)\]\s+(\w+)\s+(.*)$/);
    if (match) {
      return { timestamp: match[1], level: match[2], message: match[3] };
    }
    return { timestamp: new Date().toISOString(), level: "INFO", message: raw || "" };
  }

  const filtered = logs.filter((l) => {
    const matchLevel = filterLevel === "ALL" || l.level === filterLevel;
    const matchText = !filterText || l.message.toLowerCase().includes(filterText.toLowerCase());
    return matchLevel && matchText;
  });

  const levelColor = (level) => {
    if (level === "ERROR") return "text-red-400";
    if (level === "WARN") return "text-amber-400";
    return "text-emerald-400";
  };

  const handleDownload = () => {
    window.open("http://localhost:4000/api/logs/download", "_blank");
  };

  const handleClear = () => {
    setLogs([]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-100">Logs & History</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live bot logs — {filtered.length} entries shown
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleClear}
            className="px-3 py-1.5 rounded-md border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
          >
            Clear View
          </button>
          <button
            onClick={handleDownload}
            className="px-3 py-1.5 rounded-md bg-sky-600 text-xs font-medium text-white hover:bg-sky-500"
          >
            ⬇ Download Logs (.txt)
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <input
          className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          placeholder="Search logs..."
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
        <select
          className="bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
          value={filterLevel}
          onChange={(e) => setFilterLevel(e.target.value)}
        >
          <option value="ALL">All Levels</option>
          <option value="INFO">INFO</option>
          <option value="ERROR">ERROR</option>
          <option value="WARN">WARN</option>
        </select>
      </div>

      {/* Log panel */}
      <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs h-[65vh] overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="text-slate-500">No logs to display. Start the bot to see live output.</p>
        ) : (
          filtered.map((log, i) => (
            <div key={i} className="flex gap-2 mb-0.5 leading-5">
              <span className="text-slate-600 shrink-0 select-none">
                {log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : ""}
              </span>
              <span className={`font-bold shrink-0 w-12 ${levelColor(log.level)}`}>
                {log.level}
              </span>
              <span className="text-slate-300 break-all">{log.message}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
