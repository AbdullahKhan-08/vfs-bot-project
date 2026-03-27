import React, { useRef, useEffect } from "react";

export default function ApplicantsTable({
  applicants,
  selectedIds = [],
  onSelectionChange,
  onAdd,
  onEdit,
  onDelete,
  onBulkUpload,
  onBulkDelete,
}) {
  const headerCheckRef = useRef(null);
  const setIds = new Set(selectedIds);
  const allSelected = applicants.length > 0 && applicants.every((a) => setIds.has(a.id));
  const someSelected = setIds.size > 0;

  useEffect(() => {
    if (headerCheckRef.current) {
      headerCheckRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  const toggleOne = (id) => {
    if (!onSelectionChange) return;
    if (setIds.has(id)) {
      onSelectionChange(selectedIds.filter((x) => x !== id));
    } else {
      onSelectionChange([...selectedIds, id]);
    }
  };

  const toggleAll = () => {
    if (!onSelectionChange) return;
    if (allSelected) {
      onSelectionChange([]);
    } else {
      onSelectionChange(applicants.map((a) => a.id));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-sm font-medium text-slate-100">
          Applicant Management
        </h2>
        <div className="flex items-center gap-2">
          {someSelected && (
            <button
              onClick={() => onBulkDelete?.(selectedIds)}
              className="px-3 py-1.5 rounded-md bg-rose-600 text-xs text-white hover:bg-rose-500"
            >
              Delete Selected ({selectedIds.length})
            </button>
          )}
          <button
            onClick={onBulkUpload}
            className="px-3 py-1.5 rounded-md border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
          >
            Bulk Upload (CSV/Excel)
          </button>
          <button
            onClick={onAdd}
            className="px-3 py-1.5 rounded-md bg-sky-600 text-xs text-white hover:bg-sky-500"
          >
            Add Applicant
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden bg-slate-950/60">
        <table className="min-w-full text-xs">
          <thead className="bg-slate-900/80 text-slate-300">
            <tr>
              <th className="px-2 py-2 text-left w-10">
                <input
                  ref={headerCheckRef}
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
                />
              </th>
              <th className="px-3 py-2 text-left font-medium">Name</th>
              <th className="px-3 py-2 text-left font-medium">Passport</th>
              <th className="px-3 py-2 text-left font-medium">DOB</th>
              <th className="px-3 py-2 text-left font-medium">Nationality</th>
              <th className="px-3 py-2 text-left font-medium">Destination</th>
              <th className="px-3 py-2 text-left font-medium">Priority</th>
              <th className="px-3 py-2 text-left font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {applicants.length === 0 && (
              <tr>
                <td
                  className="px-3 py-4 text-center text-slate-500"
                  colSpan={8}
                >
                  No applicants found. Add one to get started.
                </td>
              </tr>
            )}
            {applicants.map((a) => (
              <tr
                key={a.id}
                className="border-t border-slate-800 hover:bg-slate-900/60"
              >
                <td className="px-2 py-2">
                  <input
                    type="checkbox"
                    checked={setIds.has(a.id)}
                    onChange={() => toggleOne(a.id)}
                    className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
                  />
                </td>
                <td className="px-3 py-2">{a.fullName}</td>
                <td className="px-3 py-2 font-mono text-slate-200">
                  {a.passportNumber}
                </td>
                <td className="px-3 py-2 text-slate-200">
                  {a.dob ? new Date(a.dob).toLocaleDateString("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }) : "—"}
                </td>
                <td className="px-3 py-2">{a.nationality}</td>
                <td className="px-3 py-2">
                  {a.destination
                    ? a.destination.charAt(0) +
                      a.destination.slice(1).toLowerCase()
                    : "Brazil"}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${
                      a.priorityLevel === "HIGH"
                        ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                        : "bg-slate-800 text-slate-200 border border-slate-700"
                    }`}
                  >
                    {a.priorityLevel}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${
                      a.processed
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    }`}
                  >
                    {a.processed ? "Booked" : "Pending"}
                  </span>
                </td>
                <td className="px-3 py-2 text-right space-x-1">
                  <button
                    onClick={() => onEdit(a)}
                    className="px-2 py-1 text-[11px] rounded border border-slate-700 text-slate-200 hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => onDelete(a)}
                    className="px-2 py-1 text-[11px] rounded border border-rose-600/60 text-rose-300 hover:bg-rose-600/20"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

