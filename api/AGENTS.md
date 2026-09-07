# Cloudflare Workers

STOP. Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

## Docs

- https://developers.cloudflare.com/workers/
- MCP: `https://docs.mcp.cloudflare.com/mcp`

For all limits and quotas, retrieve from the product's `/platform/limits/` page. eg. `/workers/platform/limits`

## Commands

Run from `api/`:

| Command | Purpose |
|---------|---------|
| `pnpm dev` | Local development |
| `pnpm start` | Regenerate `.dev.vars` from `config.json`, then `wrangler dev` |
| `pnpm test` | Vitest (workerd pool) |
| `pnpm typecheck` | `tsc --noEmit` over the Worker and its tests |
| `pnpm deploy` | Deploy to Cloudflare |
| `pnpm cf-typegen` | Generate TypeScript types (`wrangler types`) |
| `pnpm config:local` | Write `config.json` into local `.dev.vars` |
| `pnpm config:remote` | Upload `config.json` as the `CONFIG` secret |
| `pnpm migrate:local` | Apply D1 migrations to the local database |
| `pnpm migrate:remote` | Apply D1 migrations to the remote database |

Run `pnpm cf-typegen` after changing bindings in wrangler.jsonc.

## Dependency injection

Dependencies are passed in, never reached for. No singletons, no module-level
mutable state, no global accessors. A class that needs something declares it as
a constructor parameter, and the caller supplies it.

- **Take `Env` in the constructor.** Anything needing config, bindings or
  secrets accepts `env` (or an already-built collaborator) as a constructor
  parameter. `src/config.ts` is the reference: `new Config(env)` reads
  `env.CONFIG`, parses and validates it in the constructor, and exposes a
  readonly property per value.
- **Construct at the entry point.** The `fetch`/`scheduled` handler owns the
  wiring: build collaborators there and hand them down. In the modules format
  `env` only exists per invocation, so nothing can be built at module scope
  anyway.
- **Pass instances, not the container.** A class that needs the chat size takes
  a `Config`, not an `Env` it digs through — depend on the narrowest thing that
  does the job.
- **Validate at the boundary.** Untyped input (secrets, request bodies) is
  checked once where it enters, throwing an error that names the offending key
  path. Downstream code then works with typed values and no defensive checks.

This keeps tests free of mocking frameworks: pass a stub `env` object and
construct the thing under test directly, as `test/config.spec.ts` does.

## Configuration

The entire runtime config is one encrypted `CONFIG` secret, not a `vars` block
and not one secret per key.

- Author it in `config.json` (gitignored). `config.example.json` is the
  committed template and doubles as the test fixture.
- The Worker never reads `config.json`. Ship it with `pnpm config:local`
  (writes local `.dev.vars`) or `pnpm config:remote` (uploads to Cloudflare).
  Re-run after **every** edit.
- Adding a setting means touching three places: the interface and constructor in
  `src/config.ts`, and `config.example.json`.
- `wrangler types` only ever sees `CONFIG: string`, so `src/config.ts` is the
  single source of truth for the shape.

## Node.js Compatibility

https://developers.cloudflare.com/workers/runtime-apis/nodejs/

## Errors

- **Error 1102** (CPU/Memory exceeded): Retrieve limits from `/workers/platform/limits/`
- **All errors**: https://developers.cloudflare.com/workers/observability/errors/

## Product Docs

Retrieve API references and limits from:
`/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`

## Best Practices (conditional)

If the application uses Durable Objects or Workflows, refer to the relevant best practices:

- Durable Objects: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Workflows: https://developers.cloudflare.com/workflows/build/rules-of-workflows/
