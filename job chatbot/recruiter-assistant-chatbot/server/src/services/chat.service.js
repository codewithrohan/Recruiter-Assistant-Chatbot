import { parseChatQuery } from "./chatQueryParser.service.js";
import { buildChatContext } from "./chatContextBuilder.service.js";
import { buildMethodComparisonContext } from "./chatMethodComparison.service.js";
import {
  detectMethodComparisonQuery,
  inferChatIntent,
} from "./chatIntentParser.service.js";
import {
  buildFollowUpSuggestions,
  normalizeChatbotText,
} from "./chatResponseParser.service.js";
import {
  generateGroqRecruiterResponse,
  GROQ_NOT_CONFIGURED,
  GROQ_UNAVAILABLE,
} from "./groq.service.js";

const OUT_OF_SCOPE_RESPONSE =
  "I'm designed to help with recruiter tasks such as ranking, filtering, comparing, and explaining candidates for the selected role.";

const COMMON_NAME_STOPWORDS = new Set([
  "the",
  "this",
  "that",
  "with",
  "about",
  "what",
  "who",
  "which",
  "candidate",
  "candidates",
  "role",
  "job",
]);

const QUERY_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "what",
  "about",
  "who",
  "how",
  "is",
  "are",
  "was",
  "were",
  "a",
  "an",
  "to",
  "of",
  "in",
  "on",
  "it",
  "does",
  "do",
  "can",
  "could",
  "would",
  "should",
  "tell",
  "me",
]);

const MAX_GENERAL_CV_CHARS = 500;
const MAX_FOCUS_CV_CHARS = 1400;
const MAX_EVIDENCE_SENTENCES = 4;
const SIGNIFICANT_RANK_DELTA = 2;

const CHANGED_MOST_REGEX = /\b(changed the most|biggest change|most change)\b/i;
const IMPROVED_UNDER_EMBEDDING_REGEX =
  /\b(improved|moved up|better than tf[\s-]?idf|embedding rank is better|semantic rank improved)\b/i;
const DROPPED_UNDER_EMBEDDING_REGEX = /\b(drop(?:ped)?|moved down|worse under embeddings?)\b/i;
const CANDIDATE_REFERENCE_REGEX =
  /\b(him|her|them|he|she|that candidate|this candidate|that one|this one|same candidate|the first one|first one|top one|top candidate)\b/i;
const INTERVIEW_DECISION_REGEX =
  /\b(should i interview|should we interview|worth interviewing|interview him|interview her|interview them)\b/i;

const METHOD_COMPARISON_INTENTS = new Set([
  "compare_methods_for_candidate",
  "compare_methods_for_job",
  "biggest_improvement",
  "biggest_drop",
  "method_quality_question",
]);

const normalizeText = (text) => String(text || "").toLowerCase();
const normalizeWords = (text) =>
  normalizeText(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const tokenizeQueryTerms = (text) =>
  normalizeWords(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !QUERY_STOPWORDS.has(token));

const sanitizeCvText = (text) =>
  String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/\+?\d[\d\s()-]{6,}\d/g, "[phone]")
    .replace(/\s+/g, " ")
    .trim();

