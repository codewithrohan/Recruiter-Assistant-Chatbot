const ACTIVE_JOB_STORAGE_KEY = "recruiter_assistant_active_job";
const CHAT_HISTORY_STORAGE_KEY = "recruiter_assistant_chat_history_by_job";
const ACTIVE_JOB_EVENT = "recruiter-active-job-change";

const readJson = (key, fallbackValue, storage = localStorage) => {
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return fallbackValue;
    }

    const parsed = JSON.parse(raw);
    return parsed ?? fallbackValue;
  } catch {
    return fallbackValue;
  }
};

const writeJson = (key, value, storage = localStorage) => {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage write errors.
  }
};

const normalizeJob = (job) => {
  if (!job || typeof job !== "object") {
    return null;
  }

  const id = String(job._id || job.id || "").trim();
  if (!id) {
    return null;
  }

  return {
    id,
    title: String(job.title || "").trim(),
  };
};

export const getStoredActiveJob = () => {
  const stored = readJson(ACTIVE_JOB_STORAGE_KEY, null);
  if (!stored || typeof stored !== "object") {
    return null;
  }

  const id = String(stored.id || "").trim();
  if (!id) {
    return null;
  }

  return {
    id,
    title: String(stored.title || "").trim(),
  };
};

export const getStoredActiveJobId = () => getStoredActiveJob()?.id || "";

export const setStoredActiveJob = (job) => {
  const normalized = normalizeJob(job);
  if (!normalized) {
    return;
  }

  writeJson(ACTIVE_JOB_STORAGE_KEY, normalized);
  window.dispatchEvent(new CustomEvent(ACTIVE_JOB_EVENT, { detail: normalized }));
};

export const clearStoredActiveJob = () => {
  localStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(ACTIVE_JOB_EVENT, { detail: null }));
};

export const getActiveJobChangeEventName = () => ACTIVE_JOB_EVENT;

export const resolvePreferredJob = ({ jobs, preferredJobId = "" }) => {
  const list = Array.isArray(jobs) ? jobs : [];
  if (!list.length) {
    return null;
  }

  const requestedId = String(preferredJobId || "").trim();
  if (requestedId) {
    const requestedJob = list.find((job) => String(job._id) === requestedId);
    if (requestedJob) {
      return requestedJob;
    }
  }

  const storedId = getStoredActiveJobId();
  if (storedId) {
    const storedJob = list.find((job) => String(job._id) === storedId);
    if (storedJob) {
      return storedJob;
    }
  }

  return list[0] || null;
};

const sanitizeMessage = (message) => {
  if (!message || typeof message !== "object") {
    return null;
  }

  const sender = message.sender === "user" ? "user" : "bot";
  const text = String(message.text || "").trim();
  if (!text) {
    return null;
  }

  return {
    sender,
    text,
    results: Array.isArray(message.results) ? message.results : [],
    followUpSuggestions: Array.isArray(message.followUpSuggestions)
      ? message.followUpSuggestions
      : [],
  };
};

export const getStoredChatHistory = (jobId) => {
  const safeJobId = String(jobId || "").trim();
  if (!safeJobId) {
    return [];
  }

  const allHistory = readJson(CHAT_HISTORY_STORAGE_KEY, {}, sessionStorage);
  const perJobHistory = Array.isArray(allHistory?.[safeJobId]) ? allHistory[safeJobId] : [];

  return perJobHistory.map(sanitizeMessage).filter(Boolean);
};

export const setStoredChatHistory = (jobId, messages) => {
  const safeJobId = String(jobId || "").trim();
  if (!safeJobId) {
    return;
  }

  const sanitized = Array.isArray(messages) ? messages.map(sanitizeMessage).filter(Boolean) : [];
  const allHistory = readJson(CHAT_HISTORY_STORAGE_KEY, {}, sessionStorage);
  allHistory[safeJobId] = sanitized;
  writeJson(CHAT_HISTORY_STORAGE_KEY, allHistory, sessionStorage);
};

export const clearStoredChatHistory = (jobId) => {
  const safeJobId = String(jobId || "").trim();
  if (!safeJobId) {
    return;
  }

  const allHistory = readJson(CHAT_HISTORY_STORAGE_KEY, {}, sessionStorage);
  if (!Object.prototype.hasOwnProperty.call(allHistory, safeJobId)) {
    return;
  }

  delete allHistory[safeJobId];
  writeJson(CHAT_HISTORY_STORAGE_KEY, allHistory, sessionStorage);
};
