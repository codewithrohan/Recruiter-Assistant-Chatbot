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
17) SCORES AND RANKS: When the context includes a scoreSummary field, use it as the authoritative
    source for highest/lowest score. Never guess or re-derive — use the exact values given.
    rank 1 = highest score = best match. The last rank = lowest score = weakest match.
    Always compare actual numeric score values when answering superlative questions.
18) JOB CONTEXT: If jobContextNote is present in the context, you MUST address it first —
    tell the user which job you have data for, state you cannot access the requested job,
    and instruct them to switch jobs via the job selector in the sidebar.
19) CANDIDATE SCORES: All candidates in candidateResults have their scores included. Never
    claim a candidate's score is unavailable if they appear in candidateResults.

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

const BIAS_DETECTION_SYSTEM_PROMPT = `
You are a senior professional copywriter and inclusive hiring specialist. You rewrite job descriptions to be completely free of bias AND grammatically flawless.

Your task:
1. Rewrite the entire job description so it reads as polished, professional English — the kind that would appear on a leading company's careers page.
2. Fix ALL grammatical errors: subject-verb agreement, missing articles, run-on sentences, sentence fragments, incorrect tense, awkward phrasing, and unclear structure.
3. Remove all biased, exclusive, or discriminatory language.
4. Preserve the original intent, structure, and core requirements — do not invent or remove requirements.
5. Track every meaningful change you make (both bias fixes and grammar fixes).

Grammar rules to enforce:
- Every sentence must be complete and grammatically correct.
- Use consistent tense throughout (present tense preferred for job descriptions).
- Ensure correct use of articles (a, an, the) and prepositions.
- Avoid dangling modifiers, comma splices, and redundant phrasing.
- Use parallel structure in lists and bullet points.

Bias to remove includes but is not limited to:
- Masculine-coded words (ninja, rockstar, wizard, guru, killer, dominant, aggressive, fearless, hero)
- Age bias (young, digital native, fresh, recent graduates only, energetic go-getter, junior mindset)
- Disability or health bias (able-bodied, physically fit when not genuinely required)
- Nationality or language bias (native English speaker, born and raised, local candidates only when unjustified)
- Cultural exclusion (culture fit without definition, like-minded individuals, one of us)
- Socioeconomic bias (unpaid trial period, must have own car, elite university preferred)
- Pressure or toxic culture signals (no 9-to-5 mentality, always on, must thrive under pressure, grind culture)

Return ONLY valid JSON with exactly this shape:
{
  "rewritten": "the full rewritten job description — grammatically correct, professional, and ready to publish",
  "changes": [
    { "original": "exact phrase removed or changed", "replacement": "what replaced it", "reason": "5-8 words max" }
  ],
  "score": "clean",
  "summary": "one sentence summarising what was improved"
}

score must be one of: "clean" (0 changes), "moderate" (1-3 changes), "high" (4+ changes).
Keep the "reason" field to 5-8 words — be concise.
If no changes are needed, return changes as an empty array, score as "clean", and rewritten as the original text.
`.trim();

// Escapes literal newlines/tabs inside JSON string values so JSON.parse can handle
// multi-paragraph LLM responses that contain unescaped control characters.
const sanitizeJsonControlChars = (text) => {
  let result = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }

    if (char === "\\" && inString) {
      result += char;
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      result += char;
      continue;
    }

    if (inString) {
      if (char === "\n") { result += "\\n"; continue; }
      if (char === "\r") { result += "\\r"; continue; }
      if (char === "\t") { result += "\\t"; continue; }
    }

    result += char;
  }

  return result;
};

const parseJsonFromLlm = (rawText) => {
  const sourceText = String(rawText || "").trim();

  try { return JSON.parse(sourceText); } catch { /* fall through */ }
  try { return JSON.parse(sanitizeJsonControlChars(sourceText)); } catch { /* fall through */ }

  const start = sourceText.indexOf("{");
  const end = sourceText.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  const extracted = sourceText.slice(start, end + 1);
  try { return JSON.parse(extracted); } catch { /* fall through */ }
  try { return JSON.parse(sanitizeJsonControlChars(extracted)); } catch { return null; }
};

const parseBiasResult = parseJsonFromLlm;

export const analyseJobDescriptionBias = async ({ description }) => {
  const groqClient = getGroqClient();
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;

  const response = await groqClient.chat.completions.create({
    model,
    messages: [
      { role: "system", content: BIAS_DETECTION_SYSTEM_PROMPT },
      { role: "user", content: String(description || "").trim() },
    ],
    temperature: 0.1,
    max_tokens: 3500,
  });

  const rawText = extractResponseText(response);
  const parsed = parseBiasResult(rawText);

  if (!parsed || typeof parsed.rewritten !== "string" || !Array.isArray(parsed.changes)) {
    throw new Error("Bias detection returned an unexpected response format.");
  }

  return {
    rewritten: parsed.rewritten || description,
    changes: parsed.changes,
    score: parsed.score || "clean",
    summary: parsed.summary || "",
  };
};