const splitIntoSentences = (text) => {
  const cleaned = String(text || "")
    .replace(/\r/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();

  if (!cleaned) {
    return [];
  }

  return cleaned
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
};

const extractRelevantCvEvidence = (cvText, recruiterMessage, maxSentences = MAX_EVIDENCE_SENTENCES) => {
  const sentences = splitIntoSentences(sanitizeCvText(cvText));
  if (!sentences.length) {
    return [];
  }

  const queryTerms = tokenizeQueryTerms(recruiterMessage);
  const scored = sentences.map((sentence) => {
    const normalizedSentence = normalizeWords(sentence);
    let score = 0;
    for (const term of queryTerms) {
      if (normalizedSentence.includes(term)) {
        score += 1;
      }
    }
    return { sentence, score };
  });

  const withMatches = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .map((item) => item.sentence.slice(0, 260));

  if (withMatches.length) {
    return withMatches;
  }

  return sentences.slice(0, Math.min(2, maxSentences)).map((item) => item.slice(0, 260));
};

const buildCvPromptBlock = ({ result, recruiterMessage, includeFullCv = false }) => ({
  cvEvidenceSentences: extractRelevantCvEvidence(result.extractedText, recruiterMessage),
  cvTextExcerpt: sanitizeCvText(String(result.extractedText || "")).slice(
    0,
    includeFullCv ? MAX_FOCUS_CV_CHARS : MAX_GENERAL_CV_CHARS
  ),
});

const detectMentionedCandidates = ({ message, results }) => {
  const normalizedMessage = normalizeWords(message);
  const matches = [];

  for (const result of results) {
    const candidateName = result.candidateName || result.name || "";
    const candidateEmail = result.candidateEmail || result.email || "";
    const rankingPosition = result.rankingPosition || result.embeddingRank || result.tfidfRank || 999;

    const normalizedName = normalizeWords(candidateName);
    if (!normalizedName) {
      continue;
    }

    let score = 0;
    if (normalizedMessage.includes(normalizedName)) {
      score += 3;
    } else {
      const nameParts = normalizedName.split(" ").filter(Boolean);
      for (const part of nameParts) {
        if (part.length < 3 || COMMON_NAME_STOPWORDS.has(part)) {
          continue;
        }

        const partRegex = new RegExp(`\\b${escapeRegex(part)}\\b`, "i");
        if (partRegex.test(normalizedMessage)) {
          score += 1;
        }
      }
    }

    const emailHandle = normalizeWords(candidateEmail).split(" ")[0] || "";
    if (emailHandle && normalizedMessage.includes(emailHandle)) {
      score += 1;
    }

    if (score > 0) {
      matches.push({ result, score, rankingPosition });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return (a.rankingPosition || 999) - (b.rankingPosition || 999);
  });

  return matches.map((item) => item.result);
};

const containsKeyword = (result, keyword) => {
  if (!keyword) {
    return true;
  }

  const normalizedKeyword = normalizeText(keyword);
  const fields = [
    result.candidateName,
    result.candidateEmail,
    result.explanation,
    result.matchedSnippet,
    result.extractedText,
    ...(result.matchedKeywords || []),
    ...(result.candidateSkills || []),
  ]
    .map((item) => normalizeText(item))
    .filter(Boolean);

  return fields.some((field) => field.includes(normalizedKeyword));
};

const applyResultFilters = ({ results, parsedQuery, defaultTopK = 5 }) => {
  let filtered = [...results];

  if (parsedQuery.threshold !== null) {
    filtered = filtered.filter((item) => Number(item.similarityScore || 0) >= parsedQuery.threshold);
  }

  if (parsedQuery.keyword) {
    filtered = filtered.filter((item) => containsKeyword(item, parsedQuery.keyword));
  }

  const topK = parsedQuery.topK || defaultTopK;
  return filtered.slice(0, topK);
};

const toResponseResult = (item, recruiterMessage, jobTitle) => ({
  id: item.id || item.candidateId,
  candidateId: item.candidateId,
  candidateName: item.candidateName,
  candidateEmail: item.candidateEmail,
  similarityScore: item.similarityScore,
  rankingPosition: item.rankingPosition,
  method: item.method,
  jobTitle: jobTitle || "",
  explanation: item.explanation,
  matchedSnippet: item.matchedSnippet,
  matchedKeywords: item.matchedKeywords,
  cvEvidence: extractRelevantCvEvidence(item.extractedText, recruiterMessage),
  // Backward-compatible aliases for any consumers using older keys.
  name: item.candidateName,
  email: item.candidateEmail,
  score: item.similarityScore,
  rank: item.rankingPosition,
});

const toResponseComparisonResult = (item, jobTitle) => ({
  id: item.candidateId,
  candidateId: item.candidateId,
  candidateName: item.name,
  candidateEmail: item.email,
  name: item.name,
  email: item.email,
  tfidfRank: item.tfidfRank,
  embeddingRank: item.embeddingRank,
  tfidfScore: item.tfidfScore,
  embeddingScore: item.embeddingScore,
  rankDelta: item.rankDelta,
  scoreDelta: item.scoreDelta,
  tfidfExplanation: item.tfidfExplanation,
  embeddingExplanation: item.embeddingExplanation,
  tfidfMatchedSnippet: item.tfidfMatchedSnippet,
  embeddingMatchedSnippet: item.embeddingMatchedSnippet,
  tfidfMatchedKeywords: item.tfidfMatchedKeywords,
  embeddingMatchedKeywords: item.embeddingMatchedKeywords,
  methodAvailability: item.methodAvailability,
  method: "comparison",
  jobTitle: jobTitle || "",
});

const buildGroundedPromptContext = ({
  recruiterMessage,
  parsedQuery,
  context,
  results,
  intent,
  candidateFocus,
}) => {
  // Precompute score extremes from ALL context results so the LLM never has to derive them.
  const allResults = context.results || [];
  const scoreSummary =
    allResults.length > 0
      ? {
          highestScore: {
            candidateName: allResults[0].candidateName,
            rank: allResults[0].rankingPosition,
            score: allResults[0].similarityScore,
          },
          lowestScore: {
            candidateName: allResults[allResults.length - 1].candidateName,
            rank: allResults[allResults.length - 1].rankingPosition,
            score: allResults[allResults.length - 1].similarityScore,
          },
          totalCandidates: allResults.length,
          note: "candidateResults are sorted rank ascending — rank 1 has the highest score.",
        }
      : null;

  return {
    recruiterQuery: recruiterMessage,
    queryIntent: {
      intent,
      method: parsedQuery.method || context.method,
      threshold: parsedQuery.threshold,
      keyword: parsedQuery.keyword,
      requestedTopK: parsedQuery.topK,
    },
    job: context.job,
    rankingMethodUsed: context.method,
    // Bug 2: tell the LLM when the user asked about a different job
    jobContextNote:
      context.mentionedDifferentJob
        ? `The recruiter asked about "${context.mentionedDifferentJob}" but I only have access to the currently active job "${context.job?.title}". Inform the user clearly and ask them to switch jobs via the sidebar.`
        : null,
    // Bug 1: explicit score summary so the LLM never has to derive highest/lowest itself
    scoreSummary,
    candidateFocus: candidateFocus
      ? {
          candidateName: candidateFocus.candidateName,
          rank: candidateFocus.rankingPosition,
          score: candidateFocus.similarityScore,
          explanation: candidateFocus.explanation,
          matchedKeywords: candidateFocus.matchedKeywords,
          matchedSnippet: candidateFocus.matchedSnippet,
          ...buildCvPromptBlock({
            result: candidateFocus,
            recruiterMessage,
            includeFullCv: true,
          }),
        }
      : null,
    candidateResults: results.map((item) => ({
      candidateName: item.candidateName,
      rank: item.rankingPosition,
      score: item.similarityScore,
      explanation: item.explanation,
      matchedKeywords: item.matchedKeywords,
      matchedSnippet: item.matchedSnippet,
      ...buildCvPromptBlock({
        result: item,
        recruiterMessage,
        includeFullCv: intent === "comparison",
      }),
    })),
  };
};

const buildMethodComparisonPromptCandidate = ({ item, recruiterMessage, includeFullCv = false }) => ({
  candidateId: item.candidateId,
  candidateName: item.name,
  tfidfRank: item.tfidfRank,
  embeddingRank: item.embeddingRank,
  tfidfScore: item.tfidfScore,
  embeddingScore: item.embeddingScore,
  rankDelta: item.rankDelta,
  scoreDelta: item.scoreDelta,
  tfidfExplanation: item.tfidfExplanation,
  embeddingExplanation: item.embeddingExplanation,
  tfidfMatchedSnippet: item.tfidfMatchedSnippet,
  embeddingMatchedSnippet: item.embeddingMatchedSnippet,
  tfidfMatchedKeywords: item.tfidfMatchedKeywords,
  embeddingMatchedKeywords: item.embeddingMatchedKeywords,
  methodAvailability: item.methodAvailability,
  ...buildCvPromptBlock({
    result: item,
    recruiterMessage,
    includeFullCv,
  }),
});

const buildMethodComparisonPromptContext = ({
  recruiterMessage,
  parsedQuery,
  context,
  intent,
  methodComparison,
  comparisonResults,
  candidateFocus,
}) => ({
  recruiterQuery: recruiterMessage,
  queryIntent: {
    intent,
    comparisonMode: true,
    requestedTopK: parsedQuery.topK,
    threshold: parsedQuery.threshold,
    keyword: parsedQuery.keyword,
  },
  job: context.job,
  rankingMethodsCompared: ["tfidf", "embedding"],
  comparisonSummary: methodComparison.summary,
  biggestImprovement: methodComparison.biggestImprovement
    ? buildMethodComparisonPromptCandidate({
        item: methodComparison.biggestImprovement,
        recruiterMessage,
        includeFullCv: false,
      })
    : null,
  biggestDrop: methodComparison.biggestDrop
    ? buildMethodComparisonPromptCandidate({
        item: methodComparison.biggestDrop,
        recruiterMessage,
        includeFullCv: false,
      })
    : null,
  changedMost: methodComparison.changedMost
    ? buildMethodComparisonPromptCandidate({
        item: methodComparison.changedMost,
        recruiterMessage,
        includeFullCv: false,
      })
    : null,
  candidateFocus: candidateFocus
    ? buildMethodComparisonPromptCandidate({
        item: candidateFocus,
        recruiterMessage,
        includeFullCv: true,
      })
    : null,
  candidateComparisons: comparisonResults.map((item) =>
    buildMethodComparisonPromptCandidate({
      item,
      recruiterMessage,
      includeFullCv: intent === "compare_methods_for_candidate",
    })
  ),
  methodsAvailable: {
    hasTfidf: methodComparison.hasTfidf,
    hasEmbedding: methodComparison.hasEmbedding,
    tfidfCount: methodComparison.tfidfCount,
    embeddingCount: methodComparison.embeddingCount,
  },
});

const buildGeneralFallbackResponse = ({ context, results }) => {
  if (!results.length) {
    return "No candidates matched that filter right now. Try a lower threshold or remove the keyword filter.";
  }

  const top = results[0];
  const methodLabel = context.method === "embedding" ? "embedding" : "TF-IDF";
  return `${top.candidateName} currently leads for "${context.job?.title || "this role"}" in the ${methodLabel} ranking at ${(Number(top.similarityScore || 0) * 100).toFixed(2)}%. If you want, I can compare the top two in more detail.`;
};

const buildComparisonFallbackResponse = ({ context, results }) => {
  if (results.length < 2) {
    return "I could not find two candidates to compare from the current ranking results. Ask for the top candidates first.";
  }

  const [first, second] = results;
  return `${first.candidateName} is ahead of ${second.candidateName} for "${context.job?.title || "this role"}" right now (${(Number(first.similarityScore || 0) * 100).toFixed(2)}% vs ${(Number(second.similarityScore || 0) * 100).toFixed(2)}%). I can break down the strongest evidence for each candidate next.`;
};

const buildCandidateAssessmentFallbackResponse = ({ candidateResult, context, recruiterMessage }) => {
  if (!candidateResult) {
    const availableNames = (context.results || [])
      .slice(0, 5)
      .map((item) => item.candidateName)
      .filter(Boolean);
    const suggestionText = availableNames.length
      ? ` Available candidates include: ${availableNames.join(", ")}.`
      : "";
    return `I could not match that candidate name in the current ranking results for "${context.job?.title || "this role"}".${suggestionText}`;
  }

  const score = Number(candidateResult.similarityScore || 0);
  let fitLevel = "a limited fit";
  if (score >= 0.8) {
    fitLevel = "a strong fit";
  } else if (score >= 0.65) {
    fitLevel = "a moderate-to-strong fit";
  } else if (score >= 0.5) {
    fitLevel = "a moderate fit";
  }

  const evidence = extractRelevantCvEvidence(candidateResult.extractedText, recruiterMessage, 2);
  const evidenceText = evidence.length ? ` Evidence from CV suggests: ${evidence.join(" ")}` : "";

  return `${candidateResult.candidateName} looks like ${fitLevel} for "${context.job?.title || "this role"}" at the moment (rank ${candidateResult.rankingPosition}, ${(score * 100).toFixed(2)}%).${evidenceText}`;
};

const buildInterviewDecisionResponse = ({ candidateResult, context, recruiterMessage }) => {
  if (!candidateResult) {
    return buildCandidateAssessmentFallbackResponse({
      candidateResult,
      context,
      recruiterMessage,
    });
  }

  const score = Number(candidateResult.similarityScore || 0);
  const rank = Number(candidateResult.rankingPosition || 0);
  const rankLabel = Number.isFinite(rank) && rank > 0 ? `rank #${rank}` : "an available rank";
  const evidence = extractRelevantCvEvidence(candidateResult.extractedText, recruiterMessage, 2);
  const evidenceText = evidence.length ? ` Evidence: ${evidence.join(" ")}` : "";

  if (score >= 0.75) {
    return `Yes, ${candidateResult.candidateName} is a strong interview choice for "${context.job?.title || "this role"}" based on current ranking evidence (${rankLabel}, score ${(score * 100).toFixed(2)}%).${evidenceText}`;
  }

  if (score >= 0.6) {
    return `Yes, ${candidateResult.candidateName} is worth interviewing for "${context.job?.title || "this role"}", with moderate-to-strong fit in current rankings (${rankLabel}, score ${(score * 100).toFixed(2)}%).${evidenceText}`;
  }

  if (score >= 0.45) {
    return `${candidateResult.candidateName} is a borderline interview option right now for "${context.job?.title || "this role"}" (${rankLabel}, score ${(score * 100).toFixed(2)}%). I would prioritize stronger-ranked candidates first.${evidenceText}`;
  }

  return `I would not prioritize ${candidateResult.candidateName} for interview yet for "${context.job?.title || "this role"}" based on current ranking evidence (${rankLabel}, score ${(score * 100).toFixed(2)}%).${evidenceText}`;
};

const toScorePercent = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "n/a";
  }
  return `${(numeric * 100).toFixed(2)}%`;
};

