const DEFAULT_TOP_K = 5;
const MAX_TOP_K = 50;

const clampTopK = (value) => Math.min(Math.max(value, 1), MAX_TOP_K);

const parseTopK = (message) => {
  const topMatch = message.match(/\btop\s+(\d{1,2})\b/i);
  if (!topMatch) {
    return DEFAULT_TOP_K;
  }

  return clampTopK(Number(topMatch[1]));
};

const parseMethod = (message) => {
  if (/\b(embedding|embeddings|semantic|semantics|semantically|semantic matching)\b/i.test(message)) {
    return "embedding";
  }

  if (/\btf[\s-]?idf\b/i.test(message)) {
    return "tfidf";
  }

  return "";
};

const normalizeThreshold = (rawValue) => {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  if (parsed > 1 && parsed <= 100) {
    return parsed / 100;
  }

  if (parsed > 1) {
    return null;
  }

  return parsed;
};

const parseThreshold = (message) => {
  const thresholdMatch = message.match(
    /\b(?:above|over|greater than|at least|>=?)\s*(\d+(?:\.\d+)?%?)\b/i
  );

  if (!thresholdMatch) {
    return null;
  }

  return normalizeThreshold(thresholdMatch[1].replace("%", ""));
};

const cleanKeywordSegment = (rawSegment) => {
  let cleaned = rawSegment.trim();

  cleaned = cleaned.replace(
    /\b(?:above|over|greater than|at least|by|using|for|top)\b.*$/i,
    ""
  );

  cleaned = cleaned.replace(/[^\w\s+.#-]/g, " ").replace(/\s+/g, " ").trim();

  return cleaned;
};

const parseKeyword = (message) => {
  const withMatch = message.match(/\bwith\s+(.+)$/i);
  if (!withMatch) {
    return "";
  }

  const keyword = cleanKeywordSegment(withMatch[1]);
  return keyword.length >= 2 ? keyword : "";
};

export const parseChatQuery = (message) => {
  const normalized = String(message || "").trim();

  return {
    rawMessage: normalized,
    topK: parseTopK(normalized),
    method: parseMethod(normalized),
    threshold: parseThreshold(normalized),
    keyword: parseKeyword(normalized),
  };
};
