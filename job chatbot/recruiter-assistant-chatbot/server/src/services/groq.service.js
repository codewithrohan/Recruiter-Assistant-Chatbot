import OpenAI from "openai";

const DEFAULT_GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const DEFAULT_GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const DEFAULT_GROQ_FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || "llama-3.1-8b-instant";
const GROQ_NOT_CONFIGURED = "GROQ_NOT_CONFIGURED";
const GROQ_UNAVAILABLE = "GROQ_UNAVAILABLE";
const DEFAULT_MAX_TOKENS = 400;

let client;

const getGroqClient = () => {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    const error = new Error("GROQ_API_KEY is missing.");
    error.code = GROQ_NOT_CONFIGURED;
    throw error;
  }

  if (!client) {
    client = new OpenAI({
      apiKey,
      baseURL: process.env.GROQ_BASE_URL || DEFAULT_GROQ_BASE_URL,
    });
  }

  return client;
};

const RECRUITER_SYSTEM_PROMPT = `
You are a recruiter assistant copilot for candidate ranking and shortlist support.

Rules:
1) Only use the context provided in the prompt.
2) Do not invent facts, skills, scores, or candidate attributes.
3) If context is insufficient, explicitly say so.
4) Stay within recruiter tasks: ranking, filtering, comparing, explaining matches, shortlisting.
5) Reject unrelated requests politely and redirect to recruiter tasks.
6) For subjective requests (culture fit, adaptability, collaboration), use cautious language:
   - "appears to", "may indicate", "based on available evidence"
   - never make definitive personality claims.
7) Keep answers natural, conversational, and recruiter-friendly (not robotic templates).
8) Keep answers concise, precise, and decision-support oriented (usually 2-4 sentences).
9) If CV evidence is provided, directly reference that evidence in plain language.
10) Do not repeat policy disclaimers unless the user asks about certainty/limitations.
11) Do not output raw contact details, URLs, or phone numbers unless explicitly asked.
12) Give the direct answer first. Keep it brief (1-3 sentences) unless user asks for details.
13) You have full memory of this conversation. Never repeat what was already said.
14) If the answer was already given, acknowledge it briefly and add only new information.
15) Never output markdown tables. Describe everything in plain conversational sentences.
16) Match the user's tone. If they are casual, be casual.

`.trim();

const FOLLOW_UP_SUGGESTIONS_PROMPT = `
Based on this recruiter assistant conversation, suggest 3 short
follow-up questions the recruiter might want to ask next.
Return ONLY a valid JSON array of 3 strings. No explanation,
no markdown, no extra text. Example:
["Why is candidate 1 ranked higher?", "Show me the shortlist",
"Compare top 2 candidates"]
`.trim();

const FOLLOW_UP_SUGGESTIONS_SYSTEM_PROMPT = `
You generate recruiter follow-up questions.
Return only a valid JSON array of exactly 3 short strings.
`.trim();

const extractResponseText = (response) => {
  const messageContent = response?.choices?.[0]?.message?.content;
  if (typeof messageContent === "string" && messageContent.trim()) {
    return messageContent.trim();
  }

  if (Array.isArray(messageContent)) {
    const joined = messageContent
      .map((item) => (typeof item?.text === "string" ? item.text : ""))
      .join(" ")
      .trim();
    if (joined) {
      return joined;
    }
  }

  return "";
};

const parseMaxTokens = () => {
  const parsed = Number(process.env.GROQ_MAX_TOKENS || DEFAULT_MAX_TOKENS);
  if (!Number.isFinite(parsed) || parsed < 64) {
    return DEFAULT_MAX_TOKENS;
  }
  return Math.floor(parsed);
};

const isRateLimitError = (error) => {
  if (error?.status === 429) {
    return true;
  }

  const message = String(error?.message || "").toLowerCase();
  return message.includes("rate limit") || message.includes("429");
};

const parseFollowUpSuggestions = (rawText) => {
  const toSuggestions = (value) => {
    if (!Array.isArray(value)) {
      return [];
    }

    return value
      .map((item) => String(item || "").trim())
      .filter(Boolean)
      .slice(0, 3);
  };

  const sourceText = String(rawText || "").trim();
  if (!sourceText) {
    return [];
  }

  try {
    return toSuggestions(JSON.parse(sourceText));
  } catch {
    // fall through to bracket extraction
  }

  const start = sourceText.indexOf("[");
  const end = sourceText.lastIndexOf("]");
  if (start === -1 || end <= start) {
    return [];
  }

  try {
    return toSuggestions(JSON.parse(sourceText.slice(start, end + 1)));
  } catch {
    return [];
  }
};