const toSignedNumber = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "n/a";
  }

  if (numeric > 0) {
    return `+${numeric}`;
  }

  return `${numeric}`;
};

const buildMethodComparisonUnavailableResponse = ({ context, methodComparison }) => {
  const missing = [];
  if (!methodComparison.hasTfidf) {
    missing.push("TF-IDF");
  }
  if (!methodComparison.hasEmbedding) {
    missing.push("embedding");
  }

  return `I cannot run a TF-IDF vs embedding comparison for "${context.job?.title || "this role"}" yet because ${missing.join(" and ")} results are missing. Generate both methods first, then ask again.`;
};

const buildMethodComparisonCandidateFallbackResponse = ({
  candidateComparison,
  methodComparison,
  context,
}) => {
  if (!candidateComparison) {
    const names = methodComparison.candidateComparisons
      .slice(0, 5)
      .map((item) => item.name)
      .filter(Boolean);
    const options = names.length ? ` Available candidates: ${names.join(", ")}.` : "";
    return `I could not match that candidate in the current comparison set for "${context.job?.title || "this role"}".${options}`;
  }

  if (!candidateComparison.hasBothMethods) {
    return `${candidateComparison.name} is present in ${candidateComparison.methodAvailability === "tfidf_only" ? "TF-IDF" : "embedding"} results but missing from the other method, so I cannot compute rank delta yet.`;
  }

  const rankDeltaText = toSignedNumber(candidateComparison.rankDelta);
  const direction = (candidateComparison.rankDelta || 0) > 0 ? "up" : (candidateComparison.rankDelta || 0) < 0 ? "down" : "unchanged";

  return `${candidateComparison.name} is ranked #${candidateComparison.embeddingRank} by embedding and #${candidateComparison.tfidfRank} by TF-IDF (rank delta ${rankDeltaText}). Scores are ${toScorePercent(candidateComparison.embeddingScore)} vs ${toScorePercent(candidateComparison.tfidfScore)}. That means the candidate moved ${direction} under embeddings based on the current ranking data.`;
};

