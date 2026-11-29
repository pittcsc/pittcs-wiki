import { NextRequest } from "next/server"
import { serveMarkdownForPath } from "@/utils/markdown-export"

export async function GET(
  _request: NextRequest,
  { params }: { params: { slug: string[] } }
) {
  const rawPath = (params.slug || []).join("/")
  return serveMarkdownForPath(rawPath)
}
