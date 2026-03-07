import express from "express";
import cors from "cors";

import authRoutes from "./routes/auth.routes.js";
import jobRoutes from "./routes/jobs.routes.js";
import candidateRoutes from "./routes/candidates.routes.js";
import resultRoutes from "./routes/results.routes.js";
import chatRoutes from "./routes/chat.routes.js";

const app = express();

// Common middleware for CORS and JSON request parsing.
app.use(cors());
app.use(express.json());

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

export default app;
