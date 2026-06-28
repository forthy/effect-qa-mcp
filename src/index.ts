/**
 * @file MCP server for Q&A category summaries.
 *
 * Exposes a single `get-categories-summary` tool: fetches category data from
 * a remote Q&A service via HTTP, groups by category, formats as markdown, and
 * returns the result as an MCP `CallToolResult`.
 *
 * ## Configuration
 *
 * | Env variable      | Required | Description                                   |
 * | ----------------- | -------- | --------------------------------------------- |
 * | `QA_SERVICE_URL`  | Yes      | Base URL of the Q&A API (e.g. `https://qa.example.com`) |
 * | `QA_API_KEY`      | No       | Bearer token for authenticated requests        |
 * | `MCP_PORT`        | No       | HTTP listen port (default: `3000`)             |
 *
 * ## Layer architecture
 *
 * The server is composed as an Effect `Layer` stack (inner → outer):
 * 1. `NodeHttpClient.layer` — platform HTTP transport
 * 2. `NodeHttpServer.layer` — Node.js HTTP server on `MCP_PORT`
 * 3. `McpServer.layerHttp` — MCP protocol over HTTP at `/mcp`
 * 4. `ApiClient.Default` — Q&A API client (reads `QA_SERVICE_URL` + `QA_API_KEY`)
 * 5. Tool registration (`registerTool`) — wires the handler
 */

import { createServer } from "node:http"

import { McpSchema, McpServer } from "@effect/ai"
import { HttpRouter } from "@effect/platform"
import { NodeHttpClient, NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { Config, Effect, Layer } from "effect"

import { ApiClient } from "@/api-client"
import { buildSummary } from "@/summary"

/**
 * Registers the `get-categories-summary` tool on the MCP server.
 *
 * Reads `ApiClient` from the Effect context at registration time and
 * captures it in the handler closure so each invocation can call
 * `fetchCategories` without requiring `ApiClient` in the Effect
 * context at call time.
 *
 * The tool has no input parameters and is annotated read-only, allowing
 * clients to cache and replay results.
 *
 * @returns An `Effect` that completes once the tool is registered.
 * @since 1.0.0
 */
export const registerTool = Effect.gen(function* () {
  const server = yield* McpServer.McpServer
  const client = yield* ApiClient

  const handle = () =>
    client.fetchCategories().pipe(
      Effect.map((categories) => {
        const summary = buildSummary(categories.data)
        return new McpSchema.CallToolResult({
          content: [McpSchema.TextContent.make({ text: summary })],
        })
      }),
      Effect.catchTags({
        HttpError: (error) =>
          Effect.succeed(
            new McpSchema.CallToolResult({
              isError: true,
              content: [
                McpSchema.TextContent.make({
                  text: `Error fetching categories: HTTP ${error.status}`,
                }),
              ],
            }),
          ),
        DecodeError: (error) =>
          Effect.succeed(
            McpSchema.CallToolResult.make({
              isError: true,
              content: [
                McpSchema.TextContent.make({
                  text: `Error fetching categories: unexpected response format — ${error.message}`,
                }),
              ],
            }),
          ),
        UnknownError: (error) =>
          Effect.succeed(
            McpSchema.CallToolResult.make({
              isError: true,
              content: [
                McpSchema.TextContent.make({
                  text: `Error fetching categories: ${error.message}`,
                }),
              ],
            }),
          ),
      }),
    )

  yield* server.addTool({
    tool: McpSchema.Tool.make({
      name: "get-categories-summary",
      description: "Fetches categories from the Q&A service and returns a narrative summary grouped by category",
      inputSchema: { type: "object", properties: {}, required: [] },
      annotations: McpSchema.ToolAnnotations.make({ readOnlyHint: true }),
    }),
    handle,
  })
})

/**
 * Top-level application layer composing the MCP server, HTTP client,
 * Node HTTP server, API client, and tool registration.
 *
 * Layer stack (inner → outer):
 * 1. `NodeHttpClient.layer` — platform HTTP transport
 * 2. `NodeHttpServer.layer` — Node.js HTTP server listening on `MCP_PORT`
 * 3. `McpServer.layerHttp` — MCP protocol over HTTP at `/mcp`
 * 4. `ApiClient.Default` — Q&A API client
 * 5. `registerTool` — wires `get-categories-summary` handler
 *
 * @remarks `Layer.unwrapEffect` reads the port config from the environment
 *   at layer-construction time (not module load time), making testing and
 *   embedding easier.
 *
 * @returns An `Effect` `Layer` that, when launched via `Layer.launch`,
 *   starts the HTTP server and begins serving MCP requests.
 * @since 1.0.0
 */
export const ServerLayer = Layer.unwrapEffect(
  Effect.map(Config.number("MCP_PORT").pipe(Config.withDefault(3000)), (port) =>
    HttpRouter.Default.serve().pipe(
      Layer.provide(Layer.mergeAll(Layer.effectDiscard(registerTool))),
      Layer.provide(ApiClient.Default),
      Layer.provide(
        McpServer.layerHttp({
          name: "qa-category-summary",
          version: "1.0.0",
          path: "/mcp",
        }),
      ),
      Layer.provide(NodeHttpServer.layer(createServer, { port })),
      Layer.provide(NodeHttpClient.layer),
    ),
  ),
)

if (import.meta.main) {
  Layer.launch(ServerLayer).pipe(NodeRuntime.runMain)
}
