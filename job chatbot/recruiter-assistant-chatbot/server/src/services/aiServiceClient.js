import fs from "fs/promises";

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8001";
const REQUEST_TIMEOUT_MS = 8000;

const parseJsonResponse = async (response) => {
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message = body.detail || body.message || "AI service request failed.";
    throw new Error(message);
  }

  return body;
};

const withNormalizedSlash = (url) => url.replace(/\/+$/, "");

const buildCandidateUrls = () => {
  const base = withNormalizedSlash(AI_SERVICE_URL);
  const candidates = [base];

  if (base.includes("127.0.0.1")) {
    candidates.push(base.replace("127.0.0.1", "localhost"));
  }

  if (base.includes("localhost")) {
    candidates.push(base.replace("localhost", "127.0.0.1"));
  }

  return [...new Set(candidates)];
};

const requestAiService = async (endpoint, options) => {
  const candidateUrls = buildCandidateUrls();
  let lastNetworkError = null;

  for (const baseUrl of candidateUrls) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${baseUrl}${endpoint}`, {
        ...options,
        signal: controller.signal,
      });

      clearTimeout(timeout);
      return await parseJsonResponse(response);
    } catch (error) {
      clearTimeout(timeout);
      const isNetworkIssue =
        error?.message === "fetch failed" || error?.name === "AbortError";

      if (isNetworkIssue) {
        lastNetworkError = error;
        continue;
      }

      throw error;
    }
  }

  const reason =
    lastNetworkError?.cause?.code ||
    lastNetworkError?.cause?.message ||
    lastNetworkError?.message ||
    "network error";

  throw new Error(
    `Could not reach AI service. Tried: ${candidateUrls.join(", ")}. Last error: ${reason}`
  );
};

const postJson = (endpoint, payload) => {
  return requestAiService(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
};

const postFormData = (endpoint, formData) => {
  return requestAiService(endpoint, {
    method: "POST",
    body: formData,
  });
};

export const extractTextWithAiService = async ({ filePath, filename, mimetype }) => {
  const fileBuffer = await fs.readFile(filePath);
  const formData = new FormData();
  const blob = new Blob([fileBuffer], { type: mimetype || "application/octet-stream" });

  formData.append("file", blob, filename || "cv-file");

  const data = await postFormData("/extract-text", formData);
  return data.extracted_text || "";
};

export const extractNameEmailWithAiService = async ({ text, filename }) => {
  const data = await postJson("/extract-name-email", {
    text: text || "",
    filename: filename || "",
  });
  return { name: data.name || "Unknown", email: data.email || "" };
};

export const rankTfidfWithAiService = async ({ jobDescription, candidates }) => {
  const data = await postJson("/rank/tfidf", {
    job_description: jobDescription || "",
    candidates: candidates.map((candidate) => ({
      candidate_id: String(candidate._id),
      text: candidate.extractedText || "",
    })),
  });

  return data.results || [];
};

export const rankEmbeddingWithAiService = async ({ jobDescription, candidates }) => {
  const data = await postJson("/rank/embedding", {
    job_description: jobDescription || "",
    candidates: candidates.map((candidate) => ({
      candidate_id: String(candidate._id),
      text: candidate.extractedText || "",
    })),
  });

  return data.results || [];
};
