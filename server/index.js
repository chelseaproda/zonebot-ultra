
import express from "express";
import cors from "cors";
import bodyParser from "body-parser";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import PDFDocument from "pdfkit";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { fileURLToPath } from "url";

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 10000;
const JWT_SECRET = process.env.JWT_SECRET || "zonebot_secret_123";
const DATA_DIR = path.join(__dirname, "data");
const USERS_PATH = path.join(DATA_DIR, "users.json");
const HISTORY_PATH = path.join(DATA_DIR, "history.json");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(USERS_PATH)) fs.writeFileSync(USERS_PATH, JSON.stringify([]));
if (!fs.existsSync(HISTORY_PATH)) fs.writeFileSync(HISTORY_PATH, JSON.stringify([]));

app.use(cors({ origin: "*"}));
app.use(bodyParser.json({ limit: "2mb" }));

const readJSON = (p) => JSON.parse(fs.readFileSync(p, "utf-8"));
const writeJSON = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2));

function safe(str) {
  return String(str).replace(/[&<>\"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[m]);
}

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const genAI = GEMINI_API_KEY ? new GoogleGenerativeAI(GEMINI_API_KEY) : null;
const modelId = "gemini-1.5-flash";

async function askGemini(prompt) {
  if (!genAI) return "⚠️ Gemini API key not configured on server.";
  try {
    const model = genAI.getGenerativeModel({ model: modelId });
    const resp = await model.generateContent(prompt);
    const txt = resp.response?.text?.() || "";
    return txt || "⚠️ (empty response)";
  } catch (e) {
    console.error("Gemini error:", e);
    return "⚠️ Gemini request failed.";
  }
}

app.post("/api/register", async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "username and password required" });
  const users = readJSON(USERS_PATH);
  if (users.find(u => u.username === username)) return res.status(400).json({ error: "username taken" });
  const hash = await bcrypt.hash(password, 10);
  users.push({ username, password: hash, premium: false, createdAt: Date.now() });
  writeJSON(USERS_PATH, users);
  return res.json({ ok: true });
});

app.post("/api/login", async (req, res) => {
  const { username, password } = req.body || {};
  const users = readJSON(USERS_PATH);
  const u = users.find(x => x.username === username);
  if (!u) return res.status(400).json({ error: "invalid credentials" });
  const ok = await bcrypt.compare(password, u.password);
  if (!ok) return res.status(400).json({ error: "invalid credentials" });
  const token = jwt.sign({ username: u.username, premium: !!u.premium }, process.env.JWT_SECRET || "zonebot_secret_123", { expiresIn: "7d" });
  return res.json({ token, user: { username: u.username, premium: !!u.premium } });
});

app.get("/api/me", (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return res.json({ user: null });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || "zonebot_secret_123");
    return res.json({ user: payload });
  } catch {
    return res.json({ user: null });
  }
});

app.post("/api/chat", async (req, res) => {
  const { message, user="Guest" } = req.body || {};
  if (!message) return res.status(400).json({ error: "message required" });
  const prompt = `You are ZoneBot. Be concise and helpful.\nUser (${user}) says: ${message}`;
  const reply = await askGemini(prompt);
  const hist = readJSON(HISTORY_PATH);
  hist.push({ t: Date.now(), user, role: "user", text: message });
  hist.push({ t: Date.now(), user, role: "bot", text: reply });
  writeJSON(HISTORY_PATH, hist);
  return res.json({ reply });
});

app.post("/api/image", async (req, res) => {
  const { prompt } = req.body || {};
  if (!prompt) return res.status(400).json({ error: "prompt required" });
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#8b5cf6"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <g transform="translate(40,60)">
    <text x="0" y="0" font-family="Segoe UI, Roboto, Arial" font-size="28" fill="#ffffff" opacity="0.9">ZoneBot Ultra — Image Preview</text>
    <text x="0" y="48" font-family="Segoe UI, Roboto, Arial" font-size="22" fill="#e5e7eb">Prompt:</text>
    <foreignObject x="0" y="60" width="940" height="420">
      <div xmlns="http://www.w3.org/1999/xhtml" style="color:#fff; font-family:Segoe UI, Roboto, Arial; font-size:18px; line-height:1.4; opacity:0.95;">${safe(prompt)}</div>
    </foreignObject>
  </g>
</svg>`;
  const dataUrl = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  return res.json({ imageUrl: dataUrl });
});

app.post("/api/presentation", async (req, res) => {
  const { topic="Untitled", slides=5 } = req.body || {};
  try {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => {
      const buffer = Buffer.concat(chunks);
      const dataUrl = "data:application/pdf;base64," + buffer.toString("base64");
      res.json({ pdfDataUrl: dataUrl });
    });

    for (let i = 1; i <= Math.max(1, Math.min(20, Number(slides)||5)); i++) {
      if (i > 1) doc.addPage();
      doc.fillColor("#111827").fontSize(22).text(`ZoneBot Ultra — ${topic}`, { underline: true });
      doc.moveDown(0.5);
      doc.fontSize(14).fillColor("#374151").text(`Slide ${i}`).moveDown(0.5);
      doc.fontSize(12).fillColor("#111827")
        .text(`• Key point 1 about ${topic}`)
        .text(`• Key point 2 about ${topic}`)
        .text(`• Key point 3 about ${topic}`);
    }
    doc.end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "PDF generation failed" });
  }
});

app.get("/", (_req, res) => res.send("ZoneBot Ultra v3 API up ✅"));
app.get("/health", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`✅ ZoneBot Ultra v3 running on port ${PORT}`);
});
