import path from "path"

/**
 * HTML of a guide's markdown body, rendered at build time by
 * scripts/guide-html-loader.js. `file` is relative to data/guides and includes
 * its extension. Null if the build has no such guide, e.g. when a URL's case
 * only matches on a case-insensitive disk.
 */
export async function loadGuideHtml(
  file: string
): Promise<{ article: string; folder: string } | null> {
  try {
    // webpackInclude: other files next to the guides must not break the build
    return await import(
      /* webpackInclude: /\.mdx?$/ */
      `@/data/guides/${path.posix.normalize(file)}?html`
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND")
      return null
    throw error
  }
}
