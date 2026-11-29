import type { MetadataRoute } from "next"
import { CourseInfoData } from "@/data/CourseInfoData"
import { promises as fs } from "fs"
import path from "path"

const BASE_URL = "https://pittcs.wiki"

const STATIC_ROUTES = [
  "",
  "/academics",
  "/career",
  "/courses",
  "/courses/syllabi",
  "/guides",
  "/skills",
  "/zero-to-offer",
  "/about",
  "/sitemap",
  "/feedback",
]

async function getGuideRoutes(
  dirPath: string,
  baseDir: string
): Promise<string[]> {
  const routes: string[] = []
  const entries = await fs.readdir(dirPath, { withFileTypes: true })

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name)
    if (entry.isDirectory()) {
      routes.push(...(await getGuideRoutes(fullPath, baseDir)))
    } else if (entry.name.endsWith(".md") || entry.name.endsWith(".mdx")) {
      const rel = path
        .relative(baseDir, fullPath)
        .replace(/\\/g, "/")
        .replace(/\.(md|mdx)$/, "")
        .replace(/(^|\/)index$/, "")
        .replace(/\/$/, "")

      if (rel) {
        routes.push(`/guides/${rel}`)
      }
    }
  }

  return routes
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${BASE_URL}${route}`,
    lastModified: now,
    changeFrequency: route === "" ? "weekly" : "monthly",
    priority: route === "" ? 1.0 : 0.8,
  }))

  let guideEntries: MetadataRoute.Sitemap = []
  try {
    const guidesDir = path.join(process.cwd(), "data/guides")
    const guideRoutes = await getGuideRoutes(guidesDir, guidesDir)
    guideEntries = guideRoutes.sort().map((route) => ({
      url: `${BASE_URL}${route}`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    }))
  } catch (error) {
    console.error("Error generating guide sitemap entries:", error)
  }

  const courseEntries: MetadataRoute.Sitemap = CourseInfoData.courses.map(
    (course) => ({
      url: `${BASE_URL}/courses/${course.id}`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.6,
    })
  )

  return [...staticEntries, ...guideEntries, ...courseEntries]
}
