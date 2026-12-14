import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));

const allowedOrigins = new Set([
  "https://wokthyu.github.io",
  "https://foxiu.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:5500"
]);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"]
  })
);

app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "chronomatryca-api" });
});

app.post("/api/gemini", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "GEMINI_API_KEY is not configured" });
    }

    const { prompt, systemInstruction, contents } = req.body || {};
    const finalPrompt =
      typeof prompt === "string" && prompt.trim()
        ? prompt.trim()
        : Array.isArray(contents)
        ? contents
            .flatMap((c) => c?.parts || [])
            .map((p) => p?.text || "")
            .join("\n")
            .trim()
        : "";

    if (!finalPrompt) {
      return res.status(400).json({ error: "Missing prompt" });
    }

    const ai = new GoogleGenAI({});
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: finalPrompt,
      config: systemInstruction
        ? { systemInstruction: String(systemInstruction) }
        : undefined
    });

    const text = (response?.text || "").trim();
    return res.json({ text });
  } catch (err) {
    console.error("Gemini error:", err);
    return res.status(502).json({ error: "Upstream Gemini request failed" });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
