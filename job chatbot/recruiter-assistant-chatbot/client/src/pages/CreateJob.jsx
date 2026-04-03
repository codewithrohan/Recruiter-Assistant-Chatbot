import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api from "../services/api";
import {
  clearStoredActiveJob,
  clearStoredChatHistory,
  getStoredActiveJob,
  getStoredChatHistory,
  setStoredActiveJob,
} from "../services/activeJob";

const toCount = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const MAX_SKILLS = 12;

const initialProgress = {
  candidateCount: 0,
  hasRankings: false,
  hasChatHistory: false,
  isLoading: false,
};

const parseJobDescription = (rawDescription) => {
  const safeDescription = String(rawDescription || "").trim();
  if (!safeDescription) {
    return {
      description: "",
      department: "",
      location: "",
    };
  }

  const sections = safeDescription.split("\n\n");
  const metadataSection = String(sections[sections.length - 1] || "").trim();
  const metadataTokens = metadataSection
    .split("|")
    .map((token) => token.trim())
    .filter(Boolean);

  const looksLikeMetadata =
    metadataTokens.length > 0 &&
    metadataTokens.every((token) => {
      const lower = token.toLowerCase();
      return lower.startsWith("department:") || lower.startsWith("location:");
    });

  if (!looksLikeMetadata) {
    return {
      description: safeDescription,
      department: "",
      location: "",
    };
  }

  const parsed = {
    description: sections.slice(0, -1).join("\n\n").trim(),
    department: "",
    location: "",
  };

  metadataTokens.forEach((token) => {
    const [rawLabel, ...valueParts] = token.split(":");
    const label = String(rawLabel || "").trim().toLowerCase();
    const value = valueParts.join(":").trim();
    if (!value) {
      return;
    }

    if (label === "department") {
      parsed.department = value;
      return;
    }

    if (label === "location") {
      parsed.location = value;
    }
  });

  return parsed;
};

const buildFinalDescription = ({ description, department, location }) => {
  const safeDescription = String(description || "").trim();
  const metadataBits = [];

  if (String(department || "").trim()) {
    metadataBits.push(`Department: ${department.trim()}`);
  }

  if (String(location || "").trim()) {
    metadataBits.push(`Location: ${location.trim()}`);
  }

  return metadataBits.length ? `${safeDescription}\n\n${metadataBits.join(" | ")}` : safeDescription;
};

