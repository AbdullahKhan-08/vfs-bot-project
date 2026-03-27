import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "http";
import { Server as SocketIOServer } from "socket.io";
import mongoose from "mongoose";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import axios from "axios";
import { HttpsProxyAgent } from "https-proxy-agent";

import { Applicant } from "./models/Applicant.js";
import nodemailer from "nodemailer";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ---------- Basic setup ----------
const app = express();
const server = http.createServer(app);

// Socket.io for React LiveLogsPanel
const io = new SocketIOServer(server, {
  cors: {
    origin: "http://localhost:5173", // Vite dev server
    methods: ["GET", "POST"]
  },
  path: "/socket.io"
});

app.use(cors());
app.use(express.json());

// ---------- Config ----------
const PORT = process.env.PORT || 4000;
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/vfs_bot";
const LOG_FILE = process.env.LOG_FILE || path.join(__dirname, "..", "..", "logs.txt");
const SETTINGS_FILE = process.env.SETTINGS_FILE || path.join(__dirname, "..", "config.json");

// Default admin credentials
const ADMIN_USER = process.env.ADMIN_USER || "vfsadmin";
const ADMIN_PASS = process.env.ADMIN_PASS || "vfs@123#";

// Bot process management (Start Bot endpoint)
let botProcess = null;

// ---------- Mongo connection ----------
const mongoOptions = {
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 10000,
};

mongoose
  .connect(MONGO_URI, mongoOptions)
  .then(() => {
    console.log("Connected to MongoDB");
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err);
  });

// Disable buffering so requests fail fast if MongoDB is down
mongoose.set('bufferCommands', false);

// ---------- Auth endpoint for React Login ----------
app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    return res.json({ ok: true });
  }
  return res.status(401).json({ error: "Invalid username or password." });
});

// ---------- Applicant endpoints ----------

// Save single applicant profile
app.post("/api/applicants", async (req, res) => {
  try {
    const {
      fullName,
      passportNumber,
      dob,
      passportExpiry,
      nationality,
      phone,
      email,
      priorityLevel,
      destination
    } = req.body;

    if (!fullName || !passportNumber) {
      return res.status(400).json({ error: "fullName and passportNumber are required" });
    }

    const applicant = await Applicant.create({
      fullName,
      passportNumber,
      dob: dob || null,
      passportExpiry: passportExpiry || null,
      nationality,
      phone,
      email,
      priorityLevel: priorityLevel === "HIGH" ? "HIGH" : "NORMAL",
      destination: destination === "PORTUGAL" ? "PORTUGAL" : "BRAZIL"
    });

    io.emit("applicants-updated");
    res.status(201).json(applicant);
  } catch (err) {
    console.error("Error saving applicant:", err);
    res.status(500).json({ error: "Failed to save applicant" });
  }
});

// Bulk save applicants
app.post("/api/applicants/bulk", async (req, res) => {
  try {
    const { applicants } = req.body;
    if (!Array.isArray(applicants) || applicants.length === 0) {
      return res.status(400).json({ error: "applicants array is required" });
    }

    const docs = applicants.map((a) => ({
      fullName: a.fullName,
      passportNumber: a.passportNumber,
      dob: a.dob || null,
      passportExpiry: a.passportExpiry || null,
      nationality: a.nationality,
      phone: a.phone || "",
      email: a.email,
      priorityLevel: a.priorityLevel === "HIGH" ? "HIGH" : "NORMAL",
      destination: a.destination === "PORTUGAL" ? "PORTUGAL" : "BRAZIL"
    }));

    const result = await Applicant.insertMany(docs, { ordered: false });
    io.emit("applicants-updated");
    res.status(201).json({ count: result.length });
  } catch (err) {
    console.error("Error bulk saving applicants:", err);
    res.status(500).json({ error: "Failed to bulk save applicants" });
  }
});

