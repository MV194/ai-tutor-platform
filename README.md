# AI Tutor

For cloning and continuing work on another computer, see [the multiple-device workflow](docs/multiple-devices.md). Node.js 22 is specified in `.nvmrc`; private configuration stays in each device's ignored `.env` file.

An assessment review workspace built on the existing Google AI Studio React/Vite/Express application. The first implementation milestone adds private authenticated persistence, document ingestion and review, structured comparison, Think First attempts, feedback reports and contextual tutor chat. It is not a verified production deployment.

## Local setup

Use Node.js 22 and npm. From this directory:

1. Run `npm ci`.
2. Copy `.env.example` to `.env`. Both Vite and the server load this file. Never commit real credentials.
3. Create a Supabase project. Apply all files in `supabase/migrations/`, in numerical order, through the SQL editor or your Supabase migration workflow. These migrations are for a fresh project and have not been run against a connected database here. They create private `assessments` storage, RLS policies and transactional functions.
4. Set `SUPABASE_URL` and `VITE_SUPABASE_URL` to the same project URL. Set both anon-key variables to that project's public anon/publishable key. Never put a service role key in a VITE variable. No service-role key is required by this application.
5. In Supabase Auth, enable email/password registration and email verification. Set the site URL and allowed redirect URLs to `http://localhost:3000` for local development, plus your actual production origin when deploying. Configure reliable transactional email and the desired password policy. The UI requires at least 10 characters.
6. Set `GEMINI_API_KEY` and an available multimodal `GEMINI_MODEL` that supports PDFs, images and JSON output. Model availability depends on your provider account; no model or credentials are assumed. Review provider data handling before uploading student records.
7. Run `npm run dev` and open `http://localhost:3000`.

Without browser Supabase variables, a setup screen appears. Without server/provider variables, affected API calls fail; there is no mock authentication, extraction or analysis fallback.

## First workflow

Register, verify email, and sign in. Create an assessment. Upload student work and optional teacher/rubric files separately, selecting the correct role for each. Extract and match questions; compare every equation with the original documents. Correct and confirm the extraction, then run comparison. Try an independent diagnosis or skip it to reveal feedback. Refresh and reopen the assessment to confirm persistence with your configured project.

Files are limited to PDF, JPEG and PNG, 10 MB each, eight per assessment, 20 pages per PDF and 30 MB aggregate processing input. File signatures are checked server-side; signatures are not malware scanning. Files are locked after extraction; create another assessment if more source files are needed. PDFs are sent to the multimodal provider as well as having native text extracted. Text is capped to control cost; confirm extraction carefully.

Feedback and practice recommendations are AI-generated and can be incorrect. There is no independent symbolic verification engine yet. Rubric-based deductions remain estimates, never teacher marks. No fake performance statistics or automatic mastery are shown.

## Checks

Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm audit`.

Most tests run locally without keys. `tests/isolation.test.ts` is skipped unless both test user emails/passwords and Supabase server variables are configured. Create two separate verified disposable users, apply all migrations, set TEST_USER_A/B variables, and rerun `npm test`. This exercises real RLS reads, identity spoofing, foreign parent links, analysis claims and private storage; it creates and cleans up a test assessment/file. Run only against a test project.

`tests/evaluation-cases.json` contains authored cases and expected findings for model evaluation. They still require independent human review and real scanned multi-page fixtures; unit tests do not establish model accuracy.

If npm omits Rollup's Windows optional binary, install the matching `@rollup/rollup-win32-x64-msvc` version locally and retry the build. This is a platform dependency, not application behavior.

## Deployment

**Preferred hosting: Vercel connected to GitHub, with Supabase for private data.** Follow [the Vercel deployment guide](docs/vercel-deployment.md) for import settings, environment variables, migrations and acceptance checks. `vercel.json` builds the frontend using `npm run build:web` and deploys `api/index.ts` separately as a Node function. Files upload directly to private Supabase Storage and are accepted only after authenticated server validation. Apply migration `003_direct_uploads.sql` before using this version.

The standalone Node instructions below remain available for local production checks or other hosts.

Build with the two public VITE Supabase variables available; Vite embeds them into the browser bundle. Run `npm run build`. Start with `NODE_ENV=production npm start` (set NODE_ENV in your hosting configuration; PowerShell uses `$env:NODE_ENV='production'`). The process listens on PORT or 3000. Configure TLS, the correct auth redirect origin, and server-only Supabase/Gemini settings. Deploying does not automatically apply database migrations.

Do not expose the Vite development server publicly. Keep the Node process alive for in-flight analysis. This milestone processes extraction/comparison within HTTP requests with bounded provider retries, persisted run status, duplicate prevention and recovery after a ten-minute stale lease. It is not yet a durable background worker. Configure request timeouts above three minutes for this limited workflow; use a durable worker/queue before scaling or accepting large batches. In-memory rate limits apply per process and must become shared limits for multi-instance deployments. Analysis claims also have a database-enforced per-user daily cap.

Original files and derived records remain until assessment/account deletion. Deletion removes storage through the Storage API before cascading database rows. Interrupted deletion is retryable, but storage and Postgres cannot share one transaction. Backups and AI-provider retention require separate operator policies. See architecture and plan for remaining release gates. No deployment or legal compliance claim is made.


