import { NextResponse } from "next/server"
import { buildSearchIndex, SearchResult } from "@/utils/search-index"

export const dynamic = "force-static"

const BASE_URL = "https://pittcs.wiki"

export async function GET() {
  const { results } = await buildSearchIndex()

  const guidesByCategory = new Map<string, SearchResult[]>()
  for (const item of results) {
    if (item.type !== "guide") continue
    const category = item.category || "General"
    const list = guidesByCategory.get(category) ?? []
    list.push(item)
    guidesByCategory.set(category, list)
  }

  const lines: string[] = [
    "# Pitt CS Wiki",
    "",
    "> Student-written Computer Science wiki at the University of Pittsburgh (PittCSC): course reviews, degree requirements, career guides, Zero to Offer, and technical skills.",
    "",
    "## Discovery & Search",
    `- [Sitemap](${BASE_URL}/sitemap.xml): Full XML sitemap of all guides and courses.`,
    `- [Agent Search Endpoint](${BASE_URL}/.well-known/search?q=example): Search wiki markdown chunks and courses by keyword.`,
    `- Raw Markdown: Append \`.md\` to any guide or course URL (for example, ${BASE_URL}/guides/career/job-success.md).`,
    `- [Course Explorer](${BASE_URL}/courses): Browse University of Pittsburgh CS/SCI courses, prerequisites, and syllabi.`,
    `- [Syllabi Library](${BASE_URL}/courses/syllabi): Collected Pitt CS course syllabi.`,
    "",
  ]

  const sortedCategories = Array.from(guidesByCategory.keys()).sort()
  for (const category of sortedCategories) {
    lines.push(`## ${category}`)
    const guides = (guidesByCategory.get(category) ?? []).sort((a, b) =>
      a.href.localeCompare(b.href)
    )
    for (const guide of guides) {
      const desc = guide.description ? `: ${guide.description}` : ""
      lines.push(`- [${guide.title}](${BASE_URL}${guide.href})${desc}`)
    }
    lines.push("")
  }

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  })
}