const buildMethodComparisonJobFallbackResponse = ({
  intent,
  recruiterMessage,
  methodComparison,
  selectedComparisons,
}) => {
  if (intent === "biggest_improvement") {
    const top = selectedComparisons[0] || methodComparison.biggestImprovement;
    if (!top) {
      return "No candidate improved in rank under embeddings compared with TF-IDF in the shared result set.";
    }

    const topList = selectedComparisons
      .slice(0, 3)
      .map((item) => `${item.name} (${toSignedNumber(item.rankDelta)})`)
      .join(", ");

    return `${top.name} improved the most under embeddings, moving from rank #${top.tfidfRank} to #${top.embeddingRank} (${toSignedNumber(top.rankDelta)}). Top movers: ${topList}.`;
  }

  if (intent === "biggest_drop") {
    const top = selectedComparisons[0] || methodComparison.biggestDrop;
    if (!top) {
      return "No candidate dropped in rank under embeddings compared with TF-IDF in the shared result set.";
    }

    const dropList = selectedComparisons
      .slice(0, 3)
      .map((item) => `${item.name} (${toSignedNumber(item.rankDelta)})`)
      .join(", ");

    return `${top.name} dropped the most under embeddings, moving from TF-IDF rank #${top.tfidfRank} to embedding rank #${top.embeddingRank} (${toSignedNumber(top.rankDelta)}). Largest drops: ${dropList}.`;
  }

  const changedMostRequested = CHANGED_MOST_REGEX.test(recruiterMessage);
  if (changedMostRequested && methodComparison.changedMost) {
    const top = methodComparison.changedMost;
    return `${top.name} changed the most between methods: TF-IDF rank #${top.tfidfRank} vs embedding rank #${top.embeddingRank} (${toSignedNumber(top.rankDelta)}).`;
  }

  if (!selectedComparisons.length) {
    return "I could not find candidates with rank changes between TF-IDF and embedding for the current query.";
  }

  const movers = selectedComparisons
    .slice(0, 3)
    .map((item) => `${item.name} (${toSignedNumber(item.rankDelta)})`)
    .join(", ");

  return `Across both methods, the main rank movements are: ${movers}. Positive deltas mean improvement under embeddings; negative deltas mean a drop.`;
};

