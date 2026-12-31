import { NextRequest, NextResponse } from "next/server"
import { promises as fs } from "fs"
import path from "path"
import { CourseInfoData } from "@/data/CourseInfoData"
import { CoreCoursesData } from "@/data/CoreCoursesData"
import { getMDFrontMatter } from "@/utils/frontmatter-parser"

const BASE_URL = "https://pittcs.wiki"
const MAX_CHUNK_CHARS = 1200

type SearchChunkResult = {
  title: string
  url: string
  type: "guide" | "course"
  section?: string
  markdown: string
  score: number
}

async function listGuideFiles(dirPath: string): Promise<string[]> {
  const out: string[] = []
  const entries = await fs.readdir(dirPath, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name)
    if (entry.isDirectory()) {
      out.push(...(await listGuideFiles(fullPath)))
    } else if (entry.name.endsWith(".md") || entry.name.endsWith(".mdx")) {
      out.push(fullPath)
    }
  }
  return out
}

function splitMarkdownIntoChunks(
  rawContent: string
): { section: string; markdown: string }[] {
  const endOfFrontmatter = rawContent.indexOf("---", 3)
  const body =
    endOfFrontmatter !== -1
      ? rawContent.slice(endOfFrontmatter + 3).trim()
      : rawContent.trim()

  const lines = body.split("\n")
  const chunks: { section: string; markdown: string }[] = []
  let currentSection = "Overview"
  let buffer: string[] = []

  const flush = () => {
    const text = buffer.join("\n").trim()
    if (text) {
      chunks.push({
        section: currentSection,
        markdown:
          text.length > MAX_CHUNK_CHARS
            ? text.slice(0, MAX_CHUNK_CHARS).trimEnd() + "..."
            : text,
      })
    }
    buffer = []
  }

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)/)
    if (headingMatch) {
      flush()
      currentSection = headingMatch[1].trim()
      buffer.push(line)
    } else {
      buffer.push(line)
    }
  }
  flush()

  return chunks
}

// Text is lowercased once, when the index is built, not on every query.
type IndexedGuide = {
  title: string
  url: string
  titleLower: string
  relLower: string
  tagsLower: string
  chunks: {
    section: string
    markdown: string
    sectionLower: string
    markdownLower: string
  }[]
}

async function loadGuides(): Promise<{
  guides: IndexedGuide[]
  complete: boolean
}> {
  const guides: IndexedGuide[] = []
  try {
    const guidesDir = path.join(process.cwd(), "data/guides")
    const files = await listGuideFiles(guidesDir)

    for (const filePath of files) {
      const raw = await fs.readFile(filePath, "utf-8")
      const fm = getMDFrontMatter(raw)
      const rel = path
        .relative(guidesDir, filePath)
        .replace(/\\/g, "/")
        .replace(/\.(md|mdx)$/, "")
        .replace(/(^|\/)index$/, "")
        .replace(/\/$/, "")
      const title = fm.title || "Untitled Guide"

      guides.push({
        title,
        url: `${BASE_URL}${rel ? `/guides/${rel}` : "/guides"}`,
        titleLower: title.toLowerCase(),
        relLower: rel.toLowerCase(),
        tagsLower: (fm.search_tags || []).join(" ").toLowerCase(),
        chunks: splitMarkdownIntoChunks(raw).map((chunk) => ({
          ...chunk,
          sectionLower: chunk.section.toLowerCase(),
          markdownLower: chunk.markdown.toLowerCase(),
        })),
      })
    }
    return { guides, complete: true }
  } catch (error) {
    console.error("Error searching guides:", error)
    return { guides, complete: false }
  }
}

let cachedGuides: ReturnType<typeof loadGuides> | null = null

// Guides only change at deploy, so production reads them once per process.
// `next dev` reads them every time so that edits show up, and a failed read is
// retried on the next query instead of being cached.
async function getGuides(): Promise<IndexedGuide[]> {
  if (process.env.NODE_ENV !== "production") return (await loadGuides()).guides
  cachedGuides ??= loadGuides()
  const { guides, complete } = await cachedGuides
  if (!complete) cachedGuides = null
  return guides
}

function scoreText(terms: string[], lowerText: string, weight: number): number {
  let score = 0
  for (const term of terms) {
    if (lowerText.includes(term)) {
      score += weight
    }
  }
  return score
}

async function runSearch(
  query: string,
  limit: number
): Promise<SearchChunkResult[]> {
  const normalized = query.trim().toLowerCase()
  const terms = normalized.split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []

  const matches: SearchChunkResult[] = []

  // Search guide markdown chunks
  for (const guide of await getGuides()) {
    const titleScore =
      scoreText(terms, guide.titleLower, 5) +
      scoreText(terms, guide.relLower, 3) +
      scoreText(terms, guide.tagsLower, 3)

    let bestChunk: IndexedGuide["chunks"][number] | null = null
    let bestScore = 0

    for (const chunk of guide.chunks) {
      const chunkScore =
        titleScore +
        scoreText(terms, chunk.sectionLower, 4) +
        scoreText(terms, chunk.markdownLower, 2)
      if (chunkScore > bestScore) {
        bestChunk = chunk
        bestScore = chunkScore
      }
    }

    if (bestChunk) {
      matches.push({
        title: guide.title,
        url: guide.url,
        type: "guide",
        section: bestChunk.section,
        markdown: bestChunk.markdown,
        score: bestScore,
      })
    }
  }

  // Search courses
  for (const course of CourseInfoData.courses) {
    const courseNumber = parseInt(course.id.replace(/\D/g, ""), 10).toString()
    const core = CoreCoursesData[courseNumber]
    const coreMatches =
      core && core.code.replace(/\s/g, "").toUpperCase() === course.id
    const title = coreMatches ? core.title : course.title
    const description = coreMatches ? core.description : course.description

    const score =
      scoreText(terms, course.id.toLowerCase(), 6) +
      scoreText(terms, title.toLowerCase(), 5) +
      scoreText(terms, description.toLowerCase(), 2)

    if (score > 0) {
      matches.push({
        title: `${course.id} - ${title}`,
        url: `${BASE_URL}/courses/${course.id}`,
        type: "course",
        markdown: `### ${course.id}: ${title}\n\n${description}`,
        score,
      })
    }
  }

  matches.sort((a, b) => b.score - a.score)
  return matches.slice(0, limit)
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const query = searchParams.get("q") || searchParams.get("query") || ""
  const rawLimit = Number(searchParams.get("limit") || "10")
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), 25)
    : 10

  if (!query.trim()) {
    return NextResponse.json(
      {
        error:
          "Missing required query parameter 'q'. Example: /.well-known/search?q=zero+to+offer",
      },
      { status: 400 }
    )
  }

  const results = await runSearch(query, limit)
  return NextResponse.json(
    { query: query.trim(), count: results.length, results },
    {
      headers: {
        "Cache-Control": "public, max-age=3600",
      },
    }
  )
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const query =
      typeof body?.query === "string"
        ? body.query
        : typeof body?.q === "string"
          ? body.q
          : ""
    const rawLimit = Number(body?.limit ?? 10)
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), 25)
      : 10

    if (!query.trim()) {
      return NextResponse.json(
        { error: "Missing required 'query' field in JSON body." },
        { status: 400 }
      )
    }

    const results = await runSearch(query, limit)
    return NextResponse.json({
      query: query.trim(),
      count: results.length,
      results,
    })
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
  }
}
