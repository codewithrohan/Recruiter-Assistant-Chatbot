const RECRUITER_SCOPE_TERMS = [
  "how good",
  "worth interviewing",
  "strong fit",
  "good fit",
  "promising",
  "what about",
  "tell me about",
  "candidate",
  "candidates",
  "job",
  "role",
  "ranking",
  "rank",
  "score",
  "shortlist",
  "interview",
  "compare",
  "match",
  "cv",
  "resume",
  "experience",
  "background",
  "strength",
  "weakness",
  "embedding",
  "tfidf",
  "semantic",
  "filter",
  "hire",
  "hiring",
  "culture fit",
  "collaborative",
  "adaptable",
  "skills",
];

const GREETING_REGEX = /^(hi|hello|hey|good morning|good afternoon|good evening)\b/i;
const ACK_OR_FEEDBACK_REGEX = /^(ok|okay|no|nope|thanks|thank you|cool|fine|alright)\b/i;
const CANDIDATE_ASSESSMENT_REGEX =
  /\b(how good is|what about|tell me about|worth interviewing|strong fit|good fit|seems? promising|promising|should i interview|is .* worth|how does .* look|is .* suitable)\b/i;
const COMPARISON_REGEX = /\b(compare|vs|versus)\b/i;
const SHORTLIST_REGEX = /\b(shortlist|interview first|who should i interview)\b/i;
const EXPLANATION_REGEX = /\b(why|explain|what matched|reason|justify)\b/i;
const RANKING_QUERY_REGEX =
  /\b(show|top|rank|highest|best|score|above|filter|embedding|tfidf|semantic|list)\b/i;
const OBVIOUSLY_UNRELATED_REGEX =
  /\b(weather|temperature|rain|football|cricket|movie|recipe|bitcoin|stock market|astrology|horoscope|therapy|medical diagnosis|programming bug|javascript|python code)\b/i;

const EMBEDDING_REGEX = /\b(embedding|embeddings|semantic|semantics|semantically|semantic matching)\b/i;
const TFIDF_REGEX = /\b(tf[\s-]?idf|keyword overlap|keyword-based|term frequency)\b/i;
const METHOD_SPAN_REGEX =
  /\b(across both methods|between(?: the)?(?: two)? methods|across methods|both methods)\b/i;
const METHOD_DELTA_REGEX =
  /\b(improv(?:e|ed|ement|ing)|moved? up|moved? down|drop(?:ped)?|changed?|delta|difference|higher|lower|better|worse|biggest movers?)\b/i;
const BIGGEST_IMPROVEMENT_REGEX =
  /\b(improved most|moved up the most|biggest improvement|most improved|biggest mover|improvement under embeddings|embedding rank is better|better than tf[\s-]?idf|show candidates whose embedding rank is better)\b/i;
const BIGGEST_DROP_REGEX =
  /\b(biggest drop|dropped under embeddings|who dropped|moved down the most|worse under embeddings|declined most|largest drop)\b/i;
const METHOD_QUALITY_REGEX =
  /\b(which method seems better|which method is better|method seems better|semantic matching appear more useful|is embedding doing better|embedding doing better|does semantic matching appear more useful|is embedding better than tf[\s-]?idf|is tf[\s-]?idf better than embeddings?)\b/i;
const CANDIDATE_METHOD_COMPARISON_REGEX =
  /\b(compare .* for|how did .* perform across|why did .* rank .* higher)\b/i;

const normalizeText = (text) => String(text || "").toLowerCase();

const isRecruiterScopedMessage = (message) => {
  const normalized = normalizeText(message);
  return RECRUITER_SCOPE_TERMS.some((term) => normalized.includes(term));
};

export const detectMethodComparisonQuery = ({ recruiterMessage }) => {
  const normalized = normalizeText(recruiterMessage);
  const mentionsEmbedding = EMBEDDING_REGEX.test(normalized);
  const mentionsTfidf = TFIDF_REGEX.test(normalized);

  if (mentionsEmbedding && mentionsTfidf) {
    return true;
  }

  if (METHOD_SPAN_REGEX.test(normalized)) {
    return true;
  }

  if (METHOD_QUALITY_REGEX.test(normalized)) {
    return true;
  }

  if ((mentionsEmbedding || mentionsTfidf) && METHOD_DELTA_REGEX.test(normalized)) {
    return true;
  }

  return false;
};

export const inferChatIntent = ({
  recruiterMessage,
  parsedQuery,
  mentionedCandidates = [],
  isMethodComparisonQuery = false,
}) => {
  const normalized = normalizeText(recruiterMessage);
  const isGreetingOnly =
    GREETING_REGEX.test(recruiterMessage.trim()) &&
    normalized.split(/\s+/).length <= 5 &&
    !RANKING_QUERY_REGEX.test(normalized);

  if (isGreetingOnly) {
    return "greeting";
  }

  if (ACK_OR_FEEDBACK_REGEX.test(recruiterMessage.trim()) && normalized.split(/\s+/).length <= 3) {
    return "ack";
  }

  if (OBVIOUSLY_UNRELATED_REGEX.test(normalized)) {
    return "out_of_scope";
  }

  if (isMethodComparisonQuery) {
    if (METHOD_QUALITY_REGEX.test(normalized)) {
      return "method_quality_question";
    }

    if (BIGGEST_DROP_REGEX.test(normalized)) {
      return "biggest_drop";
    }

    if (BIGGEST_IMPROVEMENT_REGEX.test(normalized)) {
      return "biggest_improvement";
    }

    if (mentionedCandidates.length >= 1 || CANDIDATE_METHOD_COMPARISON_REGEX.test(normalized)) {
      return "compare_methods_for_candidate";
    }

    return "compare_methods_for_job";
  }

  if (mentionedCandidates.length >= 2) {
    // Two or more named candidates always means the recruiter wants data on both,
    // regardless of whether "compare/vs" keywords are present.
    return "comparison";
  }

  if (mentionedCandidates.length === 1) {
    return "candidate_assessment";
  }

  if (CANDIDATE_ASSESSMENT_REGEX.test(normalized)) {
    return "candidate_assessment";
  }

  if (COMPARISON_REGEX.test(normalized)) {
    return "comparison";
  }

  if (SHORTLIST_REGEX.test(normalized)) {
    return "shortlist";
  }

  if (EXPLANATION_REGEX.test(normalized)) {
    return "explanation";
  }

  if (
    parsedQuery.method ||
    parsedQuery.threshold !== null ||
    parsedQuery.keyword ||
    RANKING_QUERY_REGEX.test(normalized)
  ) {
    return "ranking_filter";
  }

  if (isRecruiterScopedMessage(recruiterMessage)) {
    return "recruiter_general";
  }

  return "recruiter_general";
};
