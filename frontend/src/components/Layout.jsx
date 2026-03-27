import React from "react";
import { NavLink } from "react-router-dom";

export default function Layout({ children, onLogout }) {
  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      <aside className="w-64 border-r border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="px-6 py-4 border-b border-slate-800">
          <h1 className="text-lg font-semibold text-sky-400">
            VFS Automation Admin
          </h1>
          <p className="text-xs text-slate-400">Operator Dashboard</p>
        </div>
        <nav className="px-4 py-4 space-y-1 text-sm">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `block px-3 py-2 rounded-md ${
                isActive
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-slate-300 hover:bg-slate-800 hover:text-sky-200"
              }`
            }
          >
            Dashboard
          </NavLink>
          <NavLink
            to="/applicants"
            className={({ isActive }) =>
              `block px-3 py-2 rounded-md ${
                isActive
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-slate-300 hover:bg-slate-800 hover:text-sky-200"
              }`
            }
          >
            Applicants
          </NavLink>
          <NavLink
            to="/logs"
            className={({ isActive }) =>
              `block px-3 py-2 rounded-md ${
                isActive
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-slate-300 hover:bg-slate-800 hover:text-sky-200"
              }`
            }
          >
            Logs & History
          </NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `block px-3 py-2 rounded-md ${
                isActive
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-slate-300 hover:bg-slate-800 hover:text-sky-200"
              }`
            }
          >
            Settings
          </NavLink>
        </nav>
        <div className="mt-auto px-4 py-4 border-t border-slate-800">
          <button
            onClick={onLogout}
            className="w-full text-sm px-3 py-2 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
          >
            Logout
          </button>
        </div>
      </aside>
      <main className="flex-1 flex flex-col">
        <header className="border-b border-slate-800 px-6 py-3 flex items-center justify-between">
          <div className="text-sm text-slate-400">
            Admin control panel for VFS bot
          </div>
        </header>
        <div className="flex-1 px-6 py-4 overflow-y-auto">{children}</div>
      </main>
    </div>
  );
}

