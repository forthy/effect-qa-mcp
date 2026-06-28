/**
 * @file Effect Schema definitions for the Q&A API response types.
 *
 * Defines the {@link Category} and {@link CategoriesResponse} schemas used to
 * decode the JSON response body from the Q&A service's `GET /api/v1/categories`
 * endpoint.
 *
 * Both schemas use `Schema.Class` with `NonEmptyTrimmedString` fields so blank
 * or whitespace-only values are rejected at decode time.
 */

import { Schema } from "effect"

/**
 * A single category item returned by the Q&A API.
 *
 * All string fields use `Schema.NonEmptyTrimmedString`, so blank or
 * whitespace-only values are rejected at decode time.  Downstream consumers
 * are guaranteed meaningful text for every field.
 *
 * @example
 * ```ts
 * Category.make({
 *   title: "Login Bug",
 *   category: "bugs",
 *   description: "Users cannot log in",
 * })
 * ```
 */
export class Category extends Schema.Class<Category>("Category")({
  /** Human-readable title. Must be non-empty after trimming. */
  title: Schema.NonEmptyTrimmedString,
  /** Category group, e.g. `"bugs"` or `"features"`. Must be non-empty after trimming. */
  category: Schema.NonEmptyTrimmedString,
  /** Free-text description. Must be non-empty after trimming. */
  description: Schema.NonEmptyTrimmedString,
}) {}

/**
 * Top-level API response envelope.
 *
 * Expects a JSON object with a `data` key holding an array of `Category`
 * objects.  Pass this schema to `Schema.decodeUnknown` when parsing the
 * HTTP response body.
 *
 * @example
 * ```ts
 * // Expected JSON shape:
 * {
 *   "data": [
 *     { "title": "Login Bug", "category": "bugs", "description": "..." }
 *   ]
 * }
 * ```
 */
export class CategoriesResponse extends Schema.Class<CategoriesResponse>("CategoriesResponse")({
  /** Array of category items returned by the API. */
  data: Schema.Array(Category),
}) {}
