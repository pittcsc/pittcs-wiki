"use client"

import { useEffect, useState } from "react"
import nominationsFile from "@/data/first-contribution-nominations.json"
import {
  examples,
  issuePath,
  repositories,
  type Example,
  type Nomination,
  type Repository,
} from "./issues"

type GitHubStatus = { state: "open" | "closed"; assigned: boolean }
type Statuses = Record<string, GitHubStatus | null>
const nominations: Nomination[] = nominationsFile
const repositoryNames = Object.keys(repositories) as Repository[]
const sources = Array.from(
  new Set([...examples, ...nominations].map(issuePath))
)

async function statusAt(
  path: string,
  signal: AbortSignal
): Promise<GitHubStatus | null> {
  try {
    const response = await fetch(`https://api.github.com/repos/${path}`, {
      headers: { Accept: "application/vnd.github+json" },
      signal,
    })
    if (!response.ok) return null
    const { state, assignees, pull_request } = await response.json()
    if (pull_request || (state !== "open" && state !== "closed")) return null
    return { state, assigned: Array.isArray(assignees) && assignees.length > 0 }
  } catch {
    return null
  }
}

function describeStatus(status: GitHubStatus | null | undefined) {
  if (status === undefined) return "Checking GitHub"
  if (status === null) return "GitHub status unavailable"
  if (status.state === "closed") return "Closed on GitHub"
  return status.assigned ? "Open on GitHub · Assigned" : "Open on GitHub"
}

function IssueRow({
  issue,
  statuses,
  children,
}: {
  issue: Example
  statuses: Statuses
  children?: React.ReactNode
}) {
  const path = issuePath(issue)
  return (
    <li className="border-b border-[var(--border-color)] last:border-b-0">
      <details>
        <summary className="cursor-pointer px-4 py-3 hover:bg-[var(--bg-tertiary)]">
          <span className="text-sm text-[var(--text-tertiary)]">
            {repositories[issue.repository]} · #{issue.number} ·{" "}
            {describeStatus(statuses[path])}
          </span>
          <span className="block font-semibold">{issue.title}</span>
          <span className="block text-sm text-[var(--text-secondary)]">
            {issue.expectedResult}
          </span>
        </summary>
        <div className="border-t border-[var(--border-color)] px-4 py-3 text-sm">
          <p>
            <strong>Setup</strong> {issue.setup}
          </p>
          {children}
          <p className="mt-2">
            <a href={`https://github.com/${path}`}>View issue on GitHub</a>
          </p>
        </div>
      </details>
    </li>
  )
}

const listClass =
  "overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]"

export default function ContributionBoard() {
  const [selected, setSelected] = useState<Repository | "">("")
  const [statuses, setStatuses] = useState<Statuses>({})

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 6000)
    let mounted = true

    Promise.all(
      sources.map(
        async (path) => [path, await statusAt(path, controller.signal)] as const
      )
    )
      .then((entries) => {
        if (mounted) setStatuses(Object.fromEntries(entries))
      })
      .finally(() => window.clearTimeout(timeout))

    return () => {
      mounted = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [])

  const inRepository = (issue: Example) =>
    !selected || issue.repository === selected
  const available = nominations.filter((issue) => {
    return inRepository(issue) && statuses[issuePath(issue)]?.state !== "closed"
  })

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <fieldset className="filter-group">
          <legend className="sr-only">Filter by repository</legend>
          <div className="flex flex-wrap gap-1">
            {(["", ...repositoryNames] as const).map((repository) => (
              <button
                key={repository}
                className={`pill-button ${selected === repository ? "active" : ""}`}
                type="button"
                aria-pressed={selected === repository}
                onClick={() => setSelected(repository)}
              >
                {repository ? repositories[repository] : "All issues"}
              </button>
            ))}
          </div>
        </fieldset>
        <a href="#nominate">Nominate an issue</a>
      </div>

      {available.length > 0 && (
        <section className="mb-6" aria-labelledby="confirmed-issues">
          <h2 id="confirmed-issues" className="mb-2 text-xl font-bold">
            Confirmed nominations
          </h2>
          <ul className={listClass}>
            {available.map((issue) => (
              <IssueRow
                key={issuePath(issue)}
                issue={issue}
                statuses={statuses}
              >
                <p className="mt-2">
                  Ask{" "}
                  <a href={`https://github.com/${issue.contact}`}>
                    @{issue.contact}
                  </a>{" "}
                  for help.{" "}
                  <a href={issue.nominationUrl}>View the public nomination</a>
                </p>
              </IssueRow>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="example-issues">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="example-issues" className="text-xl font-bold">
            Example issues
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Example contact <strong>Shreyash</strong>
          </p>
        </div>
        <ul className={listClass}>
          {examples.filter(inRepository).map((issue) => (
            <IssueRow
              key={issuePath(issue)}
              issue={issue}
              statuses={statuses}
            />
          ))}
        </ul>
      </section>

      <section className="mt-6" aria-labelledby="repository-setup">
        <h2 id="repository-setup" className="mb-2 text-xl font-bold">
          Repository setup
        </h2>
        <ul className="list-disc pl-5">
          {repositoryNames.map((repository) => (
            <li key={repository}>
              <a href={`https://github.com/pittcsc/${repository}#readme`}>
                {repositories[repository]} setup
              </a>
              {" · "}
              <a href={`https://github.com/pittcsc/${repository}/contribute`}>
                Beginner-friendly issues
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6" aria-labelledby="nominate">
        <h2 id="nominate" className="mb-2 text-xl font-bold">
          Nominate an issue
        </h2>
        <p>
          Maintainers can nominate open issues with concrete setup steps, an
          expected result, and a contact who has agreed to help.
        </p>
        <a href="https://github.com/pittcsc/pittcs-wiki/blob/main/docs/first-contributions.md">
          Nomination instructions
        </a>
      </section>
    </>
  )
}
