import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import MatchResult from "../src/models/MatchResult.js";

vi.mock("../src/services/aiServiceClient.js", () => ({
  extractTextWithAiService: vi.fn(),
  rankTfidfWithAiService: vi.fn(),
  rankEmbeddingWithAiService: vi.fn(),
}));

const {
  extractTextWithAiService,
  rankEmbeddingWithAiService,
  rankTfidfWithAiService,
} = await import("../src/services/aiServiceClient.js");
const { default: app } = await import("../src/app.js");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, "../uploads");

const registerAndLogin = async () => {
  const email = `tester_${Date.now()}@example.com`;
  const password = "password123";

  const registerResponse = await request(app).post("/api/auth/register").send({
    name: "Test Recruiter",
    email,
    password,
  });

  expect(registerResponse.status).toBe(201);
  expect(registerResponse.body.token).toBeTruthy();

  const loginResponse = await request(app).post("/api/auth/login").send({
    email,
    password,
  });

  expect(loginResponse.status).toBe(200);
  expect(loginResponse.body.token).toBeTruthy();

  return loginResponse.body.token;
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_BASE_URL;
  delete process.env.GROQ_MODEL;
  delete process.env.GROQ_FALLBACK_MODEL;

  extractTextWithAiService.mockImplementation(async ({ filename }) => {
    return `Extracted text from ${filename}`;
  });

  rankTfidfWithAiService.mockImplementation(async ({ candidates }) => {
    return candidates.map((candidate, index) => ({
      candidate_id: String(candidate._id),
      score: Number((0.9 - index * 0.1).toFixed(6)),
      rank: index + 1,
      explanation: "TF-IDF test ranking.",
      matched_snippet: "",
      matched_keywords: index === 0 ? ["python", "aws"] : ["docker"],
    }));
  });

  rankEmbeddingWithAiService.mockImplementation(async ({ candidates }) => {
    const embeddingOrder = [...candidates].sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""))
    );

    return embeddingOrder.map((candidate, index) => ({
      candidate_id: String(candidate._id),
      score: Number((0.96 - index * 0.12).toFixed(6)),
      rank: index + 1,
      explanation: "Embedding test ranking.",
      matched_snippet: "Relevant sentence from candidate CV.",
      matched_keywords:
        String(candidate.name || "").toLowerCase() === "alice"
          ? ["python", "fastapi", "semantic"]
          : ["aws"],
    }));
  });
});

afterAll(async () => {
  try {
    const entries = await fs.readdir(uploadsDir);
    const testFiles = entries.filter(
      (name) => name.includes("test_cv_") && (name.endsWith(".txt") || name.endsWith(".pdf"))
    );
    await Promise.all(testFiles.map((name) => fs.rm(path.join(uploadsDir, name), { force: true })));
  } catch {
    // Upload directory may not exist; no cleanup required.
  }
});

