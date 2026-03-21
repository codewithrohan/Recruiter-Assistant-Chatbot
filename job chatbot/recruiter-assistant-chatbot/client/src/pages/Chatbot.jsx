import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api from "../services/api";
import {
  clearStoredChatHistory,
  getStoredChatHistory,
  resolvePreferredJob,
  setStoredActiveJob,
  setStoredChatHistory,
} from "../services/activeJob";

const STARTER_TEXT =
  "Choose an active job from the left panel and ask ranking questions to start the recruiter chat.";

const DEFAULT_QUICK_PROMPTS = [
  "Show top 5 candidates",
  "Compare the top 2",
  "Suggest a shortlist",
  "Explain why the first candidate ranked highest",
];

const toFitLabel = (score) => {
  const numeric = Number(score);
  if (!Number.isFinite(numeric)) {
    return "Unknown fit";
  }

  if (numeric >= 0.75) {
    return "Strong fit";
  }

  if (numeric >= 0.55) {
    return "Moderate fit";
  }

  return "Weak fit";
};

const shortText = (value, maxChars = 110) => {
  const cleaned = String(value || "").trim();
  if (!cleaned) {
    return "-";
  }

  if (cleaned.length <= maxChars) {
    return cleaned;
  }

  return `${cleaned.slice(0, maxChars - 3)}...`;
};

const createStarterMessage = (text = STARTER_TEXT, followUpSuggestions = DEFAULT_QUICK_PROMPTS) => ({
  sender: "bot",
  text,
  results: [],
  followUpSuggestions,
});

const toCandidateSummary = (count) => {
  const numeric = Number(count);
  if (!Number.isFinite(numeric)) {
    return "the available candidates";
  }

  return `${numeric} candidate${numeric === 1 ? "" : "s"}`;
};

const buildStarterText = ({ jobTitle, candidateCount }) => {
  const safeTitle = String(jobTitle || "").trim();
  if (!safeTitle) {
    return STARTER_TEXT;
  }

  return `Hi! I have loaded ${toCandidateSummary(candidateCount)} for the ${safeTitle} role. I can compare TF-IDF and embedding rankings, explain score differences, and help you shortlist faster.`;
};