const buildMethodQualityFallbackResponse = ({ methodComparison }) => {
  const { improvementCount, dropCount, noChangeCount } = methodComparison.summary;

  if (!methodComparison.bothMethodComparisons.length) {
    return "I do not have enough shared candidates across TF-IDF and embedding to discuss method quality yet.";
  }

  if (improvementCount > dropCount) {
    return `Based on rank movement only, embeddings appear stronger for this role: ${improvementCount} candidates moved up, ${dropCount} moved down, and ${noChangeCount} did not change. This is directional evidence, not a final quality verdict, because external evaluation metrics are not available in this chat context.`;
  }

  if (dropCount > improvementCount) {
    return `Based on rank movement only, TF-IDF appears comparatively stronger for this role: ${dropCount} candidates dropped under embeddings while ${improvementCount} moved up (${noChangeCount} unchanged). This is directional evidence, not a final quality verdict, because external evaluation metrics are not available in this chat context.`;
  }

  return `Rank movement is mixed for this role: ${improvementCount} candidates improved and ${dropCount} dropped under embeddings (${noChangeCount} unchanged). No method is clearly better from rank shifts alone, and external evaluation metrics are not available in this chat context.`;
};

const buildMethodComparisonFallbackResponse = ({
  intent,
  recruiterMessage,
  context,
  methodComparison,
  selectedComparisons,
  candidateComparison,
}) => {
  if (!methodComparison.hasTfidf || !methodComparison.hasEmbedding) {
    return buildMethodComparisonUnavailableResponse({ context, methodComparison });
  }

  if (intent === "compare_methods_for_candidate") {
    return buildMethodComparisonCandidateFallbackResponse({
      candidateComparison,
      methodComparison,
      context,
    });
  }

  if (intent === "method_quality_question") {
    return buildMethodQualityFallbackResponse({ methodComparison });
  }

  return buildMethodComparisonJobFallbackResponse({
    intent,
    recruiterMessage,
    methodComparison,
    selectedComparisons,
  });
};