const requestChatCompletion = async ({ groqClient, model, userPrompt, conversationHistory = [] }) => {
  const response = await groqClient.chat.completions.create({
    model,
    messages: [
      {
        role: "system",
        content: RECRUITER_SYSTEM_PROMPT,
      },
      ...conversationHistory.slice(-8),
      {
        role: "user",
        content: userPrompt,
      },
    ],
    temperature: 0.4,
    max_tokens: parseMaxTokens(),
  });

  const text = extractResponseText(response);
  if (!text) {
    throw new Error("Groq returned an empty response.");
  }

  return text;
};

const requestFollowUpSuggestions = async ({
  groqClient,
  model,
  recruiterMessage,
  conversationHistory = [],
}) => {
  const response = await groqClient.chat.completions.create({
    model,
    messages: [
      {
        role: "system",
        content: FOLLOW_UP_SUGGESTIONS_SYSTEM_PROMPT,
      },
      ...conversationHistory.slice(-8),
      {
        role: "user",
        content: String(recruiterMessage || ""),
      },
      {
        role: "user",
        content: FOLLOW_UP_SUGGESTIONS_PROMPT,
      },
    ],
    temperature: 0.4,
    max_tokens: 100,
  });

  const text = extractResponseText(response);
  return parseFollowUpSuggestions(text);
};

export const generateGroqRecruiterResponse = async ({
  recruiterMessage,
  groundedContext,
  promptMode = "standard",
  conversationHistory = [],
}) => {
  const groqClient = getGroqClient();
  const primaryModel = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const fallbackModel = process.env.GROQ_FALLBACK_MODEL || DEFAULT_GROQ_FALLBACK_MODEL;
  const comparisonInstructions =
    promptMode === "method_comparison"
      ? `
Method-comparison instructions:
- Use rankDelta and scoreDelta values exactly as provided.
- Explain differences with evidence from tfidfExplanation/embeddingExplanation or CV evidence only.
- Avoid abstract claims about method superiority unless supported by observed rank movement data.
- If evaluation metrics are missing in context, state that clearly and cautiously.
      `.trim()
      : "";

  const userPrompt = `
Recruiter query:
${recruiterMessage}

${comparisonInstructions}

Grounded context JSON:
${JSON.stringify(groundedContext, null, 2)}

  Respond as a recruiter assistant using only this context.
  `.trim();

  const mainResponsePromise = (async () => {
    try {
      return await requestChatCompletion({
        groqClient,
        model: primaryModel,
        userPrompt,
        conversationHistory,
      });
    } catch (error) {
      if (error?.code === GROQ_NOT_CONFIGURED) {
        throw error;
      }

      if (fallbackModel && fallbackModel !== primaryModel && isRateLimitError(error)) {
        try {
          return await requestChatCompletion({
            groqClient,
            model: fallbackModel,
            userPrompt,
            conversationHistory,
          });
        } catch (fallbackError) {
          if (fallbackError?.code === GROQ_NOT_CONFIGURED) {
            throw fallbackError;
          }

          console.error("[groq] fallback model call failed", fallbackError);
        }
      }

      console.error("[groq] chat completion API call failed", error);
      const unavailableError = new Error("Groq is temporarily unavailable.");
      unavailableError.code = GROQ_UNAVAILABLE;
      throw unavailableError;
    }
  })();

  const followUpSuggestionsPromise = requestFollowUpSuggestions({
    groqClient,
    model: primaryModel,
    recruiterMessage,
    conversationHistory,
  }).catch((error) => {
    console.error("[groq] follow-up suggestions API call failed", error);
    return [];
  });

  const [responseText, followUpSuggestions] = await Promise.all([
    mainResponsePromise,
    followUpSuggestionsPromise,
  ]);

  return {
    response: responseText,
    followUpSuggestions,
  };
};

export { GROQ_NOT_CONFIGURED, GROQ_UNAVAILABLE };
