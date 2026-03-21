import mongoose from "mongoose";
import Job from "../models/Job.js";
import MatchResult from "../models/MatchResult.js";

const normalizeText = (text) => String(text || "").toLowerCase();

const findJobByMessage = async (message) => {
  const jobs = await Job.find({}, "_id title description requiredSkills").sort({ createdAt: -1 });
  const normalizedMessage = normalizeText(message);
  return jobs.find((job) => normalizedMessage.includes(normalizeText(job.title))) || null;
};

const findLatestJobWithResults = async () => {
  const latestResult = await MatchResult.findOne({})
    .sort({ updatedAt: -1, createdAt: -1 })
    .populate("jobId", "title description requiredSkills");

  if (latestResult?.jobId) {
    return latestResult.jobId;
  }

  return Job.findOne({}).sort({ createdAt: -1 });
};

const resolveJob = async ({ jobId, recruiterMessage }) => {
  if (jobId && mongoose.isValidObjectId(jobId)) {
    const job = await Job.findById(jobId);
    if (job) {
      return job;
    }
  }

  const matchedFromMessage = await findJobByMessage(recruiterMessage);
  if (matchedFromMessage) {
    return matchedFromMessage;
  }

  return findLatestJobWithResults();
};

const resolveMethodForJob = async ({ jobId, preferredMethod }) => {
  if (!jobId) {
    return preferredMethod || "embedding";
  }

  if (preferredMethod) {
    const preferredExists = await MatchResult.exists({ jobId, method: preferredMethod });
    if (preferredExists) {
      return preferredMethod;
    }
  }

  const hasEmbedding = await MatchResult.exists({ jobId, method: "embedding" });
  if (hasEmbedding) {
    return "embedding";
  }

  const hasTfidf = await MatchResult.exists({ jobId, method: "tfidf" });
  if (hasTfidf) {
    return "tfidf";
  }

  return preferredMethod || "embedding";
};

export const buildChatContext = async ({ jobId, recruiterMessage, preferredMethod }) => {
  const job = await resolveJob({ jobId, recruiterMessage });
  if (!job) {
    return {
      job: null,
      method: preferredMethod || "embedding",
      results: [],
    };
  }

  const method = await resolveMethodForJob({ jobId: job._id, preferredMethod });
  const results = await MatchResult.find({ jobId: job._id, method })
    .sort({ rankingPosition: 1, similarityScore: -1 })
    .populate("candidateId", "name email extractedText skills");

  return {
    job: {
      id: String(job._id),
      title: job.title || "",
      description: job.description || "",
      requiredSkills: job.requiredSkills || [],
    },
    method,
    results: results.map((item) => ({
      id: String(item._id),
      candidateId: String(item.candidateId?._id || ""),
      candidateName: item.candidateId?.name || "Unknown",
      candidateEmail: item.candidateId?.email || "",
      candidateSkills: item.candidateId?.skills || [],
      extractedText: item.candidateId?.extractedText || "",
      similarityScore: item.similarityScore || 0,
      rankingPosition: item.rankingPosition || 0,
      explanation: item.explanation || "",
      matchedSnippet: item.matchedSnippet || "",
      matchedKeywords: item.matchedKeywords || [],
      method: item.method || method,
    })),
  };
};

