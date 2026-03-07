import axios from "axios";

// Shared Axios client for backend API requests.
const api = axios.create({
  baseURL: "http://localhost:5000/api",
});

export default api;
