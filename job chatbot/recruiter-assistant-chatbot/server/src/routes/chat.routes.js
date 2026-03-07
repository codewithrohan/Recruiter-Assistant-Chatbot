import { Router } from "express";

const router = Router();

// Placeholder chat endpoint.
router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Chat route placeholder",
    route: "/api/chat",
  });
});

export default router;
