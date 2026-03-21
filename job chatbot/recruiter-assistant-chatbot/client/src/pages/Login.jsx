import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AUTH_USER_KEY,
  clearStoredToken,
  setStoredToken,
} from "../services/api.js";
import api from "../services/api.js";

function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setError("");
    setIsSubmitting(true);

    try {
      const response = await api.post("/auth/login", {
        email,
        password,
      });

      const token = response.data?.token;
      const user = response.data?.user;

      if (!token) {
        throw new Error("Token not received from server.");
      }

      setStoredToken(token);
      if (user) {
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
      }

      setMessage("Login successful. Redirecting to dashboard...");
      navigate("/");
    } catch (requestError) {
      clearStoredToken();
      localStorage.removeItem(AUTH_USER_KEY);
      setError(requestError.response?.data?.message || "Login failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="page page-centered">
      <div className="card">
        <h1>Recruiter Login</h1>
        <p>Sign in to manage jobs, CVs, rankings, and chatbot conversations.</p>
        <form onSubmit={handleSubmit} className="form">
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>

          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>

          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Logging in..." : "Log In"}
          </button>
        </form>
        {message && <p className="message">{message}</p>}
        {error && <p className="message">{error}</p>}
        <p className="muted">
          New user? <Link to="/register">Create an account</Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
