import { Router } from "express";
import { queryChat } from "../controllers/chat.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { chatRateLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();

router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Chat route is active. Use POST /api/chat/query.",
    route: "/api/chat",
  });
});

router.post("/query", requireAuth, chatRateLimiter, queryChat);

export default router;
