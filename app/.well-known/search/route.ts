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

function scoreText(terms: string[], text: string, weight: number): number {
  const lower = text.toLowerCase()
  let score = 0
  for (const term of terms) {
    if (lower.includes(term)) {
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

      const href = rel ? `/guides/${rel}` : "/guides"
      const title = fm.title || "Untitled Guide"
      const titleScore =
        scoreText(terms, title, 5) +
        scoreText(terms, rel, 3) +
        scoreText(terms, (fm.search_tags || []).join(" "), 3)

      const chunks = splitMarkdownIntoChunks(raw)
      let bestChunk: {
        section: string
        markdown: string
        score: number
      } | null = null

      for (const chunk of chunks) {
        const chunkScore =
          titleScore +
          scoreText(terms, chunk.section, 4) +
          scoreText(terms, chunk.markdown, 2)
        if (chunkScore > 0 && (!bestChunk || chunkScore > bestChunk.score)) {
          bestChunk = { ...chunk, score: chunkScore }
        }
      }

      if (bestChunk) {
        matches.push({
          title,
          url: `${BASE_URL}${href}`,
          type: "guide",
          section: bestChunk.section,
          markdown: bestChunk.markdown,
          score: bestChunk.score,
        })
      }
    }
  } catch (error) {
    console.error("Error searching guides:", error)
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
      scoreText(terms, course.id, 6) +
      scoreText(terms, title, 5) +
      scoreText(terms, description, 2)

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
