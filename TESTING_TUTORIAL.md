# Testing MCP Servers with Effect: A Practical Tutorial

> **Goal**: Learn how to test an MCP server built with Effect-TS, covering unit tests, integration tests, and end-to-end protocol tests — using `@effect/vitest`, `nock`, and Effect's Layer system.

---

## Why This Matters

MCP servers sit at the boundary between AI clients (Claude, Cursor) and your backend services. A bug in the tool handler means the AI gets wrong data — or worse, crashes mid-conversation. Effect's architecture makes testing *natural*:

- **Pure functions** → test in isolation, no mocks needed
- **Services as Layers** → swap implementations for testing
- **Tagged errors** → assert on exact failure modes
- **`it.effect`** → write async tests that look synchronous

This tutorial walks through the three test layers in the `effect-qa-mcp` codebase.

---

## The Codebase at a Glance

```
src/
├── index.ts       — MCP server setup, layer composition, tool registration
├── api-client.ts  — Effect.Service for Q&A API (HttpError, DecodeError, UnknownError)
├── summary.ts     — Pure function: Category[] → markdown string
├── types.ts       — Effect Schema definitions (Category, CategoriesResponse)
test/
├── index.test.ts       — Pure function + integration + E2E MCP tests
├── api-client.test.ts  — ApiClient integration tests (nock + layers)
└── summary.test.ts     — buildSummary edge cases
```

**Layer stack (inner → outer):**

1. `NodeHttpClient.layer` — platform HTTP transport
2. `NodeHttpServer.layer` — Node.js server on `MCP_PORT`
3. `McpServer.layerHttp` — MCP protocol over HTTP at `/mcp`
4. `ApiClient.Default` — Q&A API client (reads `QA_SERVICE_URL` + `QA_API_KEY`)
5. `registerTool` — wires `get-categories-summary` handler

---

## Level 1: Pure Function Tests (`summary.test.ts`)

The `buildSummary` function has **zero dependencies** — no HTTP, no config, no Effects. Just data in, string out.

```typescript
import { describe, it } from "@effect/vitest"
import { assert } from "@effect/vitest"
import { buildSummary } from "@/summary"
import { Category } from "@/types"

describe("buildSummary", () => {
  it("handles empty list", () => {
    const result = buildSummary([])
    assert.include(result, "Found 0 categories across 0 groups")
  })

  it("handles single category", () => {
    const result = buildSummary([
      Category.make({
        title: "Install Issues",
        category: "bugs",
        description: "Problems installing",
      }),
    ])
    assert.include(result, "Found 1 category across 1 group")
    assert.include(result, "bugs (1)")
    assert.include(result, "Install Issues")
    assert.include(result, "Problems installing")
  })

  it("groups multiple items by category", () => {
    const result = buildSummary([
      Category.make({ title: "Install Issues", category: "bugs", description: "..." }),
      Category.make({ title: "Crash Report", category: "bugs", description: "..." }),
      Category.make({ title: "Dark Mode", category: "features", description: "..." }),
    ])
    assert.include(result, "Found 3 categories across 2 groups")
    assert.include(result, "bugs (2)")
    assert.include(result, "features (1)")
  })
})
```

**Key patterns:**

| Pattern | Why It Works |
|---------|--------------|
| `Category.make()` | Constructs valid data via Schema — no invalid test fixtures |
| `assert.include()` | Checks substring presence — resilient to formatting tweaks |
| No `Effect` needed | Pure functions test synchronously, no runtime required |

> [!TIP]
> Keep pure functions pure. If you need config or I/O, push it to the boundary (the handler) and test the boundary separately.

---

## Level 2: Integration Tests with `ApiClient` and nock (`api-client.test.ts`)

The `ApiClient` service wraps HTTP calls and emits **tagged errors** (`HttpError`, `DecodeError`, `UnknownError`). Tests use `nock` to intercept HTTP so the *real* `ApiClient.Default` layer runs without a live server.

