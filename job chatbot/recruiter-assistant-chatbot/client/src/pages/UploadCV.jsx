import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api from "../services/api";
import { resolvePreferredJob, setStoredActiveJob } from "../services/activeJob";

const formatRelativeTime = (dateValue) => {
  if (!dateValue) {
    return "Uploaded recently";
  }

  const date = new Date(dateValue).getTime();
  if (!Number.isFinite(date)) {
    return "Uploaded recently";
  }

  const diffMs = Date.now() - date;
  const minutes = Math.max(0, Math.floor(diffMs / (1000 * 60)));

  if (minutes < 60) {
    return `${minutes || 1} min${minutes === 1 ? "" : "s"} ago`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  }

  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
};

const initialsFromName = (name) => {
  const words = String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);

  if (!words.length) {
    return "CV";
  }

  return words.map((word) => word[0]?.toUpperCase() || "").join("");
};

function UploadCV() {
  const navigate = useNavigate();
  const location = useLocation();

  const [jobs, setJobs] = useState([]);
  const [jobId, setJobId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [file, setFile] = useState(null);
  const [fileName, setFileName] = useState("No file selected");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isLoadingJobs, setIsLoadingJobs] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [candidates, setCandidates] = useState([]);

  const [uploadTab, setUploadTab] = useState("single");

  const [bulkFiles, setBulkFiles] = useState([]);
  const [isBulkUploading, setIsBulkUploading] = useState(false);
  const [bulkResults, setBulkResults] = useState([]);
  const [bulkDragOver, setBulkDragOver] = useState(false);

  const activeJob = useMemo(
    () => jobs.find((item) => String(item._id) === String(jobId)) || null,
    [jobs, jobId]
  );

  const readyCandidatesCount = candidates.filter((candidate) => String(candidate.extractedText || "").trim()).length;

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

        if (preferredJob) {
          setJobId(preferredJob._id);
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
    let isActive = true;

    const fetchCandidates = async () => {
      if (!jobId) {
        setCandidates([]);
        return;
      }

      setIsLoadingCandidates(true);
      try {
        const response = await api.get(`/candidates/job/${jobId}`);
        if (isActive) {
          setCandidates(response.data?.candidates || []);
        }
      } catch {
        if (isActive) {
          setCandidates([]);
        }
      } finally {
        if (isActive) {
          setIsLoadingCandidates(false);
        }
      }
    };

    fetchCandidates();

    return () => {
      isActive = false;
    };
  }, [jobId]);

  const handleJobChange = (nextJobId) => {
    setJobId(nextJobId);
    const selectedJob = jobs.find((item) => String(item._id) === String(nextJobId));
    if (selectedJob) {
      setStoredActiveJob(selectedJob);
    }
  };

  const handleFileChange = (event) => {
    const nextFile = event.target.files?.[0] || null;
    setFile(nextFile);
    setFileName(nextFile ? nextFile.name : "No file selected");
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    setMessage("");
    setError("");

    if (!jobId) {
      setError("Please select a job.");
      return;
    }

    if (!name.trim()) {
      setError("Candidate name is required.");
      return;
    }

    if (!file) {
      setError("Please select a PDF or TXT CV file.");
      return;
    }

    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("name", name.trim());
      formData.append("email", email.trim());
      formData.append("jobId", jobId);
      formData.append("cv", file);

      await api.post("/candidates/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      const refreshed = await api.get(`/candidates/job/${jobId}`);
      setCandidates(refreshed.data?.candidates || []);

      setMessage("CV uploaded successfully.");
      setName("");
      setEmail("");
      setFile(null);
      setFileName("No file selected");
    } catch (err) {
      setError(err.response?.data?.message || "Could not upload candidate CV.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleBulkFilesChange = (event) => {
    const selected = Array.from(event.target.files || []);
    setBulkFiles(selected);
    setBulkResults([]);
  };

  const handleBulkDrop = (event) => {
    event.preventDefault();
    setBulkDragOver(false);
    const dropped = Array.from(event.dataTransfer.files || []).filter((f) =>
      f.name.match(/\.(pdf|txt)$/i)
    );
    setBulkFiles(dropped);
    setBulkResults([]);
  };

  const handleBulkUpload = async () => {
    if (!jobId) { setError("Please select a job first."); return; }
    if (!bulkFiles.length) return;

    setIsBulkUploading(true);
    setError("");
    setMessage("");
    setBulkResults(bulkFiles.map((f) => ({ filename: f.name, status: "pending" })));

    try {
      const formData = new FormData();
      formData.append("jobId", jobId);
      bulkFiles.forEach((f) => formData.append("cvs", f));

      const response = await api.post("/candidates/upload-bulk", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      setBulkResults(response.data.results || []);
      setMessage(`Bulk upload complete: ${response.data.uploaded} of ${response.data.total} uploaded.`);

      const refreshed = await api.get(`/candidates/job/${jobId}`);
      setCandidates(refreshed.data?.candidates || []);
      setBulkFiles([]);
    } catch (err) {
      setError(err.response?.data?.message || "Bulk upload failed.");
    } finally {
      setIsBulkUploading(false);
    }
  };

  return (
    <section className="page flow-page">
      <h1>Upload candidate CVs</h1>
      <p className="flow-subtext">Add candidates for the active role. Upload PDF or TXT format.</p>

      {!isLoadingJobs && !jobs.length && (
        <section className="card flow-card">
          <p className="muted">No jobs available yet. Create a job first to upload CVs.</p>
          <button type="button" onClick={() => navigate("/create-job")}>Create Job</button>
        </section>
      )}

      {message && <p className="message message-success">{message}</p>}
      {error && <p className="message message-error">{error}</p>}

      <div className="flow-grid flow-grid-upload">

        {/* ── Left panel: shared job selector + tabs ── */}
        <div className="card flow-card flow-form-card">

          <section className="flow-active-job-panel">
            <strong>
              Active job: {activeJob?.title || (isLoadingJobs ? "Loading jobs..." : "No active job selected")}
            </strong>
            <p>{candidates.length} candidate{candidates.length === 1 ? "" : "s"} already uploaded</p>
          </section>

          <label>
            Select job
            <select
              value={jobId}
              onChange={(event) => handleJobChange(event.target.value)}
              disabled={isLoadingJobs || !jobs.length}
            >
              {!jobs.length && <option value="">No jobs available</option>}
              {jobs.map((job) => (
                <option key={job._id} value={job._id}>{job.title}</option>
              ))}
            </select>
          </label>

          {/* Tab switcher */}
          <div className="flow-upload-tabs">
            <button
              type="button"
              className={`flow-upload-tab${uploadTab === "single" ? " is-active" : ""}`}
              onClick={() => { setUploadTab("single"); setMessage(""); setError(""); }}
            >
              Single CV
            </button>
            <button
              type="button"
              className={`flow-upload-tab${uploadTab === "bulk" ? " is-active" : ""}`}
              onClick={() => { setUploadTab("bulk"); setMessage(""); setError(""); }}
            >
              Bulk Upload
            </button>
          </div>

          {/* ── Single upload tab ── */}
          {uploadTab === "single" && (
            <form onSubmit={handleUpload} className="flow-tab-content">
              <label>
                Candidate name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Rohan Mehta"
                  required
                />
              </label>

              <label>
                Candidate email (optional)
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="candidate@example.com"
                />
              </label>

              <label className="flow-dropzone">
                <span>Drag and drop CV here</span>
                <small>PDF or TXT — max 5MB</small>
                <input
                  type="file"
                  accept=".pdf,.txt,application/pdf,text/plain"
                  onChange={handleFileChange}
                />
                <strong>{fileName}</strong>
              </label>

              <button type="submit" disabled={isLoadingJobs || isUploading || !jobs.length}>
                {isUploading ? "Uploading..." : "Upload CV"}
              </button>
            </form>
          )}

          {/* ── Bulk upload tab ── */}
          {uploadTab === "bulk" && (
            <div className="flow-tab-content">
              <p className="muted" style={{ marginTop: 0 }}>
                Drop multiple CVs at once — names and emails are extracted automatically.
              </p>

              <div
                className={`flow-bulk-dropzone${bulkDragOver ? " is-dragover" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setBulkDragOver(true); }}
                onDragLeave={() => setBulkDragOver(false)}
                onDrop={handleBulkDrop}
              >
                <span>Drag and drop multiple CVs here</span>
                <small>PDF or TXT only — up to 100 files</small>
                <label className="flow-bulk-browse">
                  Browse files
                  <input
                    type="file"
                    accept=".pdf,.txt,application/pdf,text/plain"
                    multiple
                    onChange={handleBulkFilesChange}
                  />
                </label>
                {bulkFiles.length > 0 && (
                  <strong>{bulkFiles.length} file{bulkFiles.length === 1 ? "" : "s"} selected</strong>
                )}
              </div>

              {bulkFiles.length > 0 && !isBulkUploading && !bulkResults.length && (
                <button type="button" onClick={handleBulkUpload} disabled={!jobId}>
                  Upload {bulkFiles.length} CV{bulkFiles.length === 1 ? "" : "s"}
                </button>
              )}

              {isBulkUploading && (
                <p className="muted">Processing {bulkFiles.length} CVs, please wait...</p>
              )}

              {bulkResults.length > 0 && (
                <div className="flow-bulk-results">
                  {bulkResults.map((r, i) => (
                    <div key={i} className={`flow-bulk-result-row${r.status === "error" ? " is-error" : ""}`}>
                      <span className="flow-bulk-filename">{r.filename}</span>
                      {r.status === "success" && (
                        <span className="flow-bulk-extracted">{r.name}{r.email ? ` · ${r.email}` : ""}</span>
                      )}
                      {r.status === "pending" && <span className="muted">Waiting...</span>}
                      {r.status === "error" && <span className="flow-bulk-error">{r.message}</span>}
                      <span className={`flow-ready-badge${r.status === "success" ? " is-ready" : ""}`}>
                        {r.status === "success" ? "Done" : r.status === "error" ? "Failed" : "..."}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* ── Right panel: uploaded candidates ── */}
        <aside className="card flow-card flow-upload-side-panel">
          <h2>Uploaded candidates ({candidates.length})</h2>

          {isLoadingCandidates && <p className="muted">Loading uploaded candidates...</p>}

          {!isLoadingCandidates && !candidates.length && (
            <p className="muted">No candidates uploaded for this role yet.</p>
          )}

          <div className="flow-candidate-list">
            {candidates.map((candidate) => {
              const isReady = Boolean(String(candidate.extractedText || "").trim());
              return (
                <article key={candidate._id} className="flow-candidate-item">
                  <span className="flow-candidate-avatar">{initialsFromName(candidate.name)}</span>
                  <div>
                    <strong>{candidate.name}</strong>
                    <p>CV extracted - {formatRelativeTime(candidate.createdAt)}</p>
                  </div>
                  <span className={`flow-ready-badge ${isReady ? "is-ready" : ""}`}>
                    {isReady ? "Ready" : "Pending"}
                  </span>
                </article>
              );
            })}
          </div>

          {readyCandidatesCount > 0 && (
            <div className="flow-forward-panel">
              <p>{readyCandidatesCount} candidate{readyCandidatesCount === 1 ? "" : "s"} ready to rank</p>
              <button type="button" onClick={() => navigate("/rankings", { state: { jobId } })}>
                Go to Rankings &rarr;
              </button>
            </div>
          )}
        </aside>

      </div>

      {isLoadingJobs && <p className="muted">Loading jobs...</p>}
    </section>
  );
}

export default UploadCV;
