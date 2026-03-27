import React, { useEffect, useState, useRef } from "react";
import { io } from "socket.io-client";
import StatusCards from "../components/StatusCards";
import LiveLogsPanel from "../components/LiveLogsPanel";
import BotControls from "../components/BotControls";
import api from "../apiClient";

const socket = io("http://localhost:4000", {
  path: "/socket.io",
  autoConnect: true,
  transports: ["websocket", "polling"],
});

export default function Dashboard() {
  const [botRunning, setBotRunning] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [destination, setDestination] = useState("brazil");
  const [visaCategory, setVisaCategory] = useState("");
  const [botLoading, setBotLoading] = useState(false);
  const [metrics, setMetrics] = useState({
    totalProfiles: 0,
    bookedAppointments: 0,
    activeSessions: 0,
  });

  // Add Applicant modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    passport: "",
    dob: "",
    email: "",
    nationality: "",
    priority: "NORMAL",
    destination: "BRAZIL",
  });
  const [saving, setSaving] = useState(false);

  // Bulk upload
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    document.title = "Dashboard - VFS Automation";
    fetchHealth();
    const id = setInterval(fetchHealth, 5000);

    // Request desktop notification permission once
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    socket.on("applicants-updated", () => {
      fetchHealth();
    });

    socket.on("botStatusUpdate", (status) => {
      setBotRunning(!!status.running);
      setManualMode(!!status.manualMode);
      setBotLoading(false);
    });

    // Fire desktop notification when slot is found or booking confirmed
    socket.on("bot-log", (entry) => {
      const msg = (entry.message || "").toLowerCase();
      if (msg.includes("slots available") || msg.includes("successfully booked")) {
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("VFS Bot Alert", {
            body: entry.message,
            icon: "/favicon.png",
          });
        }
      }
    });

    return () => {
      clearInterval(id);
      socket.off("applicants-updated");
      socket.off("botStatusUpdate");
      socket.off("bot-log");
    };
  }, []);

  const fetchHealth = async () => {
    try {
      const res = await api.get("/health");
      const data = res.data || {};
      setBotRunning(data.botStatus === "running");
      setManualMode(!!data.manualMode);
      if (data.metrics) {
        setMetrics({
          totalProfiles: data.metrics.totalProfiles ?? 0,
          bookedAppointments: data.metrics.bookedAppointments ?? 0,
          activeSessions: data.metrics.activeSessions ?? 0,
        });
      }
    } catch (err) {
      console.error("Failed to fetch health", err);
    }
  };

  const handleToggleBot = async () => {
    if (botLoading) return;
    try {
      setBotLoading(true);
      if (botRunning) {
        await api.post("/bot/stop");
      } else {
        await api.post("/bot/start", {
          destination,
          visaCategory,
        });
      }
      await fetchHealth();
      setBotLoading(false);
    } catch (err) {
      console.error("Failed to toggle bot", err);
      setBotLoading(false);
    }
  };

  const handleToggleManual = async () => {
    try {
      const next = !manualMode;
      await api.post("/bot/manual-mode", { enabled: next });
      await fetchHealth();
    } catch (err) {
      console.error("Failed to toggle manual mode", err);
    }
  };

  // ----- Add Applicant handlers -----

  const handleAddApplicant = () => {
    setForm({
      name: "",
      passport: "",
      dob: "",
      email: "",
      nationality: "",
      priority: "NORMAL",
      destination: "BRAZIL",
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (!saving) {
      setIsModalOpen(false);
    }
  };

  const handleFormChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveApplicant = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post("/applicants", {
        fullName: form.name,
        passportNumber: form.passport,
        dob: form.dob || null,
        nationality: form.nationality,
        email: form.email,
        priorityLevel: form.priority === "HIGH" ? "HIGH" : "NORMAL",
        destination: form.destination,
      });
      alert("Applicant saved successfully.");
      setIsModalOpen(false);
      await fetchHealth();
    } catch (err) {
      console.error("Failed to save applicant", err);
      alert("Failed to save applicant. Check console for details.");
    } finally {
      setSaving(false);
    }
  };

  // ----- Bulk upload handlers -----

  const handleBulkUpload = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const handleBulkFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const text = await file.text();
      const applicantsToSend = parseCsvToApplicants(text);
      if (!applicantsToSend.length) {
        alert("CSV file is empty or invalid.");
        setUploading(false);
        return;
      }

      await api.post("/applicants/bulk", { applicants: applicantsToSend });
      alert(`Bulk upload successful. Imported ${applicantsToSend.length} applicants.`);
      await fetchHealth();
    } catch (err) {
      console.error("Bulk upload failed", err);
      alert("Bulk upload failed. Check console for details.");
    } finally {
      setUploading(false);
    }
  };

  // Simple CSV parser: Name,Passport,Email,Nationality,Priority
  const parseCsvToApplicants = (text) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (!lines.length) return [];

    const [headerLine, ...rows] = lines;
    const headers = headerLine
      .split(",")
      .map((h) => h.trim().toLowerCase());

    const idxName = headers.indexOf("name");
    const idxPassport = headers.indexOf("passport");
    const idxEmail = headers.indexOf("email");
    const idxNationality = headers.indexOf("nationality");
    const idxPriority = headers.indexOf("priority");
    const idxDestination = headers.indexOf("destination");

    return rows.map((line) => {
      const cols = line.split(",").map((c) => c.trim());

      const fullName = idxName >= 0 ? cols[idxName] : "";
      const passportNumber = idxPassport >= 0 ? cols[idxPassport] : "";
      const email = idxEmail >= 0 ? cols[idxEmail] : "";
      const nationality = idxNationality >= 0 ? cols[idxNationality] : "";
      const priorityRaw = idxPriority >= 0 ? cols[idxPriority] : "NORMAL";
      const priorityLevel =
        String(priorityRaw).toUpperCase() === "HIGH" ? "HIGH" : "NORMAL";
      const destinationRaw =
        idxDestination >= 0 ? (cols[idxDestination] || "").trim() : "";
      const destinationUpper = String(destinationRaw).toUpperCase();
      const destination =
        destinationUpper === "PORTUGAL"
          ? "PORTUGAL"
          : destinationUpper === "BRAZIL"
          ? "BRAZIL"
          : "BRAZIL";

      return {
        fullName,
        passportNumber,
        dob: null,
        nationality,
        email,
        priorityLevel,
        destination,
      };
    });
  };

  return (
    <div className="space-y-4">
      <StatusCards
        totalProfiles={metrics.totalProfiles}
        bookedAppointments={metrics.bookedAppointments}
        activeSessions={metrics.activeSessions}
        botRunning={botRunning}
      />

      {/* Applicant actions on Dashboard */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex items-center justify-between">
        <div>
          <div className="text-sm font-medium text-slate-100">
            Applicant Quick Actions
          </div>
          <div className="text-xs text-slate-500">
            Add a single applicant or upload a CSV directly from the dashboard.
          </div>
          {uploading && (
            <div className="mt-1 text-xs text-amber-300">
              Processing bulk upload...
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleBulkUpload}
            className="px-3 py-1.5 rounded-md border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
          >
            Bulk Upload (CSV/Excel)
          </button>
          <button
            type="button"
            onClick={handleAddApplicant}
            className="px-3 py-1.5 rounded-md bg-sky-600 text-xs text-white hover:bg-sky-500"
          >
            Add Applicant
          </button>
        </div>

        {/* Hidden file input for bulk upload */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv"
          className="hidden"
          onChange={handleBulkFileChange}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <BotControls
            botRunning={botRunning}
            botLoading={botLoading}
            manualMode={manualMode}
            destination={destination}
            visaCategory={visaCategory}
            onToggleBot={handleToggleBot}
            onToggleManualMode={handleToggleManual}
            onDestinationChange={setDestination}
            onVisaCategoryChange={setVisaCategory}
          />
        </div>
        <div>
          <LiveLogsPanel />
        </div>
      </div>

      {/* Add Applicant Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-100 mb-4">
              Add Applicant
            </h2>
            <form onSubmit={handleSaveApplicant} className="space-y-3 text-sm">
              <div className="space-y-1">
                <label className="text-xs text-slate-400">Name</label>
                <input
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.name}
                  onChange={(e) => handleFormChange("name", e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">
                  Passport Number
                </label>
                <input
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.passport}
                  onChange={(e) =>
                    handleFormChange("passport", e.target.value)
                  }
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-400">DOB</label>
                <input
                  type="date"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.dob}
                  onChange={(e) => handleFormChange("dob", e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-400">Email</label>
                <input
                  type="email"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.email}
                  onChange={(e) => handleFormChange("email", e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Nationality</label>
                <input
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.nationality}
                  onChange={(e) =>
                    handleFormChange("nationality", e.target.value)
                  }
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Priority</label>
                <select
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.priority}
                  onChange={(e) =>
                    handleFormChange("priority", e.target.value)
                  }
                >
                  <option value="HIGH">High</option>
                  <option value="NORMAL">Normal</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Destination</label>
                <select
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.destination}
                  onChange={(e) =>
                    handleFormChange("destination", e.target.value)
                  }
                >
                  <option value="BRAZIL">Brazil</option>
                  <option value="PORTUGAL">Portugal</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-3 py-1.5 rounded-md border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3 py-1.5 rounded-md bg-sky-600 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

