import path from "path";
import fs from "fs/promises";
import mongoose from "mongoose";
import Candidate from "../models/Candidate.js";
import Job from "../models/Job.js";
import { extractTextWithAiService } from "../services/aiServiceClient.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME_LENGTH = 100;
const MAX_EXTRACTED_TEXT_LENGTH = 200000;

const cleanupUploadedFile = async (filePath) => {
  if (!filePath) {
    return;
  }

  try {
    await fs.unlink(filePath);
  } catch {
    // Ignore cleanup errors to avoid masking original failures.
  }
};

const validateUploadedFileSignature = async (file) => {
  if (!file?.path) {
    return;
  }

  const extension = path.extname(file.originalname || "").toLowerCase();
  const buffer = await fs.readFile(file.path);

  if (extension === ".pdf") {
    const signature = buffer.subarray(0, 4).toString("utf-8");
    if (signature !== "%PDF") {
      throw new Error("Invalid PDF file signature.");
    }
    return;
  }

  if (extension === ".txt") {
    const hasNullBytes = buffer.subarray(0, 1024).includes(0);
    if (hasNullBytes) {
      throw new Error("Invalid TXT file content.");
    }
  }
};

export const uploadCandidate = async (req, res) => {
  try {
    const { name, email = "", jobId } = req.body;
    const file = req.file;
    const safeName = String(name || "").trim();
    const safeEmail = String(email || "").trim();
    const safeJobId = String(jobId || "").trim();

    if (!safeName) {
      await cleanupUploadedFile(file?.path);
      return res.status(400).json({ success: false, message: "Candidate name is required." });
    }

    if (safeName.length > MAX_NAME_LENGTH) {
      await cleanupUploadedFile(file?.path);
      return res.status(400).json({
        success: false,
        message: `Candidate name must be ${MAX_NAME_LENGTH} characters or fewer.`,
      });
    }

    if (!safeJobId) {
      await cleanupUploadedFile(file?.path);
      return res.status(400).json({ success: false, message: "jobId is required." });
    }

    if (!mongoose.isValidObjectId(safeJobId)) {
      await cleanupUploadedFile(file?.path);
      return res.status(400).json({ success: false, message: "Invalid jobId." });
    }

    if (!file) {
      return res.status(400).json({ success: false, message: "CV file is required." });
    }

    if (safeEmail && !EMAIL_REGEX.test(safeEmail.toLowerCase())) {
      await cleanupUploadedFile(file?.path);
      return res.status(400).json({
        success: false,
        message: "Candidate email is invalid.",
      });
    }

    await validateUploadedFileSignature(file);

    const jobExists = await Job.exists({ _id: safeJobId });
    if (!jobExists) {
      await cleanupUploadedFile(file?.path);
      return res.status(404).json({ success: false, message: "Job not found." });
    }

    const extractedTextRaw = await extractTextWithAiService({
      filePath: file.path,
      filename: file.originalname,
      mimetype: file.mimetype,
    });
    const extractedText = String(extractedTextRaw || "").slice(0, MAX_EXTRACTED_TEXT_LENGTH);
    const relativeFilePath = path.relative(process.cwd(), file.path).replace(/\\/g, "/");

    const candidate = await Candidate.create({
      jobId: safeJobId,
      name: safeName,
      email: safeEmail.toLowerCase(),
      cvFile: relativeFilePath,
      extractedText,
      skills: [],
    });

    return res.status(201).json({
      success: true,
      message: "Candidate CV uploaded successfully.",
      candidate,
    });
  } catch (error) {
    await cleanupUploadedFile(req.file?.path);
    console.error(`[requestId=${req.requestId || "unknown"}] candidate upload failed`, error);
    if (
      error.message === "Invalid PDF file signature." ||
      error.message === "Invalid TXT file content."
    ) {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getCandidatesByJob = async (req, res) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({ success: false, message: "Invalid jobId." });
    }

    const candidates = await Candidate.find({ jobId }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: candidates.length,
      candidates,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
