import { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../services/api.js";

function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();

    // Placeholder login flow; this can be replaced with real auth later.
    try {
      await api.get("/auth");
      setMessage("Login successful (placeholder). Redirecting to dashboard...");
      navigate("/");
    } catch (error) {
      setMessage("Could not reach backend. Make sure server is running.");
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

          <button type="submit">Log In</button>
        </form>
        {message && <p className="message">{message}</p>}
      </div>
    </div>
  );
}

export default Login;
