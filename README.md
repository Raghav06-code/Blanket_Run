# Blanket Run

Blanket Run is a live ledger connecting collection points, shelters, and
volunteers to coordinate winter essentials.

## Run the frontend

```powershell
cd frontend
npm install
npm run dev
```

Vite prints the local URL when the development server starts. For Cognito and
the live API, copy `frontend/.env.example` to `frontend/.env.local` and set
the API and user-pool values. For local UI work without AWS credentials, set
`VITE_USE_MOCK=true`; this enables seeded in-memory data and the two
development-only handoff simulations.

From `frontend/`, run `npm run build` for a production build, `npm run lint`
for linting, or `npm test` for the mock handoff and stock-invariant checks.

## Backend functions

The Lambda folders contain ES module entrypoint stubs and are not implemented
or deployable as application features yet. After implementing a function,
package it for console upload from the repository root:

```bash
bash scripts/package-lambda.sh api
```

Use `on-request-change` or `expire-claims` in place of `api` to package those
functions. Run the command from Git Bash or WSL with `zip` installed; the
archive is written to `dist/<function-name>.zip`.