```typescript
// test/api-client.test.ts
import { FetchHttpClient } from "@effect/platform"
import { describe, it, assert, expect } from "@effect/vitest"
import { Effect, Layer } from "effect"
import nock from "nock"

import { ApiClient } from "@/api-client"

describe("ApiClientTest", () => {
  it.effect("returns categories from static data", () =>
    Effect.gen(function* () {
      // 1. Intercept the external HTTP call
      nock("http://www.example.com")
        .get("/api/v1/categories")
        .reply(200, {
          data: [
            { title: "Test Bug", category: "bugs", description: "A test bug" },
            {
              title: "Feature Request",
              category: "features",
              description: "A feature",
            },
          ],
        })

      // 2. Get the client from the Layer context
      const client = yield* ApiClient

      // 3. Call the service method — returns Effect<CategoriesResponse, ApiError>
      const result = yield* client.fetchCategories()

      // 4. Assertions
      assert.equal(result.data.length, 2)
      assert.equal(result.data[0]?.title, "Test Bug")
      assert.equal(result.data[1]?.description, "A feature")
    }).pipe(
      // Provide the HTTP client layer that nock intercepts
      Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer)),
    ),
  )
})
```

**Why `it.effect`?** It runs the `Effect` to completion and fails the test if the Effect fails — no manual `await` or `runPromise` needed.

**Layer composition for testing:**

```typescript
Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer))
```

- `ApiClient.Default` reads `QA_SERVICE_URL` from config (set to `http://www.example.com` in `package.json` test script)
- `FetchHttpClient.layer` provides the platform HTTP client that `nock` intercepts

> [!NOTE]
> The test script in `package.json` sets `QA_SERVICE_URL=http://www.example.com` so config resolution works without `.env`.

### Testing Error Paths

Tagged errors make failure-mode testing precise:

```typescript
it.effect("return proper response when Q&A system is down", () =>
  Effect.gen(function* () {
    nock("http://www.example.com").get("/api/v1/categories").reply(500, "Internal Server Error")

    const client = yield* ApiClient
    const result = yield* client.fetchCategories().pipe(Effect.either)

    Either.match(result, {
      onLeft: (error) => {
        expect(error._tag).toBe("HttpError")
      },
      onRight: () => assert.fail("Expected an error, but got a successful response"),
    })
  }).pipe(Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer))),
)
```

`Effect.either` lifts the failure into the success channel so you can assert on the error without letting the test itself fail. The `_tag` discriminant identifies the exact error type.

| Error Type | Trigger | Test Strategy |
|------------|---------|---------------|
| `HttpError` | Non-2xx status | `nock.reply(500)` + `Effect.either` + `expect(error._tag)` |
| `DecodeError` | Schema mismatch | `nock.reply(200, { wrong: "shape" })` |
| `UnknownError` | DNS/timeout/JSON parse | `nock.replyWithError({ code: "ENOTFOUND" })` |

---

## Level 3: End-to-End MCP Protocol Tests (`index.test.ts`)

This test launches the **full MCP server** via `Layer.build`, performs the MCP initialize handshake, calls the tool via JSON-RPC, and verifies the response — all within a scoped Effect that guarantees cleanup.

