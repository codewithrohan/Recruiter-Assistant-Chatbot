import MatchResult from "../models/MatchResult.js";

const toNumberOrNull = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toRankOrNull = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Math.floor(parsed);
};

const getCandidateId = (result) => {
  const candidate = result?.candidateId;
  if (!candidate) {
    return "";
  }

  if (typeof candidate === "string") {
    return candidate;
  }

  if (candidate._id) {
    return String(candidate._id);
  }

  return String(candidate);
};

const buildComparisonRow = ({ tfidfResult, embeddingResult }) => {
  const tfidfCandidate = tfidfResult?.candidateId;
  const embeddingCandidate = embeddingResult?.candidateId;
  const candidate = tfidfCandidate || embeddingCandidate || null;

  const candidateId = getCandidateId(tfidfResult || embeddingResult);
  const tfidfRank = toRankOrNull(tfidfResult?.rankingPosition);
  const embeddingRank = toRankOrNull(embeddingResult?.rankingPosition);
  const tfidfScore = toNumberOrNull(tfidfResult?.similarityScore);
  const embeddingScore = toNumberOrNull(embeddingResult?.similarityScore);

  const hasBothMethods = tfidfRank !== null && embeddingRank !== null;
  const rankDelta = hasBothMethods ? tfidfRank - embeddingRank : null;
  const scoreDelta =
    tfidfScore !== null && embeddingScore !== null ? embeddingScore - tfidfScore : null;

  return {
    candidateId,
    name: candidate?.name || "Unknown",
    email: candidate?.email || "",
    extractedText: candidate?.extractedText || "",
    candidateSkills: Array.isArray(candidate?.skills) ? candidate.skills : [],
    tfidfRank,
    embeddingRank,
    tfidfScore,
    embeddingScore,
    rankDelta,
    scoreDelta,
    tfidfExplanation: tfidfResult?.explanation || "",
    embeddingExplanation: embeddingResult?.explanation || "",
    tfidfMatchedSnippet: tfidfResult?.matchedSnippet || "",
    embeddingMatchedSnippet: embeddingResult?.matchedSnippet || "",
    tfidfMatchedKeywords: Array.isArray(tfidfResult?.matchedKeywords)
      ? tfidfResult.matchedKeywords
      : [],
    embeddingMatchedKeywords: Array.isArray(embeddingResult?.matchedKeywords)
      ? embeddingResult.matchedKeywords
      : [],
    hasBothMethods,
    methodAvailability: hasBothMethods
      ? "both"
      : tfidfRank !== null
        ? "tfidf_only"
        : "embedding_only",
  };
};

const sortByPreferredRank = (a, b) => {
  const aRank = a.embeddingRank ?? a.tfidfRank ?? Number.MAX_SAFE_INTEGER;
  const bRank = b.embeddingRank ?? b.tfidfRank ?? Number.MAX_SAFE_INTEGER;

  if (aRank !== bRank) {
    return aRank - bRank;
  }

  const aName = String(a.name || "");
  const bName = String(b.name || "");
  return aName.localeCompare(bName);
};

const sortByImprovement = (a, b) => {
  if ((b.rankDelta || 0) !== (a.rankDelta || 0)) {
    return (b.rankDelta || 0) - (a.rankDelta || 0);
  }

  return (b.scoreDelta || 0) - (a.scoreDelta || 0);
};

const sortByDrop = (a, b) => {
  if ((a.rankDelta || 0) !== (b.rankDelta || 0)) {
    return (a.rankDelta || 0) - (b.rankDelta || 0);
  }

  return (a.scoreDelta || 0) - (b.scoreDelta || 0);
};

const sortByAbsoluteRankChange = (a, b) => {
  const absA = Math.abs(a.rankDelta || 0);
  const absB = Math.abs(b.rankDelta || 0);
  if (absB !== absA) {
    return absB - absA;
  }

  return Math.abs(b.scoreDelta || 0) - Math.abs(a.scoreDelta || 0);
};

export const buildMethodComparisonContext = async ({ jobId }) => {
  const [tfidfResults, embeddingResults] = await Promise.all([
    MatchResult.find({ jobId, method: "tfidf" })
      .sort({ rankingPosition: 1, similarityScore: -1 })
      .populate("candidateId", "name email extractedText skills"),
    MatchResult.find({ jobId, method: "embedding" })
      .sort({ rankingPosition: 1, similarityScore: -1 })
      .populate("candidateId", "name email extractedText skills"),
  ]);

  const tfidfByCandidateId = new Map();
  const embeddingByCandidateId = new Map();

  for (const result of tfidfResults) {
    const candidateId = getCandidateId(result);
    if (candidateId) {
      tfidfByCandidateId.set(candidateId, result);
    }
  }

  for (const result of embeddingResults) {
    const candidateId = getCandidateId(result);
    if (candidateId) {
      embeddingByCandidateId.set(candidateId, result);
    }
  }

  const allCandidateIds = new Set([
    ...Array.from(tfidfByCandidateId.keys()),
    ...Array.from(embeddingByCandidateId.keys()),
  ]);

  const candidateComparisons = Array.from(allCandidateIds)
    .map((candidateId) =>
      buildComparisonRow({
        tfidfResult: tfidfByCandidateId.get(candidateId),
        embeddingResult: embeddingByCandidateId.get(candidateId),
      })
    )
    .sort(sortByPreferredRank);

  const bothMethodComparisons = candidateComparisons.filter((item) => item.hasBothMethods);
  const tfidfOnlyCandidates = candidateComparisons.filter(
    (item) => item.methodAvailability === "tfidf_only"
  );
  const embeddingOnlyCandidates = candidateComparisons.filter(
    (item) => item.methodAvailability === "embedding_only"
  );

  const topImprovements = bothMethodComparisons
    .filter((item) => (item.rankDelta || 0) > 0)
    .sort(sortByImprovement);

  const topDrops = bothMethodComparisons
    .filter((item) => (item.rankDelta || 0) < 0)
    .sort(sortByDrop);

  const candidatesWithNoChange = bothMethodComparisons
    .filter((item) => (item.rankDelta || 0) === 0)
    .sort(sortByPreferredRank);

  const changedMostCandidates = bothMethodComparisons
    .filter((item) => (item.rankDelta || 0) !== 0)
    .sort(sortByAbsoluteRankChange);

  return {
    jobId: String(jobId),
    hasTfidf: tfidfResults.length > 0,
    hasEmbedding: embeddingResults.length > 0,
    tfidfCount: tfidfResults.length,
    embeddingCount: embeddingResults.length,
    candidateComparisons,
    bothMethodComparisons,
    tfidfOnlyCandidates,
    embeddingOnlyCandidates,
    biggestImprovement: topImprovements[0] || null,
    biggestDrop: topDrops[0] || null,
    changedMost: changedMostCandidates[0] || null,
    topImprovements,
    topDrops,
    candidatesWithNoChange,
    summary: {
      sharedCandidateCount: bothMethodComparisons.length,
      improvementCount: topImprovements.length,
      dropCount: topDrops.length,
      noChangeCount: candidatesWithNoChange.length,
      tfidfOnlyCount: tfidfOnlyCandidates.length,
      embeddingOnlyCount: embeddingOnlyCandidates.length,
    },
  };
};