const toComparableSearchResult = (item) => ({
  candidateId: item.candidateId,
  candidateName: item.name,
  candidateEmail: item.email,
  rankingPosition: item.embeddingRank ?? item.tfidfRank ?? 999,
  embeddingRank: item.embeddingRank,
  tfidfRank: item.tfidfRank,
});

const messageLikelyRefersToPreviousCandidate = (recruiterMessage) => {
  const normalized = normalizeWords(recruiterMessage);
  if (!normalized) {
    return false;
  }

  if (/\bwho should i interview\b/i.test(normalized)) {
    return false;
  }

  if (CANDIDATE_REFERENCE_REGEX.test(normalized)) {
    return true;
  }

  if (INTERVIEW_DECISION_REGEX.test(normalized) && !/\bwho\b/i.test(normalized)) {
    return true;
  }

  return false;
};

const mapConversationResultToCandidate = ({ result, candidatesById, candidatesByName }) => {
  const candidateId = String(result?.candidateId || result?.id || "").trim();
  if (candidateId && candidatesById.has(candidateId)) {
    return candidatesById.get(candidateId);
  }

  const candidateName = normalizeWords(result?.candidateName || result?.name || "");
  if (candidateName && candidatesByName.has(candidateName)) {
    return candidatesByName.get(candidateName);
  }

  return null;
};

const dedupeCandidates = (candidates = []) => {
  const seen = new Set();
  const output = [];

  for (const candidate of candidates) {
    const key = String(candidate?.candidateId || candidate?.id || candidate?.name || "").trim();
    if (!key || seen.has(key)) {
      continue;
    }

    seen.add(key);
    output.push(candidate);
  }

  return output;
};

const resolveConversationCandidateReferences = ({ recruiterMessage, conversation, results }) => {
  if (!messageLikelyRefersToPreviousCandidate(recruiterMessage)) {
    return [];
  }

  if (!Array.isArray(conversation) || !conversation.length || !Array.isArray(results) || !results.length) {
    return [];
  }

  const candidatesById = new Map();
  const candidatesByName = new Map();
  for (const item of results) {
    const candidateId = String(item?.candidateId || item?.id || "").trim();
    const candidateName = normalizeWords(item?.candidateName || item?.name || "");

    if (candidateId) {
      candidatesById.set(candidateId, item);
    }

    if (candidateName) {
      candidatesByName.set(candidateName, item);
    }
  }

  // Traverse from latest to oldest to capture the most recent candidate discussion.
  for (let index = conversation.length - 1; index >= 0; index -= 1) {
    const entry = conversation[index];
    if (!entry || typeof entry !== "object") {
      continue;
    }

    if (Array.isArray(entry.results) && entry.results.length) {
      const mappedFromResults = entry.results
        .map((result) =>
          mapConversationResultToCandidate({
            result,
            candidatesById,
            candidatesByName,
          })
        )
        .filter(Boolean);

      if (mappedFromResults.length) {
        return dedupeCandidates(mappedFromResults);
      }
    }

    const entryText = String(entry.text || "").trim();
    if (!entryText) {
      continue;
    }

    const mentionedInText = detectMentionedCandidates({
      message: entryText,
      results,
    });

    if (mentionedInText.length) {
      return dedupeCandidates(mentionedInText);
    }
  }

  return [];
};

const byAbsoluteRankDelta = (a, b) => {
  const absA = Math.abs(a.rankDelta || 0);
  const absB = Math.abs(b.rankDelta || 0);

  if (absB !== absA) {
    return absB - absA;
  }

  const scoreAbsA = Math.abs(a.scoreDelta || 0);
  const scoreAbsB = Math.abs(b.scoreDelta || 0);
  return scoreAbsB - scoreAbsA;
};

const selectComparisonResultsForIntent = ({
  intent,
  recruiterMessage,
  parsedQuery,
  methodComparison,
  mentionedCandidates,
}) => {
  const requestedTopK = parsedQuery.topK || 5;
  const significantOnly = /\bsignificant(?:ly)?\b/i.test(recruiterMessage);
  const minimumRankDelta = significantOnly ? SIGNIFICANT_RANK_DELTA : 1;

  const improvements = methodComparison.topImprovements.filter(
    (item) => (item.rankDelta || 0) >= minimumRankDelta
  );
  const drops = methodComparison.topDrops.filter(
    (item) => Math.abs(item.rankDelta || 0) >= minimumRankDelta
  );
  const changedByAbs = methodComparison.bothMethodComparisons
    .filter((item) => Math.abs(item.rankDelta || 0) >= minimumRankDelta)
    .sort(byAbsoluteRankDelta);

  if (intent === "compare_methods_for_candidate") {
    return mentionedCandidates.length ? [mentionedCandidates[0]] : [];
  }

  if (intent === "biggest_improvement") {
    return improvements.slice(0, requestedTopK);
  }

  if (intent === "biggest_drop") {
    return drops.slice(0, requestedTopK);
  }

  if (intent === "method_quality_question") {
    return changedByAbs.slice(0, Math.max(3, Math.min(requestedTopK, 5)));
  }

  const changedMostRequested = CHANGED_MOST_REGEX.test(recruiterMessage);
  if (changedMostRequested && methodComparison.changedMost) {
    if (Math.abs(methodComparison.changedMost.rankDelta || 0) >= minimumRankDelta) {
      return [methodComparison.changedMost];
    }
    return [];
  }

  const asksForEmbeddingImprovements = IMPROVED_UNDER_EMBEDDING_REGEX.test(recruiterMessage);
  const asksForDrops = DROPPED_UNDER_EMBEDDING_REGEX.test(recruiterMessage);

  if (asksForEmbeddingImprovements && !asksForDrops) {
    return improvements.slice(0, requestedTopK);
  }

  if (asksForDrops) {
    return drops.slice(0, requestedTopK);
  }

  return changedByAbs.slice(0, requestedTopK);
};

