import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../services/api";
import { getStoredChatHistory, setStoredActiveJob } from "../services/activeJob";

const toCount = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const formatRelativeTime = (dateValue) => {
  if (!dateValue) {
    return "Created recently";
  }

  const created = new Date(dateValue).getTime();
  if (!Number.isFinite(created)) {
    return "Created recently";
  }

  const diffMs = Date.now() - created;
  const diffDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

  if (diffDays === 0) {
    return "Created today";
  }

  if (diffDays === 1) {
    return "Created 1 day ago";
  }

  return `Created ${diffDays} days ago`;
};

const getPrimaryAction = (job) => {
  if (!job.hasCandidates) {
    return {
      label: "Upload CVs",
      route: "/upload-cv",
      state: { jobId: job._id },
    };
  }

  if (!job.hasRankings) {
    return {
      label: "Generate rankings now",
      route: "/rankings",
      state: { jobId: job._id },
    };
  }

  return {
    label: "Open in Chatbot",
    route: "/chatbot",
    state: {
      jobId: job._id,
      prefillQuery:
        "Compare TF-IDF and embedding rankings for top 4 candidates and suggest a shortlist.",
      autoSend: true,
    },
  };
};

function Dashboard() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let isActive = true;

    const loadDashboard = async () => {
      setError("");
      setIsLoading(true);

      try {
        const jobsResponse = await api.get("/jobs");
        const fetchedJobs = jobsResponse.data?.jobs || [];

        const enrichedJobs = await Promise.all(
          fetchedJobs.map(async (job) => {
            const jobId = String(job?._id || "");
            const [candidateResponse, tfidfResponse, embeddingResponse] = await Promise.allSettled([
              api.get(`/candidates/job/${jobId}`),
              api.get(`/results/${jobId}?method=tfidf`),
              api.get(`/results/${jobId}?method=embedding`),
            ]);

            const candidateCount =
              candidateResponse.status === "fulfilled"
                ? toCount(
                    candidateResponse.value.data?.count ??
                      candidateResponse.value.data?.candidates?.length
                  )
                : 0;

            const tfidfCount =
              tfidfResponse.status === "fulfilled"
                ? toCount(tfidfResponse.value.data?.count ?? tfidfResponse.value.data?.results?.length)
                : 0;

            const embeddingCount =
              embeddingResponse.status === "fulfilled"
                ? toCount(
                    embeddingResponse.value.data?.count ?? embeddingResponse.value.data?.results?.length
                  )
                : 0;

            const hasCandidates = candidateCount > 0;
            const hasTfidf = tfidfCount > 0;
            const hasEmbedding = embeddingCount > 0;
            const hasRankings = hasTfidf || hasEmbedding;
            const hasBothRankings = hasTfidf && hasEmbedding;
            const hasShortlistChat = getStoredChatHistory(jobId).length > 1;

            return {
              ...job,
              candidateCount,
              tfidfCount,
              embeddingCount,
              hasCandidates,
              hasTfidf,
              hasEmbedding,
              hasRankings,
              hasBothRankings,
              hasShortlistChat,
            };
          })
        );

        if (!isActive) {
          return;
        }

        setJobs(enrichedJobs);
      } catch (err) {
        if (!isActive) {
          return;
        }
        setError(err.response?.data?.message || "Could not load dashboard pipeline.");
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    };

    loadDashboard();

    return () => {
      isActive = false;
    };
  }, []);

  const summary = useMemo(() => {
    const jobsCreated = jobs.length;
    const totalCandidates = jobs.reduce((sum, job) => sum + toCount(job.candidateCount), 0);
    const rankingsComplete = jobs.filter((job) => job.hasRankings).length;
    const shortlistsSuggested = jobs.filter((job) => job.hasShortlistChat).length;

    return {
      jobsCreated,
      totalCandidates,
      rankingsComplete,
      shortlistsSuggested,
    };
  }, [jobs]);

  const stuckJobs = useMemo(
    () => jobs.filter((job) => job.hasCandidates && !job.hasRankings),
    [jobs]
  );

  const openJobStep = (job, target) => {
    setStoredActiveJob(job);
    navigate(target.route, { state: target.state || { jobId: job._id } });
  };

  return (
    <section className="page flow-page">
      <h1>Dashboard</h1>
      <p className="flow-subtext">Track your hiring pipeline across all active roles.</p>

      {!!stuckJobs.length && (
        <section className="flow-alert-banner">
          <p>
            {stuckJobs.length} job{stuckJobs.length === 1 ? " has" : "s have"} candidates uploaded but no
            rankings yet.
          </p>
          <button
            type="button"
            className="flow-link-button"
            onClick={() => openJobStep(stuckJobs[0], { route: "/rankings", state: { jobId: stuckJobs[0]._id } })}
          >
            Go to Rankings \u2192
          </button>
        </section>
      )}

      <section className="flow-summary-grid">
        <article className="flow-summary-card">
          <h2>Jobs created</h2>
          <p>{summary.jobsCreated}</p>
          <span>{summary.jobsCreated ? "Across all roles" : "Create your first role"}</span>
        </article>

        <article className="flow-summary-card">
          <h2>Total candidates</h2>
          <p>{summary.totalCandidates}</p>
          <span>Across all roles</span>
        </article>

        <article className="flow-summary-card">
          <h2>Rankings complete</h2>
          <p>{summary.rankingsComplete}</p>
          <span>{Math.max(0, summary.jobsCreated - summary.rankingsComplete)} pending</span>
        </article>

        <article className="flow-summary-card">
          <h2>Shortlists suggested</h2>
          <p>{summary.shortlistsSuggested}</p>
          <span>Via chatbot discussions</span>
        </article>
      </section>

      <section className="flow-section-head">
        <h2>All jobs - pipeline status</h2>
      </section>

      {!!error && <p className="message message-error">{error}</p>}
      {isLoading && <p className="muted">Loading pipeline...</p>}

      {!isLoading && !jobs.length && (
        <section className="card flow-card">
          <p className="muted">No jobs yet. Start by creating a role, then upload CVs and generate rankings.</p>
          <button type="button" onClick={() => navigate("/create-job")}>Create Job</button>
        </section>
      )}

      {!isLoading &&
        jobs.map((job) => {
          const primaryAction = getPrimaryAction(job);

          return (
            <article key={job._id} className="flow-job-card">
              <div className="flow-job-header">
                <div>
                  <h3>{job.title}</h3>
                  <p>{formatRelativeTime(job.createdAt)}</p>
                </div>

                <div className="flow-job-badges">
                  <span className="job-stat-pill">{job.candidateCount} candidates</span>
                  <span className="job-stat-pill">
                    {job.hasRankings ? "Rankings ready" : "No rankings"}
                  </span>
                  {job.hasTfidf && <span className="method-pill method-pill-tfidf">TF-IDF</span>}
                  {job.hasEmbedding && (
                    <span className="method-pill method-pill-embedding">Embeddings</span>
                  )}
                </div>
              </div>

              <div className="flow-status-track">
                <span className={`status-chip ${job._id ? "is-complete" : ""}`}>Job created</span>
                <span className={`status-chip ${job.hasCandidates ? "is-complete" : ""}`}>Upload CVs</span>
                <span className={`status-chip ${job.hasRankings ? "is-complete is-ranking" : ""}`}>
                  Generate rankings
                </span>
                <span className={`status-chip ${job.hasShortlistChat ? "is-complete is-chat" : ""}`}>
                  Shortlist with AI
                </span>
              </div>

              <div className="flow-job-actions">
                <button
                  type="button"
                  onClick={() =>
                    openJobStep(job, {
                      route: primaryAction.route,
                      state: primaryAction.state,
                    })
                  }
                >
                  {primaryAction.label}
                </button>

                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => openJobStep(job, { route: "/create-job", state: { jobId: job._id } })}
                >
                  Edit job
                </button>

                {job.hasCandidates && !job.hasRankings && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => openJobStep(job, { route: "/upload-cv", state: { jobId: job._id } })}
                  >
                    Add more CVs
                  </button>
                )}

                {job.hasRankings && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => openJobStep(job, { route: "/rankings", state: { jobId: job._id } })}
                  >
                    View rankings
                  </button>
                )}
              </div>
            </article>
          );
        })}
    </section>
  );
}

export default Dashboard;
