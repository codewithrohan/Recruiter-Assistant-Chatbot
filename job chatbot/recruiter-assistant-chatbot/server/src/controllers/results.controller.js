import mongoose from "mongoose";
import Candidate from "../models/Candidate.js";
import Job from "../models/Job.js";
import MatchResult from "../models/MatchResult.js";
import {
  rankEmbeddingWithAiService,
  rankTfidfWithAiService,
} from "../services/aiServiceClient.js";

const TFIDF_EXPLANATION =
  "Matched on key terms from the job description using TF-IDF baseline";

export const generateTfidfResults = async (req, res) => {
  return generateResultsByMethod({
    req,
    res,
    method: "tfidf",
    defaultExplanation: TFIDF_EXPLANATION,
    rankFn: rankTfidfWithAiService,
    successMessage: "TF-IDF rankings generated successfully.",
  });
};

const EMBEDDING_EXPLANATION =
  "Semantic similarity using all-MiniLM-L6-v2 embeddings.";

export const generateEmbeddingResults = async (req, res) => {
  return generateResultsByMethod({
    req,
    res,
    method: "embedding",
    defaultExplanation: EMBEDDING_EXPLANATION,
    rankFn: rankEmbeddingWithAiService,
    successMessage: "Embedding rankings generated successfully.",
  });
};

const generateResultsByMethod = async ({
  req,
  res,
  method,
  defaultExplanation,
  rankFn,
  successMessage,
}) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({ success: false, message: "Invalid jobId." });
    }

    const job = await Job.findById(jobId);
    if (!job) {
      return res.status(404).json({ success: false, message: "Job not found." });
    }

    const candidates = await Candidate.find({ jobId }).sort({ createdAt: -1 });

    await MatchResult.deleteMany({ jobId, method });

    if (!candidates.length) {
      return res.status(200).json({
        success: true,
        message: "No candidates found for this job.",
        results: [],
      });
    }

    const ranked = await rankFn({
      jobDescription: job.description || "",
      candidates,
    });

    const candidateLookup = new Map(candidates.map((candidate) => [String(candidate._id), candidate]));

    const docs = ranked.map((item) => ({
      candidateId: item.candidate_id,
      jobId,
      method,
      similarityScore: item.score,
      rankingPosition: item.rank,
      explanation: item.explanation || defaultExplanation,
      matchedSnippet: item.matched_snippet || "",
      matchedKeywords: Array.isArray(item.matched_keywords) ? item.matched_keywords : [],
    }));

    await MatchResult.insertMany(docs);

    return res.status(200).json({
      success: true,
      message: successMessage,
      results: ranked.map((item) => ({
        candidateId: item.candidate_id,
        candidateName: candidateLookup.get(item.candidate_id)?.name || "Unknown",
        candidateEmail: candidateLookup.get(item.candidate_id)?.email || "",
        similarityScore: item.score,
        rankingPosition: item.rank,
        explanation: item.explanation || defaultExplanation,
        method,
        matchedSnippet: item.matched_snippet || "",
        matchedKeywords: Array.isArray(item.matched_keywords) ? item.matched_keywords : [],
      })),
    });
  } catch (error) {
    console.error(
      `[requestId=${req.requestId || "unknown"}] result generation failed (${method})`,
      error
    );
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getResultsByJob = async (req, res) => {
  try {
    const { jobId } = req.params;
    const method = req.query.method || "tfidf";

    if (!mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({ success: false, message: "Invalid jobId." });
    }

    const results = await MatchResult.find({ jobId, method })
      .sort({ rankingPosition: 1 })
      .populate("candidateId", "name email");

    return res.status(200).json({
      success: true,
      count: results.length,
      results: results.map((item) => ({
        id: item._id,
        candidateId: item.candidateId?._id || null,
        candidateName: item.candidateId?.name || "Unknown",
        candidateEmail: item.candidateId?.email || "",
        similarityScore: item.similarityScore,
        rankingPosition: item.rankingPosition,
        explanation: item.explanation,
        method: item.method,
        matchedSnippet: item.matchedSnippet || "",
        matchedKeywords: item.matchedKeywords || [],
      })),
    });
  } catch (error) {
    console.error(`[requestId=${req.requestId || "unknown"}] get results failed`, error);
    return res.status(500).json({ success: false, message: error.message });
  }
};
