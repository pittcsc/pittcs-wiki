import { NextRequest } from "next/server"
import { serveMarkdownForPath } from "@/utils/markdown-export"

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const rawPath = searchParams.get("path") || "/"
  return serveMarkdownForPath(rawPath)
}