export const handleRecruiterChatQuery = async ({
  jobId,
  message,
  conversation = [],
  conversationHistory = [],
}) => {
  const recruiterMessage = String(message || "").trim();
  const parsedQuery = parseChatQuery(recruiterMessage);
  const context = await buildChatContext({
    jobId,
    recruiterMessage,
    preferredMethod: parsedQuery.method,
  });

  if (!context.job) {
    return {
      response:
        "I could not find job and ranking context yet. Please create a job, upload candidates, and generate rankings first.",
      results: [],
      followUpSuggestions: [
        "Generate rankings for a selected job",
        "Show top 5 candidates",
        "Suggest a shortlist",
      ],
      context: {
        jobId: "",
        method: parsedQuery.method || "embedding",
        comparisonMode: false,
      },
    };
  }

  const isMethodComparisonQuery = detectMethodComparisonQuery({ recruiterMessage });
  let methodComparison = null;

  if (isMethodComparisonQuery) {
    methodComparison = await buildMethodComparisonContext({ jobId: context.job.id });
  }

  const mentionDetectionSource = methodComparison
    ? methodComparison.candidateComparisons.map((item) => toComparableSearchResult(item))
    : context.results;

  const explicitlyMentionedCandidates = detectMentionedCandidates({
    message: recruiterMessage,
    results: mentionDetectionSource,
  });

  const conversationReferencedCandidates = resolveConversationCandidateReferences({
    recruiterMessage,
    conversation,
    results: mentionDetectionSource,
  });

  const mentionedCandidates = explicitlyMentionedCandidates.length
    ? explicitlyMentionedCandidates
    : conversationReferencedCandidates;

  const intent = inferChatIntent({
    recruiterMessage,
    parsedQuery,
    mentionedCandidates,
    isMethodComparisonQuery,
  });

  if (intent === "greeting") {
    return {
      response:
        "Hello. I can help you assess candidates, compare profiles, explain rankings, and suggest interview shortlists based on CV evidence.",
      results: [],
      followUpSuggestions: [
        "Show top 5 candidates",
        "Compare the top 2 candidates",
        "Suggest a shortlist",
      ],
      context: {
        jobId: context.job.id,
        method: context.method,
        comparisonMode: false,
      },
    };
  }

  if (intent === "ack") {
    return {
      response:
        "Understood. If you want, I can compare candidates, explain one profile, or suggest a shortlist.",
      results: [],
      followUpSuggestions: [
        "Compare the top 2 candidates",
        "How good is <candidate name>?",
        "Suggest a shortlist",
      ],
      context: {
        jobId: context.job.id,
        method: context.method,
        comparisonMode: false,
      },
    };
  }

  if (intent === "out_of_scope") {
    return {
      response: OUT_OF_SCOPE_RESPONSE,
      results: [],
      followUpSuggestions: buildFollowUpSuggestions({
        method: context.method,
        resultCount: 0,
      }),
      context: {
        jobId: context.job.id,
        method: context.method,
        comparisonMode: false,
      },
    };
  }

  const isMethodComparisonIntent = METHOD_COMPARISON_INTENTS.has(intent);

  let workingResults = [];
  let candidateFocus = null;
  let workingComparisonResults = [];
  let candidateComparisonFocus = null;

  if (isMethodComparisonIntent) {
    if (!methodComparison) {
      methodComparison = await buildMethodComparisonContext({ jobId: context.job.id });
    }

    const mentionedComparisonCandidates = mentionedCandidates.map((item) => {
      const candidateId = String(item.candidateId || "");
      return methodComparison.candidateComparisons.find(
        (comparisonItem) => comparisonItem.candidateId === candidateId
      );
    }).filter(Boolean);

    workingComparisonResults = selectComparisonResultsForIntent({
      intent,
      recruiterMessage,
      parsedQuery,
      methodComparison,
      mentionedCandidates: mentionedComparisonCandidates,
    });

    if (intent === "compare_methods_for_candidate") {
      candidateComparisonFocus = workingComparisonResults[0] || mentionedComparisonCandidates[0] || null;
    }
  } else if (intent === "candidate_assessment") {
    candidateFocus = mentionedCandidates[0] || null;
    workingResults = applyResultFilters({
      results: candidateFocus ? [candidateFocus] : [],
      parsedQuery,
      defaultTopK: 1,
    });
  } else if (intent === "comparison" && mentionedCandidates.length >= 2) {
    workingResults = applyResultFilters({
      results: mentionedCandidates.slice(0, 2),
      parsedQuery,
      defaultTopK: 2,
    });
  } else if (intent === "comparison") {
    workingResults = applyResultFilters({
      results: context.results,
      parsedQuery,
      defaultTopK: 2,
    });
  } else if (intent === "shortlist") {
    workingResults = applyResultFilters({
      results: context.results,
      parsedQuery,
      defaultTopK: 3,
    });
  } else if (intent === "recruiter_general") {
    workingResults = applyResultFilters({
      results: context.results,
      parsedQuery,
      defaultTopK: 5,
    });
  } else {
    workingResults = applyResultFilters({
      results: context.results,
      parsedQuery,
      defaultTopK: 5,
    });
  }

  const responseResults = isMethodComparisonIntent
    ? workingComparisonResults.map((item) => toResponseComparisonResult(item, context.job?.title || ""))
    : workingResults.map((item) => toResponseResult(item, recruiterMessage, context.job?.title || ""));
  const finalResponseResults = intent === "recruiter_general" ? [] : responseResults;

  let responseText = "";
  let dynamicFollowUpSuggestions = [];
  let usedGroqMainResponse = false;
  const shouldUseDeterministicInterviewDecision =
    !isMethodComparisonIntent &&
    intent === "candidate_assessment" &&
    INTERVIEW_DECISION_REGEX.test(recruiterMessage);

  if (shouldUseDeterministicInterviewDecision) {
    responseText = buildInterviewDecisionResponse({
      candidateResult: workingResults[0] || candidateFocus,
      context,
      recruiterMessage,
    });
  }

  try {
    if (responseText) {
      return {
        response: normalizeChatbotText(responseText),
        results: finalResponseResults,
        followUpSuggestions: buildFollowUpSuggestions({
          method: context.method,
          resultCount: finalResponseResults.length,
          intent,
          candidateName: candidateFocus?.candidateName || candidateComparisonFocus?.name,
        }),
        context: {
          jobId: context.job.id,
          method: context.method,
          comparisonMode: isMethodComparisonIntent,
        },
      };
    }

    const groundedPromptContext = isMethodComparisonIntent
      ? buildMethodComparisonPromptContext({
          recruiterMessage,
          parsedQuery,
          context,
          intent,
          methodComparison,
          comparisonResults: workingComparisonResults,
          candidateFocus: candidateComparisonFocus,
        })
      : buildGroundedPromptContext({
          recruiterMessage,
          parsedQuery,
          context,
          results: workingResults,
          intent,
          candidateFocus,
        });

    const groqResponsePayload = await generateGroqRecruiterResponse({
      recruiterMessage,
      groundedContext: groundedPromptContext,
      promptMode: isMethodComparisonIntent ? "method_comparison" : "standard",
      conversationHistory,
    });
    responseText = groqResponsePayload?.response || "";
    dynamicFollowUpSuggestions = Array.isArray(groqResponsePayload?.followUpSuggestions)
      ? groqResponsePayload.followUpSuggestions
      : [];
    usedGroqMainResponse = true;
  } catch (error) {
    if (error.code === GROQ_NOT_CONFIGURED || error.code === GROQ_UNAVAILABLE) {
      if (isMethodComparisonIntent) {
        responseText = buildMethodComparisonFallbackResponse({
          intent,
          recruiterMessage,
          context,
          methodComparison,
          selectedComparisons: workingComparisonResults,
          candidateComparison: candidateComparisonFocus,
        });
      } else if (intent === "candidate_assessment") {
        responseText = buildCandidateAssessmentFallbackResponse({
          candidateResult: workingResults[0] || candidateFocus,
          context,
          recruiterMessage,
        });
      } else if (intent === "comparison") {
        responseText = buildComparisonFallbackResponse({
          context,
          results: workingResults,
        });
      } else {
        responseText = buildGeneralFallbackResponse({
          context,
          results: workingResults,
        });
      }
    } else {
      throw error;
    }
  }

  return {
    response: normalizeChatbotText(responseText),
    results: finalResponseResults,
    followUpSuggestions: usedGroqMainResponse
      ? dynamicFollowUpSuggestions
      : buildFollowUpSuggestions({
          method: context.method,
          resultCount: finalResponseResults.length,
          intent,
          candidateName: candidateFocus?.candidateName || candidateComparisonFocus?.name,
        }),
    context: {
      jobId: context.job.id,
      method: context.method,
      comparisonMode: isMethodComparisonIntent,
    },
  };
};
