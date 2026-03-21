import rateLimit from "express-rate-limit";

const resolveWindowMs = (envValue, fallbackMs) => {
  const parsed = Number(envValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallbackMs;
  }
  return parsed;
};

const resolveMaxRequests = (envValue, fallbackMax) => {
  const parsed = Number(envValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallbackMax;
  }
  return parsed;
};

const resolveBoolean = (envValue, fallbackValue = false) => {
  if (typeof envValue === "boolean") {
    return envValue;
  }

  if (envValue === undefined || envValue === null || String(envValue).trim() === "") {
    return fallbackValue;
  }

  const normalized = String(envValue).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  return fallbackValue;
};

const createLimiter = ({ windowMs, max, message, skip }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip,
    message: {
      success: false,
      message,
    },
  });

const includeReadRequestsInApiLimiter = resolveBoolean(
  process.env.RATE_LIMIT_API_INCLUDE_READS,
  false
);

const skipApiReadRequests = (req) => {
  if (includeReadRequestsInApiLimiter) {
    return false;
  }

  const method = String(req.method || "").toUpperCase();
  return method === "GET" || method === "HEAD" || method === "OPTIONS";
};

export const apiRateLimiter = createLimiter({
  windowMs: resolveWindowMs(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: resolveMaxRequests(process.env.RATE_LIMIT_API_MAX, 300),
  skip: skipApiReadRequests,
  message: "Too many requests. Please try again later.",
});

export const authRateLimiter = createLimiter({
  windowMs: resolveWindowMs(process.env.RATE_LIMIT_AUTH_WINDOW_MS, 15 * 60 * 1000),
  max: resolveMaxRequests(process.env.RATE_LIMIT_AUTH_MAX, 20),
  message: "Too many authentication attempts. Please try again later.",
});

export const uploadRateLimiter = createLimiter({
  windowMs: resolveWindowMs(process.env.RATE_LIMIT_UPLOAD_WINDOW_MS, 15 * 60 * 1000),
  max: resolveMaxRequests(process.env.RATE_LIMIT_UPLOAD_MAX, 25),
  message: "Too many upload attempts. Please try again later.",
});

export const rankingRateLimiter = createLimiter({
  windowMs: resolveWindowMs(process.env.RATE_LIMIT_RANKING_WINDOW_MS, 15 * 60 * 1000),
  max: resolveMaxRequests(process.env.RATE_LIMIT_RANKING_MAX, 40),
  message: "Too many ranking generation requests. Please try again later.",
});

export const chatRateLimiter = createLimiter({
  windowMs: resolveWindowMs(process.env.RATE_LIMIT_CHAT_WINDOW_MS, 5 * 60 * 1000),
  max: resolveMaxRequests(process.env.RATE_LIMIT_CHAT_MAX, 60),
  message: "Too many chat queries. Please try again shortly.",
});
