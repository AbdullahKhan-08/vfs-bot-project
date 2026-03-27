import React, { useEffect, useState } from "react";
import api from "../apiClient";

export default function Settings() {
  const [proxyTestStatus, setProxyTestStatus] = useState(null); // null | "loading" | { ok, message?, error? }
  const [form, setForm] = useState({
    proxiesText: "",
    vfsEmail: "",
    vfsPassword: "",
    captchaProvider: "2captcha",
    captchaApiKey: "",
    capSolverApiKey: "",
    telegramBotToken: "",
    telegramChatId: "",
    telegramProxyUrl: "",
    refreshInterval: 15,
    visaCategoryCode: "TA",
    // Email notifications (SMTP)
    smtpHost: "",
    smtpPort: 587,
    smtpUser: "",
    smtpPass: "",
    notifyEmail: "",
  });

  useEffect(() => {
    document.title = "Settings - VFS Automation";
    const load = async () => {
      try {
        const res = await api.get("/settings");
        const data = res.data || {};
        setForm({
          proxiesText: data.proxiesText || "",
          vfsEmail: data.vfsEmail || "",
          vfsPassword: data.vfsPassword || "",
          captchaProvider: data.captchaProvider === "capsolver" ? "capsolver" : "2captcha",
          captchaApiKey: data.captchaApiKey || "",
          capSolverApiKey: data.capSolverApiKey || "",
          telegramBotToken: data.telegramBotToken || "",
          telegramChatId: data.telegramChatId || "",
          telegramProxyUrl: data.telegramProxyUrl || "",
          refreshInterval: data.refreshInterval ?? 15,
          visaCategoryCode: data.visaCategoryCode || "TA",
          smtpHost: data.smtpHost || "",
          smtpPort: data.smtpPort || 587,
          smtpUser: data.smtpUser || "",
          smtpPass: data.smtpPass || "",
          notifyEmail: data.notifyEmail || "",
        });
      } catch (err) {
        console.error("Failed to load settings", err);
      }
    };
    load();
  }, []);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await api.put("/settings", {
        proxiesText: form.proxiesText,
        vfsEmail: form.vfsEmail,
        vfsPassword: form.vfsPassword,
        captchaProvider: form.captchaProvider,
        captchaApiKey: form.captchaApiKey,
        capSolverApiKey: form.capSolverApiKey,
        telegramBotToken: form.telegramBotToken,
        telegramChatId: form.telegramChatId,
        telegramProxyUrl: form.telegramProxyUrl?.trim() || "",
        refreshInterval: Number(form.refreshInterval),
        visaCategoryCode: form.visaCategoryCode || "TA",
        smtpHost: form.smtpHost || "",
        smtpPort: Number(form.smtpPort) || 587,
        smtpUser: form.smtpUser || "",
        smtpPass: form.smtpPass || "",
        notifyEmail: form.notifyEmail || "",
      });
      alert("Settings saved.");
    } catch (err) {
      console.error("Failed to save settings", err);
      const message =
        err.response?.data?.error || "Failed to save settings. Check console.";
      alert(message);
    }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-lg font-semibold text-slate-100">Settings</h1>
      <p className="text-sm text-slate-400">
        Configure proxies, captcha provider, Telegram alerts, and refresh
        interval for the monitoring bot.
      </p>

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h2 className="text-sm font-medium text-slate-100">Proxy List</h2>
          <p className="text-xs text-slate-500">
            One proxy per line. Supported formats:{" "}
            <code className="font-mono">host:port</code>
            {" or "}
            <code className="font-mono">host:port:username:password</code>
            {" "}(password may contain colons).
          </p>
          <textarea
            value={form.proxiesText}
            onChange={(e) => {
              handleChange("proxiesText", e.target.value);
              setProxyTestStatus(null);
            }}
            rows={5}
            className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            placeholder="e.g. proxy.example.com:8080 or host:port:user:pass"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={async () => {
                setProxyTestStatus("loading");
                try {
                  const res = await api.post("/settings/test-proxy", {
                    proxiesText: form.proxiesText,
                  });
                  const data = res.data || {};
                  setProxyTestStatus({
                    ok: !!data.ok,
                    message: data.message,
                    error: data.error,
                  });
                } catch (err) {
                  setProxyTestStatus({
                    ok: false,
                    error: err.response?.data?.error || err.message || "Request failed",
                  });
                }
              }}
              disabled={!form.proxiesText.trim() || proxyTestStatus === "loading"}
              className="px-3 py-1.5 rounded-md bg-slate-700 text-slate-100 text-sm font-medium hover:bg-slate-600 disabled:opacity-50 disabled:pointer-events-none"
            >
              {proxyTestStatus === "loading" ? "Testing…" : "Test Proxy"}
            </button>
            {proxyTestStatus && proxyTestStatus !== "loading" && (
              <span
                className={
                  proxyTestStatus.ok
                    ? "text-sm text-emerald-400"
                    : "text-sm text-amber-400"
                }
              >
                {proxyTestStatus.ok
                  ? proxyTestStatus.message || "Proxy OK"
                  : proxyTestStatus.error || "Proxy test failed"}
              </span>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h2 className="text-sm font-medium text-slate-100">VFS Login (Dashboard-managed)</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">VFS Email</label>
              <input
                type="email"
                autoComplete="off"
                value={form.vfsEmail}
                onChange={(e) => handleChange("vfsEmail", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="Login email for VFS"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">VFS Password</label>
              <input
                type="password"
                autoComplete="new-password"
                value={form.vfsPassword}
                onChange={(e) => handleChange("vfsPassword", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="Login password"
              />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Captcha Provider</label>
            <select
              value={form.captchaProvider}
              onChange={(e) => handleChange("captchaProvider", e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="2captcha">2Captcha</option>
              <option value="capsolver">CapSolver</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">2Captcha API Key</label>
            <input
              type="password"
              value={form.captchaApiKey}
              onChange={(e) => handleChange("captchaApiKey", e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="When using 2Captcha"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">CapSolver API Key</label>
            <input
              type="password"
              value={form.capSolverApiKey}
              onChange={(e) => handleChange("capSolverApiKey", e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="Or set CAPSOLVER_API_KEY in .env"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Refresh Interval (s)</label>
            <input
              type="number"
              min={5}
              max={300}
              value={form.refreshInterval}
              onChange={(e) => handleChange("refreshInterval", e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Visa Category Code</label>
            <select
              value={form.visaCategoryCode}
              onChange={(e) => handleChange("visaCategoryCode", e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="TA">Tourist (TA)</option>
              <option value="BU">Business (BU)</option>
              <option value="FA">Family (FA)</option>
              <option value="ST">Student (ST)</option>
              <option value="WO">Work (WO)</option>
            </select>
            <p className="text-xs text-slate-500">Used in VFS slot availability checks.</p>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Telegram Bot Token</label>
            <input
              type="password"
              value={form.telegramBotToken}
              onChange={(e) =>
                handleChange("telegramBotToken", e.target.value)
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="XXXXXX"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Telegram Chat ID</label>
            <input
              value={form.telegramChatId}
              onChange={(e) =>
                handleChange("telegramChatId", e.target.value)
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="@your_channel or numeric ID"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs text-slate-400">Telegram notification proxy (optional)</label>
            <input
              type="text"
              value={form.telegramProxyUrl}
              onChange={(e) => handleChange("telegramProxyUrl", e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              placeholder="https://user:pass@host:port or http://host:port"
            />
            <p className="text-xs text-slate-500">
              Proxy used only for Telegram API calls when your server&apos;s ISP blocks Telegram. VFS booking keeps using the proxy list above.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h2 className="text-sm font-medium text-slate-100">Email Notifications (SMTP)</h2>
          <p className="text-xs text-slate-500">Get an email alert when a slot is found or a booking fails.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">SMTP Host</label>
              <input
                value={form.smtpHost}
                onChange={(e) => handleChange("smtpHost", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="smtp.gmail.com"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">SMTP Port</label>
              <input
                type="number"
                value={form.smtpPort}
                onChange={(e) => handleChange("smtpPort", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="587"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">SMTP Username</label>
              <input
                type="email"
                value={form.smtpUser}
                onChange={(e) => handleChange("smtpUser", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="your-email@gmail.com"
                autoComplete="off"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">SMTP Password</label>
              <input
                type="password"
                value={form.smtpPass}
                onChange={(e) => handleChange("smtpPass", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="App password"
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-1 md:col-span-2">
              <label className="text-xs text-slate-400">Notify Email (recipient)</label>
              <input
                type="email"
                value={form.notifyEmail}
                onChange={(e) => handleChange("notifyEmail", e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                placeholder="notify@example.com"
              />
            </div>
          </div>
        </section>

        <button
          type="submit"
          className="px-4 py-2 rounded-md bg-sky-600 text-sm font-medium text-white hover:bg-sky-500"
        >
          Save Settings
        </button>
      </form>
    </div>
  );
}

