import { Router } from "express";

const router = Router();

// Placeholder auth endpoint.
router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Auth route placeholder",
    route: "/api/auth",
  });
});

export default router;