// Basic GET /api/applicants for engine/backend use
app.get("/api/applicants", async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 200;
    // Sort by priority (HIGH first), then by creation time descending
    const applicants = await Applicant.find()
      .sort({ priorityLevel: 1, createdAt: -1 })
      .limit(limit);
    // Mongoose sorts strings alphabetically: "HIGH" < "NORMAL", so HIGH comes first ✓
    res.json(applicants);
  } catch (err) {
    console.error("Error fetching applicants:", err);
    res.status(500).json({ error: "Failed to fetch applicants" });
  }
});

// Bulk delete applicants by array of ids (Mongo _id strings)
// IMPORTANT: define this BEFORE the :id route so that /bulk doesn't get treated as an :id
app.delete("/api/applicants/bulk", async (req, res) => {
  try {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "ids array is required" });
    }
    const result = await Applicant.deleteMany({ _id: { $in: ids } });
    // Notify clients after bulk delete
    io.emit("applicants-updated");
    return res.json({ ok: true, deletedCount: result.deletedCount ?? 0 });
  } catch (err) {
    console.error("Error bulk deleting applicants:", err);
    res.status(500).json({ error: "Failed to bulk delete applicants" });
  }
});

// Delete single applicant by Mongo _id string
app.delete("/api/applicants/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await Applicant.findByIdAndDelete(id);
    if (!result) {
      return res.status(404).json({ error: "Applicant not found" });
    }
    // Notify clients after single delete
    io.emit("applicants-updated");
    return res.json({ ok: true });
  } catch (err) {
    console.error("Error deleting applicant:", err);
    res.status(500).json({ error: "Failed to delete applicant" });
  }
});

// Update applicant status (e.g., mark as booked/processed)
app.put("/api/applicants/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { processed } = req.body;
    const result = await Applicant.findByIdAndUpdate(id, { processed }, { new: true });
    if (!result) {
      return res.status(404).json({ error: "Applicant not found" });
    }
    io.emit("applicants-updated");
    return res.json(result);
  } catch (err) {
    console.error("Error updating applicant status:", err);
    res.status(500).json({ error: "Failed to update applicant status" });
  }
});

// ---------- Settings endpoints ----------

// Helper to load settings from config.json
function loadSettings() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) {
      return {};
    }
    const raw = fs.readFileSync(SETTINGS_FILE, "utf8");
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.error("Failed to read settings file:", err);
    return {};
  }
}

// Helper to save settings to config.json
function saveSettings(data) {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    console.error("Failed to write settings file:", err);
  }
}

// Core saver that matches the React Settings.jsx shape
function saveSettingsFromRequestBody(body) {
  const current = loadSettings();
  const updated = {
    ...current,
    proxiesText: body.proxiesText ?? current.proxiesText ?? "",
    vfsEmail: body.vfsEmail ?? current.vfsEmail ?? "",
    vfsPassword: body.vfsPassword ?? current.vfsPassword ?? "",
    captchaProvider: body.captchaProvider ?? current.captchaProvider ?? "2captcha",
    captchaApiKey: body.captchaApiKey ?? current.captchaApiKey ?? "",
    capSolverApiKey: body.capSolverApiKey ?? current.capSolverApiKey ?? "",
    telegramBotToken: body.telegramBotToken ?? current.telegramBotToken ?? "",
    telegramChatId: body.telegramChatId ?? current.telegramChatId ?? "",
    telegramProxyUrl: body.telegramProxyUrl ?? current.telegramProxyUrl ?? "",
    refreshInterval:
      typeof body.refreshInterval === "number"
        ? body.refreshInterval
        : current.refreshInterval ?? 15,
    // Notification channels
    smtpHost: body.smtpHost ?? current.smtpHost ?? "",
    smtpPort: body.smtpPort ?? current.smtpPort ?? 587,
    smtpUser: body.smtpUser ?? current.smtpUser ?? "",
    smtpPass: body.smtpPass ?? current.smtpPass ?? "",
    notifyEmail: body.notifyEmail ?? current.notifyEmail ?? "",
    // Visa category for slot-check API
    visaCategoryCode: body.visaCategoryCode ?? current.visaCategoryCode ?? "TA",
    // Date range preference
    dateRangeFrom: body.dateRangeFrom ?? current.dateRangeFrom ?? "",
    dateRangeTo: body.dateRangeTo ?? current.dateRangeTo ?? "",
    // Manual mode persisted
    manual_mode: typeof body.manual_mode === "boolean" ? body.manual_mode : (current.manual_mode ?? false),
  };
  saveSettings(updated);
  return updated;
}

