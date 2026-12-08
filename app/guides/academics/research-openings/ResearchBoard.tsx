"use client"

import { useEffect, useState } from "react"
import seed from "@/data/research-openings.json"

const directory =
  "https://www.sci.pitt.edu/research/undergraduate-research-opportunities"
const snapshotUrl =
  "https://raw.githubusercontent.com/pittcsc/pittcs-wiki/research-openings-data/snapshot.json"

type Listing = {
  name: string
  faculty: string
  department: string
  description: string
  topics: string[]
  funding: { kind: string; label: string }[]
  deadline: { kind: string; date?: string; label?: string } | null
  application: string
  applyUrl?: string | null
  source: string
}
type Snapshot = {
  directoryUpdatedAt: string | null
  directoryCheckedAt: string
  opportunities: Listing[]
}

const dateLabel = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
})

const campusDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

const inputClass =
  "block w-full rounded-md border border-[var(--text-tertiary)] bg-[var(--bg-primary)] px-3 py-2"

function dateAtPitt() {
  const parts = campusDate.formatToParts(new Date())
  const year = parts.find((part) => part.type === "year")?.value
  const month = parts.find((part) => part.type === "month")?.value
  const day = parts.find((part) => part.type === "day")?.value
  return `${year}-${month}-${day}`
}

function dateLabelFor(date: string) {
  return dateLabel.format(new Date(date))
}

function deadlineLabel(listing: Listing, today: string) {
  if (listing.deadline?.kind === "rolling") return "Ongoing inquiries"
  const date = listing.deadline?.date
  if (!date) return "No date listed"
  return date < today ? `Passed · ${dateLabelFor(date)}` : dateLabelFor(date)
}

function isSnapshot(value: Snapshot): boolean {
  return (
    typeof value?.directoryCheckedAt === "string" &&
    Number.isFinite(Date.parse(value.directoryCheckedAt)) &&
    (!value.directoryUpdatedAt ||
      Number.isFinite(Date.parse(value.directoryUpdatedAt))) &&
    Array.isArray(value.opportunities) &&
    value.opportunities.length > 0 &&
    value.opportunities.every(
      (listing) =>
        typeof listing?.name === "string" &&
        typeof listing.faculty === "string" &&
        typeof listing.department === "string" &&
        typeof listing.description === "string" &&
        typeof listing.application === "string" &&
        Array.isArray(listing.topics) &&
        listing.topics.every((topic) => typeof topic === "string") &&
        Array.isArray(listing.funding) &&
        listing.funding.every(
          (term) =>
            typeof term?.kind === "string" && typeof term.label === "string"
        ) &&
        typeof listing.source === "string" &&
        listing.source.startsWith("https://") &&
        (!listing.applyUrl ||
          (typeof listing.applyUrl === "string" &&
            listing.applyUrl.startsWith("https://"))) &&
        (!listing.deadline?.date ||
          Number.isFinite(Date.parse(listing.deadline.date)))
    )
  )
}

