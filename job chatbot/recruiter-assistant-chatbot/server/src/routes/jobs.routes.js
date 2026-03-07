import { Router } from "express";

const router = Router();

// Placeholder jobs endpoint.
router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Jobs route placeholder",
    route: "/api/jobs",
  });
});

export default router;
