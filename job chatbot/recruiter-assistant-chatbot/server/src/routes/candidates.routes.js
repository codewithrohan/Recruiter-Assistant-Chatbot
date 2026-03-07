import { Router } from "express";

const router = Router();

// Placeholder candidates endpoint.
router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Candidates route placeholder",
    route: "/api/candidates",
  });
});

export default router;
