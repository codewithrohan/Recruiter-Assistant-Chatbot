import express from "express";
import cors from "cors";
import crypto from "crypto";
import helmet from "helmet";

import authRoutes from "./routes/auth.routes.js";
import jobRoutes from "./routes/jobs.routes.js";
import candidateRoutes from "./routes/candidates.routes.js";
import resultRoutes from "./routes/results.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import { apiRateLimiter } from "./middleware/rateLimit.middleware.js";

const app = express();
const CORS_ORIGIN = process.env.CORS_ORIGIN || "http://localhost:5173";
const ALLOWED_ORIGINS = CORS_ORIGIN.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const ALLOW_LOCALHOST_ORIGINS =
  String(process.env.ALLOW_LOCALHOST_ORIGINS || "true").toLowerCase() === "true";

const isLocalhostOrigin = (origin) => {
  try {
    const url = new URL(origin);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
};

// Common middleware for CORS and JSON request parsing.
app.disable("x-powered-by");
app.use(helmet());
app.use((req, res, next) => {
  const requestId = crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
});
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }

      if (ALLOW_LOCALHOST_ORIGINS && isLocalhostOrigin(origin)) {
        return callback(null, true);
      }

      console.warn(`[cors] blocked origin: ${origin}`);
      return callback(new Error("CORS origin not allowed."));
    },
  })
);
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || "300kb" }));
app.use(express.urlencoded({ extended: true, limit: process.env.JSON_BODY_LIMIT || "300kb" }));
app.use("/api", apiRateLimiter);

// Health check route for quick server status verification.
app.get("/api/health", (req, res) => {
  res.status(200).json({ success: true, message: "Server is running" });
});

// Feature route groups (placeholder endpoints for now).
app.use("/api/auth", authRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/candidates", candidateRoutes);
app.use("/api/results", resultRoutes);
app.use("/api/chat", chatRoutes);

app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  console.error(`[requestId=${req.requestId || "unknown"}]`, err);
  return res.status(500).json({
    success: false,
    message: "Internal server error.",
    requestId: req.requestId,
  });
});

export default app;
