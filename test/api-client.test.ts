/**
 * @file Integration tests for `ApiClient.Default` with nock HTTP interception.
 *
 * Covers the live `ApiClient.Default` service by intercepting HTTP via nock
 * instead of hitting a real Q&A API. Tests the happy path (populated and
 * empty arrays) and error handling (non-2xx status → `HttpError`).
 */
import { FetchHttpClient } from "@effect/platform"
import { describe, it, assert, expect } from "@effect/vitest"
import { Effect, Layer, Either, pipe } from "effect"
import nock from "nock"

import { ApiClient } from "@/api-client"

describe("ApiClientTest", () => {
  it.effect("returns categories from static data", () =>
    Effect.gen(function* () {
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

      const client = yield* ApiClient
      const result = yield* client.fetchCategories()

      assert.equal(result.data.length, 2)
      assert.equal(result.data[0]?.title, "Test Bug")
      assert.equal(result.data[1]?.description, "A feature")
    }).pipe(Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer))),
  )

  it.effect("returns empty data array for empty input", () =>
    Effect.gen(function* () {
      nock("http://www.example.com").get("/api/v1/categories").reply(200, {
        data: [],
      })

      const client = yield* ApiClient
      const result = yield* client.fetchCategories()

      assert.equal(result.data.length, 0)
    }).pipe(Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer))),
  )

  it.effect("return proper response when Q&A system is down", () =>
    Effect.gen(function* () {
      nock("http://www.example.com").get("/api/v1/categories").reply(500, "Internal Server Error")

      const client = yield* ApiClient
      const result = yield* client.fetchCategories().pipe(Effect.either)

      pipe(
        result,
        Either.match({
          onLeft: (error) => {
            expect(error._tag).toBe("HttpError")
          },
          onRight: () => assert.fail("Expected an error, but got a successful response"),
        }),
      )
    }).pipe(Effect.provide(Layer.provide(ApiClient.Default, FetchHttpClient.layer))),
  )
})
