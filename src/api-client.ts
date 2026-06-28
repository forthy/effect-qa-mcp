/**
 * @file Q&A API client — seam, errors, and adapters.
 *
 * The module boundary for all interaction with the external Q&A service.
 *
 * ## Error types
 *
 * {@link HttpError} — non-2xx HTTP status
 * {@link DecodeError} — response body failed schema validation
 * {@link UnknownError} — transport failure or unexpected exception
 *
 * ## Service
 *
 * {@link ApiClient} is an `Effect.Service` class that acts as both the
 * `Context.Tag` and the default (live) Layer.  Use `yield* ApiClient` to
 * access the service, and provide `ApiClient.Default` in the layer stack
 * to supply the HTTP-backed implementation.
 *
 * ## Testing
 *
 * Tests use nock to intercept HTTP requests so the real
 * `ApiClient.Default` layer runs without hitting a live server.
 */

import { HttpClient, HttpClientRequest, HttpClientResponse } from "@effect/platform"
import { Config, Effect, Layer, Option, pipe, Schema } from "effect"

import { CategoriesResponse } from "@/types"

// ── Error types ───────────────────────────────────────────

/**
 * Non-2xx HTTP response status.
 *
 * Fired when {@link HttpClientResponse.filterStatusOk} rejects the
 * response from `GET /api/v1/categories`.
 */
export class HttpError extends Schema.TaggedError<HttpError>()("HttpError", {
  /** HTTP status code returned by the Q&A API. */
  status: Schema.Number,
}) {}

/**
 * Response body did not match the expected `CategoriesResponse` schema.
 *
 * Fired when {@link Schema.decodeUnknown} rejects the JSON body.
 * The `cause` field carries the original `ParseError` for diagnostics.
 */
export class DecodeError extends Schema.TaggedError<DecodeError>()("DecodeError", {
  /** Human-readable description of the schema mismatch. */
  message: Schema.NonEmptyTrimmedString,
  /** The original `ParseError` with full validation details. */
  cause: Schema.Unknown,
}) {}

/**
 * Transport-level failure or unexpected exception.
 *
 * Covers HTTP client errors (DNS lookup, connection refused, timeout)
 * and JSON body parsing failures.  The `cause` field carries the
 * original error for diagnostics.
 */
export class UnknownError extends Schema.TaggedError<UnknownError>()("UnknownError", {
  /** Human-readable description of the failure. */
  message: Schema.NonEmptyTrimmedString,
  /** The original error (e.g. `HttpClientError`, `BodyError`). */
  cause: Schema.Unknown,
}) {}

/**
 * Union of every tagged error that `ApiClient.fetchCategories` can produce.
 *
 * @see HttpError — non-2xx HTTP response status
 * @see DecodeError — response body failed schema validation
 * @see UnknownError — transport failure or unexpected exception
 */
export type ApiError = HttpError | DecodeError | UnknownError

// ── Service tag + production adapter ──────────────────────

/**
 * Optional bearer-token injection for outgoing HTTP requests.
 *
 * Returns a request decorator. If `apiKey` is provided and non-empty the
 * returned function adds an `Authorization: Bearer <key>` header; otherwise
 * the request passes through unchanged.
 *
 * @param apiKey - Optional bearer token read from `QA_API_KEY` config.
 * @returns A function that decorates an `HttpClientRequest` with the token.
 */
const assignAPIKey = (apiKey?: string) => (req: HttpClientRequest.HttpClientRequest) =>
  pipe(
    Option.fromNullable(apiKey),
    Option.match({
      onNone: () => req,
      onSome: (apiKey) => HttpClientRequest.bearerToken(req, apiKey),
    }),
  )

/**
 * Q&A API client service.
 *
 * Provides a single `fetchCategories` operation that calls
 * `GET /api/v1/categories` on the configured Q&A service.
 *
 * ## Usage
 *
 * ```ts
 * const client = yield* ApiClient
 * const categories = yield* client.fetchCategories
 * ```
 *
 * Provide `ApiClient.Default` in your layer stack to supply the
 * live HTTP-backed implementation.
 *
 * ## Default layer
 *
 * `ApiClient.Default` reads `QA_SERVICE_URL` and `QA_API_KEY` from
 * config, uses the `HttpClient` from context, and performs real HTTP
 * requests against the Q&A API.
 */
export class ApiClient extends Effect.Service<ApiClient>()("ApiClient", {
  effect: Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const baseUrl = yield* Config.string("QA_SERVICE_URL")
    const apiKey = Option.getOrUndefined(yield* Config.option(Config.string("QA_API_KEY")))

    const fetchCategories = Effect.fn("fetchCategories")(function* () {
      const req = HttpClientRequest.get(`${baseUrl}/api/v1/categories`).pipe(assignAPIKey(apiKey))

      const response = yield* client
        .execute(req)
        .pipe(Effect.mapError((cause) => UnknownError.make({ message: cause.message, cause })))

      yield* HttpClientResponse.filterStatusOk(response).pipe(
        Effect.mapError(() => HttpError.make({ status: response.status })),
      )

      const json = yield* response.json.pipe(
        Effect.mapError((cause) => UnknownError.make({ message: String(cause), cause })),
      )

      return yield* Schema.decodeUnknown(CategoriesResponse)(json).pipe(
        Effect.mapError((cause) => DecodeError.make({ message: cause.message, cause })),
      )
    })

    return { fetchCategories }
  }),
}) {}
