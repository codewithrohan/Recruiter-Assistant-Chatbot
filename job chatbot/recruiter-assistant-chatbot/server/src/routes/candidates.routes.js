import { Router } from "express";
import fs from "fs";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import {
  getCandidatesByJob,
  uploadCandidate,
} from "../controllers/candidates.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { uploadRateLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, "../../uploads");
const allowedFileConfig = new Map([
  [".pdf", new Set(["application/pdf"])],
  [".txt", new Set(["text/plain", "application/octet-stream"])],
]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdirSync(uploadsDir, { recursive: true });
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const safeBaseName = path
      .basename(file.originalname, extension)
      .replace(/[^a-z0-9-_]/gi, "_");
    cb(null, `${Date.now()}-${safeBaseName}${extension}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    const mimeSet = allowedFileConfig.get(extension);
    const extensionIsAllowed = Boolean(mimeSet);
    const mimeIsAllowed = mimeSet?.has(file.mimetype) || false;
    const fileNameTooLong = String(file.originalname || "").length > 200;

    if (fileNameTooLong) {
      cb(new Error("Filename is too long."));
      return;
    }

    if (!extensionIsAllowed || !mimeIsAllowed) {
      cb(new Error("Only PDF and TXT files are allowed with valid MIME types."));
      return;
    }

    cb(null, true);
  },
});

router.post("/upload", requireAuth, uploadRateLimiter, (req, res, next) => {
  upload.single("cv")(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message || "Invalid upload request.",
      });
    }

    return next();
  });
}, uploadCandidate);

router.get("/job/:jobId", requireAuth, getCandidatesByJob);

export default router;
