import { NextRequest, NextResponse } from "next/server"
import { promises as fs } from "fs"
import path from "path"
import { CourseInfoData } from "@/data/CourseInfoData"
import { CoreCoursesData } from "@/data/CoreCoursesData"
import { getMDFrontMatter } from "@/utils/frontmatter-parser"

const BASE_URL = "https://pittcs.wiki"
const GUIDES_DIR = path.resolve(process.cwd(), "data/guides")
const CATEGORY_PREFIXES = new Set([
  "academics",
  "career",
  "skills",
  "zero-to-offer",
])

function stripFrontmatterAndEnsureTitle(raw: string, title?: string): string {
  let body = raw
  if (raw.startsWith("---")) {
    const end = raw.indexOf("---", 3)
    if (end !== -1) {
      body = raw.slice(end + 3).trimStart()
    }
  }
  if (title && !body.trimStart().startsWith("# ")) {
    return `# ${title}\n\n${body.trimEnd()}\n`
  }
  return `${body.trimEnd()}\n`
}

async function resolveGuideMarkdown(relPath: string): Promise<string | null> {
  const clean = relPath.replace(/^\/+|\/+$/g, "")
  const candidates = clean
    ? [
        path.resolve(GUIDES_DIR, `${clean}.md`),
        path.resolve(GUIDES_DIR, `${clean}.mdx`),
        path.resolve(GUIDES_DIR, clean, "index.md"),
      ]
    : [path.resolve(GUIDES_DIR, "index.md")]

  for (const candidate of candidates) {
    if (
      candidate !== path.resolve(GUIDES_DIR, "index.md") &&
      !candidate.startsWith(GUIDES_DIR + path.sep)
    ) {
      continue
    }
    try {
      const stat = await fs.stat(candidate)
      if (stat.isFile()) {
        const raw = await fs.readFile(candidate, "utf-8")
        const fm = getMDFrontMatter(raw)
        return stripFrontmatterAndEnsureTitle(raw, fm.title)
      }
    } catch {
      // try next candidate
    }
  }
  return null
}

function resolveCourseMarkdown(courseId: string): string | null {
  const normalizedId = courseId.toUpperCase()
  const course = CourseInfoData.courses.find(
    (c) => c.id.toUpperCase() === normalizedId
  )
  if (!course) return null

  const courseNumber = parseInt(course.id.replace(/\D/g, ""), 10).toString()
  const core = CoreCoursesData[courseNumber]
  const coreMatches =
    core && core.code.replace(/\s/g, "").toUpperCase() === course.id

  const title = coreMatches ? core.title : course.title
  const description = coreMatches ? core.description : course.description

  const lines = [
    `# ${course.id}: ${title}`,
    "",
    `Source: ${BASE_URL}/courses/${course.id}`,
    "",
    description,
    "",
  ]
  if (course.credits) {
    lines.push(`**Credits:** ${course.credits}`)
  }
  if (course.requirements && Object.keys(course.requirements).length > 0) {
    lines.push(
      `**Prerequisites / Requirements:** ${JSON.stringify(course.requirements)}`
    )
  }
  lines.push("")
  return lines.join("\n")
}

function markdownResponse(content: string) {
  return new NextResponse(content, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  })
}

export async function GET(request: NextRequest) {
  const { pathname, searchParams } = new URL(request.url)
  const rawPath = (
    searchParams.get("path") ||
    request.headers.get("x-wiki-md-path") ||
    (pathname !== "/api/markdown" ? pathname : "/")
  ).trim()
  const cleanPath = rawPath.replace(/\.md$/i, "").replace(/^\/+|\/+$/g, "")

  if (!cleanPath || cleanPath === "index") {
    return markdownResponse(
      `# Pitt CS Wiki\n\nStudent-written Computer Science wiki at the University of Pittsburgh (PittCSC).\n\n- [llms.txt](${BASE_URL}/llms.txt)\n- [Sitemap](${BASE_URL}/sitemap.xml)\n- [Course Explorer](${BASE_URL}/courses.md)\n- [Guides](${BASE_URL}/guides.md)\n`
    )
  }

  const segments = cleanPath.split("/")
  const first = segments[0]

  // /guides or /guides/...
  if (first === "guides") {
    const md = await resolveGuideMarkdown(segments.slice(1).join("/"))
    if (md) return markdownResponse(md)
  }

  // Category aliases: /academics/..., /career/..., /skills/..., /zero-to-offer/...
  if (CATEGORY_PREFIXES.has(first)) {
    const md = await resolveGuideMarkdown(cleanPath)
    if (md) return markdownResponse(md)
  }

  // /courses or /courses/<id>
  if (first === "courses") {
    if (segments.length === 1) {
      const list = CourseInfoData.courses
        .slice(0, 200)
        .map((c) => `- [${c.id}](${BASE_URL}/courses/${c.id}.md): ${c.title}`)
        .join("\n")
      return markdownResponse(`# Pitt CS Courses\n\n${list}\n`)
    }
    if (segments.length === 2) {
      const md = resolveCourseMarkdown(segments[1])
      if (md) return markdownResponse(md)
    }
  }

  return NextResponse.json(
    { error: `No markdown available for path '/${cleanPath}'.` },
    { status: 404 }
  )
}
