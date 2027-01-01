import path from "path"

export async function loadGuideHtml(
  file: string
): Promise<{ article: string; folder: string } | null> {
  try {
    // webpackInclude, because other files next to the guides would break the build
    return await import(
      /* webpackInclude: /\.mdx?$/ */
      `@/data/guides/${path.posix.normalize(file)}?html`
    )
  } catch (error) {
    // On a case-insensitive disk, a URL in the wrong case finds the file but not
    // the module.
    if ((error as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND")
      return null
    throw error
  }
}
