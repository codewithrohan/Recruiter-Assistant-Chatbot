import { useState } from "react";

function Chatbot() {
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState([
    { sender: "bot", text: "Hello, I am your recruiter assistant chatbot (placeholder)." }
  ]);

  const handleSend = (event) => {
    event.preventDefault();
    if (!query.trim()) return;

    setMessages((prev) => [
      ...prev,
      { sender: "user", text: query },
      { sender: "bot", text: "Placeholder response. Business logic will be added later." }
    ]);
    setQuery("");
  };

  return (
    <section className="page">
      <h1>Chatbot</h1>
      <p>Ask recruiter-assistant questions about jobs, candidates, and matches.</p>
      <div className="card chat-window">
        {messages.map((message, index) => (
          <p key={`${message.sender}-${index}`} className={`chat-msg ${message.sender}`}>
            <strong>{message.sender === "user" ? "You" : "Bot"}:</strong> {message.text}
          </p>
        ))}
      </div>

      <form onSubmit={handleSend} className="form card">
        <label>
          Ask something
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Example: Show top candidates for Frontend role"
          />
        </label>
        <button type="submit">Send</button>
      </form>
    </section>
  );
}

export default Chatbot;
