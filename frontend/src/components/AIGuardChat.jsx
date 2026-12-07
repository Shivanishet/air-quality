import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Bot, ChevronDown, RotateCcw, Send, Trash2 } from "lucide-react";
import {
  askAIGuard,
  clearAssistantConversation,
  getAssistantConversation,
} from "../services/api";

const SUGGESTED_QUESTIONS = [
  "Is it a good time for my morning walk?",
  "How can I reduce exposure during my commute?",
  "Why are you recommending this activity time?",
  "What is the difference between PM2.5 and PM10?",
];

function AIGuardChat({
  locationContext,
  locationName = "",
  compact = false,
}) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [error, setError] = useState("");
  const [failedRequest, setFailedRequest] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [includeLocationContext, setIncludeLocationContext] = useState(true);
  const [suggestionsOpen, setSuggestionsOpen] = useState(true);
  const messagesContainer = useRef(null);

  const loadConversation = useCallback(async () => {
    try {
      const response = await getAssistantConversation();
      const history = response.data.messages || [];
      setHistoryError("");
      setMessages(history);
      if (history.length) setSuggestionsOpen(false);
    } catch (requestError) {
      console.error("Could not load assistant conversation:", requestError);
      setHistoryError(
        requestError.response?.data?.error ||
          "Unable to load your previous conversation."
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getAssistantConversation()
      .then((response) => {
        if (!active) return;
        const history = response.data.messages || [];
        setHistoryError("");
        setMessages(history);
        if (history.length) setSuggestionsOpen(false);
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load assistant conversation:", requestError);
        setHistoryError(
          requestError.response?.data?.error ||
            "Unable to load your previous conversation."
        );
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const container = messagesContainer.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages, loading]);

  const mergeMessages = (incoming) => {
    setMessages((previous) => {
      const byId = new Map(previous.map((message) => [message.id, message]));
      incoming.forEach((message) => byId.set(message.id, message));
      return [...byId.values()];
    });
  };

  const sendRequest = async (chatRequest) => {
    const context =
      locationContext && (compact || includeLocationContext)
        ? locationContext
        : "";
    setLoading(true);
    setError("");

    try {
      const response = await askAIGuard(
        chatRequest.question,
        context,
        chatRequest.id
      );
      if (response.data.messages?.length) {
        mergeMessages(response.data.messages);
      } else {
        mergeMessages([
          {
            id: `${chatRequest.id}-user`,
            request_id: chatRequest.id,
            role: "user",
            content: chatRequest.question,
          },
          {
            id: `${chatRequest.id}-assistant`,
            request_id: chatRequest.id,
            role: "assistant",
            content: response.data.answer,
            personalization: response.data.personalization,
          },
        ]);
      }
      setFailedRequest(null);
      setSuggestionsOpen(false);
      setQuestion("");
    } catch (requestError) {
      console.error("AIGuard chat error:", requestError);
      setFailedRequest(chatRequest);
      setError(
        requestError.response?.data?.error ||
          "Unable to get an answer. Your conversation was not saved; retry to try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const ask = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    if (trimmed.length > 1000) {
      setError("Shorten your question to 1000 characters or fewer.");
      return;
    }
    const requestId = globalThis.crypto.randomUUID();
    setFailedRequest(null);
    await sendRequest({ id: requestId, question: trimmed });
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    await ask(question);
  };

  const handleClear = async () => {
    try {
      setClearing(true);
      setError("");
      await clearAssistantConversation();
      setMessages([]);
      setConfirmClear(false);
      setSuggestionsOpen(true);
    } catch (requestError) {
      console.error("Could not clear assistant conversation:", requestError);
      setError(
        requestError.response?.data?.error ||
          "Unable to clear conversation history."
      );
    } finally {
      setClearing(false);
    }
  };

  const retryHistoryLoad = () => {
    setHistoryLoading(true);
    void loadConversation();
  };

  return (
    <section className={`ai-guard-chat chat-layout${compact ? " compact" : ""}`}>
      {!compact && (
        <header className="assistant-chat-heading">
          <div>
            <h2>Ask AIGuard</h2>
            <p>Get clear, practical answers grounded in air-quality guidance.</p>
          </div>
          <button
            type="button"
            className="chat-clear-button"
            onClick={() => setConfirmClear(true)}
            disabled={historyLoading || clearing || messages.length === 0}
          >
            <Trash2 size={16} aria-hidden="true" />
            Clear chat
          </button>
        </header>
      )}

      {confirmClear && (
        <div className="chat-confirm-clear" role="alertdialog" aria-modal="true">
          <p>Clear this conversation from your saved chat history?</p>
          <div>
            <button type="button" onClick={() => setConfirmClear(false)} disabled={clearing}>
              Keep chat
            </button>
            <button type="button" onClick={handleClear} disabled={clearing}>
              {clearing ? "Clearing..." : "Clear conversation"}
            </button>
          </div>
        </div>
      )}

      <div className="chat-shell">
        <details
          className="chat-suggestions"
          open={suggestionsOpen}
          onToggle={(event) => setSuggestionsOpen(event.currentTarget.open)}
        >
          <summary>
            <span><Bot size={18} aria-hidden="true" /> Suggested questions</span>
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <p className="chat-suggestions-description">
            Choose a question to send it to the assistant.
          </p>
          <div className="chat-suggestion-list">
            {SUGGESTED_QUESTIONS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => ask(item)}
                disabled={loading || historyLoading}
              >
                {item}
              </button>
            ))}
          </div>
        </details>

        <div className="chat-thread">
          <div className="chat-messages" aria-live="polite" ref={messagesContainer}>
            {historyLoading && (
              <p className="chat-history-status" role="status">
                Loading your conversation...
              </p>
            )}
            {historyError && (
              <div className="chat-history-error" role="alert">
                <span>{historyError}</span>
                <button type="button" onClick={retryHistoryLoad}>
                  <RotateCcw size={14} aria-hidden="true" /> Retry
                </button>
              </div>
            )}
            {!historyLoading && !historyError && messages.length === 0 && (
              <div className="chat-empty-state">
                <Bot size={22} aria-hidden="true" />
                <p>Your saved conversation will appear here.</p>
                <small>Ask a question to get started.</small>
              </div>
            )}

            {messages.map((message, index) => (
              <div key={message.id || `${message.role}-${index}`} className={`bubble ${message.role}`}>
                {message.role === "assistant" ? (
                  <>
                    {message.personalization && (
                      <small className="chat-personalization-status">
                        {message.personalization.guidance_type === "personalized"
                          ? "Uses relevant saved profile details"
                          : "General guidance"}
                      </small>
                    )}
                    <div className="markdown-answer">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {message.content}
                      </ReactMarkdown>
                    </div>
                  </>
                ) : (
                  message.content
                )}
              </div>
            ))}

            {loading && (
              <div className="bubble assistant chat-thinking" role="status">
                <span className="chat-thinking-dots" aria-hidden="true">•••</span>
                AIGuard is thinking...
              </div>
            )}
          </div>

          {error && (
            <div className="chat-error-message" role="alert">
              <span>{error}</span>
              {failedRequest && (
                <button
                  type="button"
                  onClick={() => sendRequest(failedRequest)}
                  disabled={loading}
                >
                  <RotateCcw size={14} aria-hidden="true" /> Retry
                </button>
              )}
            </div>
          )}

          {locationContext && !compact && (
            <label className="chat-location-context control-switch">
              <input
                type="checkbox"
                role="switch"
                checked={includeLocationContext}
                onChange={(event) =>
                  setIncludeLocationContext(event.target.checked)
                }
              />
              <span>
                Include selected-area context
                <small>
                  {locationName || "Selected area"} · readings are added only
                  when current
                </small>
              </span>
            </label>
          )}
          {locationContext && compact && (
            <p className="chat-location-context">
              Selected area{locationName ? `: ${locationName}` : ""} is included
              when available.
            </p>
          )}

          <form className="chat-composer" onSubmit={handleAsk}>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void ask(question);
                }
              }}
              placeholder="Ask a question about air quality..."
              rows={2}
              aria-label="Ask the AIGuard assistant"
              disabled={historyLoading || loading}
            />
            <button
              type="submit"
              className="refresh-button"
              disabled={loading || historyLoading || !question.trim()}
            >
              <Send size={16} />
              {loading ? "Sending..." : "Send"}
            </button>
          </form>
          <p className="chat-location-privacy">
            Saved profile details are used only when relevant. Press Enter to
            send; Shift+Enter adds a new line.
          </p>
          <details className="chat-location-disclosure">
            <summary>
              <span>How your data is used</span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <p>
              Your question and relevant saved health or activity details may be
              sent to the configured AI service.{" "}
              {locationContext && (compact || includeLocationContext)
                ? `Selected-area context for ${locationName || "your selected area"} is included; current readings are omitted when unavailable or outdated.`
                : "Location context is excluded from this question."}
            </p>
          </details>
        </div>
      </div>
    </section>
  );
}

export default AIGuardChat;
