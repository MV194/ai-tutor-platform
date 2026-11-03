import React, { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, request, uploadDocument } from "./platform";
import { renderRichAcademicText } from "./utils/markdownParser";
import type { Feedback } from "../shared/contracts";
import { AssessmentChat } from "./AssessmentChat";
import "./workspace.css";

type Assessment = {
  id: string;
  title: string;
  subject: string;
  status: string;
  created_at: string;
  earned_marks: number | null;
  total_marks: number | null;
};
type Question = {
  id?: string;
  question_number: string;
  question_text: string;
  student_answer: string;
  teacher_solution: string;
  rubric: string;
  ambiguity: string;
  source_references: { document_id: string; page: number; quote: string }[];
  maximum_marks: number | null;
  awarded_marks: number | null;
};
type Detail = {
  assessment: Assessment;
  questions: Question[];
  documents: {
    id: string;
    document_type: string;
    file_metadata: { name: string; mime: string };
  }[];
  runs: { id: string; status: string; error_details: string | null }[];
};
export default function Workspace() {
  const [session, setSession] = useState<Session | null>(null),
    [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Assessment[]>([]),
    [detail, setDetail] = useState<Detail | null>(null),
    [view, setView] = useState("Dashboard");
  const [feedback, setFeedback] = useState<
    { question_id: string; findings: Feedback }[]
  >([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [recovery, setRecovery] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState<{
    url: string;
    name: string;
    image: boolean;
  } | null>(null);
  useEffect(() => {
    if (!supabase) {
      setLoaded(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoaded(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_OUT") {
        setItems([]);
        setDetail(null);
        setFeedback([]);
      }
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setItems(await request("/assessments"));
  }
  useEffect(() => {
    if (session) void run(refresh);
  }, [session?.user.id]);
  async function open(id: string) {
    const d = await request(`/assessments/${id}`);
    setDetail(d);
    setQuestions(d.questions);
    setFeedback([]);
    setPreview(null);
    setView("Assessment");
  }
  async function reload() {
    if (detail) await open(detail.assessment.id);
    await refresh();
  }
  function change(index: number, key: keyof Question, value: unknown) {
    setQuestions((q) =>
      q.map((v, i) => (i === index ? { ...v, [key]: value } : v)),
    );
  }
  const alerts = (
    <>
      {error && (
        <div role="alert" className="alert error">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="alert">
          {notice}
        </div>
      )}
      {busy && <p role="status">Working… Please keep this page open.</p>}
    </>
  );
  if (!loaded)
    return (
      <main className="auth">
        <p>Loading your workspace…</p>
      </main>
    );
  if (!supabase)
    return (
      <main className="auth">
        <h1>AI Tutor</h1>
        <h2>Connect your private workspace</h2>
        <p>
          Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, apply the database
          migration, and restart the server. See the repository setup
          instructions.
        </p>
        <p>No sample student data is displayed.</p>
      </main>
    );
  if (!session || recovery)
    return (
      <main className="auth">
        <span className="eyebrow">AI TUTOR / YOUR NEXT STEP</span>
        <h1>
          Understand the mistake.
          <br />
          Build the skill.
        </h1>
        <p>A private place to review your work and learn what to try next.</p>
        {alerts}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void run(async () => {
              if (recovery) {
                const r = await supabase!.auth.updateUser({
                  password: String(f.get("password")),
                });
                if (r.error) throw r.error;
                setRecovery(false);
                setNotice("Password updated");
                return;
              }
              const r = await supabase!.auth.signInWithPassword({
                email: String(f.get("email")),
                password: String(f.get("password")),
              });
              if (r.error) throw r.error;
            });
          }}
        >
          {!recovery && (
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
          )}
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={recovery ? "new-password" : "current-password"}
              minLength={10}
              required
            />
          </label>
          <button disabled={busy}>
            {recovery ? "Save new password" : "Sign in"}
          </button>
          {!recovery && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={(e) => {
                  const form = e.currentTarget.form!;
                  if (!form.reportValidity()) return;
                  const f = new FormData(form);
                  void run(async () => {
                    const r = await supabase!.auth.signUp({
                      email: String(f.get("email")),
                      password: String(f.get("password")),
                      options: { emailRedirectTo: location.origin },
                    });
                    if (r.error) throw r.error;
                    setNotice(
                      "Check your email to verify your account before signing in.",
                    );
                  });
                }}
              >
                Create account
              </button>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={(e) => {
                  const email =
                    e.currentTarget.form!.querySelector<HTMLInputElement>(
                      "[name=email]",
                    )!;
                  if (!email.reportValidity()) return;
                  void run(async () => {
                    const r = await supabase!.auth.resetPasswordForEmail(
                      email.value,
                      { redirectTo: location.origin },
                    );
                    if (r.error) throw r.error;
                    setNotice(
                      "If an account exists, a reset link has been sent.",
                    );
                  });
                }}
              >
                Reset password
              </button>
            </>
          )}
        </form>
        <small>
          Your work stays in your account. AI findings can be wrong; review
          important conclusions.
        </small>
      </main>
    );
  return (
    <div className="workspace">
      <aside>
        <a
          className="brand"
          href="#"
          onClick={() => {
            setView("Dashboard");
            setDetail(null);
          }}
        >
          ◎ AI Tutor
        </a>
        <p className="muted">Learn with understanding.</p>
        <nav aria-label="Main navigation">
          {[
            "Dashboard",
            "My Assessments",
            "Upload Assessment",
            "My Weaknesses",
            "Practice",
            "Settings",
          ].map((v) => (
            <button
              key={v}
              className={view === v ? "active" : ""}
              onClick={() => {
                setView(v);
                setDetail(null);
                setFeedback([]);
              }}
            >
              {v}
            </button>
          ))}
        </nav>
        <div className="account">
          <small>{session.user.email}</small>
          <button
            className="secondary"
            onClick={() =>
              void run(async () => {
                const r = await supabase!.auth.signOut();
                if (r.error) throw r.error;
              })
            }
          >
            Sign out
          </button>
        </div>
      </aside>
      <main>
        <header>
          <span className="eyebrow">YOUR LEARNING WORKSPACE</span>
          <span className="pill">Private by default</span>
        </header>
        {alerts}
        {(view === "Dashboard" || view === "My Assessments") && (
          <>
            <h1>
              {view === "Dashboard"
                ? "Make your next attempt stronger."
                : "My assessments"}
            </h1>
            <p className="muted">
              Review your reasoning. Find the first error. Practise with
              purpose.
            </p>
            <section className="hero">
              <div>
                <h2>Start with the work you’ve already done.</h2>
                <p>
                  Upload your assessment, add an optional reference solution,
                  and review the extracted questions before analysis.
                </p>
              </div>
              <button onClick={() => setView("Upload Assessment")}>
                ＋ Upload assessment
              </button>
            </section>
            <div className="stats">
              <section>
                <strong>{items.length}</strong>
                <span>Saved assessments</span>
              </section>
              <section>
                <strong>
                  {items.filter((a) => a.status === "complete").length}
                </strong>
                <span>Analyzed assessments</span>
              </section>
              <section>
                <strong>
                  {items.filter((a) => a.status === "review").length}
                </strong>
                <span>Ready for your review</span>
              </section>
            </div>
            <h2>Recent assessments</h2>
            {!items.length ? (
              <section>
                <h3>Your learning story starts here.</h3>
                <p>
                  Upload your first assessment to get feedback. Trends and
                  priorities need real evidence, so there are no performance
                  estimates yet.
                </p>
              </section>
            ) : (
              <div className="assessment-list">
                {items.map((a) => (
                  <button
                    className="assessment-row"
                    key={a.id}
                    onClick={() => void run(() => open(a.id))}
                  >
                    <span>
                      <strong>{a.title}</strong>
                      <small>
                        {a.subject} ·{" "}
                        {new Date(a.created_at).toLocaleDateString()}
                      </small>
                    </span>
                    <span className="pill">{a.status}</span>
                    <span>
                      {a.earned_marks !== null && a.total_marks !== null
                        ? `${a.earned_marks} / ${a.total_marks}`
                        : "No recorded marks"}{" "}
                      →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {view === "Upload Assessment" && (
          <>
            <h1>Bring your work. Keep your progress.</h1>
            <p className="muted">
              Create an assessment, then upload student work and optional
              reference documents.
            </p>
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run(async () => {
                  const number = (key: string) =>
                    f.get(key) ? Number(f.get(key)) : null;
                  const a = await request("/assessments", "POST", {
                    title: f.get("title"),
                    subject: f.get("subject"),
                    course: f.get("course"),
                    assessment_type: f.get("type"),
                    assessment_date: f.get("date") || null,
                    earned_marks: number("earned"),
                    total_marks: number("total"),
                  });
                  await refresh();
                  await open(a.id);
                });
              }}
            >
              <label>
                Assessment title
                <input
                  name="title"
                  maxLength={200}
                  required
                  placeholder="Unit 3 — Differentiation"
                />
              </label>
              <div className="grid">
                <label>
                  Subject
                  <input
                    name="subject"
                    required
                    maxLength={100}
                    placeholder="Mathematics"
                  />
                </label>
                <label>
                  Course (optional)
                  <input name="course" maxLength={200} />
                </label>
                <label>
                  Type
                  <select name="type">
                    {["Test", "Quiz", "Exam", "Assignment", "Other"].map(
                      (t) => (
                        <option key={t}>{t}</option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Date (optional)
                  <input name="date" type="date" />
                </label>
                <label>
                  Recorded marks (optional)
                  <input name="earned" type="number" min="0" step="any" />
                </label>
                <label>
                  Total marks (optional)
                  <input name="total" type="number" min="0.01" step="any" />
                </label>
              </div>
              <button disabled={busy}>Create and add documents →</button>
            </form>
          </>
        )}
        {detail && view === "Assessment" && (
          <>
            <div className="title-row">
              <div>
                <span className="eyebrow">
                  {detail.assessment.subject} / {detail.assessment.status}
                </span>
                <h1>{detail.assessment.title}</h1>
              </div>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void run(reload)}
              >
                Refresh
              </button>
            </div>
            <section>
              <h2>1. Original documents</h2>
              {preview && (
                <div className="document-preview">
                  <div className="title-row">
                    <strong>{preview.name}</strong>
                    <button
                      className="secondary"
                      onClick={() => setPreview(null)}
                    >
                      Close preview
                    </button>
                  </div>
                  <p>
                    <a
                      href={preview.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open original in a separate tab
                    </a>{" "}
                    · Access expires after one minute; select the document again
                    to renew.
                  </p>
                  {preview.image ? (
                    <img src={preview.url} alt={preview.name} />
                  ) : (
                    <iframe
                      src={preview.url}
                      title={`Original document: ${preview.name}`}
                    />
                  )}
                </div>
              )}
              <p>
                PDF, PNG or JPEG · 10 MB per file · 8 files · 20 pages per PDF ·
                30 MB total for processing.
              </p>
              <ul>
                {detail.documents.map((d) => (
                  <li key={d.id}>
                    <button
                      className="link"
                      onClick={() =>
                        void run(async () => {
                          const r = await request(
                            `/assessments/${detail.assessment.id}/documents/${d.id}`,
                          );
                          setPreview({
                            url: r.signedUrl,
                            name: d.file_metadata.name,
                            image: d.file_metadata.mime.startsWith("image/"),
                          });
                        })
                      }
                    >
                      {d.document_type}: {d.file_metadata.name} ↗
                    </button>
                  </li>
                ))}
              </ul>
              {detail.assessment.status === "draft" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const data = new FormData(form);
                    void run(async () => {
                      setUploadProgress(0);
                      try {
                        await uploadDocument(
                          `/assessments/${detail.assessment.id}/documents`,
                          data,
                          setUploadProgress,
                        );
                        await reload();
                        form.reset();
                        setNotice("Upload saved securely.");
                      } finally {
                        setUploadProgress(null);
                      }
                    });
                  }}
                >
                  <label>
                    Document role
                    <select name="document_type">
                      <option value="student">Student work</option>
                      <option value="teacher">Teacher solution</option>
                      <option value="rubric">Marking rubric</option>
                    </select>
                  </label>
                  <label>
                    Choose a file
                    <input
                      name="file"
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      required
                    />
                  </label>
                  {uploadProgress !== null && (
                    <label>
                      Uploading {uploadProgress}%
                      <progress max={100} value={uploadProgress} />
                    </label>
                  )}
                  <button disabled={busy}>Upload file</button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || !detail.documents.length}
                    onClick={() =>
                      void run(async () => {
                        await request(
                          `/assessments/${detail.assessment.id}/extract`,
                          "POST",
                        );
                        await reload();
                      })
                    }
                  >
                    Extract and match questions
                  </button>
                </form>
              )}
            </section>
            {!!questions.length && (
              <section>
                <h2>2. Review the extraction</h2>
                <p>
                  Check every equation and question match against the originals.
                  Correct unreadable or missing content before confirming.
                  Saving corrections creates a new revision and removes previous
                  feedback.
                </p>
                <div className="question-nav">
                  {questions.map((q, i) => (
                    <a key={i} href={`#q-${i}`}>
                      Question {q.question_number}
                    </a>
                  ))}
                </div>
                {questions.map((q, i) => (
                  <article id={`q-${i}`} key={i}>
                    <h3>Question {q.question_number}</h3>
                    {q.ambiguity && (
                      <p className="alert">Source uncertainty: {q.ambiguity}</p>
                    )}
                    <label>
                      Question number
                      <input
                        value={q.question_number}
                        onChange={(e) =>
                          change(i, "question_number", e.target.value)
                        }
                      />
                    </label>
                    <label>
                      Question text
                      <textarea
                        value={q.question_text}
                        onChange={(e) =>
                          change(i, "question_text", e.target.value)
                        }
                      />
                    </label>
                    <div className="grid">
                      <label>
                        Student reasoning
                        <textarea
                          rows={6}
                          value={q.student_answer}
                          onChange={(e) =>
                            change(i, "student_answer", e.target.value)
                          }
                        />
                      </label>
                      <label>
                        Teacher solution (optional)
                        <textarea
                          rows={6}
                          value={q.teacher_solution}
                          onChange={(e) =>
                            change(i, "teacher_solution", e.target.value)
                          }
                        />
                      </label>
                    </div>
                    <label>
                      Rubric (optional)
                      <textarea
                        value={q.rubric}
                        onChange={(e) => change(i, "rubric", e.target.value)}
                      />
                    </label>
                    <label>
                      Remaining uncertainty
                      <textarea
                        value={q.ambiguity}
                        onChange={(e) => change(i, "ambiguity", e.target.value)}
                      />
                    </label>
                    <div className="grid">
                      <label>
                        Maximum marks
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={q.maximum_marks ?? ""}
                          onChange={(e) =>
                            change(
                              i,
                              "maximum_marks",
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                            )
                          }
                        />
                      </label>
                      <label>
                        Awarded marks
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={q.awarded_marks ?? ""}
                          onChange={(e) =>
                            change(
                              i,
                              "awarded_marks",
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                            )
                          }
                        />
                      </label>
                    </div>
                    <small>
                      Sources:{" "}
                      {q.source_references
                        .map(
                          (r) =>
                            `${detail.documents.find((d) => d.id === r.document_id)?.file_metadata.name || "Document"}, page ${r.page}`,
                        )
                        .join("; ") || "No source reference — verify manually"}
                    </small>
                  </article>
                ))}
                <button
                  disabled={busy || detail.assessment.status === "analyzing"}
                  onClick={() =>
                    void run(async () => {
                      await request(
                        `/assessments/${detail.assessment.id}/questions`,
                        "PUT",
                        { questions },
                      );
                      await reload();
                      setNotice(
                        "Extraction confirmed. You can now analyze this revision.",
                      );
                    })
                  }
                >
                  Save corrections and confirm questions
                </button>
              </section>
            )}
            {!!questions.length && (
              <section>
                <h2>3. Compare reasoning</h2>
                <p>
                  AI feedback is advisory. Mathematical findings have not been
                  independently verified by a symbolic engine. Grading estimates
                  require a rubric and are never official marks.
                </p>
                {detail.runs[0]?.status === "failed" && (
                  <p className="alert">{detail.runs[0].error_details}</p>
                )}
                <button
                  disabled={
                    busy ||
                    !["ready", "failed", "analyzing"].includes(
                      detail.assessment.status,
                    )
                  }
                  onClick={() =>
                    void run(async () => {
                      await request(
                        `/assessments/${detail.assessment.id}/analyze`,
                        "POST",
                      );
                      await reload();
                    })
                  }
                >
                  {detail.assessment.status === "analyzing"
                    ? "Recover interrupted run (after 10 minutes)"
                    : "Run AI comparison"}
                </button>
              </section>
            )}
            {detail.assessment.status === "complete" && (
              <section>
                <h2>4. Think First</h2>
                <p>
                  Before viewing feedback, try locating and correcting the first
                  error yourself. You can skip this at any time without penalty.
                  Self-reported confidence is not evidence of mastery.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void run(async () => {
                      await request(
                        `/assessments/${detail.assessment.id}/diagnosis`,
                        "POST",
                        Object.fromEntries(f),
                      );
                      setNotice(
                        "Your independent diagnosis was saved. Reveal the feedback when you’re ready.",
                      );
                    });
                  }}
                >
                  <label>
                    Question
                    <select name="question_id">
                      {questions.map((q) => (
                        <option key={q.id} value={q.id}>
                          Question {q.question_number}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    First incorrect step
                    <textarea name="step" required maxLength={5000} />
                  </label>
                  <label>
                    Why is it incorrect?
                    <textarea name="explanation" required maxLength={5000} />
                  </label>
                  <label>
                    Suggested correction
                    <textarea name="correction" required maxLength={5000} />
                  </label>
                  <label>
                    Your confidence
                    <select name="confidence">
                      <option>low</option>
                      <option>medium</option>
                      <option>high</option>
                    </select>
                  </label>
                  <button disabled={busy}>Save my diagnosis</button>
                  <button
                    type="button"
                    disabled={busy}
                    className="secondary"
                    onClick={() =>
                      void run(async () =>
                        setFeedback(
                          await request(
                            `/assessments/${detail.assessment.id}/reveal`,
                            "POST",
                          ),
                        ),
                      )
                    }
                  >
                    Reveal feedback / skip exercise
                  </button>
                </form>
              </section>
            )}
            {feedback.map(({ findings: f, question_id }) => (
              <section key={question_id}>
                <span className="eyebrow">
                  QUESTION{" "}
                  {questions.find((q) => q.id === question_id)?.question_number}
                </span>
                <h2>
                  {f.correctnessStatus.replaceAll("_", " ")} · {f.confidence}{" "}
                  confidence
                </h2>
                <div>{renderRichAcademicText(f.studentApproachSummary)}</div>
                <h3>✓ Correct elements</h3>
                {f.correctElements.map((s, i) => (
                  <p key={i}>{renderRichAcademicText(s)}</p>
                ))}
                <h3>First incorrect step</h3>
                <div>
                  {renderRichAcademicText(
                    f.firstIncorrectStep ||
                      "No demonstrable incorrect step identified.",
                  )}
                </div>
                {f.errorFindings.map((e, i) => (
                  <article key={i}>
                    <strong>
                      ! {e.errorType} · {e.confidence} confidence
                    </strong>
                    <div>{renderRichAcademicText(e.studentStep)}</div>
                    <div>{renderRichAcademicText(e.explanation)}</div>
                    <div>{renderRichAcademicText(e.correctedStep)}</div>
                    <small>Evidence: {e.supportingEvidence}</small>
                  </article>
                ))}
                <h3>Missing justifications or steps</h3>
                {f.missingSteps.map((s, i) => (
                  <p key={i}>{renderRichAcademicText(s)}</p>
                ))}
                <h3>Corrected reasoning</h3>
                <div>{renderRichAcademicText(f.correctedSolution)}</div>
                <div className="alert">
                  <strong>Unofficial marking interpretation</strong>
                  <p>{f.rubricAlignment}</p>
                  <p>{f.gradingUncertainty}</p>
                  {f.estimatedDeduction !== null && (
                    <p>
                      Possible deduction: {f.estimatedDeduction}. Not guaranteed
                      teacher marks.
                    </p>
                  )}
                </div>
                <h3>Next practice priorities</h3>
                <p>{f.conceptTags.join(" · ")}</p>
                {f.recommendedPractice.map((s, i) => (
                  <p key={i}>{renderRichAcademicText(s)}</p>
                ))}
                <button
                  className="secondary"
                  onClick={() => {
                    const reason = window.prompt(
                      "What is incorrect about this feedback?",
                    );
                    if (reason?.trim())
                      void run(async () => {
                        await request(
                          `/assessments/${detail.assessment.id}/report`,
                          "POST",
                          { reason },
                        );
                        setNotice(
                          "Report saved. Correct the extraction or add your concern under Remaining uncertainty, then save and confirm a new revision for reanalysis.",
                        );
                      });
                  }}
                >
                  Report feedback / request reanalysis
                </button>
              </section>
            ))}
            <AssessmentChat
              key={detail.assessment.id}
              id={detail.assessment.id}
            />
            <button
              className="danger"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Permanently delete this assessment and its uploaded files?",
                  )
                )
                  void run(async () => {
                    await request(
                      `/assessments/${detail.assessment.id}`,
                      "DELETE",
                    );
                    setDetail(null);
                    setView("My Assessments");
                    await refresh();
                  });
              }}
            >
              Delete assessment and files
            </button>
          </>
        )}
        {view === "My Weaknesses" && (
          <>
            <h1>Learning priorities</h1>
            <section>
              <h2>Start with confirmed mistakes.</h2>
              <p>
                Review the concept tags and practice recommendations on your
                analyzed assessments. Automated cross-assessment weakness
                tracking is not enabled yet; AI findings alone do not establish
                a recurring weakness or mastery.
              </p>
            </section>
          </>
        )}
        {view === "Practice" && (
          <>
            <h1>Practise with purpose.</h1>
            <section>
              <p>
                Your assessment feedback includes targeted practice
                recommendations. Interactive practice generation and answer
                evaluation are the next milestone and are not connected yet.
              </p>
            </section>
          </>
        )}
        {view === "Settings" && (
          <>
            <h1>Your data, your control.</h1>
            <section>
              <h2>Privacy and retention</h2>
              <p>
                Originals, extraction, feedback and diagnosis attempts are
                retained until you delete the assessment. Deletion removes its
                linked database records and files. You can permanently delete
                your account and all assessment records below. Your files are
                sent to the configured AI provider for processing; review its
                data terms before uploading sensitive records.
              </p>
              <p>
                No legal compliance or AI training guarantees are asserted. No
                student contents are intentionally written to application logs.
              </p>
              <button
                className="danger"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Permanently delete your account, files, assessments and conversations? This cannot be undone.",
                    )
                  )
                    void run(async () => {
                      await request("/account", "DELETE");
                      await supabase!.auth.signOut();
                      setSession(null);
                    });
                }}
              >
                Delete account and all data
              </button>
              <h3>Profile</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(
                    new FormData(e.currentTarget).get("name"),
                  );
                  void run(async () => {
                    const r = await supabase!
                      .from("profiles")
                      .upsert({ id: session.user.id, display_name: name });
                    if (r.error) throw r.error;
                    setNotice("Profile updated.");
                  });
                }}
              >
                <label>
                  Display name
                  <input name="name" maxLength={200} />
                </label>
                <button disabled={busy}>Save name</button>
              </form>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
