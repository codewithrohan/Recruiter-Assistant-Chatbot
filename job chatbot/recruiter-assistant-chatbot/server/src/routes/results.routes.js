import { Router } from "express";

const router = Router();

// Placeholder results endpoint.
router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Results route placeholder",
    route: "/api/results",
  });
});

export default router;