// POST /api/settings - save settings (for compatibility if frontend uses POST)
app.post("/api/settings", (req, res) => {
  const updated = saveSettingsFromRequestBody(req.body || {});
  return res.json(updated);
});

// PUT /api/settings - primary save endpoint used by React Settings.jsx
app.put("/api/settings", (req, res) => {
  const updated = saveSettingsFromRequestBody(req.body || {});
  return res.json(updated);
});

// GET /api/settings - return saved settings
app.get("/api/settings", (req, res) => {
  const settings = loadSettings();
  return res.json(settings);
});

// POST /api/settings/test-proxy - test proxy connectivity
app.post("/api/settings/test-proxy", async (req, res) => {
  try {
    const body = req.body || {};
    const rawProxiesText = body.proxiesText ?? loadSettings().proxiesText ?? "";
    const lines = rawProxiesText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (!lines.length) {
      return res.status(400).json({ ok: false, error: "No proxies provided" });
    }

    // Take the first proxy line and turn into URL
    const first = lines[0];
    const parts = first.split(":");
    let proxyUrl;
    if (parts.length === 2) {
      const [host, port] = parts;
      proxyUrl = `http://${host}:${port}`;
    } else if (parts.length >= 4) {
      const [host, port, user, ...rest] = parts;
      const pass = rest.join(":");
      proxyUrl = `http://${encodeURIComponent(user)}:${encodeURIComponent(
        pass
      )}@${host}:${port}`;
    } else {
      return res.status(400).json({ ok: false, error: "Invalid proxy format" });
    }

    const agent = new HttpsProxyAgent(proxyUrl);

    const response = await axios.get("https://api.ipify.org?format=json", {
      httpAgent: agent,
      httpsAgent: agent,
      timeout: 8000,
    });

    return res.json({
      ok: true,
      message: `Proxy OK. External IP: ${response.data?.ip}`,
    });
  } catch (err) {
    console.error("Proxy test failed:", err);
    // Return 200 with ok:false so the frontend can show a user-friendly
    // message without treating this as an API error.
    return res.json({
      ok: false,
      error: "Proxy test failed",
      details: err.message || String(err),
    });
  }
});

// ---------- Bot endpoints ----------

// /health endpoint used by Dashboard
app.get("/api/health", async (req, res) => {
  try {
    const totalProfiles = await Applicant.countDocuments({});
    const bookedAppointments = await Applicant.countDocuments({ processed: true });
    const activeSessions = botProcess && !botProcess.killed ? 1 : 0;
    const settings = loadSettings();

    res.json({
      botStatus: botProcess && !botProcess.killed ? "running" : "stopped",
      manualMode: settings.manual_mode || false,
      metrics: {
        totalProfiles,
        bookedAppointments,
        activeSessions
      }
    });
  } catch (err) {
    console.error("Error in /health:", err);
    res.status(500).json({ error: "Health check failed" });
  }
});

