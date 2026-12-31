import path from "path"

/**
 * HTML of a guide's markdown body, rendered at build time by
 * scripts/guide-html-loader.js. `file` is relative to data/guides and includes
 * its extension. Rejects if the guide did not exist at build time.
 */
export async function loadGuideHtml(
  file: string
): Promise<{ article: string; folder: string }> {
  return import(`@/data/guides/${path.posix.normalize(file)}?html`)
}
