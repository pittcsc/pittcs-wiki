import type { Metadata } from "next"
import Breadcrumb from "@/components/Breadcrumb"
import ContributionBoard from "./ContributionBoard"

export const metadata: Metadata = {
  title: "First Contributions | Pitt CS Wiki",
  description: "Find starter issues in the Pitt CS Wiki and PittAPI.",
}

export default function FirstContributionsPage() {
  return (
    <section className="mx-auto max-w-4xl px-4 pb-12">
      <Breadcrumb slug="guides/skills/csc-dev-lab/first-contributions" />
      <h1>First contributions</h1>
      <p className="mb-6 text-[var(--text-secondary)]">
        Find a starter issue in the Pitt CS Wiki or PittAPI. Confirm the scope
        on GitHub before starting work.
      </p>
      <ContributionBoard />
    </section>
  )
}
