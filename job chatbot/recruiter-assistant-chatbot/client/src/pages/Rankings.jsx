import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api from "../services/api";
import { resolvePreferredJob, setStoredActiveJob } from "../services/activeJob";

const VIEW_MODE = {
  TFIDF: "tfidf",
  EMBEDDING: "embedding",
  COMPARE: "compare",
};

const toCount = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const formatScore = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "-";
  }
  return numeric.toFixed(2);
};

const toSignedDelta = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "-";
  }

  if (numeric > 0) {
    return `+${numeric}`;
  }

  return `${numeric}`;
};

const scoreWidth = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }

  return Math.max(0, Math.min(100, numeric * 100));
};

function ScoreBar({ value, tone }) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return <span className="flow-score-empty">-</span>;
  }

  return (
    <div className={`flow-score-cell ${tone}`}>
      <span>{numeric.toFixed(2)}</span>
      <div className="flow-score-track">
        <i style={{ width: `${scoreWidth(value)}%` }} />
      </div>
    </div>
  );
}

function Rankings() {
  const navigate = useNavigate();
  const location = useLocation();

  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [viewMode, setViewMode] = useState(VIEW_MODE.COMPARE);
  const [tfidfResults, setTfidfResults] = useState([]);
  const [embeddingResults, setEmbeddingResults] = useState([]);
  const [candidateCount, setCandidateCount] = useState(0);
  const [isLoadingJobs, setIsLoadingJobs] = useState(true);
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const activeJob = useMemo(
    () => jobs.find((job) => String(job._id) === String(selectedJobId)) || null,
    [jobs, selectedJobId]
  );

  const fetchAllDataForJob = async (jobId) => {
    if (!jobId) {
      setTfidfResults([]);
      setEmbeddingResults([]);
      setCandidateCount(0);
      return;
    }

    setIsLoadingResults(true);
    setError("");

    try {
      const [candidateResponse, tfidfResponse, embeddingResponse] = await Promise.all([
        api.get(`/candidates/job/${jobId}`),
        api.get(`/results/${jobId}?method=tfidf`),
        api.get(`/results/${jobId}?method=embedding`),
      ]);

      setCandidateCount(
        toCount(candidateResponse.data?.count ?? candidateResponse.data?.candidates?.length)
      );
      setTfidfResults(tfidfResponse.data?.results || []);
      setEmbeddingResults(embeddingResponse.data?.results || []);
    } catch (err) {
      setError(err.response?.data?.message || "Could not load rankings.");
    } finally {
      setIsLoadingResults(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const fetchJobs = async () => {
      try {
        const response = await api.get("/jobs");
        if (!isMounted) {
          return;
        }

        const fetchedJobs = response.data?.jobs || [];
        setJobs(fetchedJobs);

        const preferredFromNavigation = String(location.state?.jobId || "").trim();
        const preferredJob = resolvePreferredJob({
          jobs: fetchedJobs,
          preferredJobId: preferredFromNavigation,
        });

        const nextJobId = preferredJob?._id || "";
        setSelectedJobId(nextJobId);

        if (preferredJob) {
          setStoredActiveJob(preferredJob);
        }

        if (preferredFromNavigation) {
          navigate(location.pathname, { replace: true, state: {} });
        }
      } catch (err) {
        if (isMounted) {
          setError(err.response?.data?.message || "Could not load jobs.");
        }
      } finally {
        if (isMounted) {
          setIsLoadingJobs(false);
        }
      }
    };

    fetchJobs();

    return () => {
      isMounted = false;
    };
  }, [location.pathname, location.state, navigate]);

  useEffect(() => {
    fetchAllDataForJob(selectedJobId);
  }, [selectedJobId]);

  const rows = useMemo(() => {
    const map = new Map();

    const ensureEntry = (item) => {
      const key = String(item.candidateId || item.candidateName || item.id || "");
      if (!map.has(key)) {
        map.set(key, {
          key,
          candidateId: item.candidateId || item.id || null,
          candidateName: item.candidateName || "Unknown",
          candidateEmail: item.candidateEmail || "",
          tfidfRank: null,
          embeddingRank: null,
          tfidfScore: null,
          embeddingScore: null,
        });
      }

      return map.get(key);
    };

    tfidfResults.forEach((item) => {
      const entry = ensureEntry(item);
      entry.candidateName = entry.candidateName || item.candidateName || "Unknown";
      entry.candidateEmail = entry.candidateEmail || item.candidateEmail || "";
      entry.tfidfRank = Number.isFinite(Number(item.rankingPosition))
        ? Number(item.rankingPosition)
        : null;
      entry.tfidfScore = Number.isFinite(Number(item.similarityScore))
        ? Number(item.similarityScore)
        : null;
    });

    embeddingResults.forEach((item) => {
      const entry = ensureEntry(item);
      entry.candidateName = entry.candidateName || item.candidateName || "Unknown";
      entry.candidateEmail = entry.candidateEmail || item.candidateEmail || "";
      entry.embeddingRank = Number.isFinite(Number(item.rankingPosition))
        ? Number(item.rankingPosition)
        : null;
      entry.embeddingScore = Number.isFinite(Number(item.similarityScore))
        ? Number(item.similarityScore)
        : null;
    });

    const combined = [...map.values()].map((entry) => {
      const hasBothRanks = Number.isFinite(entry.tfidfRank) && Number.isFinite(entry.embeddingRank);
      return {
        ...entry,
        delta: hasBothRanks ? entry.tfidfRank - entry.embeddingRank : null,
      };
    });

    const rankForView = (item) => {
      if (viewMode === VIEW_MODE.TFIDF) {
        return Number.isFinite(item.tfidfRank) ? item.tfidfRank : 9999;
      }

      if (viewMode === VIEW_MODE.EMBEDDING) {
        return Number.isFinite(item.embeddingRank) ? item.embeddingRank : 9999;
      }

      if (Number.isFinite(item.embeddingRank)) {
        return item.embeddingRank;
      }

      if (Number.isFinite(item.tfidfRank)) {
        return item.tfidfRank;
      }

      return 9999;
    };

    combined.sort((a, b) => {
      const aRank = rankForView(a);
      const bRank = rankForView(b);

      if (aRank !== bRank) {
        return aRank - bRank;
      }

      return a.candidateName.localeCompare(b.candidateName);
    });

    return combined;
  }, [embeddingResults, tfidfResults, viewMode]);

  const topCandidate = useMemo(() => {
    if (!rows.length) {
      return null;
    }

    if (viewMode === VIEW_MODE.TFIDF) {
      return rows.find((item) => Number.isFinite(item.tfidfRank)) || rows[0];
    }

    return rows.find((item) => Number.isFinite(item.embeddingRank)) || rows[0];
  }, [rows, viewMode]);

  const biggestMover = useMemo(() => {
    return (
      rows
        .filter((item) => Number.isFinite(item.delta) && item.delta > 0)
        .sort((a, b) => b.delta - a.delta)[0] || null
    );
  }, [rows]);

  const biggestDrop = useMemo(() => {
    return (
      rows
        .filter((item) => Number.isFinite(item.delta) && item.delta < 0)
        .sort((a, b) => a.delta - b.delta)[0] || null
    );
  }, [rows]);

  const handleJobChange = (nextJobId) => {
    setSelectedJobId(nextJobId);
    const selectedJob = jobs.find((job) => String(job._id) === String(nextJobId));
    if (selectedJob) {
      setStoredActiveJob(selectedJob);
    }
  };

  const rerunRankings = async () => {
    if (!selectedJobId) {
      setError("Please select a job first.");
      return;
    }

    setError("");
    setMessage("");
    setIsGenerating(true);

    try {
      const endpoints =
        viewMode === VIEW_MODE.COMPARE
          ? [
              `/results/generate-tfidf/${selectedJobId}`,
              `/results/generate-embedding/${selectedJobId}`,
            ]
          : [
              viewMode === VIEW_MODE.TFIDF
                ? `/results/generate-tfidf/${selectedJobId}`
                : `/results/generate-embedding/${selectedJobId}`,
            ];

      await Promise.all(endpoints.map((endpoint) => api.post(endpoint)));
      await fetchAllDataForJob(selectedJobId);

      setMessage(
        viewMode === VIEW_MODE.COMPARE
          ? "TF-IDF and Embedding rankings re-generated successfully."
          : `${viewMode === VIEW_MODE.TFIDF ? "TF-IDF" : "Embedding"} rankings re-generated successfully.`
      );
    } catch (err) {
      setError(err.response?.data?.message || "Could not re-run rankings.");
    } finally {
      setIsGenerating(false);
    }
  };

  const openChatbotDiscussion = () => {
    if (!selectedJobId) {
      return;
    }

    if (activeJob) {
      setStoredActiveJob(activeJob);
    }

    const comparableCount = rows.filter(
      (item) => Number.isFinite(item.tfidfRank) && Number.isFinite(item.embeddingRank)
    ).length;

    const topK = Math.max(2, Math.min(4, comparableCount || rows.length || 4));

    navigate("/chatbot", {
      state: {
        jobId: selectedJobId,
        prefillQuery: `Compare TF-IDF and embedding rankings for top ${topK} candidates. Explain biggest movers and biggest drops.`,
        autoSend: true,
      },
    });
  };

  const hasAnyResults = tfidfResults.length > 0 || embeddingResults.length > 0;

  return (
    <section className="page flow-page">
      <h1>Candidate rankings</h1>
      <p className="flow-subtext">
        Compare TF-IDF and embedding scores side by side, then discuss with the AI chatbot.
      </p>

      <div className="card flow-card flow-rank-controls-card">
        <label>
          Select job
          <select
            value={selectedJobId}
            onChange={(event) => handleJobChange(event.target.value)}
            disabled={isLoadingJobs || !jobs.length}
          >
            {!jobs.length && <option value="">No jobs available</option>}
            {jobs.map((job) => (
              <option key={job._id} value={job._id}>
                {job.title}
              </option>
            ))}
          </select>
        </label>

        <div className="flow-rank-top-row">
          <div className="flow-toggle-group" role="group" aria-label="Ranking view mode">
            <button
              type="button"
              className={viewMode === VIEW_MODE.TFIDF ? "is-active" : ""}
              onClick={() => setViewMode(VIEW_MODE.TFIDF)}
            >
              TF-IDF
            </button>
            <button
              type="button"
              className={viewMode === VIEW_MODE.EMBEDDING ? "is-active" : ""}
              onClick={() => setViewMode(VIEW_MODE.EMBEDDING)}
            >
              Embeddings
            </button>
            <button
              type="button"
              className={viewMode === VIEW_MODE.COMPARE ? "is-active" : ""}
              onClick={() => setViewMode(VIEW_MODE.COMPARE)}
            >
              Compare both
            </button>
            <button type="button" onClick={rerunRankings} disabled={isGenerating || !selectedJobId}>
              {isGenerating ? "Re-running..." : "Re-run rankings"}
            </button>
          </div>

          <button
            type="button"
            className="flow-inline-forward"
            onClick={openChatbotDiscussion}
            disabled={!selectedJobId}
          >
            Discuss in Chatbot &rarr;
          </button>
        </div>
      </div>

      {message && <p className="message message-success">{message}</p>}
      {error && <p className="message message-error">{error}</p>}
      {isLoadingJobs && <p className="muted">Loading jobs...</p>}
      {isLoadingResults && <p className="muted">Loading rankings...</p>}

      {!isLoadingResults && !!selectedJobId && candidateCount === 0 && (
        <section className="card flow-card flow-empty-callout">
          <p>No candidates uploaded for this role yet. Upload CVs first, then generate rankings.</p>
          <button type="button" onClick={() => navigate("/upload-cv", { state: { jobId: selectedJobId } })}>
            Upload CVs &rarr;
          </button>
        </section>
      )}

      {!isLoadingResults && !!selectedJobId && candidateCount > 0 && !hasAnyResults && (
        <section className="card flow-card flow-empty-callout">
          <p>{candidateCount} candidates uploaded. Generate rankings to compare methods.</p>
          <button type="button" onClick={rerunRankings} disabled={isGenerating}>
            {isGenerating ? "Generating..." : "Generate rankings now"}
          </button>
        </section>
      )}

      {!isLoadingResults && hasAnyResults && (
        <>
          <section className="flow-summary-grid flow-ranking-summary-grid">
            <article className="flow-summary-card">
              <h2>
                Top ranked ({viewMode === VIEW_MODE.TFIDF ? "TF-IDF" : "embedding"})
              </h2>
              <p>{topCandidate?.candidateName || "-"}</p>
              <span>
                Score {viewMode === VIEW_MODE.TFIDF ? formatScore(topCandidate?.tfidfScore) : formatScore(topCandidate?.embeddingScore)}
              </span>
            </article>

            <article className="flow-summary-card">
              <h2>Biggest mover</h2>
              <p>{biggestMover?.candidateName || "-"}</p>
              <span>{biggestMover ? `${toSignedDelta(biggestMover.delta)} ranks under embeddings` : "No movement"}</span>
            </article>

            <article className="flow-summary-card">
              <h2>Biggest drop</h2>
              <p>{biggestDrop?.candidateName || "-"}</p>
              <span>{biggestDrop ? `${toSignedDelta(biggestDrop.delta)} ranks under embeddings` : "No drop"}</span>
            </article>
          </section>

          <section className="card flow-card flow-ranking-table-card">
            <table className="table flow-ranking-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Candidate</th>
                  <th className="col-tfidf">TF-IDF score</th>
                  <th className="col-embedding">Emb. score</th>
                  <th className="col-tfidf">TF-IDF rank</th>
                  <th className="col-embedding">Emb. rank</th>
                  <th>Delta</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const displayRank =
                    viewMode === VIEW_MODE.TFIDF
                      ? row.tfidfRank
                      : viewMode === VIEW_MODE.EMBEDDING
                        ? row.embeddingRank
                        : row.embeddingRank || row.tfidfRank || index + 1;

                  return (
                    <tr key={row.key}>
                      <td>{displayRank || index + 1}</td>
                      <td>
                        <strong>{row.candidateName}</strong>
                        <p className="muted">
                          {row.candidateEmail || "Candidate profile"}
                        </p>
                      </td>
                      <td className="col-tfidf">
                        <ScoreBar value={row.tfidfScore} tone="tfidf" />
                      </td>
                      <td className="col-embedding">
                        <ScoreBar value={row.embeddingScore} tone="embedding" />
                      </td>
                      <td className="col-tfidf">{Number.isFinite(row.tfidfRank) ? `#${row.tfidfRank}` : "-"}</td>
                      <td className="col-embedding">
                        {Number.isFinite(row.embeddingRank) ? `#${row.embeddingRank}` : "-"}
                      </td>
                      <td className={Number(row.delta) > 0 ? "delta-up" : Number(row.delta) < 0 ? "delta-down" : ""}>
                        {toSignedDelta(row.delta)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <button type="button" className="flow-bottom-forward" onClick={openChatbotDiscussion}>
              Ask the chatbot to explain these rankings &rarr;
            </button>
          </section>
        </>
      )}
    </section>
  );
}

export default Rankings;
