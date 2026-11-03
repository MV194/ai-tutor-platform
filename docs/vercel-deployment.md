# GitHub → Vercel → Supabase

## What lives where

GitHub holds the application code, migrations, tests and documentation. Vercel serves the Vite frontend and the Express API through `api/index.ts`. Supabase provides authentication, PostgreSQL and private document storage. Gemini supplies document extraction/comparison and tutoring.

The repository can be publicly inspectable while student data stays private. Never commit `.env` files, real student documents, passwords, Gemini keys or database secrets. `.env.example` contains variable names only. The browser's Supabase anon/publishable key is public by design and relies on RLS; a service-role key must never be used there.

## Vercel import settings

1. Push reviewed changes to `MV194/ai-tutor-platform`. The initial application baseline is now committed and pushed to this private repository.
2. In Vercel, choose Add New → Project and import that GitHub repository. Authorize the repository in Vercel's GitHub integration if needed.
3. Set Framework Preset to Vite. Use the repository root (`.`), where `package.json` and `vercel.json` live. The local folder happens to be named `source`; do not choose a nonexistent `source/` directory in the GitHub repository.
4. The checked-in configuration sets build command `npm run build:web`, output directory `dist`, and a Node function for API routes. Use Node 22. Vercel builds the API function separately; it does not run `npm start` or the Vite development server.
5. Add the environment settings below before deploying. Environment changes require a new deployment; VITE settings are embedded during the build.

## Required settings

Frontend build variables:

- `VITE_SUPABASE_URL`: project URL.
- `VITE_SUPABASE_ANON_KEY`: public anon/publishable key.

Server-only function variables:

- `SUPABASE_URL`: same project URL.
- `SUPABASE_ANON_KEY`: same public anon/publishable key; server requests forward the validated user's token.
- `GEMINI_API_KEY`: private provider credential.
- `GEMINI_MODEL`: an available multimodal model supporting PDFs/images and JSON output.

No service-role key or Vercel token belongs in the Git repository. `PORT` is only needed for standalone Node hosting, not Vercel Functions. Configure production and preview environments deliberately; use a separate Supabase test project/provider configuration for previews rather than sharing real student data with unreviewed branch deployments.

## Supabase setup

Apply all migrations in numerical order, including `003_direct_uploads.sql`. Migrations are not automatically executed by a Vercel build. Configure email verification and SMTP. Add the actual production Vercel/custom-domain origin to Supabase Auth's Site URL and allowed redirect URLs. Add only preview origins you intend to support; use a separate test project for broad preview testing.

Files upload directly to Supabase using a scoped signed URL. A subsequent authenticated API request downloads and validates the actual file signature and size, then registers it transactionally. Upload progress reaches 100% only after registration succeeds. Neither file bytes nor a Gemini key travel through a browser-to-Vercel upload request. The server later sends authorized originals to Gemini for processing. Signed upload links expire after the provider's configured lifetime; abandoned objects remain private and are included in assessment/account deletion.

This design keeps the 10 MB per-file limit without exceeding Vercel Functions' 4.5 MB request limit. Do not reintroduce multipart uploads through the function. Extraction and comparison remain request-bound, with 300 seconds configured. Confirm your project's Fluid Compute/runtime settings support that duration. Timeouts are failures, not completed analysis; stale runs can be retried after ten minutes. Durable processing is still required before scaling long/batched work.

## Verify a deployment

Run local type-check, tests and builds before pushing. The included GitHub Actions workflow runs checks on Linux and Windows after it is pushed; no remote CI result is claimed yet.

After deployment:

- Open `/api/health`; it should return JSON rather than the SPA HTML. `configured: true` confirms variables exist, not that credentials or services work.
- Register, verify email, sign in and check password recovery redirects.
- Upload a real 5–10 MB PDF directly to storage and confirm it is registered only after server validation. Try a spoofed MIME/signature and verify rejection.
- Review extraction, run analysis and reopen after refresh. Confirm unofficial grading and ambiguity indicators.
- Test with two accounts and run the opt-in RLS tests against the test project.
- Test reports, tutor chat, assessment/account deletion and interrupted processing.

The Vercel function adapter and local builds can be checked without a Vercel account. Actual Vercel routing, tracing of the PDF parser's dynamic files, signed uploads/CORS, function timeouts and integrated services require a real preview deployment. No production readiness or deployment success is implied by committing configuration.

## Official references

- [Vercel GitHub integration](https://vercel.com/docs/git/vercel-for-github)
- [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel Function limits](https://vercel.com/docs/functions/limitations)
- [Function duration configuration](https://vercel.com/docs/functions/configuring-functions/duration)
- [Supabase signed uploads](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)


