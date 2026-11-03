# Architecture and repository audit

## Audited source

Source: https://github.com/MV194/AI-Tutor at initial commit 8060ff15ffbff463e5f0e400ad7e3f690f035ebd. The parent workspace was initially empty; source was subsequently cloned into `source/`. This document supersedes that initial empty-workspace audit.

The original application uses React 19, TypeScript, Vite 6, Tailwind 4 and Express 4. `src/main.tsx` mounted `App.tsx`; `server.ts` hosted Vite/static files plus `/api/analyze` and `/api/followup`. Gemini calls were already server-side. The original tutor accepted a single base64 image and text, generated coaching and practice suggestions, and provided follow-up chat. The UI had reusable rich mathematical rendering, input/result components, recent-session lists, charts, a timer and gamification panels. Data lived in localStorage.

Security/functionality gaps found: no authenticated users, no private database/storage, unprotected AI endpoints, MIME claims without signature checks, loose request types, JSON parsing without runtime schema validation, raw provider errors returned to callers, no assessment/reference comparison data model, no extraction review, and no cross-device persistence. Mastery graphs and XP used seeded data or model-generated estimates unrelated to demonstrated skill. These cannot serve as reliable student analytics.

## Retained stack and implementation

Retain React/Vite/Express rather than migrating frameworks. The secure workspace is mounted from `src/Workspace.tsx`; original components and `App.tsx` are retained in source for targeted future reuse but are not mounted. The rich-text/KaTeX renderer is reused. Gemini now sits behind `AIProvider` in `server/provider.ts` with environment-selected model, versioned task prompts and bounded transient retries. The legacy unrestricted endpoints have been removed; assessment chat replaces the follow-up route with authorized persisted context.

`server/api.ts` validates the bearer token through Supabase Auth on every private request. A request-scoped Supabase client forwards the user's token, preserving PostgreSQL and storage RLS. No service role is used. `shared/contracts.ts` defines runtime Zod schemas and cross-field output checks. `server/files.ts` checks file length and byte signatures. `src/platform.ts` supplies the browser client and authenticated API transport.

Three SQL migrations create normalized assessment/document/question/run/feedback tables plus profiles, independent diagnosis attempts, reports and tutor messages. Composite foreign keys bind child rows to the same assessment and owner. RLS applies to every student relation. Storage paths start with the authenticated user UUID. Private file access is signed for 60 seconds. A narrowly scoped security-definer function deletes only auth.uid(), after Storage API cleanup.

Extraction uses native PDF text plus multimodal originals; matches question content across file roles; records source IDs/page references and uncertainty; validates references before saving. Correction/confirmation is transactional and increments the extraction revision. Analysis takes a database row lock, prevents duplicate active/completed runs and caps daily attempts. Completion persists all validated feedback and run/assessment status in one transaction. Normal detail responses exclude diagnoses; the explicit reveal route returns feedback. Think First saves student reasoning before optional reveal, without a skip penalty.

## Trust and limitations

Uploaded content remains untrusted reference material. Prompt separation reduces instruction confusion but is not a guarantee against all prompt injection. Model output is schema-validated and checked for question identity, grading support and contradictory findings; it is not mathematically proven. All findings remain explicitly AI assessments; no calibrated percentages, official grade claims or unsupported mastery labels are displayed.

Current database clients may edit their own records under RLS. Authoritative future mastery/scoring will need restricted writes and server-issued evidence; do not infer verified mastery from user-editable findings. The first milestone deliberately omits automated mastery.

Extraction and comparison are request-bound; run state survives restarts, execution does not. Stale analysis leases permit retry after ten minutes. A worker/queue, shared quotas, extraction-job deduplication, provider usage accounting, retention operations and calibrated quality evaluation remain production gates. Storage plus database deletion is retryable but not atomic. Integration and policy behavior require running the migrations and real two-user tests against Supabase.

