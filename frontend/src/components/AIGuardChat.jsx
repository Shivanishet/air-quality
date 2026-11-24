
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { askAIGuard } from "../services/api";

function AIGuardChat() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleAsk = async (e) => {
    e.preventDefault();

    if (!question.trim() || loading) return;

    try {
      setLoading(true);
      setError("");
      setAnswer("");

      const response = await askAIGuard(question.trim());
      setAnswer(response.data.answer);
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

  return (
    <section className="ai-guard-chat" id="ai-assistant">
      <h2>Ask AIGuard AI</h2>

      <p>
        Ask questions about air pollution, AQI, pollutants,
        and their health effects.
      </p>

      <form onSubmit={handleAsk}>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Example: What are the health effects of high PM2.5 exposure?"
          rows={3}
        />

        <button type="submit" disabled={loading || !question.trim()}>
          {loading ? "Finding an answer..." : "Ask AIGuard"}
        </button>
      </form>

      {error && <p className="error-message">{error}</p>}

      {answer && (
        <div className="ai-answer">
          <h3>AIGuard's Answer</h3>

          <div className="markdown-answer">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {answer}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </section>
  );
}

export default AIGuardChat;
