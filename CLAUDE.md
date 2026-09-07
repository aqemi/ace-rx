# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Layout

A pnpm workspace with two packages:

- **`.` (root, `ace-rx`)** — the Vite + React frontend in `src/`. Everything below in this file describes *this* package unless stated otherwise.
- **`api/`** — a Cloudflare Worker (TypeScript). Different stack and different conventions; see `api/AGENTS.md`, which Claude Code loads on demand when you touch that folder. Do not apply the frontend rules below to it.

## Commands

```bash
pnpm dev            # web + Worker together (concurrently)
pnpm dev:web        # frontend alone at http://localhost:3000
pnpm dev:fixture    # frontend alone against fixture data
pnpm build          # production build → dist/
pnpm lint:fix       # ESLint (airbnb ruleset) on src/
pnpm preview        # serve the production build at :3000

pnpm api:dev        # wrangler dev for the Worker
pnpm api:test       # vitest (workerd pool) for the Worker
pnpm api:typecheck  # tsc --noEmit over the Worker and its tests
pnpm api:deploy     # wrangler deploy
```

Worker-only scripts have no root alias; run them from `api/` (see `api/AGENTS.md`).

The frontend has no test suite — root `pnpm test` exits with an error. The Worker does have tests; use `pnpm api:test`.

## Environment

Copy `env.template` to `.env` before running. Required vars:

Two build-time globals injected by `vite.config.js`: `__APP_VERSION__` (semver + git hash) and `__APP_EMAIL_B64__` (base64 of email).

## Architecture (frontend, `src/`)

React 19 class components (not hooks) + Redux Toolkit. The React Compiler babel preset is active via `@rolldown/plugin-babel`. Styles are Less with per-module files imported in each module's `index.js`.

**Module layout** — every feature under `src/modules/<Name>/` follows the same pattern:
- `component.jsx` — pure presentational component
- `container.js` — `connect()` wiring (Redux state/dispatch → props)
- `reducer.js` — or `slice.js` for newer modules using RTK's `createSlice`
- `actions.js` — thunks and plain action creators
- `api.js` — raw `fetch` calls
- `index.js` — re-exports + imports the module's Less file


## Rules
 - Don't comment each step, comment only if not understandable. Comment in eng.

## Rules (frontend, `src/`)
 - Prefer styles in .less file and BEM classes. Put in sx property only dynamic values.
 - Don't rewrite EXISTING Redux stores to Redux Toolkit's newer API. This is
   about the *Redux* API (a hand-written `reducer.js` + `actions.js` pair stays
   as it is; it does not have to become `createSlice`).
 - Don't rewrite EXISTING React class components without sufficient need
 - For colors use less variables if static, otherwise css variables if per-theme
 - Prefer MUI components


