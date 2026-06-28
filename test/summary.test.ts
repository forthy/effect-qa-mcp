/**
 * Tests for the `buildSummary` pure function in `src/summary.ts`.
 *
 * Covers edge cases across the grouping and formatting logic:
 * - Empty input returns a zero-count summary
 * - Single category produces singular grammar ("1 category", "1 group")
 * - Multiple items across groups produce plural grammar and correct grouping
 */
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
      Category.make({
        title: "Install Issues",
        category: "bugs",
        description: "Problems installing",
      }),
      Category.make({
        title: "Crash Report",
        category: "bugs",
        description: "Unexpected crashes",
      }),
      Category.make({
        title: "Dark Mode",
        category: "features",
        description: "Dark theme support",
      }),
    ])

    assert.include(result, "Found 3 categories across 2 groups")
    assert.include(result, "bugs (2)")
    assert.include(result, "features (1)")
    assert.include(result, "Crash Report")
    assert.include(result, "Dark Mode")
  })

  it("renders each item with markdown formatting", () => {
    const result = buildSummary([
      Category.make({
        title: "Login Bug",
        category: "bugs",
        description: "Cannot log in",
      }),
    ])
    assert.include(result, "- **Login Bug**: Cannot log in")
  })
})
