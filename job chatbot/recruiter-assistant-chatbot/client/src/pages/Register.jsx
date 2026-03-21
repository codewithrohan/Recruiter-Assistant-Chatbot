import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AUTH_USER_KEY,
  clearStoredToken,
  setStoredToken,
} from "../services/api.js";
import api from "../services/api.js";

function Register() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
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
      const response = await api.post("/auth/register", {
        name,
        email,
        password,
        role: "recruiter",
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

      setMessage("Registration successful. Redirecting to dashboard...");
      navigate("/");
    } catch (requestError) {
      clearStoredToken();
      localStorage.removeItem(AUTH_USER_KEY);
      setError(requestError.response?.data?.message || "Registration failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="page page-centered">
      <div className="card">
        <h1>Create Account</h1>
        <p>Register as a recruiter to manage jobs, CVs, rankings, and chatbot conversations.</p>
        <form onSubmit={handleSubmit} className="form">
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>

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
              minLength={6}
              required
            />
          </label>

          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Creating account..." : "Register"}
          </button>
        </form>
        {message && <p className="message">{message}</p>}
        {error && <p className="message">{error}</p>}
        <p className="muted">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}

export default Register;