app.post("/api/bot/start", (req, res) => {
  if (botProcess && !botProcess.killed) {
    return res.status(400).json({ error: "Bot is already running" });
  }

  // Persist destination + visaCategory selection into config.json so the Python bot reads them
  const { destination, visaCategory } = req.body || {};
  const currentSettings = loadSettings();
  if (destination) currentSettings.destination_country = String(destination).toUpperCase();
  if (visaCategory) currentSettings.visaCategoryCode = String(visaCategory);
  saveSettings(currentSettings);

  const pythonCmd = process.env.BOT_PYTHON_CMD || "python";
  const pythonScript = process.env.BOT_SCRIPT_PATH || path.join(__dirname, "..", "..", "run_bot.py");

  botProcess = spawn(pythonCmd, [pythonScript], {
    cwd: path.join(__dirname, "..", ".."),
    env: {
      ...process.env,
      LOG_FILE: LOG_FILE
    }
  });

  botProcess.stdout.on("data", (data) => {
    const msg = data.toString().trim();
    if (!msg) return;
    appendLogLine(`INFO ${msg}`);
  });

  botProcess.stderr.on("data", (data) => {
    const msg = data.toString().trim();
    if (!msg) return;
    appendLogLine(`ERROR ${msg}`);
  });

  botProcess.on("exit", (code) => {
    appendLogLine(`INFO Bot process exited with code ${code}`);
    botProcess = null;
    io.emit("botStatusUpdate", { running: false, manualMode: loadSettings().manual_mode || false });
  });

  io.emit("botStatusUpdate", { running: true, manualMode: currentSettings.manual_mode || false });
  res.json({ ok: true, message: "Bot started" });
});

app.post("/api/bot/stop", (req, res) => {
  if (!botProcess || botProcess.killed) {
    return res.status(400).json({ error: "Bot is not running" });
  }
  botProcess.kill("SIGTERM");
  botProcess = null;
  appendLogLine("INFO Bot process stopped by API");
  res.json({ ok: true });
});

app.post("/api/bot/manual-mode", (req, res) => {
  const enabled = !!req.body?.enabled;
  // Persist to config.json so Python bot picks it up on next start
  const settings = loadSettings();
  settings.manual_mode = enabled;
  saveSettings(settings);
  appendLogLine(`INFO Manual mode ${enabled ? "enabled" : "disabled"}`);
  // Notify all dashboard clients immediately
  const isRunning = !!(botProcess && !botProcess.killed);
  io.emit("botStatusUpdate", { running: isRunning, manualMode: enabled });
  res.json({ ok: true, manualMode: enabled });
});

// Generic /start-bot endpoint that accepts applicant data from the React frontend
// and triggers a Playwright-based Python script in the background.
app.post("/start-bot", (req, res) => {
  if (botProcess && !botProcess.killed) {
    return res.status(400).json({ error: "Bot is already running" });
  }

  const applicant = req.body;
  if (!applicant || !applicant.fullName || !applicant.passportNumber) {
    return res
      .status(400)
      .json({ error: "applicant.fullName and applicant.passportNumber are required" });
  }

  // Path to your Playwright script that will:
  //  - read applicant data (e.g. from argv[2] as JSON or from LOG_FILE/applicant file)
  //  - perform login + monitoring + auto-fill
  const pythonCmd = process.env.BOT_PYTHON_CMD || "python";
  const pythonScript =
    process.env.BOT_SCRIPT_PATH ||
    path.join(__dirname, "..", "..", "vfs_monitor.py"); // adjust if needed

  // Pass applicant data as a JSON string argument
  const applicantJson = JSON.stringify(applicant);

  botProcess = spawn(pythonCmd, [pythonScript, applicantJson], {
    cwd: path.join(__dirname, "..", ".."),
    env: {
      ...process.env,
      LOG_FILE: LOG_FILE
    }
  });

  appendLogLine("INFO /start-bot called, launching Playwright script");

  botProcess.stdout.on("data", (data) => {
    const msg = data.toString().trim();
    if (!msg) return;
    appendLogLine(`INFO ${msg}`);
  });

  botProcess.stderr.on("data", (data) => {
    const msg = data.toString().trim();
    if (!msg) return;
    appendLogLine(`ERROR ${msg}`);
  });

  botProcess.on("exit", (code) => {
    appendLogLine(`INFO Bot process exited with code ${code}`);
    botProcess = null;
  });

  return res.json({ ok: true, message: "Bot started in background", applicant });
});

