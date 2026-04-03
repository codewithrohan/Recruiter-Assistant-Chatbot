import { Router } from "express";
import fs from "fs";
import mongoose from "mongoose";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import {
  getCandidatesByJob,
  uploadCandidate,
  uploadCandidatesBulk,
} from "../controllers/candidates.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { rankingRateLimiter, uploadRateLimiter } from "../middleware/rateLimit.middleware.js";
import Candidate from "../models/Candidate.js";
import Job from "../models/Job.js";
import { draftShortlistEmail, generateInterviewQuestions, GROQ_NOT_CONFIGURED } from "../services/groq.service.js";
import { sendEmail, SMTP_NOT_CONFIGURED } from "../services/email.service.js";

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

const bulkUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 100 },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    const mimeSet = allowedFileConfig.get(extension);
    if (!mimeSet?.has(file.mimetype) || String(file.originalname || "").length > 200) {
      cb(new Error("Only PDF and TXT files are allowed."));
      return;
    }
    cb(null, true);
  },
});

router.post("/upload-bulk", requireAuth, uploadRateLimiter, (req, res, next) => {
  bulkUpload.array("cvs", 100)(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message || "Invalid upload request.",
      });
    }
    return next();
  });
}, uploadCandidatesBulk);

router.get("/job/:jobId", requireAuth, getCandidatesByJob);

// Sends AI-drafted interview invitation emails to a shortlisted set of candidates.
router.post("/send-shortlist-emails", requireAuth, rankingRateLimiter, async (req, res) => {
  try {
    const { candidateIds, jobId, recruiterNote } = req.body;

    if (!Array.isArray(candidateIds) || candidateIds.length === 0) {
      return res.status(400).json({ success: false, message: "No candidates selected." });
    }

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({ success: false, message: "Invalid jobId." });
    }

    const job = await Job.findById(jobId);
    if (!job) {
      return res.status(404).json({ success: false, message: "Job not found." });
    }

    const results = [];

    for (const candidateId of candidateIds) {
      if (!mongoose.isValidObjectId(candidateId)) {
        results.push({ candidateId, candidateName: "Unknown", status: "failed", error: "Invalid candidateId." });
        continue;
      }

      const candidate = await Candidate.findById(candidateId);
      if (!candidate) {
        results.push({ candidateId, candidateName: "Unknown", status: "failed", error: "Candidate not found." });
        continue;
      }

      if (!candidate.email) {
        results.push({ candidateId, candidateName: candidate.name, status: "failed", error: "No email address on file." });
        continue;
      }

      try {
        const { subject, body } = await draftShortlistEmail({
          candidateName: candidate.name,
          jobTitle: job.title,
          jobDescription: job.description,
          candidateSkills: candidate.skills || [],
          recruiterNote: String(recruiterNote || "").trim(),
        });

        await sendEmail({ to: candidate.email, subject, body });

        results.push({
          candidateId,
          candidateName: candidate.name,
          email: candidate.email,
          status: "sent",
        });
      } catch (err) {
        if (err.code === SMTP_NOT_CONFIGURED) {
          results.push({ candidateId, candidateName: candidate.name, email: candidate.email, status: "failed", error: "SMTP not configured — add SMTP_EMAIL and SMTP_APP_PASSWORD to .env." });
          break; // No point continuing if SMTP is not set up
        }
        results.push({
          candidateId,
          candidateName: candidate.name,
          email: candidate.email,
          status: "failed",
          error: err.message || "Failed to send.",
        });
      }
    }

    return res.status(200).json({ success: true, results });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Generates tailored interview questions for a candidate based on their CV and the linked job.
router.post("/:candidateId/interview-questions", requireAuth, rankingRateLimiter, async (req, res) => {
  try {
    const { candidateId } = req.params;

    if (!mongoose.isValidObjectId(candidateId)) {
      return res.status(400).json({ success: false, message: "Invalid candidateId." });
    }

    const candidate = await Candidate.findById(candidateId);
    if (!candidate) {
      return res.status(404).json({ success: false, message: "Candidate not found." });
    }

    const cvText = String(candidate.extractedText || "").trim();
    if (!cvText) {
      return res.status(400).json({ success: false, message: "No CV text available for this candidate." });
    }

    const job = await Job.findById(candidate.jobId);
    if (!job) {
      return res.status(404).json({ success: false, message: "Associated job not found." });
    }

    const result = await generateInterviewQuestions({
      jobTitle: job.title,
      jobDescription: job.description,
      candidateName: candidate.name,
      cvText,
    });

    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    if (error?.code === GROQ_NOT_CONFIGURED) {
      return res.status(503).json({ success: false, message: "Interview question generation is not configured." });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
