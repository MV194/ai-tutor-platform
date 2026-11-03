import React, { useEffect, useState } from "react";
import { request } from "./platform";
import { renderRichAcademicText } from "./utils/markdownParser";
export function AssessmentChat({ id }: { id: string }) {
  const [messages, setMessages] = useState<{ role: string; content: string }[]>(
      [],
    ),
    [input, setInput] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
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
    <section>
      <h2>Ask your assessment tutor</h2>
      <p>
        Ask about a step, request a hint, or explain your reasoning. This
        conversation uses this assessment’s documents and recent messages.
      </p>
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      <div aria-live="polite">
        {messages.map((m, i) => (
          <article key={i}>
            <strong>{m.role === "user" ? "You" : "Tutor"}</strong>
            <div>{renderRichAcademicText(m.content)}</div>
          </article>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const message = input;
          setBusy(true);
          setError("");
          void request(`/assessments/${id}/chat`, "POST", { message })
            .then((r) => {
              setMessages((m) => [
                ...m,
                { role: "user", content: message },
                { role: "assistant", content: r.reply },
              ]);
              setInput("");
            })
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false));
        }}
      >
        <label>
          Your question
          <textarea
            required
            maxLength={5000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Can you give me a hint for question 2?"
          />
        </label>
        <button disabled={busy}>{busy ? "Thinking…" : "Ask tutor"}</button>
      </form>
    </section>
  );
}