describe("Express pipeline integration", () => {
  it("registers and logs in a user", async () => {
    const token = await registerAndLogin();
    expect(token).toBeTruthy();
  });

  it("requires auth for creating jobs", async () => {
    const unauthorized = await request(app).post("/api/jobs").send({
      title: "Backend Engineer",
      description: "Python and APIs",
    });

    expect(unauthorized.status).toBe(401);
    expect(unauthorized.body.message).toMatch(/token/i);
  });

  it("runs upload -> extract -> save candidate -> generate tfidf/embedding -> chat query", async () => {
    const token = await registerAndLogin();
    const authHeader = { Authorization: `Bearer ${token}` };

    const jobResponse = await request(app)
      .post("/api/jobs")
      .set(authHeader)
      .send({
        title: "AI Backend Engineer",
        description: "Need Python, FastAPI, AWS, and 3+ years experience in UK.",
      });

    expect(jobResponse.status).toBe(201);
    const jobId = jobResponse.body.job._id;

    const uploadOne = await request(app)
      .post("/api/candidates/upload")
      .set(authHeader)
      .field("name", "Alice")
      .field("email", "alice@example.com")
      .field("jobId", jobId)
      .attach("cv", Buffer.from("Python FastAPI AWS in UK"), "test_cv_1.txt");

    expect(uploadOne.status).toBe(201);
    expect(uploadOne.body.candidate.extractedText).toContain("test_cv_1.txt");

    const uploadTwo = await request(app)
      .post("/api/candidates/upload")
      .set(authHeader)
      .field("name", "Bob")
      .field("email", "bob@example.com")
      .field("jobId", jobId)
      .attach("cv", Buffer.from("Docker CI CD"), "test_cv_2.txt");

    expect(uploadTwo.status).toBe(201);
    expect(extractTextWithAiService).toHaveBeenCalledTimes(2);

    const listCandidates = await request(app)
      .get(`/api/candidates/job/${jobId}`)
      .set(authHeader);

    expect(listCandidates.status).toBe(200);
    expect(listCandidates.body.count).toBe(2);

    const tfidfResponse = await request(app)
      .post(`/api/results/generate-tfidf/${jobId}`)
      .set(authHeader)
      .send({});

    expect(tfidfResponse.status).toBe(200);
    expect(tfidfResponse.body.results).toHaveLength(2);
    expect(rankTfidfWithAiService).toHaveBeenCalledTimes(1);

    const tfidfCount = await MatchResult.countDocuments({ jobId, method: "tfidf" });
    expect(tfidfCount).toBe(2);

    const embeddingResponse = await request(app)
      .post(`/api/results/generate-embedding/${jobId}`)
      .set(authHeader)
      .send({});

    expect(embeddingResponse.status).toBe(200);
    expect(embeddingResponse.body.results).toHaveLength(2);
    expect(rankEmbeddingWithAiService).toHaveBeenCalledTimes(1);

    const embeddingCount = await MatchResult.countDocuments({ jobId, method: "embedding" });
    expect(embeddingCount).toBe(2);

    const chatResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({ message: "show top 1 by embedding with python" });

    expect(chatResponse.status).toBe(200);
    expect(chatResponse.body.success).toBe(true);
    expect(chatResponse.body.results).toHaveLength(1);
    expect(chatResponse.body.results[0].method).toBe("embedding");
    expect(chatResponse.body.results[0].matchedKeywords).toContain("python");

    const candidateAssessmentResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({ message: "how good is alice?" });

    expect(candidateAssessmentResponse.status).toBe(200);
    expect(candidateAssessmentResponse.body.success).toBe(true);
    expect(candidateAssessmentResponse.body.results).toHaveLength(1);
    expect(candidateAssessmentResponse.body.results[0].name).toBe("Alice");
    expect(candidateAssessmentResponse.body.response).not.toContain("I’m designed to help");

    const followUpPronounResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({
        message: "should i interview him?",
        conversation: [
          { sender: "user", text: "how good is alice?" },
          {
            sender: "bot",
            text: candidateAssessmentResponse.body.response,
            results: candidateAssessmentResponse.body.results,
          },
        ],
      });

    expect(followUpPronounResponse.status).toBe(200);
    expect(followUpPronounResponse.body.success).toBe(true);
    expect(followUpPronounResponse.body.results).toHaveLength(1);
    expect(followUpPronounResponse.body.results[0].name).toBe("Alice");

    const compareAliceResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({ jobId, message: "Compare TF-IDF and embedding for Alice" });

    expect(compareAliceResponse.status).toBe(200);
    expect(compareAliceResponse.body.success).toBe(true);
    expect(compareAliceResponse.body.context.comparisonMode).toBe(true);
    expect(compareAliceResponse.body.results).toHaveLength(1);
    expect(compareAliceResponse.body.results[0].candidateName).toBe("Alice");
    expect(compareAliceResponse.body.results[0].embeddingRank).toBe(1);
    expect(compareAliceResponse.body.results[0].tfidfRank).toBe(2);
    expect(compareAliceResponse.body.results[0].rankDelta).toBe(1);
    expect(compareAliceResponse.body.followUpSuggestions.length).toBeGreaterThan(0);

    const improvementResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({ jobId, message: "Which candidate improved most under semantic matching?" });

    expect(improvementResponse.status).toBe(200);
    expect(improvementResponse.body.success).toBe(true);
    expect(improvementResponse.body.context.comparisonMode).toBe(true);
    expect(improvementResponse.body.results.length).toBeGreaterThan(0);
    expect(improvementResponse.body.results[0].candidateName).toBe("Alice");
    expect(improvementResponse.body.results[0].rankDelta).toBeGreaterThan(0);

    const dropResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({ jobId, message: "Who dropped under embeddings?" });

    expect(dropResponse.status).toBe(200);
    expect(dropResponse.body.success).toBe(true);
    expect(dropResponse.body.context.comparisonMode).toBe(true);
    expect(dropResponse.body.results.length).toBeGreaterThan(0);
    expect(dropResponse.body.results[0].rankDelta).toBeLessThan(0);

    const qualityResponse = await request(app)
      .post("/api/chat/query")
      .set(authHeader)
      .send({ jobId, message: "Which method seems better for this job?" });

    expect(qualityResponse.status).toBe(200);
    expect(qualityResponse.body.success).toBe(true);
    expect(qualityResponse.body.context.comparisonMode).toBe(true);
    expect(qualityResponse.body.response.toLowerCase()).toContain("rank movement");
  });
});
