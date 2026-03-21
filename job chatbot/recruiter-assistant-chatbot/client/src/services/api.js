import axios from "axios";

// Shared Axios client for backend API requests.
const api = axios.create({
  baseURL: "http://localhost:5000/api",
});

export const AUTH_TOKEN_KEY = "recruiter_assistant_token";
export const AUTH_USER_KEY = "recruiter_assistant_user";

export const getStoredToken = () => localStorage.getItem(AUTH_TOKEN_KEY) || "";
export const setStoredToken = (token) => localStorage.setItem(AUTH_TOKEN_KEY, token);
export const clearStoredToken = () => localStorage.removeItem(AUTH_TOKEN_KEY);

api.interceptors.request.use((config) => {
  const token = getStoredToken();

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export default api;
