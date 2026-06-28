import { McpSchema } from "@effect/ai"
/**
 * Tests for the category-summary MCP server.
 *
 * Three test groups cover the stack:
 * - Pure `buildSummary` function with edge cases (empty, single, multi-category)
 * - Integration test against `ApiClient.Default` with nock-HTTP interception
 * - End-to-end MCP protocol test with a live server via `Layer.build` + `Effect.scoped`
 */
import { FetchHttpClient } from "@effect/platform"
import { describe, it, assert, expect } from "@effect/vitest"
import { Effect, Layer } from "effect"
import nock from "nock"

import { ApiClient } from "@/api-client"
import { ServerLayer } from "@/index"
import { buildSummary } from "@/summary"

describe("buildSummary", () => {
  it("handles empty list", () => {
    const result = buildSummary([])
    assert.include(result, "Found 0 categories across 0 groups")
  })

  it("handles single category", () => {
    const result = buildSummary([
      {
        title: "Install Issues",
        category: "bugs",
        description: "Problems installing",
      },
    ])
    assert.include(result, "Found 1 category across 1 group")
    assert.include(result, "bugs (1)")
    assert.include(result, "Install Issues")
    assert.include(result, "Problems installing")
  })

  it("groups multiple items by category", () => {
    const result = buildSummary([
      {
        title: "Install Issues",
        category: "bugs",
        description: "Problems installing",
      },
      {
        title: "Crash Report",
        category: "bugs",
        description: "Unexpected crashes",
      },
      {
        title: "Dark Mode",
        category: "features",
        description: "Dark theme support",
      },
    ])
    assert.include(result, "Found 3 categories across 2 groups")
    assert.include(result, "bugs (2)")
    assert.include(result, "features (1)")
    assert.include(result, "Crash Report")
  })
})

const mockData = [
  { title: "Login Issue", category: "bugs", description: "Cannot log in" },
  { title: "Crash", category: "bugs", description: "App crashes on start" },
  { title: "Dark Mode", category: "features", description: "Add dark theme" },
]

describe("handler with ApiClientTest", () => {
  it.effect("fetches and produces a CallToolResult with summary text", () =>
    Effect.gen(function* () {
      nock("http://www.example.com")
        .get("/api/v1/categories")
        .reply(200, { data: mockData })

      const client = yield* ApiClient
      const response = yield* client.fetchCategories()
      const summary = buildSummary(response.data)

      assert.include(summary, "Found 3 categories across 2 groups")
      assert.include(summary, "bugs (2)")
      assert.include(summary, "features (1)")
      assert.include(summary, "Login Issue")
      assert.include(summary, "Cannot log in")
      assert.include(summary, "Dark Mode")
    }).pipe(
      Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer)),
    ),
  )
})

describe("call MCP server", () => {
  it.live("fetches and produces a CallToolResult with summary text", () =>
    Effect.gen(function* () {
      const port = 3030
      process.env.MCP_PORT = String(port)

      nock("http://www.example.com")
        .get("/api/v1/categories")
        .reply(200, { data: mockData })

      nock.enableNetConnect("localhost")

      yield* Layer.build(ServerLayer)

      // Wait for the server to be ready
      yield* Effect.sleep("500 millis")

      const baseUrl = `http://localhost:${port}/mcp`

      // MCP initialize handshake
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
      const initData = Array.isArray(initResponse)
        ? initResponse[0]
        : initResponse
      assert.equal(initData.jsonrpc, "2.0")
      assert.isDefined(initData.result)

      // Send initialized notification (no response expected)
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

      // Call the tool via MCP protocol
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

      // Verify the result
      const toolData = Array.isArray(toolResponse)
        ? toolResponse[0]
        : toolResponse
      assert.equal(toolData.jsonrpc, "2.0")
      assert.isDefined(toolData.result)

      const result = toolData.result as McpSchema.CallToolResult
      const content = Array.isArray(result.content)
        ? result.content
        : [result.content]
      expect(content[0]).toBeDefined()

      const textContent = content.find(
        (c: { type: string }) => c.type === "text",
      )
      assert.isDefined(textContent)
      if ("text" in textContent!) {
        assert.include(textContent.text, "Found 3 categories across 2 groups")
        assert.include(textContent.text, "bugs (2)")
        assert.include(textContent.text, "features (1)")
      }
    }).pipe(Effect.scoped),
  )
})
