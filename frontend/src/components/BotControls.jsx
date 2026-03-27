import React from "react";

export default function BotControls({
  botRunning,
  botLoading,
  manualMode,
  destination,
  visaCategory,
  onToggleBot,
  onToggleManualMode,
  onDestinationChange,
  onVisaCategoryChange
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-slate-100">Bot Controls</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-medium text-slate-100">Monitoring Bot</div>
            <div className="text-xs text-slate-500">
              Start or stop the VFS monitoring loop.
            </div>
          </div>
          <button
            onClick={onToggleBot}
            disabled={botLoading}
            className={`px-3 py-1.5 rounded-full text-xs font-medium ${
              botRunning
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
                : "bg-rose-500/20 text-rose-300 border border-rose-500/50"
            } ${botLoading ? "opacity-60 cursor-not-allowed" : ""}`}
          >
            {botLoading ? "Loading..." : botRunning ? "Running" : "Stopped"}
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="font-medium text-slate-100">Manual Mode</div>
            <div className="text-xs text-slate-500">
              Pause before final booking submission.
            </div>
          </div>
          <button
            onClick={onToggleManualMode}
            className={`px-3 py-1.5 rounded-full text-xs font-medium ${
              manualMode
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/50"
                : "bg-slate-800 text-slate-300 border border-slate-600"
            }`}
          >
            {manualMode ? "Manual" : "Auto"}
          </button>
        </div>

        <div className="flex flex-col space-y-1">
          <label className="text-xs text-slate-400">Destination</label>
          <select
            value={destination}
            onChange={(e) => onDestinationChange(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
          >
            <option value="brazil">Brazil</option>
            <option value="portugal">Portugal</option>
          </select>
        </div>

        <div className="flex flex-col space-y-1">
          <label className="text-xs text-slate-400">Visa Category</label>
          <select
            value={visaCategory}
            onChange={(e) => onVisaCategoryChange(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
          >
            <option value="">Select category</option>
            <option value="tourist">Tourist</option>
            <option value="business">Business</option>
            <option value="student">Student</option>
          </select>
        </div>
      </div>
    </div>
  );
}

