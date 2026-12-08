export const repositories = {
  "pittcs-wiki": "Pitt CS Wiki",
  PittAPI: "PittAPI",
} as const

export type Repository = keyof typeof repositories

export type Example = {
  repository: Repository
  number: number
  title: string
  expectedResult: string
  setup: string
}

export type Nomination = Example & {
  contact: string
  nominationUrl: string
}

export const examples: Example[] = [
  {
    repository: "pittcs-wiki",
    number: 12,
    title: "Rename workflow files to .yaml",
    expectedResult: "Keep the current workflow triggers and check names.",
    setup:
      "Use Node.js 20 and run npm ci in the Wiki clone. Check which files will remain after issue #11 before renaming them under .github/workflows.",
  },
  {
    repository: "pittcs-wiki",
    number: 11,
    title: "Consolidate the build and CI workflows",
    expectedResult: "Run build, lint, formatting, and tests in one workflow.",
    setup:
      "Use Node.js 20 and run npm ci. Compare build.yml and ci.yml, then run the existing checks. A contributor asked to take this issue, so confirm availability.",
  },
  {
    repository: "PittAPI",
    number: 222,
    title: "Clarify package names in setup examples",
    expectedResult:
      "Give readers a working import for each documented version.",
    setup:
      "Install PittAPI 0.2.6 in one Python 3.13 environment. Run uv sync --locked in a separate development checkout. Compare the released import PittAPI with the development import pittapi.",
  },
  {
    repository: "PittAPI",
    number: 204,
    title: "Reuse the Pittwire topic and category fetch",
    expectedResult: "Verify that reading both filters makes a single request.",
    setup:
      "Run uv sync --locked and uv run pytest tests/. Find the filter methods in pittapi/news.py and confirm whether the caching follow-up is still wanted.",
  },
  {
    repository: "PittAPI",
    number: 122,
    title: "Document the local docs build",
    expectedResult: "Show how to build and open the Sphinx landing page.",
    setup:
      "Run uv sync --locked and inspect docs/index.rst. The hosting issue has had an assignee, so confirm the local build scope on GitHub.",
  },
]

export function issuePath(issue: Example) {
  return `pittcsc/${issue.repository}/issues/${issue.number}`
}
