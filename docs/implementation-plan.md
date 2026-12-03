# Implementation milestones

## Current local implementation

- Audited the actual source and retained React/Vite/Express and mathematical rendering.
- Added Supabase registration, verification instructions, login/logout, recovery, persistent sessions and authenticated workspace/API access.
- Added migrations for private assessments, documents, question revisions, run history, question feedback, profiles, diagnosis attempts, reports and tutor messages, with RLS and same-owner foreign keys.
- Added server-validated private uploads and signed review links, PDF native extraction plus multimodal processing, question matching, ambiguity flags and editable extraction.
- Added server provider abstraction, schema-validated comparison, unofficial rubric estimates, duplicate-run protection, daily analysis caps, transactional result persistence and stale-run retry.
- Added question-by-question feedback reveal, Think First recording, assessment chat, feedback reports, assessment/account deletion, actual-data dashboard, empty/failure states and responsive navigation.
- Added local validation/API tests, opt-in real isolation tests and authored model evaluation cases. Added setup/deployment instructions and environment examples.

## Configuration gates before first-slice acceptance

No Supabase project or Gemini credentials were provided. Migrations have not been applied to a connected project. Email delivery, verification/recovery, private uploads, PDF/vision extraction, model comparison, persisted feedback and deletion have not been exercised end-to-end against real services. Local implementation is not acceptance of the first vertical slice.

Apply both migrations in a test project; configure public/server settings and Gemini model/key; create two verified users. Run the real isolation tests. Exercise the full register/upload/review/analyze/reopen workflow in the browser, confirm persisted feedback after refresh and attempt foreign-owner reads/writes. Test corrupt PDF/provider failures, interrupted requests, repeated clicks, extraction edits, reports and deletion. Review file previews and keyboard/mobile behavior. Fix failures before accepting this milestone or deploying.

## Next: learning features, after the slice is verified

Normalize extensible skill tags and confirmed evidence; deduplicate by question/concept/category. Add typed practice generation with independently checkable answers, submissions, evaluation and history. Aggregate only real confirmed evidence into weaknesses and trends; never derive mastery from session count or one answer. The Practice and My Weaknesses views explicitly describe their current limits.

Think First currently records attempts; structured comparison of student diagnosis to validated findings is pending. Add progressive hint levels and hint events next, then independent corrections, transfer and delayed-retention evidence. Only afterward add skill-specific guidance adjustment and an inspectable editable evidence-backed learning profile. Preserve skip/help without penalty and avoid serializing hidden diagnoses early.

## Production refinement

Move long work to a durable queue/worker. Add extraction deduplication, bounded per-user storage quotas enforced transactionally, shared rate limiting, provider usage/cost accounting and retention jobs. Restrict authoritative analysis/mastery writes. Add actual scanned multi-page fixtures and independent human review of expected/model findings; evaluate alternative methods, incorrect teacher references, missing rubrics, unclear handwriting and first-error precision. Add symbolic validation where applicable. No generative accuracy claim follows from exact-string or schema tests.

The in-page original-document viewer and percentage upload progress are implemented. Complete accessibility/mobile QA, harden parsing isolation and final hosting configuration. Review privacy/provider retention policies and backups without claiming legal compliance. Publish only after the configured workflow and deployment checks pass.


## Local verification results

Verified during this implementation:

- `npm run typecheck` and `npm run lint`: passed (lint is the existing TypeScript-only command).
- `npm test`: 13 passed, 1 skipped. The skipped test needs real Supabase users/configuration.
- `npm run build`: passed; Vite still reports a large JavaScript chunk warning (about 752 kB before gzip).
- `npm audit`: zero known vulnerabilities after compatible updates and patched KaTeX/qs overrides.
- `git diff --check`: no whitespace errors. Targeted checks for Google API keys, private-key headers and Supabase secret-key patterns found no matches; this is not a comprehensive secret-scanner guarantee.
- Local browser at http://127.0.0.1:3000: setup screen renders with no configured Supabase variables. Authenticated UI, mobile/keyboard flows and real services remain unverified.

No source was pushed and no deployment was performed.

## Vercel and GitHub adaptation

Preferred deployment is now Vercel connected to GitHub. `api/index.ts` exports the shared Express app with no listener; the Vite frontend is built separately. `vercel.json` configures API/SPA rewrites, a 300-second function duration and explicit PDF-parser dynamic files. Deployment settings and secrets are documented in docs/vercel-deployment.md.

Uploads now go directly to private Supabase Storage through scoped signed URLs. Server finalization verifies the authenticated owner/assessment path, actual bytes, MIME signature and length before transactional registration through migration 003. This avoids Vercel's 4.5 MB request payload ceiling while retaining 10 MB files. Registered document counts and aggregate sizes are checked under an assessment row lock. Unregistered uploads remain private and are included in deletion.

A GitHub Actions workflow is included for Linux/Windows type-check, tests and builds. It has not been pushed or executed remotely. Local verification after these changes: type-check passed; frontend and standalone builds passed (large chunk warning remains); 15 tests passed, 1 Supabase integration test skipped. Vercel preview deployment, signed-upload CORS and all real-service checks are still required. No push or deployment was performed.

## Private repository setup — 2026-11-03

Created https://github.com/MV194/ai-tutor-platform as a private repository and pushed the application baseline. The local `origin` tracks it; `upstream` preserves the original AI Studio source repository. Added Node 22 version guidance, consistent text line endings and a multiple-device clone/pull/branch/push guide. GitHub Actions has started its first checks; this does not verify Supabase/Gemini or deployment.

## Authentication repair — 2026-12-03

Separated sign-in, registration, confirmation resend, reset requests and recovery password updates. Existing passwords are no longer rejected by the new-password minimum. Signup and resend messages avoid promising delivery or revealing account existence; registering again does not reset an existing password. SDK errors now explain invalid credentials, confirmation requirements and email-provider limits. Email redirects discard callback tokens and query strings.

Auth subscriptions handle recovery, cleanup, bootstrap failures and stale session responses. Identity changes clear loaded assessment state; late assessment list/detail responses are ignored after an identity change. Added 13 SDK-backed mocked auth tests. Browser navigation verified sign-in, registration, reset and confirmation forms without sending real emails. Actual email delivery and recovery-link completion still require configured Supabase email delivery and an authorized user's end-to-end check. No Supabase auth settings or production accounts were changed.

Local automated checks: 29 tests passed, 1 real Supabase RLS integration test skipped for missing disposable-user configuration; type-check and TypeScript lint passed. These mocked auth tests verify request behavior and state transitions, not live email delivery.
