import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Bot, Send } from "lucide-react";
import { askAIGuard } from "../services/api";

const SUGGESTED_QUESTIONS = [
  "What are the health effects of high PM2.5 exposure?",
  "What does an AQI of 150 mean?",
  "How can I reduce outdoor pollution exposure?",
  "What is the difference between PM2.5 and PM10?",
];

function AIGuardChat({ locationContext, compact = false }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [includeLocationContext, setIncludeLocationContext] = useState(false);

  const ask = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    if (trimmed.length > 1000) {
      setError("Shorten your question to 1000 characters or fewer.");
      return;
    }
    const context =
      locationContext && (compact || includeLocationContext)
        ? locationContext
        : "";

    setQuestion("");
    setError("");
    setMessages((previous) => [
      ...previous,
      { role: "user", content: trimmed },
    ]);

    try {
      setLoading(true);
      const response = await askAIGuard(trimmed, context);
      setMessages((previous) => [
        ...previous,
        { role: "assistant", content: response.data.answer },
      ]);
    } catch (err) {
      console.error("AIGuard chat error:", err);
      setError(
        err.response?.data?.error ||
          "Unable to get an answer. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    await ask(question);
  };

  return (
    <section className="ai-guard-chat chat-layout">
      <div className="chat-shell">
        <aside className="chat-suggestions">
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
            <Bot size={20} />
            <strong>Suggested questions</strong>
          </div>
          <p className="chat-suggestions-description">
            Ask in everyday language about air quality and health.
          </p>
          {locationContext && !compact && (
            <label className="chat-location-context">
              <input
                type="checkbox"
                checked={includeLocationContext}
                onChange={(event) =>
                  setIncludeLocationContext(event.target.checked)
                }
              />
              Include the selected area's AQI readings in my question
            </label>
          )}
          {SUGGESTED_QUESTIONS.map((item) => (
            <button key={item} type="button" onClick={() => ask(item)}>
              {item}
            </button>
          ))}
        </aside>

        {locationContext && compact && (
          <p className="chat-location-context">
            Live weather, air quality, and route details are included with your
            questions.
          </p>
        )}

        <div className="chat-thread">
          <div className="chat-messages">
            {messages.length === 0 && (
              <div className="bubble assistant">
                Ask AIGuard about air pollution, AQI, pollutants, and their
                health effects.
              </div>
            )}

            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={`bubble ${message.role}`}>
                {message.role === "assistant" ? (
                  <div className="markdown-answer">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {message.content}
                    </ReactMarkdown>
                  </div>
                ) : (
                  message.content
                )}
              </div>
            ))}

            {loading && <div className="bubble assistant">Finding an answer...</div>}
          </div>

          {error && <p className="error-message" style={{ margin: "0 12px" }}>{error}</p>}

          <form className="chat-composer" onSubmit={handleAsk}>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Example: What are the health effects of high PM2.5 exposure?"
              rows={2}
            />
            <button
              type="submit"
              className="refresh-button"
              disabled={loading || !question.trim()}
            >
              <Send size={16} />
              {loading ? "Sending..." : "Send"}
            </button>
          </form>
          {locationContext && (compact || includeLocationContext) && (
            <p className="chat-location-privacy">
              Your question and selected area's conditions go to the configured
              AI service. Exact map coordinates are not included.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export default AIGuardChat;
