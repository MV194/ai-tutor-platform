# Work from multiple devices

This repository contains the app directly at its root. The `source/` directory used in the original workspace is not an extra directory inside a fresh clone.

## First setup on each device

Install Git and Node.js 22. Sign in to GitHub using Git Credential Manager, GitHub CLI or your preferred Git client. A private repository requires an account with access.

```sh
git clone https://github.com/MV194/ai-tutor-platform.git
cd ai-tutor-platform
npm ci
```

Copy `.env.example` to `.env` and configure it following the README. On Windows PowerShell use `Copy-Item .env.example .env`; on macOS/Linux use `cp .env.example .env`. Configure credentials separately on each device through your secure credential manager. `.env`, `node_modules`, build outputs and Vercel local settings are ignored and do not sync through Git.

```sh
npm run dev
```

## Everyday workflow

Before starting work, check for uncommitted changes and pull the latest version:

```sh
git status
git pull --ff-only
```

For a new task, create a branch. For an existing task, switch to its branch instead:

```sh
git switch -c feature/my-change
```

After editing, run applicable checks, review the diff and commit the intended files:

```sh
npm run typecheck
npm test
npm run build
git diff
git add <files-you-changed>
git commit -m "Describe the change"
git push -u origin HEAD
```

Open a pull request on GitHub and merge it into `main` when ready. On another device, fetch and switch to the same branch if you want to continue an unfinished task:

```sh
git fetch origin
git switch feature/my-change
git pull --ff-only
```

Push before moving to another device. Uncommitted local edits do not transfer. If `git pull --ff-only` refuses because histories diverged, preserve your work and resolve the divergence; do not force-push or discard changes just to synchronize. If dependencies changed, run `npm ci` again. Apply new Supabase migrations to the appropriate development project explicitly; Git does not apply database changes.

## Shared services

Supabase data and Gemini access are separate from Git. Use a test Supabase project for development. Vercel deployment settings and secrets belong in the Vercel project settings; connecting the private GitHub repository does not make its source public. See `docs/vercel-deployment.md` for deployment configuration and verification gates.

