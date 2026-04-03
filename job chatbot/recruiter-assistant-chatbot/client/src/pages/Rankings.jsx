import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import api from "../services/api";
import { resolvePreferredJob, setStoredActiveJob } from "../services/activeJob";

const RADAR_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ef4444", "#3b82f6"];

const hasSkill = (candidateSkills, requiredSkill) => {
  const needle = String(requiredSkill || "").toLowerCase().trim();
  if (!needle) return false;
  return (candidateSkills || []).some((s) => {
    const hay = String(s || "").toLowerCase().trim();
    return hay.includes(needle) || needle.includes(hay);
  });
};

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
  const [questionsByCandidate, setQuestionsByCandidate] = useState({});
  const [candidates, setCandidates] = useState([]);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [selectedCandidates, setSelectedCandidates] = useState(new Set());
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [recruiterNote, setRecruiterNote] = useState("");
  const [isSendingEmails, setIsSendingEmails] = useState(false);
  const [emailResults, setEmailResults] = useState([]);

  const activeJob = useMemo(
    () => jobs.find((job) => String(job._id) === String(selectedJobId)) || null,
    [jobs, selectedJobId]
  );

  const fetchAllDataForJob = async (jobId) => {
    if (!jobId) {
      setTfidfResults([]);
      setEmbeddingResults([]);
      setCandidateCount(0);
      setCandidates([]);
      setShowHeatmap(false);
      setSelectedCandidates(new Set());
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

      const fetchedCandidates = candidateResponse.data?.candidates || [];
      setCandidates(fetchedCandidates);
      setCandidateCount(toCount(candidateResponse.data?.count ?? fetchedCandidates.length));
      setTfidfResults(tfidfResponse.data?.results || []);
      setEmbeddingResults(embeddingResponse.data?.results || []);
      setSelectedCandidates(new Set());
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

  const generateQuestionsForCandidate = async (candidateId) => {
    if (!candidateId) return;

    // Toggle off if already loaded
    if (questionsByCandidate[candidateId]?.questions?.length) {
      setQuestionsByCandidate((prev) => {
        const next = { ...prev };
        delete next[candidateId];
        return next;
      });
      return;
    }

    setQuestionsByCandidate((prev) => ({
      ...prev,
      [candidateId]: { questions: [], isLoading: true, error: "" },
    }));

    try {
      const response = await api.post(`/candidates/${candidateId}/interview-questions`);
      setQuestionsByCandidate((prev) => ({
        ...prev,
        [candidateId]: { questions: response.data?.questions || [], isLoading: false, error: "" },
      }));
    } catch (err) {
      setQuestionsByCandidate((prev) => ({
        ...prev,
        [candidateId]: {
          questions: [],
          isLoading: false,
          error: err.response?.data?.message || "Could not generate questions.",
        },
      }));
    }
  };

  const toggleCandidate = (candidateId) => {
    if (!candidateId) return;
    setSelectedCandidates((prev) => {
      const next = new Set(prev);
      if (next.has(candidateId)) next.delete(candidateId);
      else next.add(candidateId);
      return next;
    });
  };

  const selectableRows = rows.filter((r) => r.candidateId);
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => selectedCandidates.has(r.candidateId));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedCandidates(new Set());
    } else {
      setSelectedCandidates(new Set(selectableRows.map((r) => r.candidateId)));
    }
  };

  const openEmailModal = () => {
    setEmailResults([]);
    setRecruiterNote("");
    setShowEmailModal(true);
  };

  const sendShortlistEmails = async () => {
    setIsSendingEmails(true);
    try {
      const response = await api.post("/candidates/send-shortlist-emails", {
        candidateIds: [...selectedCandidates],
        jobId: selectedJobId,
        recruiterNote,
      });
      setEmailResults(response.data?.results || []);
    } catch (err) {
      setEmailResults([
        {
          candidateId: "__error__",
          candidateName: "All",
          status: "failed",
          error: err.response?.data?.message || "Could not reach the server.",
        },
      ]);
    } finally {
      setIsSendingEmails(false);
    }
  };

  const requiredSkills = useMemo(() => activeJob?.requiredSkills || [], [activeJob]);

  // Heatmap: sort candidates by coverage % descending
  const heatmapRows = useMemo(() => {
    if (!requiredSkills.length || !candidates.length) return [];
    return [...candidates]
      .map((c) => ({
        id: String(c._id),
        name: c.name || "Unknown",
        coverage: requiredSkills.filter((s) => hasSkill(c.skills, s)).length,
        skills: c.skills || [],
      }))
      .sort((a, b) => b.coverage - a.coverage);
  }, [candidates, requiredSkills]);

  // Column coverage counts (how many candidates have each skill)
  const skillCoverage = useMemo(() => {
    return requiredSkills.map((s) => ({
      skill: s,
      count: candidates.filter((c) => hasSkill(c.skills, s)).length,
    }));
  }, [candidates, requiredSkills]);

  // Radar: top 5 candidates, max 8 skills (pick least-covered for interest)
  const radarData = useMemo(() => {
    if (!requiredSkills.length || !heatmapRows.length) return { axes: [], series: [], topCandidates: [] };

    const topCandidates = heatmapRows.slice(0, 5);
    // Pick up to 8 skills — prefer those with lower coverage (most revealing)
    const axes = [...requiredSkills]
      .sort((a, b) => {
        const ca = candidates.filter((c) => hasSkill(c.skills, a)).length;
        const cb = candidates.filter((c) => hasSkill(c.skills, b)).length;
        return ca - cb;
      })
      .slice(0, 8);

    const chartData = axes.map((skill) => {
      const entry = { skill };
      topCandidates.forEach((c) => {
        entry[c.name] = hasSkill(c.skills, skill) ? 1 : 0;
      });
      return entry;
    });

    return { axes, chartData, topCandidates };
  }, [heatmapRows, requiredSkills, candidates]);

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

          {/* Skill Heatmap + Radar */}
          {candidateCount > 0 && (
            <section className="card flow-card flow-heatmap-card">
              <div className="flow-heatmap-header">
                <div>
                  <h2>Skill coverage heatmap</h2>
                  <p className="muted">
                    {requiredSkills.length
                      ? `${requiredSkills.length} required skills across ${candidates.length} candidates`
                      : "Add required skills to the job to see the heatmap."}
                  </p>
                </div>
                {requiredSkills.length > 0 && (
                  <button
                    type="button"
                    className={`button-secondary${showHeatmap ? " is-active" : ""}`}
                    onClick={() => setShowHeatmap((v) => !v)}
                  >
                    {showHeatmap ? "Hide heatmap" : "Show heatmap"}
                  </button>
                )}
              </div>

              {showHeatmap && requiredSkills.length > 0 && (
                <div className="flow-heatmap-body">
                  {/* Table */}
                  <div className="flow-heatmap-table-wrap">
                    <table className="flow-heatmap-table">
                      <thead>
                        <tr>
                          <th className="flow-hm-name-col">Candidate</th>
                          {requiredSkills.map((s) => (
                            <th key={s} title={s}>
                              <span className="flow-hm-skill-label">{s}</span>
                            </th>
                          ))}
                          <th>Coverage</th>
                        </tr>
                      </thead>
                      <tbody>
                        {heatmapRows.map((row) => (
                          <tr key={row.id}>
                            <td className="flow-hm-name-col">{row.name}</td>
                            {requiredSkills.map((s) => {
                              const has = hasSkill(row.skills, s);
                              return (
                                <td key={s} className={`flow-hm-cell ${has ? "flow-hm-hit" : "flow-hm-miss"}`}>
                                  {has ? "✓" : "✗"}
                                </td>
                              );
                            })}
                            <td className="flow-hm-coverage">
                              {row.coverage}/{requiredSkills.length}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td className="flow-hm-name-col flow-hm-footer-label">Skill coverage</td>
                          {skillCoverage.map(({ skill, count }) => (
                            <td
                              key={skill}
                              className={`flow-hm-footer-cell ${count === 0 ? "flow-hm-footer-zero" : count === candidates.length ? "flow-hm-footer-full" : ""}`}
                            >
                              {count}/{candidates.length}
                            </td>
                          ))}
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Radar */}
                  {radarData.topCandidates?.length > 0 && (
                    <div className="flow-radar-wrap">
                      <p className="flow-radar-title">
                        Radar — top {radarData.topCandidates.length} candidates
                        {requiredSkills.length > 8 ? " (8 most revealing skills)" : ""}
                      </p>
                      <ResponsiveContainer width="100%" height={340}>
                        <RadarChart data={radarData.chartData} margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
                          <PolarGrid />
                          <PolarAngleAxis
                            dataKey="skill"
                            tick={{ fontSize: 12, fill: "var(--flow-text-muted)" }}
                          />
                          <Tooltip
                            formatter={(value) => (value === 1 ? "Has skill" : "Missing")}
                          />
                          <Legend />
                          {radarData.topCandidates.map((c, i) => (
                            <Radar
                              key={c.id}
                              name={c.name}
                              dataKey={c.name}
                              stroke={RADAR_COLORS[i % RADAR_COLORS.length]}
                              fill={RADAR_COLORS[i % RADAR_COLORS.length]}
                              fillOpacity={0.12}
                              strokeWidth={2}
                            />
                          ))}
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="card flow-card flow-ranking-table-card">
            <div className="flow-shortlist-bar">
              {selectedCandidates.size > 0 && (
                <button
                  type="button"
                  className="flow-shortlist-send-btn"
                  onClick={openEmailModal}
                >
                  Send shortlist emails ({selectedCandidates.size})
                </button>
              )}
            </div>

            <table className="table flow-ranking-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      className="flow-cb"
                      checked={allSelected}
                      onChange={toggleAll}
                      title="Select all"
                    />
                  </th>
                  <th>#</th>
                  <th>Candidate</th>
                  <th className="col-tfidf">TF-IDF score</th>
                  <th className="col-embedding">Emb. score</th>
                  <th className="col-tfidf">TF-IDF rank</th>
                  <th className="col-embedding">Emb. rank</th>
                  <th>Delta</th>
                  <th>Actions</th>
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

                  const qState = questionsByCandidate[row.candidateId] || null;
                  const hasQuestions = qState?.questions?.length > 0;

                  return (
                    <>
                      <tr key={row.key}>
                        <td>
                          <input
                            type="checkbox"
                            className="flow-cb"
                            checked={selectedCandidates.has(row.candidateId)}
                            onChange={() => toggleCandidate(row.candidateId)}
                          />
                        </td>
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
                        <td>
                          <button
                            type="button"
                            className={`flow-iq-btn${hasQuestions ? " is-active" : ""}`}
                            onClick={() => generateQuestionsForCandidate(row.candidateId)}
                            disabled={qState?.isLoading}
                            title="Generate interview questions"
                          >
                            {qState?.isLoading ? "Generating..." : hasQuestions ? "Hide questions" : "Interview Qs"}
                          </button>
                        </td>
                      </tr>
                      {(hasQuestions || qState?.error) && (
                        <tr key={`${row.key}-iq`} className="flow-iq-row">
                          <td colSpan={9}>
                            {qState.error && <p className="flow-iq-error">{qState.error}</p>}
                            {hasQuestions && (
                              <div className="flow-iq-panel">
                                <p className="flow-iq-panel-title">Interview questions — {row.candidateName}</p>
                                <div className="flow-iq-list">
                                  {qState.questions.map((q, i) => (
                                    <div key={i} className="flow-iq-item">
                                      <span className={`flow-iq-type flow-iq-type-${q.type}`}>{q.type}</span>
                                      <p className="flow-iq-question">{q.question}</p>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </>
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
      {showEmailModal && (
        <div
          className="flow-email-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => { if (!isSendingEmails) setShowEmailModal(false); }}
        >
          <div className="flow-email-modal" onClick={(e) => e.stopPropagation()}>
            <div className="flow-email-modal-header">
              <h3>Send shortlist emails</h3>
              <button
                type="button"
                className="flow-email-close-btn"
                onClick={() => setShowEmailModal(false)}
                disabled={isSendingEmails}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {emailResults.length === 0 && (
              <>
                <p className="muted">
                  {selectedCandidates.size} candidate{selectedCandidates.size !== 1 ? "s" : ""} will receive an AI-drafted interview invitation via Gmail.
                </p>

                <ul className="flow-email-recipients">
                  {rows
                    .filter((r) => selectedCandidates.has(r.candidateId))
                    .map((r) => (
                      <li key={r.candidateId}>
                        <strong>{r.candidateName}</strong>
                        <span>{r.candidateEmail || "No email on file"}</span>
                      </li>
                    ))}
                </ul>

                <label className="flow-email-note-label">
                  Add a personal note{" "}
                  <span className="muted">(optional — included in each email)</span>
                  <textarea
                    className="flow-email-note-input"
                    value={recruiterNote}
                    onChange={(e) => setRecruiterNote(e.target.value)}
                    placeholder="e.g. We'd love to discuss the ML Engineer role in more detail with you."
                    rows={3}
                    disabled={isSendingEmails}
                  />
                </label>

                <button
                  type="button"
                  className="flow-email-send-btn"
                  onClick={sendShortlistEmails}
                  disabled={isSendingEmails}
                >
                  {isSendingEmails ? "Sending..." : "Send emails"}
                </button>
              </>
            )}

            {emailResults.length > 0 && (
              <>
                <p className="flow-email-results-title">
                  {emailResults.filter((r) => r.status === "sent").length} sent &nbsp;·&nbsp;{" "}
                  {emailResults.filter((r) => r.status === "failed").length} failed
                </p>
                <ul className="flow-email-results">
                  {emailResults.map((r) => (
                    <li
                      key={r.candidateId}
                      className={`flow-email-result-item ${r.status === "sent" ? "is-sent" : "is-failed"}`}
                    >
                      <span className="flow-email-result-icon">{r.status === "sent" ? "✓" : "✗"}</span>
                      <span>
                        <strong>{r.candidateName}</strong>
                        {r.status === "sent"
                          ? ` — sent to ${r.email}`
                          : ` — ${r.error}`}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="flow-email-done-btn"
                  onClick={() => setShowEmailModal(false)}
                >
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default Rankings;
