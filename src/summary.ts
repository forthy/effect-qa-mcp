/**
 * @file Pure formatting functions for category data.
 *
 * The single export {@link buildSummary} is a pure function — no effects,
 * no I/O, no dependency beyond `effect` data types.  It maps
 * `ReadonlyArray<Category>` → markdown string.
 */

import { Array, Record, String, pipe } from "effect"

import { Category } from "@/types"

/**
 * Groups category items by their `.category` field and produces a
 * markdown summary with per-group counts and item listings.
 *
 * Output structure:
 *
 * ```
 * Found N categories across M groups.
 *
 * ## group-name (count)
 * - **title**: description
 * ```
 *
 * @param items - Flat list of category items from the Q&A API.
 * @returns A markdown-formatted summary string.
 *
 * @example
 * ```ts
 * buildSummary([
 *   Category.make({ title: "Login Bug", category: "bugs", description: "..." }),
 * ])
 * // "Found 1 category across 1 group.\n\n## bugs (1)\n- **Login Bug**: ..."
 * ```
 * @since 1.0.0
 */
export const buildSummary = (items: ReadonlyArray<Category>): string => {
  const total = items.length

  const byCategory = Array.groupBy(items, (item) => item.category)

  const groups = Record.keys(byCategory)
  const summaryHeader = `Found ${total} categor${total === 1 ? "y" : "ies"} across ${groups.length} group${groups.length === 1 ? "" : "s"}.\n\n`

  return String.concat(
    pipe(
      byCategory,
      Record.mapEntries((ca, k) => {
        const header = `## ${k} (${ca.length})\n`

        const summary = pipe(
          ca,
          Array.map((category) => `- **${category.title}**: ${category.description}`),
          Array.join("\n"),
        )

        return [k, String.concat(summary)(header)]
      }),
      Record.values,
      Array.join("\n"),
    ),
  )(summaryHeader)
}