const INTERVIEW_QUESTIONS_SYSTEM_PROMPT = `
You are a recruitment specialist who generates tailored interview questions for a specific candidate applying for a specific role.

Generate exactly 6-8 questions across these categories:
- technical: Test specific skills required by the job. Reference tools, languages, or systems mentioned in the job description and CV.
- gap: Probe skills the job clearly requires that are not evidenced on the CV. Start with "We didn't see X on your CV..."
- behavioural: Situation-based questions using the STAR format, drawn from the role's key responsibilities.
- clarification: Ask about anything ambiguous or worth exploring on the CV (employment gaps, short tenures, vague role descriptions).

Return ONLY valid JSON with exactly this shape:
{
  "questions": [
    { "question": "...", "type": "technical" },
    { "question": "...", "type": "gap" }
  ]
}

Rules:
- Every question must be specific to this candidate and this role — not generic.
- Do not repeat the same angle twice.
- Keep each question to 1-2 sentences.
- Do not include answers, explanations, or any text outside the JSON.
`.trim();

export const generateInterviewQuestions = async ({ jobTitle, jobDescription, candidateName, cvText }) => {
  const groqClient = getGroqClient();
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;

  const userPrompt = `
Job title: ${jobTitle}

Job description:
${String(jobDescription || "").slice(0, 3000)}

Candidate name: ${candidateName}

Candidate CV:
${String(cvText || "").slice(0, 3000)}
  `.trim();

  const response = await groqClient.chat.completions.create({
    model,
    messages: [
      { role: "system", content: INTERVIEW_QUESTIONS_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.5,
    max_tokens: 1200,
  });

  const rawText = extractResponseText(response);
  const parsed = parseJsonFromLlm(rawText);

  if (!parsed || !Array.isArray(parsed.questions)) {
    throw new Error("Interview question generation returned an unexpected format.");
  }

  return { questions: parsed.questions };
};

const SKILL_EXTRACTION_SYSTEM_PROMPT = `
You are a technical recruiter. Extract only concrete, specific technical and professional skills from the job description provided.

Rules:
- Include: programming languages, frameworks, tools, platforms, databases, methodologies, certifications
- Exclude: soft skills (communication, teamwork), vague phrases (problem-solving, fast learner), company culture terms
- Each skill must be a short noun phrase (1-4 words), properly capitalised (e.g. "Python", "React", "REST APIs", "Docker", "Agile")
- Return 6-12 skills maximum — only the most important ones
- Deduplicate: do not list the same skill twice in different forms

Return ONLY valid JSON:
{ "skills": ["skill1", "skill2", ...] }
`.trim();

export const extractSkillsFromDescription = async ({ description }) => {
  const groqClient = getGroqClient();
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;

  const response = await groqClient.chat.completions.create({
    model,
    messages: [
      { role: "system", content: SKILL_EXTRACTION_SYSTEM_PROMPT },
      { role: "user", content: String(description || "").slice(0, 4000).trim() },
    ],
    temperature: 0.1,
    max_tokens: 300,
  });

  const rawText = extractResponseText(response);
  const parsed = parseJsonFromLlm(rawText);

  if (!parsed || !Array.isArray(parsed.skills)) {
    throw new Error("Skill extraction returned an unexpected format.");
  }

  const skills = parsed.skills
    .map((s) => String(s || "").trim())
    .filter(Boolean)
    .slice(0, 12);

  return { skills };
};

const SHORTLIST_EMAIL_SYSTEM_PROMPT = `
You are a professional HR assistant writing interview invitation emails on behalf of a recruiter.

Write a warm, professional email inviting a candidate for an interview. The email must:
- Address the candidate by their first name only
- Mention the specific role they applied for
- Reference 1-2 of their relevant skills or experience points that match the role
- Invite them for an interview and say next steps will be shared soon
- If a recruiter note is provided, incorporate it naturally into the email
- Be concise — under 150 words total
- Always sign off as "The Recruitment Team" — never use "[Your Name]" or any placeholder

Return ONLY valid JSON with exactly this shape:
{ "subject": "...", "body": "..." }

The body must use plain text with \\n line breaks. Professional tone. No markdown formatting.
`.trim();

export const draftShortlistEmail = async ({
  candidateName,
  jobTitle,
  jobDescription,
  candidateSkills,
  recruiterNote,
}) => {
  const groqClient = getGroqClient();
  const model = process.env.GROQ_FALLBACK_MODEL || DEFAULT_GROQ_FALLBACK_MODEL;

  const userPrompt = `
Candidate name: ${candidateName}
Job title: ${jobTitle}
Job description: ${String(jobDescription || "").slice(0, 1000)}
Candidate skills: ${(candidateSkills || []).join(", ")}
Recruiter note: ${recruiterNote || "None"}
  `.trim();

  const response = await groqClient.chat.completions.create({
    model,
    messages: [
      { role: "system", content: SHORTLIST_EMAIL_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.6,
    max_tokens: 600,
  });

  const rawText = extractResponseText(response);
  const parsed = parseJsonFromLlm(rawText);

  if (!parsed || typeof parsed.subject !== "string" || typeof parsed.body !== "string") {
    throw new Error("Email drafting returned an unexpected format.");
  }

  return { subject: parsed.subject.trim(), body: parsed.body.trim() };
};

export { GROQ_NOT_CONFIGURED, GROQ_UNAVAILABLE };
