import { Router } from "express";
import {
  generateEmbeddingResults,
  generateTfidfResults,
  getResultsByJob,
} from "../controllers/results.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { rankingRateLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();

router.post("/generate-tfidf/:jobId", requireAuth, rankingRateLimiter, generateTfidfResults);
router.post(
  "/generate-embedding/:jobId",
  requireAuth,
  rankingRateLimiter,
  generateEmbeddingResults
);
router.get("/:jobId", requireAuth, getResultsByJob);

export default router;
