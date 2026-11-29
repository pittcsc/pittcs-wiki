import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { CourseInfoData } from "@/data/CourseInfoData"

// Pretty inefficient algorithm to check if the id is in the courses list
const checkIfValidPage = (id: string) => {
  for (let currentCourse of CourseInfoData.courses) {
    if (currentCourse.id === id) {
      return true
    }
  }
  return false
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname.endsWith(".md")) {
    const clean = pathname.slice(0, -3)
    if (clean.startsWith("/courses/")) {
      const slug = clean.split("/")[2]
      if (slug && !checkIfValidPage(slug)) {
        return NextResponse.rewrite(new URL("/404", request.url))
      }
    }
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set("x-wiki-md-path", clean)
    const url = request.nextUrl.clone()
    url.pathname = "/api/markdown"
    url.search = `?path=${encodeURIComponent(clean)}`
    return NextResponse.rewrite(url, {
      request: {
        headers: requestHeaders,
      },
    })
  }

  // Check that a class page we route to is valid
  if (pathname.startsWith("/courses/")) {
    const slug = pathname.split("/")[2]
    if (!checkIfValidPage(slug)) {
      return NextResponse.rewrite(new URL("/404", request.url))
    }
  }
}

// See "Matching Paths" below to learn more
export const config = {
  matcher: ["/courses/:path*", "/:path*.md"],
}
