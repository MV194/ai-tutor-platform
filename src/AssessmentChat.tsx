import React, { useEffect, useRef, useState } from "react";
import { request } from "./platform";
import { renderRichAcademicText } from "./utils/markdownParser";
const reviewPrompts = [
  {
    mode: "compare",
    label: "Compare my work",
    message: "Compare my original answer for the question we just reviewed with the teacher’s solution. Show what I did well and where my reasoning first went wrong.",
  },
  {
    mode: "improve",
    label: "Improve my solution",
    message: "Show me an improved version of my answer for the question we just reviewed. Keep the parts of my approach that work and explain what you changed.",
  },
] as const;

type ReviewMode = (typeof reviewPrompts)[number]["mode"];

export function AssessmentChat({ id }: { id: string }) {
  const [messages, setMessages] = useState<{ role: string; content: string }[]>(
      [],
    ),
    [input, setInput] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [reviewMode, setReviewMode] = useState<ReviewMode>();
  const composer = useRef<HTMLTextAreaElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const log = conversation.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);
  useEffect(() => {
    let active = true;
    request(`/assessments/${id}/chat`)
      .then((data) => {
        if (active) setMessages(data);
      })
      .catch(() => {
        if (active) setError("Unable to load conversation.");
      });
    return () => {
      active = false;
    };
  }, [id]);
  return (
    <section className="assessment-chat" aria-labelledby="assessment-chat-title">
      <h2 id="assessment-chat-title">Assessment tutor</h2>
      <p className="muted">Ask about a question or request a hint using your assessment documents.</p>
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      <div ref={conversation} className="chat-messages" role="log" aria-label="Tutor conversation">
        {messages.map((m, i) => (
          <article key={i} className={m.role === "user" ? "chat-message chat-message-user" : "chat-message"}>
            <strong>{m.role === "user" ? "You" : "Tutor"}</strong>
            <div className="chat-message-content">{renderRichAcademicText(m.content)}</div>
          </article>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const message = input.trim();
          if (!message) return;
          setBusy(true);
          setError("");
          void request(`/assessments/${id}/chat`, "POST", { message, mode: reviewMode })
            .then((r) => {
              setMessages((m) => [
                ...m,
                { role: "user", content: message },
                { role: "assistant", content: r.reply },
              ]);
              setInput("");
              setReviewMode(undefined);
            })
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false));
        }}
      >
        <div className="question-nav" role="group" aria-label="Review prompts">
          {reviewPrompts.map(({ mode, label, message }) => (
            <button
              key={mode}
              type="button"
              className={reviewMode === mode ? undefined : "secondary"}
              aria-pressed={reviewMode === mode}
              disabled={busy}
              onClick={() => {
                setReviewMode(mode);
                setInput(message);
                composer.current?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label>
          Your question
          <textarea
            ref={composer}
            required
            disabled={busy}
            maxLength={5000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Can you give me a hint for question 2?"
          />
        </label>
        <button disabled={busy || !input.trim()}>{busy ? "Thinking…" : "Ask tutor"}</button>
      </form>
    </section>
  );
}
