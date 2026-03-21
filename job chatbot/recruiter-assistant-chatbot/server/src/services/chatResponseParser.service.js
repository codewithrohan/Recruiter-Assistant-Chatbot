const MAX_RESPONSE_LENGTH = 2000;

const DEFAULT_FOLLOW_UPS = [
  "Compare the top 2 candidates",
  "Explain why the first candidate ranked highest",
  "Suggest a shortlist for first-round interviews",
];

const METHOD_COMPARISON_FOLLOW_UPS = [
  "Show the biggest movers under embeddings",
  "Compare TF-IDF and embedding for the top 3 candidates",
  "Show which candidates dropped under embeddings",
];

export const normalizeChatbotText = (text) => {
  const normalized = String(text || "").trim();
  if (!normalized) {
    return "I could not generate a grounded response from the available data.";
  }

  return normalized.slice(0, MAX_RESPONSE_LENGTH);
};

export const buildFollowUpSuggestions = ({ method, resultCount, intent, candidateName }) => {
  if (
    intent === "compare_methods_for_candidate" ||
    intent === "compare_methods_for_job" ||
    intent === "biggest_improvement" ||
    intent === "biggest_drop" ||
    intent === "method_quality_question"
  ) {
    if (intent === "compare_methods_for_candidate" && candidateName) {
      return [
        `Explain why ${candidateName} changed under semantic matching`,
        "Show the biggest movers under embeddings",
        "Show which candidates dropped under embeddings",
      ];
    }

    if (intent === "biggest_drop") {
      return [
        "Show the biggest movers under embeddings",
        "Compare TF-IDF and embedding for the top 3 candidates",
        "Explain why the largest drop happened",
      ];
    }

    return METHOD_COMPARISON_FOLLOW_UPS.slice(0, 3);
  }

  if (intent === "candidate_assessment" && candidateName) {
    return [
      `Compare ${candidateName} with the top-ranked candidate`,
      `Explain ${candidateName}'s strongest matching evidence`,
      "Suggest a shortlist for first-round interviews",
    ];
  }

  const suggestions = [...DEFAULT_FOLLOW_UPS];

  if (method === "embedding") {
    suggestions[0] = "Compare the top 2 embedding-ranked candidates";
  }

  if (resultCount > 0) {
    suggestions[2] = "Show only candidates above 0.8";
  }

  return suggestions.slice(0, 3);
};