function CreateJob() {
  const navigate = useNavigate();
  const locationState = useLocation();
  const storedActiveJob = useMemo(() => getStoredActiveJob(), []);
  const editJobId = String(locationState.state?.jobId || "").trim();
  const isEditMode = Boolean(editJobId);

  const [title, setTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const [requiredSkills, setRequiredSkills] = useState([]);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isLoadingJob, setIsLoadingJob] = useState(false);
  const [savedJob, setSavedJob] = useState(null);
  const [progress, setProgress] = useState(initialProgress);

  const [biasResult, setBiasResult] = useState(null);
  const [isCheckingBias, setIsCheckingBias] = useState(false);
  const [biasError, setBiasError] = useState("");

  const [suggestedSkills, setSuggestedSkills] = useState([]);
  const [isExtractingSkills, setIsExtractingSkills] = useState(false);

  const trackedJobId = String(savedJob?._id || editJobId || storedActiveJob?.id || "").trim();
  const isFormDisabled = isLoadingJob || isSaving || isDeleting;

  useEffect(() => {
    let isActive = true;

    const resetForm = () => {
      setTitle("");
      setDepartment("");
      setLocation("");
      setDescription("");
      setSkillInput("");
      setRequiredSkills([]);
      setError("");
      setSavedJob(null);
      setIsLoadingJob(false);
    };

    const loadJobForEdit = async () => {
      if (!isEditMode) {
        resetForm();
        return;
      }

      setError("");
      setIsLoadingJob(true);

      try {
        const response = await api.get(`/jobs/${editJobId}`);
        const job = response.data?.job;

        if (!job) {
          throw new Error("Job not found.");
        }

        if (!isActive) {
          return;
        }

        const parsedDescription = parseJobDescription(job.description);
        setTitle(String(job.title || ""));
        setDepartment(parsedDescription.department);
        setLocation(parsedDescription.location);
        setDescription(parsedDescription.description);
        setRequiredSkills(
          Array.isArray(job.requiredSkills) ? job.requiredSkills.slice(0, MAX_SKILLS) : []
        );
        setSkillInput("");
        setSavedJob(job);
        setStoredActiveJob(job);
      } catch (err) {
        if (!isActive) {
          return;
        }

        setError(err.response?.data?.message || err.message || "Could not load job for editing.");
      } finally {
        if (isActive) {
          setIsLoadingJob(false);
        }
      }
    };

    loadJobForEdit();

    return () => {
      isActive = false;
    };
  }, [editJobId, isEditMode]);

  useEffect(() => {
    let isActive = true;

    const loadProgress = async () => {
      if (!trackedJobId) {
        setProgress(initialProgress);
        return;
      }

      setProgress((prev) => ({ ...prev, isLoading: true }));

      try {
        const [candidateResponse, tfidfResponse, embeddingResponse] = await Promise.allSettled([
          api.get(`/candidates/job/${trackedJobId}`),
          api.get(`/results/${trackedJobId}?method=tfidf`),
          api.get(`/results/${trackedJobId}?method=embedding`),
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

        setProgress({
          candidateCount,
          hasRankings: tfidfCount > 0 || embeddingCount > 0,
          hasChatHistory: getStoredChatHistory(trackedJobId).length > 1,
          isLoading: false,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setProgress({
          ...initialProgress,
          hasChatHistory: getStoredChatHistory(trackedJobId).length > 1,
        });
      }
    };

    loadProgress();

    return () => {
      isActive = false;
    };
  }, [trackedJobId]);

  const addSkill = () => {
    if (isFormDisabled) {
      return;
    }

    const cleaned = skillInput.trim();
    if (!cleaned) {
      return;
    }

    const alreadyPresent = requiredSkills.some(
      (skill) => skill.toLowerCase() === cleaned.toLowerCase()
    );

    if (alreadyPresent || requiredSkills.length >= MAX_SKILLS) {
      setSkillInput("");
      return;
    }

    setRequiredSkills((prev) => [...prev, cleaned]);
    setSkillInput("");
  };

  const removeSkill = (skillToRemove) => {
    if (isFormDisabled) {
      return;
    }

    setRequiredSkills((prev) => prev.filter((skill) => skill !== skillToRemove));
  };

  const handleSkillsKeyDown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addSkill();
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (isFormDisabled) {
      return;
    }

    setError("");

    const safeTitle = title.trim();
    const safeDescription = description.trim();

    if (!safeTitle || !safeDescription) {
      setError("Job title and job description are required.");
      return;
    }

    setIsSaving(true);

    try {
      const finalDescription = buildFinalDescription({
        description: safeDescription,
        department,
        location,
      });

      const payload = {
        title: safeTitle,
        description: finalDescription,
        requiredSkills,
      };

      const response = isEditMode
        ? await api.patch(`/jobs/${editJobId}`, payload)
        : await api.post("/jobs", payload);

      const persistedJob = response.data?.job || null;
      if (!persistedJob) {
        throw new Error("Job was not returned by the server.");
      }

      setStoredActiveJob(persistedJob);
      setSavedJob(persistedJob);

      navigate("/upload-cv", {
        state: { jobId: persistedJob._id },
      });
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Could not save job.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteJob = async () => {
    if (!isEditMode || !editJobId || isFormDisabled) {
      return;
    }

    const confirmed = window.confirm(
      "Delete this job and all related CV uploads/rankings? This action cannot be undone."
    );

    if (!confirmed) {
      return;
    }

    setError("");
    setIsDeleting(true);

    try {
      await api.delete(`/jobs/${editJobId}`);
      clearStoredChatHistory(editJobId);
      clearStoredActiveJob();
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Could not delete job.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCheckBias = async () => {
    const safeDescription = description.trim();
    if (!safeDescription) {
      setBiasError("Write a job description first before checking for bias.");
      return;
    }

    setBiasError("");
    setBiasResult(null);
    setIsCheckingBias(true);

    try {
      const response = await api.post("/jobs/check-bias", { description: safeDescription });
      setBiasResult(response.data);
    } catch (err) {
      setBiasError(err.response?.data?.message || "Bias check failed. Please try again.");
    } finally {
      setIsCheckingBias(false);
    }
  };

  const applyRewrittenDescription = () => {
    if (biasResult?.rewritten) {
      setDescription(biasResult.rewritten);
      setBiasResult(null);
    }
  };

  const handleExtractSkills = async () => {
    const safeDescription = description.trim();
    if (!safeDescription) return;

    setIsExtractingSkills(true);
    setSuggestedSkills([]);

    try {
      const response = await api.post("/jobs/extract-skills", { description: safeDescription });
      setSuggestedSkills(response.data?.skills || []);
    } catch {
      // silently fail — skill extraction is non-critical
    } finally {
      setIsExtractingSkills(false);
    }
  };

  const addSuggestedSkill = (skill) => {
    const alreadyPresent = requiredSkills.some((s) => s.toLowerCase() === skill.toLowerCase());
    if (alreadyPresent || requiredSkills.length >= MAX_SKILLS) return;
    setRequiredSkills((prev) => [...prev, skill]);
  };

  const addAllSuggestedSkills = () => {
    const toAdd = suggestedSkills.filter(
      (s) => !requiredSkills.some((r) => r.toLowerCase() === s.toLowerCase())
    );
    const remaining = MAX_SKILLS - requiredSkills.length;
    setRequiredSkills((prev) => [...prev, ...toAdd.slice(0, remaining)]);
  };

  const progressItems = [
    {
      label: "Dashboard",
      detail: "Overview viewed",
      complete: true,
    },
    {
      label: "Create job",
      detail: savedJob ? "Completed" : "In progress",
      complete: Boolean(savedJob || trackedJobId),
      active: !savedJob,
    },
    {
      label: "Upload CVs",
      detail: progress.candidateCount > 0 ? `${progress.candidateCount} uploaded` : "Not started",
      complete: progress.candidateCount > 0,
    },
    {
      label: "Rankings",
      detail: progress.hasRankings ? "Ready" : "Not started",
      complete: progress.hasRankings,
    },
    {
      label: "Chatbot",
      detail: progress.hasChatHistory ? "Discussed" : "Not started",
      complete: progress.hasChatHistory,
    },
  ];

  return (
    <section className="page flow-page">
      <h1>{isEditMode ? "Edit job description" : "Create job description"}</h1>
      <p className="flow-subtext">
        {isEditMode
          ? "Update role details used by TF-IDF and embedding models, or delete this job if no longer needed."
          : "Define the role - this text is used by both TF-IDF and embedding ranking models."}
      </p>

      <div className="flow-grid flow-grid-create">
        <form onSubmit={handleSubmit} className="card flow-card flow-form-card">
          {isLoadingJob && <p className="muted">Loading job details...</p>}

          <label>
            Job title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Software Engineer, New Grad"
              disabled={isFormDisabled}
              required
            />
          </label>

          <div className="flow-inline-fields">
            <label>
              Department
              <input
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
                placeholder="Engineering"
                disabled={isFormDisabled}
              />
            </label>

            <label>
              Location
              <input
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="London / Hybrid"
                disabled={isFormDisabled}
              />
            </label>
          </div>

          <label>
            Job description
            <textarea
              rows="7"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Describe responsibilities, tools, and must-have skills for this role."
              disabled={isFormDisabled}
              required
            />
          </label>

          <div className="flow-bias-trigger-row">
            <button
              type="button"
              className="button-secondary flow-bias-btn"
              onClick={handleCheckBias}
              disabled={isFormDisabled || isCheckingBias}
            >
              {isCheckingBias ? "Checking..." : "Check for bias"}
            </button>
            {biasResult && !isCheckingBias && (
              <span className={`flow-bias-score-badge flow-bias-score-${biasResult.score}`}>
                {biasResult.score === "clean" ? "No bias detected" : `${biasResult.score} bias`}
              </span>
            )}
          </div>

          {biasError && <p className="message message-error">{biasError}</p>}

          {biasResult && (
            <div className={`flow-bias-panel flow-bias-panel-${biasResult.score}`}>
              <div className="flow-bias-panel-header">
                <p className="flow-bias-summary">{biasResult.summary}</p>
                <button
                  type="button"
                  className="flow-bias-dismiss-btn"
                  onClick={() => setBiasResult(null)}
                  title="Dismiss"
                >
                  ✕
                </button>
              </div>

              {biasResult.changes.length === 0 ? (
                <p className="flow-bias-clean">Your description looks inclusive — no changes needed.</p>
              ) : (
                <>
                  <div className="flow-bias-rewrite-box">
                    <p className="flow-bias-rewrite-label">Bias-free version:</p>
                    <div className="flow-bias-preview">{biasResult.rewritten}</div>
                    <button
                      type="button"
                      className="flow-bias-use-btn"
                      onClick={applyRewrittenDescription}
                    >
                      Use this version
                    </button>
                  </div>

                  <details className="flow-bias-changes-toggle">
                    <summary>
                      {biasResult.changes.length} change{biasResult.changes.length !== 1 ? "s" : ""} made — click to view
                    </summary>
                    <div className="flow-bias-changes-list">
                      {biasResult.changes.map((c, i) => (
                        <div key={i} className="flow-bias-change-item">
                          <div className="flow-bias-change-row">
                            <span className="flow-bias-removed">"{c.original}"</span>
                            <span className="flow-bias-arrow">→</span>
                            <span className="flow-bias-added">"{c.replacement}"</span>
                          </div>
                          <p className="flow-bias-reason">{c.reason}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                </>
              )}
            </div>
          )}

          <div className="flow-skills-section">
            <div className="flow-skills-label-row">
              <span className="flow-skills-label">Required skills (shown as tags)</span>
              <button
                type="button"
                className="button-secondary flow-extract-btn"
                onClick={handleExtractSkills}
                disabled={isFormDisabled || isExtractingSkills || !description.trim()}
                title="Auto-detect skills from the job description"
              >
                {isExtractingSkills ? "Extracting..." : "Extract skills from description"}
              </button>
            </div>

            <div className="flow-skills-wrap">
              {requiredSkills.map((skill) => (
                <span key={skill} className="flow-skill-chip">
                  {skill}
                  <button
                    type="button"
                    onClick={() => removeSkill(skill)}
                    aria-label={`Remove ${skill}`}
                    disabled={isFormDisabled}
                  >
                    x
                  </button>
                </span>
              ))}
            </div>

            {suggestedSkills.length > 0 && (
              <div className="flow-suggested-skills">
                <div className="flow-suggested-label">
                  <span>Suggested — click to add</span>
                  <button
                    type="button"
                    className="flow-add-all-btn"
                    onClick={addAllSuggestedSkills}
                    disabled={requiredSkills.length >= MAX_SKILLS}
                  >
                    Add all
                  </button>
                </div>
                <div className="flow-skills-wrap">
                  {suggestedSkills.map((skill) => {
                    const alreadyAdded = requiredSkills.some(
                      (s) => s.toLowerCase() === skill.toLowerCase()
                    );
                    return (
                      <button
                        key={skill}
                        type="button"
                        className={`flow-ghost-chip${alreadyAdded ? " is-added" : ""}`}
                        onClick={() => addSuggestedSkill(skill)}
                        disabled={alreadyAdded || requiredSkills.length >= MAX_SKILLS}
                        title={alreadyAdded ? "Already added" : `Add "${skill}"`}
                      >
                        {alreadyAdded ? `✓ ${skill}` : `+ ${skill}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flow-skill-input-row">
              <input
                value={skillInput}
                onChange={(event) => setSkillInput(event.target.value)}
                onKeyDown={handleSkillsKeyDown}
                placeholder="Add skill (e.g. Python)"
                disabled={isFormDisabled || requiredSkills.length >= MAX_SKILLS}
              />
              <button
                type="button"
                className="button-secondary"
                onClick={addSkill}
                disabled={isFormDisabled || requiredSkills.length >= MAX_SKILLS}
              >
                + Add skill
              </button>
            </div>
          </div>

          {error && <p className="message message-error">{error}</p>}

          <div className="flow-form-actions">
            <button type="submit" disabled={isFormDisabled}>
              {isSaving
                ? isEditMode
                  ? "Saving changes..."
                  : "Saving..."
                : isEditMode
                  ? "Save changes and continue to upload CVs ->"
                  : "Save job and continue to upload CVs ->"}
            </button>

            {isEditMode && (
              <button
                type="button"
                className="flow-danger-button"
                onClick={handleDeleteJob}
                disabled={isFormDisabled}
              >
                {isDeleting ? "Deleting job..." : "Delete this job"}
              </button>
            )}
          </div>
        </form>

        <aside className="flow-side-stack">
          <section className="card flow-card">
            <h2>Why this matters</h2>
            <p className="muted">
              TF-IDF matches candidates by keyword overlap with this description. Embeddings find
              semantically similar candidates even if exact words differ. A clear, detailed job
              description improves both ranking methods.
            </p>
          </section>

          <section className="card flow-card">
            <h2>Your progress</h2>
            {progress.isLoading && <p className="muted">Refreshing progress...</p>}
            <ul className="flow-progress-list">
              {progressItems.map((item, index) => (
                <li key={item.label} className={item.complete ? "is-complete" : item.active ? "is-active" : ""}>
                  <span>{item.complete ? "\u2713" : index + 1}</span>
                  <div>
                    <strong>{item.label}</strong>
                    <p>{item.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </section>
  );
}

export default CreateJob;