```typescript
// test/index.test.ts (excerpt)
import { McpSchema } from "@effect/ai"
import { describe, it, assert, expect } from "@effect/vitest"
import { Effect, Layer } from "effect"
import nock from "nock"

import { ServerLayer } from "@/index"

const mockData = [
  { title: "Login Issue", category: "bugs", description: "Cannot log in" },
  { title: "Crash", category: "bugs", description: "App crashes on start" },
  { title: "Dark Mode", category: "features", description: "Add dark theme" },
]

describe("call MCP server", () => {
  it.live("fetches and produces a CallToolResult with summary text", () =>
    Effect.gen(function* () {
      const port = 3030
      process.env.MCP_PORT = String(port)

      nock("http://www.example.com")
        .get("/api/v1/categories")
        .reply(200, { data: mockData })

      nock.enableNetConnect("localhost")

      // 1. Build (and launch) the entire server stack within the current Scope
      yield* Layer.build(ServerLayer)

      // 2. Wait for the server to be ready
      yield* Effect.sleep("500 millis")

      const baseUrl = `http://localhost:${port}/mcp`

      // 3. MCP initialize handshake
      const initResponse: any = yield* Effect.tryPromise({
        try: () =>
          fetch(baseUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "initialize",
              params: {
                protocolVersion: "2025-03-26",
                capabilities: {},
                clientInfo: { name: "test-client", version: "1.0.0" },
              },
            }),
          }).then((r) => r.json()),
        catch: (e) => new Error(String(e)),
      })
      const initData = Array.isArray(initResponse) ? initResponse[0] : initResponse
      assert.equal(initData.jsonrpc, "2.0")
      assert.isDefined(initData.result)

      // 4. Send initialized notification (no response expected)
      yield* Effect.tryPromise({
        try: () =>
          fetch(baseUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              method: "notifications/initialized",
            }),
          }),
        catch: (e) => new Error(String(e)),
      })

      // 5. Call the tool via MCP protocol
      const toolResponse: any = yield* Effect.tryPromise({
        try: () =>
          fetch(baseUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 2,
              method: "tools/call",
              params: {
                name: "get-categories-summary",
                arguments: {},
              },
            }),
          }).then((r) => r.json()),
        catch: (e) => new Error(String(e)),
      })

      // 6. Verify the result (no manual cleanup needed — Scope handles it)
      const toolData = Array.isArray(toolResponse) ? toolResponse[0] : toolResponse
      assert.equal(toolData.jsonrpc, "2.0")
      assert.isDefined(toolData.result)

      const result = toolData.result as McpSchema.CallToolResult
      const content = Array.isArray(result.content) ? result.content : [result.content]
      expect(content[0]).toBeDefined()

      const textContent = content.find((c: { type: string }) => c.type === "text")
      assert.isDefined(textContent)
      if ("text" in textContent!) {
        assert.include(textContent.text, "Found 3 categories across 2 groups")
        assert.include(textContent.text, "bugs (2)")
        assert.include(textContent.text, "features (1)")
      }
    }).pipe(Effect.scoped),  // ← Scope closes → server shuts down automatically
  )
})
```

### How `Layer.build` + `Effect.scoped` works

```
Effect.gen(function* () {
  yield* Layer.build(ServerLayer)    // Acquire: start the server
  // ... test runs with server alive ...
}).pipe(Effect.scoped)                // Release: interrupt the server fiber
```

`Layer.build(ServerLayer)` returns `Effect<Context<ROut>, E, Scope | RIn>`. It requires a `Scope` to provide the acquisition context. When wrapped with `Effect.scoped`:

1. A new `Scope` is created
2. The server layer is built (HTTP server, MCP protocol, API client, tool registration)
3. The effect body runs — you make real HTTP requests against the actual server
4. The scope closes — every acquired resource is released in reverse order

The server fiber is automatically interrupted when the scope closes, whether the test passes, fails on an assertion, or is externally interrupted.

### Why `it.live`?

```typescript
it.live("test name", () => Effect.gen(function* () { ... }).pipe(Effect.scoped))
```

`it.live` disables `@effect/vitest`'s default test clock (which virtualises `sleep`, `now`, etc.). The E2E test needs real wall-clock time for `Effect.sleep("500 millis")` to wait for the HTTP server to bind. Without `it.live`, the virtual clock would advance `sleep` instantly, and the first `fetch` would arrive before the server is ready.

| Test helper | Clock | When to use |
|-------------|-------|-------------|
| `it()` | N/A | Pure synchronous tests |
| `it.effect()` | Default (test clock) | Effect-based tests that don't need real time |
| `it.live()` | Real wall clock | Tests with `sleep`, HTTP, or time-sensitive I/O |

**Key techniques:**

| Technique | Purpose |
|-----------|---------|
| `Layer.build(ServerLayer)` | Builds the full server stack within the current `Scope` |
| `Effect.scoped` | Wraps the effect so resources release automatically on exit |
| `it.live` | Uses real clock so `sleep` and network calls operate with real time |
| `Effect.sleep("500 millis")` | Gives the HTTP server time to bind the port |
| `nock.enableNetConnect("localhost")` | Allows test → server HTTP calls while still mocking external API |
| `Effect.tryPromise` | Wraps `fetch` calls into Effects for uniform error handling |

> [!IMPORTANT]
> The server shutdown is **automatic**. Unlike the manual `forkDaemon` + `interrupt` pattern, `Layer.build` + `Effect.scoped` guarantees cleanup even when assertions throw or the test is interrupted mid-flight.

---

## Running the Tests

```bash
# All tests
bun run test