function ChatResults({ results }) {
  if (!results?.length) {
    return null;
  }

  const hasComparisonFields = results.some(
    (item) =>
      Object.prototype.hasOwnProperty.call(item, "tfidfRank") ||
      Object.prototype.hasOwnProperty.call(item, "embeddingRank")
  );

  const formatScore = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return "-";
    }
    return `${(numeric * 100).toFixed(2)}%`;
  };

  const formatDelta = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return "-";
    }
    if (numeric > 0) {
      return `+${numeric}`;
    }
    return `${numeric}`;
  };

  const getDeltaClass = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return "";
    }
    if (numeric > 0) {
      return "delta-up";
    }
    if (numeric < 0) {
      return "delta-down";
    }
    return "";
  };

  if (hasComparisonFields) {
    return (
      <div className="chat-results">
        <table className="table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th className="col-tfidf">TF-IDF Rank</th>
              <th className="col-embedding">Embedding Rank</th>
              <th>Rank Delta</th>
              <th className="col-tfidf">TF-IDF Score</th>
              <th className="col-embedding">Embedding Score</th>
              <th>Score Delta</th>
            </tr>
          </thead>
          <tbody>
            {results.map((item, index) => (
              <tr key={item.id || item.candidateId || `${item.name || "candidate"}-${index}`}>
                <td>{item.candidateName ?? item.name ?? "-"}</td>
                <td className="col-tfidf">{item.tfidfRank ?? "-"}</td>
                <td className="col-embedding">{item.embeddingRank ?? "-"}</td>
                <td className={getDeltaClass(item.rankDelta)}>{formatDelta(item.rankDelta)}</td>
                <td className="col-tfidf">{formatScore(item.tfidfScore)}</td>
                <td className="col-embedding">{formatScore(item.embeddingScore)}</td>
                <td className={getDeltaClass(item.scoreDelta)}>{formatDelta(item.scoreDelta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="chat-results">
      <table className="table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Candidate</th>
            <th>Score</th>
            <th>Fit</th>
            <th>Method</th>
            <th>Explanation</th>
          </tr>
        </thead>
        <tbody>
          {results.map((item, index) => (
            <tr key={item.id || item.candidateId || `${item.name || "candidate"}-${index}`}>
              <td>{item.rankingPosition ?? item.rank ?? "-"}</td>
              <td>{item.candidateName ?? item.name ?? "-"}</td>
              <td>{formatScore(item.similarityScore ?? item.score)}</td>
              <td>
                <span className="fit-badge">{toFitLabel(item.similarityScore ?? item.score)}</span>
              </td>
              <td>{item.method || "-"}</td>
              <td>{shortText(item.explanation)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Chatbot() {
  const navigate = useNavigate();
  const location = useLocation();
  const conversationRef = useRef(null);

  const [query, setQuery] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [jobCandidateCounts, setJobCandidateCounts] = useState({});
  const [jobId, setJobId] = useState("");
  const [jobsError, setJobsError] = useState("");
  const [pendingAutoPrompt, setPendingAutoPrompt] = useState("");
  const [messages, setMessages] = useState([createStarterMessage()]);

  const activeJob = useMemo(
    () => jobs.find((item) => String(item._id) === String(jobId)) || null,
    [jobs, jobId]
  );

  const quickPrompts = useMemo(
    () =>
      DEFAULT_QUICK_PROMPTS.map((prompt) =>
        activeJob?.title ? `${prompt} for ${activeJob.title}` : prompt
      ),
    [activeJob]
  );

  const getCandidateCount = useCallback(
    (job) => {
      const safeJobId = String(job?._id || "");
      const directCount = Number(job?.candidateCount ?? job?.candidatesCount ?? job?.candidates?.length);
      if (Number.isFinite(directCount)) {
        return directCount;
      }

      const fetchedCount = Number(jobCandidateCounts[safeJobId]);
      if (Number.isFinite(fetchedCount)) {
        return fetchedCount;
      }

      return null;
    },
    [jobCandidateCounts]
  );

  const getCandidateLabel = useCallback(
    (job) => {
      const candidateCount = getCandidateCount(job);
      if (candidateCount === null) {
        return "Candidate count unavailable";
      }
      return `${candidateCount} candidate${candidateCount === 1 ? "" : "s"}`;
    },
    [getCandidateCount]
  );

  const buildStarterMessageForJob = useCallback(
    () =>
      createStarterMessage(
        buildStarterText({
          jobTitle: activeJob?.title || "",
          candidateCount: getCandidateCount(activeJob),
        }),
        quickPrompts
      ),
    [activeJob, getCandidateCount, quickPrompts]
  );

  useEffect(() => {
    let isActive = true;

    const loadJobs = async () => {
      setJobsError("");
      try {
        const response = await api.get("/jobs");
        const fetchedJobs = response.data?.jobs || [];
        if (!isActive) return;

        setJobs(fetchedJobs);

        if (fetchedJobs.length) {
          Promise.all(
            fetchedJobs.map(async (job) => {
              const currentJobId = String(job?._id || "");
              if (!currentJobId) {
                return null;
              }

              const directCount = Number(
                job?.candidateCount ?? job?.candidatesCount ?? job?.candidates?.length
              );
              if (Number.isFinite(directCount)) {
                return [currentJobId, directCount];
              }

              try {
                const countResponse = await api.get(`/candidates/job/${currentJobId}`);
                const nextCount = Number(
                  countResponse.data?.count ?? countResponse.data?.candidates?.length
                );
                return [currentJobId, Number.isFinite(nextCount) ? nextCount : null];
              } catch {
                return [currentJobId, null];
              }
            })
          )
            .then((entries) => {
              if (!isActive) return;
              const counts = Object.fromEntries(entries.filter((entry) => Array.isArray(entry)));
              setJobCandidateCounts(counts);
            })
            .catch(() => {
              if (!isActive) return;
              setJobCandidateCounts({});
            });
        } else {
          setJobCandidateCounts({});
        }

        const preferredFromNavigation = String(location.state?.jobId || "").trim();
        const preferredJob = resolvePreferredJob({
          jobs: fetchedJobs,
          preferredJobId: preferredFromNavigation,
        });
        const nextJobId = preferredJob?._id || "";

        setJobId(nextJobId);
        if (preferredJob) {
          setStoredActiveJob(preferredJob);
        }

        const prefillQuery = String(location.state?.prefillQuery || "").trim();
        const shouldAutoSend = Boolean(location.state?.autoSend);
        if (prefillQuery) {
          if (shouldAutoSend) {
            setPendingAutoPrompt(prefillQuery);
          } else {
            setQuery(prefillQuery);
          }
        }

        if (preferredFromNavigation || prefillQuery) {
          navigate(location.pathname, { replace: true, state: {} });
        }
      } catch (error) {
        if (!isActive) return;
        setJobsError(error.response?.data?.message || "Could not load jobs for chat context.");
      }
    };

    loadJobs();

    return () => {
      isActive = false;
    };
  }, [location.pathname, location.state, navigate]);

  useEffect(() => {
    if (!jobId) {
      setMessages([createStarterMessage()]);
      return;
    }

    const storedHistory = getStoredChatHistory(jobId);
    if (storedHistory.length) {
      setMessages(storedHistory);
      return;
    }

    setMessages([buildStarterMessageForJob()]);
  }, [buildStarterMessageForJob, jobId]);

  useEffect(() => {
    if (!jobId) {
      return;
    }

    setStoredChatHistory(jobId, messages);
  }, [jobId, messages]);

  const sendMessage = useCallback(
    async (messageTextInput, options = {}) => {
      const messageText = String(messageTextInput || "").trim();
      const targetJobId = String(options.overrideJobId || jobId || "").trim();
      if (!messageText || isSubmitting) return;

      const conversationPayload = messages.slice(-12).map((item) => ({
        sender: item.sender === "user" ? "user" : "bot",
        text: String(item.text || ""),
        results: Array.isArray(item.results)
          ? item.results.slice(0, 10).map((result) => ({
              candidateId: result.candidateId || result.id || "",
              candidateName: result.candidateName || result.name || "",
              rankingPosition: result.rankingPosition ?? result.rank ?? null,
              embeddingRank: result.embeddingRank ?? null,
              tfidfRank: result.tfidfRank ?? null,
              similarityScore: result.similarityScore ?? result.score ?? null,
            }))
          : [],
      }));

      const conversationHistory = messages.slice(-8).map((item) => ({
        role: item.sender === "user" ? "user" : "assistant",
        content: String(item.text || ""),
      }));

      setMessages((prev) => [
        ...prev,
        { sender: "user", text: messageText, results: [], followUpSuggestions: [] },
      ]);
      setQuery("");
      setIsSubmitting(true);

      try {
        const payload = targetJobId
          ? {
              message: messageText,
              jobId: targetJobId,
              conversation: conversationPayload,
              conversationHistory,
            }
          : { message: messageText, conversation: conversationPayload, conversationHistory };
        const response = await api.post("/chat/query", payload);
        const botText =
          response.data?.response || "I could not interpret that query. Please try a clearer query.";
        const results = response.data?.results || [];
        const followUpSuggestions = response.data?.followUpSuggestions || [];

        setMessages((prev) => [
          ...prev,
          { sender: "bot", text: botText, results, followUpSuggestions },
        ]);
      } catch (error) {
        setMessages((prev) => [
          ...prev,
          {
            sender: "bot",
            text:
              error.response?.data?.message ||
              "Chat query failed. Ensure you are logged in and ranking results exist.",
            results: [],
            followUpSuggestions: [],
          },
        ]);
      } finally {
        setIsSubmitting(false);
      }
    },
    [isSubmitting, jobId, messages]
  );

  useEffect(() => {
    if (!pendingAutoPrompt || !jobId || isSubmitting) {
      return;
    }

    const queryToRun = pendingAutoPrompt;
    setPendingAutoPrompt("");
    sendMessage(queryToRun, { overrideJobId: jobId });
  }, [isSubmitting, jobId, pendingAutoPrompt, sendMessage]);

  useEffect(() => {
    if (!conversationRef.current) {
      return;
    }

    conversationRef.current.scrollTop = conversationRef.current.scrollHeight;
  }, [isSubmitting, messages]);

  const handleSend = async (event) => {
    event.preventDefault();
    await sendMessage(query);
  };

  const handleFollowUpClick = async (followUpText) => {
    await sendMessage(followUpText);
  };

  const handleJobChange = (nextJobId) => {
    setJobId(nextJobId);
    const selectedJob = jobs.find((item) => String(item._id) === String(nextJobId));
    if (selectedJob) {
      setStoredActiveJob(selectedJob);
    }
  };

  const handleClearChat = () => {
    if (!jobId || isSubmitting) {
      return;
    }

    clearStoredChatHistory(jobId);
    setPendingAutoPrompt("");
    setQuery("");
    setMessages([buildStarterMessageForJob()]);
  };

  const canClearChat = Boolean(jobId) && !isSubmitting && messages.length > 1;

  return (
    <section className="page chatbot-page">
      <div className="chatbot-shell">
        <aside className="chatbot-sidebar">
          <div className="chatbot-sidebar-top">
            <p className="chatbot-sidebar-kicker">Active Jobs</p>
            {jobsError && <p className="chatbot-error">{jobsError}</p>}
          </div>

          <div className="chatbot-job-list" role="listbox" aria-label="Active job selector">
            {jobs.map((job) => {
              const isActive = String(job._id) === String(jobId);
              return (
                <button
                  key={job._id}
                  type="button"
                  className={`chatbot-job-item ${isActive ? "is-active" : ""}`}
                  onClick={() => handleJobChange(job._id)}
                  disabled={isSubmitting}
                >
                  <strong>{job.title}</strong>
                  <span>{getCandidateLabel(job)}</span>
                </button>
              );
            })}
          </div>

          <p className="chatbot-version">Recruiter Assistant v1.0</p>
        </aside>

        <section className="chatbot-main">
          <header className="chatbot-main-header">
            <div>
              <p className="chatbot-main-kicker">Recruiter Assistant</p>
              <h1>{activeJob?.title || "Select a role"}</h1>
              <p className="chatbot-main-subtitle">
                {activeJob
                  ? "Comparing TF-IDF and Embedding rankings"
                  : "Choose an active job from the left panel to ground the conversation."}
              </p>
            </div>
            <div className="chatbot-header-tools">
              <div className="chatbot-method-pills" aria-label="Ranking modes">
                <span className="method-pill method-pill-tfidf">TF-IDF</span>
                <span className="method-pill method-pill-embedding">Embeddings</span>
                <span className="method-pill method-pill-compare">Compare</span>
              </div>
              <button
                type="button"
                className="chatbot-clear-button"
                onClick={handleClearChat}
                disabled={!canClearChat}
              >
                Clear chat
              </button>
            </div>
          </header>

          {!jobs.length ? (
            <div className="chatbot-empty">
              <p>Create a job first, then upload CVs and return here for grounded chat.</p>
              <div className="inline-actions">
                <button type="button" onClick={() => navigate("/create-job")}>Create Job</button>
                <button type="button" onClick={() => navigate("/upload-cv")}>Upload CVs</button>
              </div>
            </div>
          ) : (
            <>
              <div className="chatbot-quick-actions">
                {quickPrompts.map((prompt, index) => (
                  <button
                    type="button"
                    key={`${prompt}-${index}`}
                    className="follow-up-chip"
                    onClick={() => handleFollowUpClick(prompt)}
                    disabled={isSubmitting || !jobId}
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <div className="chatbot-conversation" ref={conversationRef}>
                {messages.map((message, index) => {
                  const isUser = message.sender === "user";
                  return (
                    <article
                      key={`${message.sender}-${index}`}
                      className={`chat-line ${isUser ? "chat-line-user" : "chat-line-bot"}`}
                    >
                      <span className={`chat-avatar ${isUser ? "chat-avatar-user" : "chat-avatar-bot"}`}>
                        {isUser ? "You" : "AI"}
                      </span>

                      <div className={`chat-bubble ${isUser ? "chat-bubble-user" : "chat-bubble-bot"}`}>
                        <p>{message.text}</p>
                        {message.results && message.results.length > 0 && (
                          <ChatResults results={message.results} />
                        )}
                        {!isUser && !!message.followUpSuggestions?.length && (
                          <div className="follow-up-row">
                            {message.followUpSuggestions.map((suggestion, suggestionIndex) => (
                              <button
                                type="button"
                                key={`${suggestion}-${suggestionIndex}`}
                                className="follow-up-chip"
                                onClick={() => handleFollowUpClick(suggestion)}
                                disabled={isSubmitting}
                              >
                                {suggestion}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          <form onSubmit={handleSend} className="chatbot-composer">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Ask about candidates, rankings, or comparisons..."
              disabled={isSubmitting || !jobId}
            />
            <button type="submit" disabled={isSubmitting || !jobId}>
              {isSubmitting ? "Sending..." : "Send"}
            </button>
          </form>

          {!jobId && jobs.length > 0 && (
            <p className="chatbot-hint">Select an active job to keep chat responses grounded.</p>
          )}
        </section>
      </div>
    </section>
  );
}

export default Chatbot;
