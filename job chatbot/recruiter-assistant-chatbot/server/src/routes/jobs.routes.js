import { Router } from "express";
import fs from "fs/promises";
import mongoose from "mongoose";
import path from "path";
import Job from "../models/Job.js";
import Candidate from "../models/Candidate.js";
import MatchResult from "../models/MatchResult.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { rankingRateLimiter } from "../middleware/rateLimit.middleware.js";
import { analyseJobDescriptionBias, extractSkillsFromDescription, GROQ_NOT_CONFIGURED } from "../services/groq.service.js";

const router = Router();
const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 8000;
const MAX_REQUIRED_SKILLS = 50;
const MAX_SKILL_LENGTH = 64;
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const canManageJob = (job, userId) => {
  const ownerId = String(job?.createdBy || "").trim();
  if (!ownerId) {
    return true;
  }

  return ownerId === String(userId || "").trim();
};

const normalizeRequiredSkills = (requiredSkills) => {
  if (!Array.isArray(requiredSkills) || requiredSkills.length > MAX_REQUIRED_SKILLS) {
    return {
      error: `requiredSkills must be an array with at most ${MAX_REQUIRED_SKILLS} items.`,
    };
  }

  const normalizedSkills = requiredSkills
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, MAX_REQUIRED_SKILLS);

  const invalidSkill = normalizedSkills.find((skill) => skill.length > MAX_SKILL_LENGTH);
  if (invalidSkill) {
    return {
      error: `Each required skill must be ${MAX_SKILL_LENGTH} characters or fewer.`,
    };
  }

  return { value: normalizedSkills };
};