# With coverage
bun run test:coverage

# Watch mode
bun run test --watch
```

**Test script in `package.json`:**
```json
{
  "scripts": {
    "test": "QA_SERVICE_URL=http://www.example.com vitest run",
    "test:coverage": "QA_SERVICE_URL=http://www.example.com vitest run --coverage"
  }
}
```

The `QA_SERVICE_URL` is baked into the test command so config resolution works.

---

## Common Patterns Cheatsheet

### Provide a Test Layer

```typescript
// Swap the real HTTP client for a test one
Effect.provide(Layer.provide(MyService.Default, TestHttpClient.layer))

// Or provide a fully custom implementation
const TestLayer = Layer.succeed(MyService, { method: () => Effect.succeed("test") })
Effect.provide(TestLayer)
```

### Acquire a Server Layer as a Scoped Resource

```typescript
yield* Layer.build(ServerLayer)
// ... test runs with the server alive ...
// Server shuts down when the Effect.scoped scope closes
```

### Assert on Tagged Errors

```typescript
import { HttpError } from "@/api-client"

const result = yield* myEffect.pipe(Effect.either)
Either.match(result, {
  onLeft: (error) => {
    expect(error._tag).toBe("HttpError")
    assert.equal(error.status, 404)
  },
  onRight: () => assert.fail("Expected error"),
})
```

### Test with Custom Config

```typescript
import { ConfigProvider } from "effect"

Effect.provide(
  Layer.provide(
    MyService.Default,
    ConfigProvider.fromMap(new Map([["MY_KEY", "test-value"]])),
  ),
)
```

### Run Multiple Assertions in One Effect

```typescript
it.effect("does several things", () =>
  Effect.gen(function* () {
    const a = yield* doThingA()
    const b = yield* doThingB()
    assert.equal(a, "expected")
    assert.equal(b, "also expected")
  }),
)
```

---

## Anti-Patterns to Avoid

| ❌ Anti-Pattern | ✅ Better Approach |
|----------------|-------------------|
| Mocking `ApiClient` with `vi.fn()` | Use `nock` + real `ApiClient.Default` layer |
| `Effect.runPromise` in tests | Use `it.effect` or `it.live` — handles success/failure automatically |
| Manual `forkDaemon` + `Fiber.interrupt` for server lifecycle | `Layer.build` + `Effect.scoped` — automatic, leak-proof cleanup |
| `it.effect` for tests that sleep or do real I/O | Use `it.live` — `it.effect` uses a virtual clock by default |
| Hardcoding ports | Read from env (e.g. `process.env.MCP_PORT`) |
| Testing private implementation | Test via public API (`Layer.build`, tool calls) |

---

## Scaling This Pattern

As your MCP server grows:

1. **Add more pure functions** → test in `summary.test.ts` style
2. **Add more services** → each gets an `Effect.Service` with tagged errors; test with `nock` + Layer
3. **Add more tools** → each tool handler tested via the full MCP protocol test (Level 3 pattern)
4. **Need auth?** → Mock the token in `assignAPIKey` or provide a test `ConfigProvider`

---

## Further Reading

- [@effect/vitest docs](https://effect.website/docs/ecosystem/vitest/)
- [Effect Layer composition](https://effect.website/docs/getting-started/layers/)
- [Effect Schema for validation](https://effect.website/docs/schema/introduction/)
- [MCP Specification](https://modelcontextprotocol.io/specification/)
- [nock README](https://github.com/nock/nock)

---

*This tutorial is based on the `effect-qa-mcp` codebase — a minimal, production-ready MCP server built with Effect-TS.*