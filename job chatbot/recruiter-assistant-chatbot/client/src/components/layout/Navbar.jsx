import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import api, { AUTH_USER_KEY, clearStoredToken, getStoredToken } from "../../services/api";
import {
  clearStoredActiveJob,
  getActiveJobChangeEventName,
  getStoredActiveJob,
  getStoredChatHistory,
  setStoredActiveJob,
} from "../../services/activeJob";

const FLOW_STEPS = [
  { path: "/", label: "Dashboard" },
  { path: "/create-job", label: "Create Job" },
  { path: "/upload-cv", label: "Upload CVs" },
  { path: "/rankings", label: "Rankings" },
  { path: "/chatbot", label: "Chatbot" },
];

const toCount = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const resolveCurrentStepIndex = (pathname) => {
  if (pathname === "/") {
    return 0;
  }

  const index = FLOW_STEPS.slice(1).findIndex((step) => pathname.startsWith(step.path));
  return index >= 0 ? index + 1 : 0;
};

const getStoredUserName = () => {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    if (!raw) {
      return "";
    }

    const parsed = JSON.parse(raw);
    return String(parsed?.name || "").trim();
  } catch {
    return "";
  }
};

function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeJob, setActiveJob] = useState(() => getStoredActiveJob());
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(getStoredToken()));
  const [userName, setUserName] = useState(() => getStoredUserName());
  const [progress, setProgress] = useState({
    jobCount: 0,
    candidateCount: 0,
    hasTfidf: false,
    hasEmbedding: false,
    hasChatHistory: false,
  });

  useEffect(() => {
    const activeJobEventName = getActiveJobChangeEventName();
    const syncActiveJob = () => {
      setActiveJob(getStoredActiveJob());
    };

    window.addEventListener(activeJobEventName, syncActiveJob);
    window.addEventListener("storage", syncActiveJob);

    return () => {
      window.removeEventListener(activeJobEventName, syncActiveJob);
      window.removeEventListener("storage", syncActiveJob);
    };
  }, []);

  useEffect(() => {
    const syncAuthState = () => {
      setIsAuthenticated(Boolean(getStoredToken()));
      setUserName(getStoredUserName());
    };

    window.addEventListener("storage", syncAuthState);
    return () => {
      window.removeEventListener("storage", syncAuthState);
    };
  }, []);

  useEffect(() => {
    let isActive = true;

    const loadProgress = async () => {
      try {
        const jobsResponse = await api.get("/jobs");
        if (!isActive) {
          return;
        }

        const jobs = jobsResponse.data?.jobs || [];
        const currentStoredJob = getStoredActiveJob();
        const matchedActiveJob =
          jobs.find((job) => String(job._id) === String(currentStoredJob?.id || "")) || null;

        const resolvedActiveJob = matchedActiveJob || jobs[0] || null;
        if (resolvedActiveJob && !matchedActiveJob) {
          setStoredActiveJob(resolvedActiveJob);
          setActiveJob({ id: resolvedActiveJob._id, title: resolvedActiveJob.title });
        }

        const activeJobId = String(resolvedActiveJob?._id || currentStoredJob?.id || "").trim();
        if (!activeJobId) {
          setProgress({
            jobCount: jobs.length,
            candidateCount: 0,
            hasTfidf: false,
            hasEmbedding: false,
            hasChatHistory: false,
          });
          return;
        }

        const [candidateResponse, tfidfResponse, embeddingResponse] = await Promise.allSettled([
          api.get(`/candidates/job/${activeJobId}`),
          api.get(`/results/${activeJobId}?method=tfidf`),
          api.get(`/results/${activeJobId}?method=embedding`),
        ]);

        if (!isActive) {
          return;
        }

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

        const hasChatHistory = getStoredChatHistory(activeJobId).length > 1;

        setProgress({
          jobCount: jobs.length,
          candidateCount,
          hasTfidf: tfidfCount > 0,
          hasEmbedding: embeddingCount > 0,
          hasChatHistory,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setProgress({
          jobCount: 0,
          candidateCount: 0,
          hasTfidf: false,
          hasEmbedding: false,
          hasChatHistory: false,
        });
      }
    };

    loadProgress();

    return () => {
      isActive = false;
    };
  }, [activeJob?.id, location.pathname]);

  const currentStepIndex = resolveCurrentStepIndex(location.pathname);

  const completed = useMemo(() => {
    const hasActiveJob = Boolean(activeJob?.id);
    const hasRankings = progress.hasTfidf || progress.hasEmbedding;

    return {
      "/": progress.jobCount > 0,
      "/create-job": hasActiveJob,
      "/upload-cv": progress.candidateCount > 0,
      "/rankings": hasRankings,
      "/chatbot": progress.hasChatHistory,
    };
  }, [activeJob?.id, progress]);

  const handleLogout = () => {
    clearStoredToken();
    localStorage.removeItem(AUTH_USER_KEY);
    clearStoredActiveJob();
    setActiveJob(null);
    setIsAuthenticated(false);
    setUserName("");
    navigate("/login");
  };

  return (
    <header className="flow-navbar">
      <p className="flow-brand">Recruiter Assistant</p>

      <nav className="flow-step-nav" aria-label="Recruiter workflow steps">
        {FLOW_STEPS.map((step, index) => {
          const isComplete = Boolean(completed[step.path]);

          return (
            <NavLink
              key={step.path}
              to={step.path}
              end={step.path === "/"}
              className={({ isActive }) =>
                `flow-step-link ${isActive ? "is-active" : ""} ${isComplete ? "is-complete" : ""}`
              }
            >
              <span className="flow-step-index">{isComplete ? "\u2713" : index + 1}</span>
              <span className="flow-step-label">{step.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="flow-navbar-meta">
        <div className="flow-navbar-details">
          <p>Step {currentStepIndex + 1} of 5</p>
          <p>Active: {activeJob?.title || "No active job selected"}</p>
        </div>

        <div className="flow-auth-actions">
          {isAuthenticated ? (
            <>
              {userName && <span className="flow-auth-user">{userName}</span>}
              <button type="button" className="flow-auth-link flow-auth-logout" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="flow-auth-link">
                Log in
              </Link>
              <Link to="/register" className="flow-auth-link flow-auth-primary">
                Register
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export default Navbar;