// Analyses a job description for biased language using Groq LLM.
router.post("/check-bias", requireAuth, rankingRateLimiter, async (req, res) => {
  try {
    const description = String(req.body?.description || "").trim();

    if (!description) {
      return res.status(400).json({ success: false, message: "Description is required." });
    }

    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
      });
    }

    const result = await analyseJobDescriptionBias({ description });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    if (error?.code === GROQ_NOT_CONFIGURED) {
      return res.status(503).json({ success: false, message: "Bias detection is not configured." });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Extracts suggested skills from a job description using Groq LLM.
router.post("/extract-skills", requireAuth, rankingRateLimiter, async (req, res) => {
  try {
    const description = String(req.body?.description || "").trim();

    if (!description) {
      return res.status(400).json({ success: false, message: "Description is required." });
    }

    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
      });
    }

    const result = await extractSkillsFromDescription({ description });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    if (error?.code === GROQ_NOT_CONFIGURED) {
      return res.status(503).json({ success: false, message: "Skill extraction is not configured." });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Returns all jobs (latest first).
router.get("/", (req, res) => {
  Job.find({})
    .sort({ createdAt: -1 })
    .then((jobs) => {
      res.status(200).json({ success: true, jobs });
    })
    .catch((error) => {
      res.status(500).json({ success: false, message: error.message });
    });
});

// Returns total number of created jobs for dashboard stats.
router.get("/count", async (req, res) => {
  try {
    const count = await Job.countDocuments();
    res.status(200).json({ success: true, count });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Returns one job by id for edit workflows.
router.get("/:jobId", requireAuth, async (req, res) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid jobId.",
      });
    }

    const job = await Job.findById(jobId);
    if (!job) {
      return res.status(404).json({
        success: false,
        message: "Job not found.",
      });
    }

    if (!canManageJob(job, req.auth?.userId)) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this job.",
      });
    }

    return res.status(200).json({
      success: true,
      job,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Creates and stores a new job description.
router.post("/", requireAuth, rankingRateLimiter, async (req, res) => {
  try {
    const { title, description, requiredSkills = [] } = req.body;
    const safeTitle = String(title || "").trim();
    const safeDescription = String(description || "").trim();

    if (!safeTitle || !safeDescription) {
      return res.status(400).json({
        success: false,
        message: "Title and description are required.",
      });
    }

    if (safeTitle.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`,
      });
    }

    if (safeDescription.length > MAX_DESCRIPTION_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
      });
    }

    const { value: normalizedSkills, error: skillsError } = normalizeRequiredSkills(requiredSkills);
    if (skillsError) {
      return res.status(400).json({
        success: false,
        message: skillsError,
      });
    }

    const job = await Job.create({
      title: safeTitle,
      description: safeDescription,
      requiredSkills: normalizedSkills,
      createdBy: req.auth?.userId,
    });

    return res.status(201).json({
      success: true,
      message: "Job created successfully.",
      job,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Updates an existing job by id.
router.patch("/:jobId", requireAuth, rankingRateLimiter, async (req, res) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid jobId.",
      });
    }

    const hasSupportedField =
      hasOwn(req.body, "title") || hasOwn(req.body, "description") || hasOwn(req.body, "requiredSkills");

    if (!hasSupportedField) {
      return res.status(400).json({
        success: false,
        message: "At least one of title, description, or requiredSkills is required.",
      });
    }

    const job = await Job.findById(jobId);
    if (!job) {
      return res.status(404).json({
        success: false,
        message: "Job not found.",
      });
    }

    if (!canManageJob(job, req.auth?.userId)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to update this job.",
      });
    }

    if (hasOwn(req.body, "title")) {
      const safeTitle = String(req.body.title || "").trim();
      if (!safeTitle) {
        return res.status(400).json({
          success: false,
          message: "Title is required.",
        });
      }

      if (safeTitle.length > MAX_TITLE_LENGTH) {
        return res.status(400).json({
          success: false,
          message: `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`,
        });
      }

      job.title = safeTitle;
    }

    if (hasOwn(req.body, "description")) {
      const safeDescription = String(req.body.description || "").trim();
      if (!safeDescription) {
        return res.status(400).json({
          success: false,
          message: "Description is required.",
        });
      }

      if (safeDescription.length > MAX_DESCRIPTION_LENGTH) {
        return res.status(400).json({
          success: false,
          message: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
        });
      }

      job.description = safeDescription;
    }

    if (hasOwn(req.body, "requiredSkills")) {
      const { value: normalizedSkills, error: skillsError } = normalizeRequiredSkills(
        req.body.requiredSkills
      );

      if (skillsError) {
        return res.status(400).json({
          success: false,
          message: skillsError,
        });
      }

      job.requiredSkills = normalizedSkills;
    }

    await job.save();

    return res.status(200).json({
      success: true,
      message: "Job updated successfully.",
      job,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Deletes a job and cascades candidate/ranking records linked to it.
router.delete("/:jobId", requireAuth, async (req, res) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid jobId.",
      });
    }

    const job = await Job.findById(jobId);
    if (!job) {
      return res.status(404).json({
        success: false,
        message: "Job not found.",
      });
    }

    if (!canManageJob(job, req.auth?.userId)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to delete this job.",
      });
    }

    const candidates = await Candidate.find({ jobId }).select("cvFile");

    await Promise.all(
      candidates.map(async (candidate) => {
        const storedPath = String(candidate.cvFile || "").trim();
        if (!storedPath) {
          return;
        }

        const absolutePath = path.isAbsolute(storedPath)
          ? storedPath
          : path.resolve(process.cwd(), storedPath);

        try {
          await fs.unlink(absolutePath);
        } catch {
          // Ignore file cleanup errors during cascade delete.
        }
      })
    );

    const [deletedCandidates, deletedResults] = await Promise.all([
      Candidate.deleteMany({ jobId }),
      MatchResult.deleteMany({ jobId }),
    ]);

    await Job.deleteOne({ _id: jobId });

    return res.status(200).json({
      success: true,
      message: "Job deleted successfully.",
      deleted: {
        candidates: deletedCandidates.deletedCount || 0,
        rankings: deletedResults.deletedCount || 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
