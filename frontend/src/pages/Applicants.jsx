import React, { useEffect, useState, useRef } from "react";
import { io } from "socket.io-client";
import ApplicantsTable from "../components/AppplicantsTable";
import api from "../apiClient";

const socket = io("http://localhost:4000", {
  path: "/socket.io",
  autoConnect: true,
  transports: ["websocket", "polling"],
});

export default function Applicants() {
  const [applicants, setApplicants] = useState([]);
  const [statusTab, setStatusTab] = useState("pending"); // 'pending' | 'booked' (maps to processed: false | true)
  const [selectedIds, setSelectedIds] = useState([]);

  // Modal state for Add Applicant
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    passportNumber: "",
    dob: "",
    passportExpiry: "",
    nationality: "",
    phone: "",
    email: "",
    priorityLevel: "NORMAL",
    destination: "BRAZIL",
  });
  const [saving, setSaving] = useState(false);

  // Bulk upload
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    document.title = "Applicants - VFS Automation";
    fetchApplicants();

    socket.on("applicants-updated", () => {
      fetchApplicants();
    });

    return () => {
      socket.off("applicants-updated");
      socket.disconnect();
    };
  }, []);

  const fetchApplicants = async () => {
    try {
      const res = await api.get("/applicants");
      const data = Array.isArray(res.data) ? res.data : [];
      const normalized = data.map((a) => ({
        ...a,
        id: a.id ?? a._id ?? a.passportNumber,
      }));
      setApplicants(normalized);
    } catch (err) {
      console.error("Failed to load applicants", err);
    }
  };

  const openAddModal = () => {
    setForm({
      fullName: "",
      passportNumber: "",
      dob: "",
      passportExpiry: "",
      nationality: "",
      phone: "",
      email: "",
      priorityLevel: "NORMAL",
      destination: "BRAZIL",
    });
    setIsModalOpen(true);
  };

  const closeAddModal = () => {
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
      const payload = {
        fullName: form.fullName,
        passportNumber: form.passportNumber,
        dob: form.dob,
        passportExpiry: form.passportExpiry || null,
        nationality: form.nationality,
        phone: form.phone || "",
        email: form.email,
        priorityLevel: form.priorityLevel,
        destination: form.destination,
      };

      if (form.id) {
        await api.put(`/applicants/${form.id}`, payload);
        alert("Applicant updated successfully.");
      } else {
        await api.post("/applicants", payload);
        alert("Applicant added successfully.");
      }
      setIsModalOpen(false);
      await fetchApplicants();
    } catch (err) {
      console.error("Failed to save applicant", err);
      alert("Failed to save applicant. Check console for details.");
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = () => {
    openAddModal();
  };

  const handleEdit = (applicant) => {
    setForm({
      id: applicant.id,
      fullName: applicant.fullName || "",
      passportNumber: applicant.passportNumber || "",
      dob: applicant.dob ? applicant.dob.slice(0, 10) : "",
      passportExpiry: applicant.passportExpiry ? applicant.passportExpiry.slice(0, 10) : "",
      nationality: applicant.nationality || "",
      phone: applicant.phone || "",
      email: applicant.email || "",
      priorityLevel: applicant.priorityLevel || "NORMAL",
      destination: applicant.destination || "BRAZIL",
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (applicant) => {
    const id = applicant?.id;
    if (!id) {
      alert("Invalid applicant id.");
      return;
    }
    if (!window.confirm(`Delete applicant "${applicant.fullName}"?`)) {
      return;
    }
    try {
      await api.delete(`/applicants/${id}`);
      setSelectedIds((prev) => prev.filter((sid) => sid !== id));
      await fetchApplicants();
    } catch (err) {
      console.error("Failed to delete applicant", err);
      alert(err.response?.data?.error || "Failed to delete applicant.");
    }
  };

  const handleBulkDelete = async (ids) => {
    if (!ids?.length || !window.confirm(`Delete ${ids.length} selected applicant(s)?`)) {
      return;
    }
    try {
      await api.delete("/applicants/bulk", { data: { ids } });
      setSelectedIds([]);
      await fetchApplicants();
    } catch (err) {
      console.error("Failed to bulk delete", err);
      alert(err.response?.data?.error || "Failed to delete selected applicants.");
    }
  };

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

      const { data } = await api.post("/applicants/bulk", { applicants: applicantsToSend });
      const count = data?.count ?? applicantsToSend.length;
      alert(`Bulk upload successful. Imported ${count} applicants.`);
      await fetchApplicants();
      // Force refresh so table shows all applicants immediately (e.g. 200 rows)
      setTimeout(() => fetchApplicants(), 300);
    } catch (err) {
      console.error("Bulk upload failed", err);
      alert("Bulk upload failed. Check console for details.");
    } finally {
      setUploading(false);
    }
  };

  // Normalize CSV date to YYYY-MM-DD for backend (handles DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD)
  const normalizeCsvDate = (value) => {
    if (value == null || String(value).trim() === "") return null;
    const s = String(value).trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
    if (dmy) {
      const [, d, m, y] = dmy;
      return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
    return s;
  };

  // CSV header mapping: 'Full Name' -> fullName, 'Passport Number' -> passportNumber, 'DOB' -> dob, 'Nationality' -> nationality, 'Email' -> email, 'Priority' -> priorityLevel, 'Destination' -> destination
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

    const idxName = headers.indexOf("full name") >= 0 ? headers.indexOf("full name") : headers.indexOf("name");
    const idxPassport = headers.indexOf("passport number") >= 0 ? headers.indexOf("passport number") : headers.indexOf("passport");
    const idxDob = headers.indexOf("dob");
    const idxExpiry = headers.indexOf("passport expiry") >= 0 ? headers.indexOf("passport expiry") : headers.indexOf("expiry");
    const idxNationality = headers.indexOf("nationality");
    const idxPhone = headers.indexOf("phone") >= 0 ? headers.indexOf("phone") : headers.indexOf("mobile");
    const idxEmail = headers.indexOf("email");
    const idxPriority = headers.indexOf("priority");
    const idxDestination = headers.indexOf("destination");

    return rows.map((line) => {
      const cols = line.split(",").map((c) => c.trim());

      const fullName = idxName >= 0 ? (cols[idxName] || "").trim() : "";
      const passportNumber = idxPassport >= 0 ? (cols[idxPassport] || "").trim() : "";
      const dobRaw = idxDob >= 0 ? cols[idxDob] : "";
      const dob = normalizeCsvDate(dobRaw) || null;
      const passportExpiry = idxExpiry >= 0 ? (normalizeCsvDate(cols[idxExpiry]) || null) : null;
      const nationality = idxNationality >= 0 ? (cols[idxNationality] || "").trim() : "";
      const phone = idxPhone >= 0 ? (cols[idxPhone] || "").trim() : "";
      const email = idxEmail >= 0 ? (cols[idxEmail] || "").trim() : "";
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
        dob,
        passportExpiry,
        nationality,
        phone,
        email,
        priorityLevel,
        destination,
      };
    }).filter((r) => r.fullName && r.passportNumber);
  };

  const filteredApplicants =
    statusTab === "booked"
      ? applicants.filter((a) => a.processed === true)
      : applicants.filter((a) => a.processed !== true);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1 border-b border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => {
            setStatusTab("pending");
            setSelectedIds([]);
          }}
          className={`px-3 py-1.5 rounded-t text-sm font-medium ${
            statusTab === "pending"
              ? "bg-slate-800 text-slate-100 border border-slate-700 border-b-transparent -mb-0.5"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          Pending
        </button>
        <button
          type="button"
          onClick={() => {
            setStatusTab("booked");
            setSelectedIds([]);
          }}
          className={`px-3 py-1.5 rounded-t text-sm font-medium ${
            statusTab === "booked"
              ? "bg-slate-800 text-slate-100 border border-slate-700 border-b-transparent -mb-0.5"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          Booked
        </button>
      </div>

      <ApplicantsTable
        applicants={filteredApplicants}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onAdd={handleAdd}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onBulkUpload={handleBulkUpload}
        onBulkDelete={handleBulkDelete}
      />

      {/* Hidden file input for bulk upload — accepts CSV and Excel */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        className="hidden"
        onChange={handleBulkFileChange}
      />

      {isModalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-100 mb-4">
              Add Applicant
            </h2>
            <form onSubmit={handleSaveApplicant} className="space-y-3 text-sm">
              <div className="space-y-1">
                <label className="text-xs text-slate-400">Full Name</label>
                <input
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.fullName}
                  onChange={(e) =>
                    handleFormChange("fullName", e.target.value)
                  }
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">
                  Passport Number
                </label>
                <input
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.passportNumber}
                  onChange={(e) =>
                    handleFormChange("passportNumber", e.target.value)
                  }
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Date of Birth (DOB)</label>
                <input
                  type="date"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.dob}
                  onChange={(e) => handleFormChange("dob", e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Priority</label>
                <select
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.priorityLevel}
                  onChange={(e) =>
                    handleFormChange("priorityLevel", e.target.value)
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

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Passport Expiry Date</label>
                <input
                  type="date"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.passportExpiry}
                  onChange={(e) => handleFormChange("passportExpiry", e.target.value)}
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
                <label className="text-xs text-slate-400">Phone / Mobile</label>
                <input
                  type="tel"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  value={form.phone}
                  onChange={(e) => handleFormChange("phone", e.target.value)}
                  placeholder="+244 900 000 000"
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

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeAddModal}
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

            {uploading && (
              <p className="mt-2 text-xs text-slate-400">
                Processing bulk upload...
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