// ---------- Logs endpoints ----------

function appendLogLine(line) {
  const ts = new Date().toISOString();
  const entry = `[${ts}] ${line}\n`;
  fs.appendFile(LOG_FILE, entry, (err) => {
    if (err) {
      console.error("Failed to write log file:", err);
    }
  });

  const [level, ...rest] = line.split(" ");
  io.emit("bot-log", {
    timestamp: ts,
    level: level || "INFO",
    message: rest.join(" ") || line
  });
}

app.get("/api/logs", (req, res) => {
  fs.readFile(LOG_FILE, "utf8", (err, data) => {
    if (err) {
      if (err.code === "ENOENT") {
        return res.json({ logs: [] });
      }
      console.error("Failed to read logs file:", err);
      return res.status(500).json({ error: "Failed to read logs" });
    }

    const lines = data
      .split("\n")
      .filter(Boolean)
      .map((line) => ({ message: line }));

    res.json({ logs: lines });
  });
});

// Download logs as a plain text file
app.get("/api/logs/download", (req, res) => {
  if (!fs.existsSync(LOG_FILE)) {
    return res.status(404).json({ error: "No logs found" });
  }
  res.setHeader("Content-Type", "text/plain");
  res.setHeader("Content-Disposition", `attachment; filename="vfs_bot_logs_${new Date().toISOString().slice(0,10)}.txt"`);
  fs.createReadStream(LOG_FILE).pipe(res);
});

// File tailer: watch logs.txt and emit new lines to React dashboard
// Ensure the file exists before attempting to watch it, to avoid ENOENT on startup.
let lastSize = 0;
try {
  if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, "", { encoding: "utf8" });
  }

  fs.watch(LOG_FILE, { persistent: false }, () => {
    fs.stat(LOG_FILE, (err, stats) => {
      if (err) return;
      if (stats.size <= lastSize) {
        lastSize = stats.size;
        return;
      }
      const stream = fs.createReadStream(LOG_FILE, {
        start: lastSize,
        end: stats.size
      });

      let buffer = "";
      stream.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
      });

      stream.on("end", () => {
        lastSize = stats.size;
        const lines = buffer.split("\n").filter(Boolean);
        for (const line of lines) {
          const match = line.match(/^\[(.+?)\]\s+(\w+)\s+(.*)$/);
          if (match) {
            const [, ts, level, message] = match;
            io.emit("bot-log", { timestamp: ts, level, message });
          } else {
            io.emit("bot-log", {
              timestamp: new Date().toISOString(),
              level: "INFO",
              message: line
            });
          }
        }
      });
    });
  });
} catch (err) {
  console.error("Failed to initialize log file watcher:", err);
}

// ---------- Email notification helper ----------
async function sendEmailNotification(message) {
  const settings = loadSettings();
  if (!settings.smtpHost || !settings.notifyEmail) return;
  try {
    const transporter = nodemailer.createTransport({
      host: settings.smtpHost,
      port: settings.smtpPort || 587,
      secure: (settings.smtpPort || 587) === 465,
      auth: settings.smtpUser ? { user: settings.smtpUser, pass: settings.smtpPass } : undefined,
    });
    await transporter.sendMail({
      from: settings.smtpUser || `vfsbot@${settings.smtpHost}`,
      to: settings.notifyEmail,
      subject: "VFS Bot Alert",
      text: message,
    });
  } catch (err) {
    console.error("[Email] Failed to send notification:", err.message);
  }
}

// Expose for use in bot log events
io.on("connection", (socket) => {
  console.log("Client connected to logs socket", socket.id);
  socket.on("disconnect", () => {
    console.log("Client disconnected from logs socket", socket.id);
  });
});

// ---------- Start server ----------
server.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});