export default function ResearchBoard() {
  const [snapshot, setSnapshot] = useState<Snapshot>(seed)
  const [query, setQuery] = useState("")
  const [funding, setFunding] = useState("")
  const [deadline, setDeadline] = useState("")
  const [savedCopy, setSavedCopy] = useState(true)
  const [today, setToday] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    setToday(dateAtPitt())
    fetch(snapshotUrl, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (
          data &&
          isSnapshot(data) &&
          data.directoryCheckedAt >= seed.directoryCheckedAt
        ) {
          setSnapshot(data)
          setSavedCopy(false)
        }
      })
      .catch(() => {
        // The bundled snapshot stays available when the data branch is unreachable.
      })
    return () => controller.abort()
  }, [])

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = snapshot.opportunities.filter((listing) => {
    const searchable = [
      listing.name,
      listing.faculty,
      listing.department,
      listing.description,
      ...listing.topics,
    ]
      .join(" ")
      .toLowerCase()
    const deadlineKind = listing.deadline?.kind || "unknown"
    if (funding === "unknown" && listing.funding.length) return false
    if (
      funding &&
      funding !== "unknown" &&
      !listing.funding.some((term) => term.kind === funding)
    )
      return false
    if (deadline && deadlineKind !== deadline) return false
    if (
      deadline === "upcoming" &&
      listing.deadline?.date &&
      listing.deadline.date < today
    )
      return false
    return terms.every((term) => searchable.includes(term))
  })
  const stale =
    today &&
    Date.parse(today) - Date.parse(snapshot.directoryCheckedAt) > 3 * 86400000

  return (
    <>
      <form
        role="search"
        aria-label="Filter research openings"
        className="grid gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto] lg:items-end"
        onSubmit={(event) => event.preventDefault()}
        onReset={() => {
          setQuery("")
          setFunding("")
          setDeadline("")
        }}
      >
        <label className="sm:col-span-2 lg:col-span-1">
          Search
          <input
            className={inputClass}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Lab, professor, or topic"
          />
        </label>
        <label>
          Pay or credit
          <select
            className={inputClass}
            value={funding}
            onChange={(event) => setFunding(event.target.value)}
          >
            <option value="">Any</option>
            <option value="paid">Paid</option>
            <option value="credit">For credit</option>
            <option value="volunteer">Volunteer</option>
            <option value="unknown">Terms unspecified</option>
          </select>
        </label>
        <label>
          Deadline
          <select
            className={inputClass}
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          >
            <option value="">Any</option>
            <option value="upcoming">Upcoming deadline</option>
            <option value="rolling">Ongoing inquiries</option>
            <option value="unknown">No date listed</option>
          </select>
        </label>
        <button className={inputClass} type="reset">
          Clear filters
        </button>
      </form>

      <div className="my-5 flex flex-wrap justify-between gap-2 text-sm text-[var(--text-secondary)]">
        <p role="status">
          {matches.length} of {snapshot.opportunities.length} listings
        </p>
        <p>
          Sources checked{" "}
          <time dateTime={snapshot.directoryCheckedAt}>
            {dateLabelFor(snapshot.directoryCheckedAt)}
          </time>
          {stale
            ? " · Refresh delayed"
            : savedCopy
              ? " · Saved snapshot"
              : " · Refreshes daily"}
        </p>
      </div>

      {matches.length === 0 && <p>No listings match your filters.</p>}
      <ul className="grid gap-4 md:grid-cols-2">
        {matches.map((listing) => (
          <li key={listing.source}>
            <article className="h-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
              <h2 className="text-xl font-bold">{listing.name}</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {listing.faculty} · {listing.department}
              </p>
              <p className="my-3">{listing.description}</p>
              <dl className="my-3 grid grid-cols-2 gap-3 border-y border-[var(--border-color)] py-2 text-sm">
                <div>
                  <dt className="font-semibold">Deadline</dt>
                  <dd>{deadlineLabel(listing, today)}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Pay or credit</dt>
                  <dd>
                    {listing.funding.map(({ label }) => label).join(", ") ||
                      "Terms unspecified"}
                  </dd>
                </div>
              </dl>
              <p className="mb-2 text-sm">{listing.application}</p>
              <div className="flex flex-wrap gap-3 text-sm">
                {listing.applyUrl && (
                  <a href={listing.applyUrl}>Application form</a>
                )}
                <a href={listing.source}>View source</a>
              </div>
            </article>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-sm">
        <a href={directory}>Pitt SCI research directory</a>
        {snapshot.directoryUpdatedAt && (
          <>
            {" "}
            · Directory updated{" "}
            <time dateTime={snapshot.directoryUpdatedAt}>
              {dateLabelFor(snapshot.directoryUpdatedAt)}
            </time>
          </>
        )}
      </p>
    </>
  )
}
