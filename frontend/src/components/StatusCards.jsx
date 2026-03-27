import React from "react";

export default function StatusCards({
  totalProfiles,
  bookedAppointments,
  activeSessions,
  botRunning
}) {
  const cards = [
    {
      label: "Total Profiles",
      value: totalProfiles ?? "-",
      color: "from-sky-500/20 to-sky-500/5"
    },
    {
      label: "Booked Appointments",
      value: bookedAppointments ?? "-",
      color: "from-emerald-500/20 to-emerald-500/5"
    },
    {
      label: "Active Sessions",
      value: activeSessions ?? "-",
      color: "from-amber-500/20 to-amber-500/5"
    },
    {
      label: "Bot Status",
      value: botRunning ? "Running" : "Stopped",
      color: botRunning
        ? "from-emerald-500/20 to-emerald-500/5"
        : "from-rose-500/20 to-rose-500/5"
    }
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className={`rounded-xl border border-slate-800 bg-gradient-to-br ${card.color} p-4 flex flex-col justify-between`}
        >
          <div className="text-xs uppercase tracking-wide text-slate-400">
            {card.label}
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-50">
            {card.value}
          </div>
        </div>
      ))}
    </div>
  );
}

