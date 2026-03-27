import React, { useState, useEffect } from "react";
import { Navigate } from "react-router-dom";

export default function Login({ onLogin, isAuthenticated }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    document.title = "Admin Login - VFS Automation";
  }, []);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = (e) => {
    e.preventDefault();
    onLogin(username, password);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-xl">
        <h1 className="text-xl font-semibold text-slate-50 mb-1">
          VFS Automation Admin
        </h1>
        <p className="text-sm text-slate-400 mb-6">
          Operator access to monitoring and controls.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-400">
              Username (default: vfsadmin)
            </label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2 rounded-md bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="vfsadmin"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-400">
              Password (default: vfs@123#)
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-md bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="vfs@123#"
            />
          </div>
          <button
            type="submit"
            className="w-full mt-2 py-2 rounded-md bg-sky-600 text-sm font-medium text-white hover:bg-sky-500"
          >
            Login
          </button>
        </form>
      </div>
    </div>
  );
}

