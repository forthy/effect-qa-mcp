# AGENTS.md

Project-specific context for coding agents. Keep short, leave out what's obvious.

## Project

Single-package Effect-TS MCP server. One tool: `get-categories-summary` — fetches `GET /api/v1/categories` from a Q&A service and returns a markdown summary grouped by category.

- **Entry point**: `src/index.ts` — run with `bun run index.ts`
- **Path alias**: `@/` → `./src/*.ts` (configured in tsconfig paths + vite-tsconfig-paths for tests)
- **Module system**: ESM (`"type": "module"`), `"module": "Preserve"`, `"moduleResolution": "bundler"`
- **Import style**: `verbatimModuleSyntax: true` — use `import type` for type-only imports
- **TypeScript**: v6 peer dep (not a direct devDependency). Use `npx tsc --noEmit` to typecheck.

## Architecture

```
src/
  index.ts      — MCP server setup, tool registration, error boundary
  api-client.ts — Effect Service wrapping HttpClient → Q&A API
  summary.ts    — Pure function: group categories → markdown
  types.ts      — Effect Schema definitions (Category, CategoriesResponse)
  services.ts   — Placeholder for future services
test/
  index.test.ts   — buildSummary tests + handler with nock
  summary.test.ts — buildSummary edge cases (empty, single, multi)
```

### Layer stack (inner → outer)

1. `NodeHttpClient.layer` — platform HTTP transport
2. `NodeHttpServer.layer` — Node.js server on `MCP_PORT` (default 3000)
3. `McpServer.layerHttp` — MCP protocol over HTTP at `/mcp`
4. `ApiClient.Default` — Q&A API client (reads `QA_SERVICE_URL` + `QA_API_KEY`)
5. `registerTool` — wires `get-categories-summary` handler

### Error types

`ApiClient.fetchCategories` returns `Effect<CategoriesResponse, HttpError | DecodeError | UnknownError>`. The tool handler in `index.ts` uses `catchTags` to fold each into a `CallToolResult` with `isError: true`.

- `HttpError` — non-2xx HTTP status
- `DecodeError` — schema mismatch on response body
- `UnknownError` — transport/DNS/timeout/JSON parse failure

## Commands

| Command                 | What                          |
| ----------------------- | ----------------------------- |
| `bun run index.ts`      | Start the MCP server          |
| `bun run test`          | Run all tests                 |
| `bun run test:coverage` | Run tests with coverage       |
| `npx tsc --noEmit`      | Type-check                    |
| `bun run fmt`           | Format with oxfmt             |
| `bun run fmt:check`     | Check formatting              |
| `bun run docs`          | Regenerate typedoc from JSDoc |

## Testing quirks

- Uses **`@effect/vitest`** (`it.effect()` for Effect-based tests, `assert` from `@effect/vitest`).
- **`nock`** for HTTP mocking (loaded via CJS `require("nock")` in ESM context — works because bun supports it).
- **`QA_SERVICE_URL`** required at test time — already baked into the `test` script as `QA_SERVICE_URL=http://www.example.com`.
- vitest config also watches `src/**/*.test.ts` but no tests currently live there.

## Style & formatting

- **oxfmt** (not prettier): printWidth 120, no semicolons, sort imports, arrowParens always.
- **Effect-Language-Service** tsconfig plugin for IDE support.
- Format before type-check (`bun run fmt && npx tsc --noEmit`).

## Setup notes

- `bun install` triggers `prepare` → `effect-tsgo patch` + clones `Effect-TS/effect-smol` into `.repos/effect` (used for AI research context).
- `.repos/`, `docs/`, `plans/`, `.fallow/`, `scripts/` are gitignored — don't commit generated or local content.

## Fallow

- Use `fallow audit --format json --quiet` before committing AI-generated changes.
- Use `fallow dead-code --format json --quiet`, `fallow dupes --format json --quiet`, and `fallow health --format json --quiet` for targeted checks.
- Use `fallow list --entry-points --format json --quiet` and `fallow list --boundaries --format json --quiet` to inspect project shape.

<!-- generated:task-matrix:start -->

| When the agent is about to...     | Run                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| delete an "unused" export or file | `fallow dead-code --trace <file>:<export>`                                           |
| delete an "unused" dependency     | `fallow dead-code --trace-dependency <name>`                                         |
| commit or open a PR               | `fallow audit --base <ref>`                                                          |
| prioritize refactoring            | `fallow health --hotspots --targets`                                                 |
| ask who owns code                 | `fallow health --ownership`                                                          |
| check untested-but-reachable code | `fallow health --coverage-gaps`                                                      |
| consolidate duplication           | `fallow dupes --trace dup:<fingerprint>`                                             |
| find feature flags                | `fallow flags`                                                                       |
| surface security candidates       | `fallow security`                                                                    |
| understand a finding              | `fallow explain <issue-type>`                                                        |
| scope a monorepo                  | `--workspace <glob> / --changed-workspaces <ref>` (global flags, prefix any command) |

<!-- generated:task-matrix:end -->
