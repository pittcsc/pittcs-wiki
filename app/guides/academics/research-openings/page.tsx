import type { Metadata } from "next"
import Breadcrumb from "@/components/Breadcrumb"
import ResearchBoard from "./ResearchBoard"

export const metadata: Metadata = {
  title: "Research Openings | Pitt CS Wiki",
  description: "Find Pitt labs that invite undergraduate researchers.",
}

export default function ResearchOpeningsPage() {
  return (
    <section className="mx-auto max-w-5xl px-4 pb-12">
      <Breadcrumb slug="guides/academics/research-openings" />
      <h1>Find a research lab</h1>
      <p className="mb-6 text-[var(--text-secondary)]">
        Explore Pitt computing and information labs that invite undergraduate
        researchers. Check with the lab for availability and terms.
      </p>
      <ResearchBoard />
    </section>
  )
}
