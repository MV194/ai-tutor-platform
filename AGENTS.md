# AI Tutor development

Retain React 19, TypeScript, Vite, Tailwind and Express. `src/main.tsx` mounts the secure workspace; the original `src/App.tsx` and components remain as reference code and are not mounted. Reuse the KaTeX/rich-text renderer; do not restore simulated mastery or seeded dashboard analytics.

Commands (Node 22): `npm ci`, `npm run dev`, `npm run typecheck`, `npm run lint` (currently the same TypeScript check), `npm test`, `npm run build`, `npm start` with NODE_ENV=production. Do not run the inherited Unix-only clean command on Windows.

Backend modules live in `server/`; shared Zod contracts in `shared/`; migrations in `supabase/migrations/`. Use authenticated Supabase clients with server-validated tokens and RLS, never caller-supplied user IDs. Keep model calls server-side. Never log document contents, token values, or raw provider exceptions.

Every core change needs applicable tests, type-check and production build. RLS tests require two verified disposable users and configured Supabase variables; skipped tests are not passing integration coverage. Evaluation cases are expectations for human review, not proof of model quality.

Migrations must preserve same-owner parent/child relationships. Keep storage private. Think First diagnoses must not be serialized by the normal assessment endpoint. AI grading must remain visibly unofficial; no rubric means no deduction estimate. Do not claim mathematical verification without an independent check.

Document implemented versus unverified or deferred capabilities honestly in docs/implementation-plan.md. Do not publish or change production data as part of local checks.

Preferred deployment is Vercel from GitHub. `api/index.ts` exports the shared Express app without listening; `server.ts` is the standalone/local launcher. `npm run build:web` builds Vercel's static output; Vercel traces the API independently. Use direct signed Supabase uploads and server-side finalization; do not send 10 MB files through Vercel Functions. Apply every migration, including 003. See docs/vercel-deployment.md. GitHub checks are defined in .github/workflows/checks.yml; local tests are not remote CI/deployment verification.
