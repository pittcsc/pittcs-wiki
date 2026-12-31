import path from "path"
import { promises as fs } from "fs"
import { FileTitlesType } from "@/app/guides/[...path]/page"
import { getMDFrontMatter } from "@/utils/frontmatter-parser"

export const GetFolderInformation = async (curPath: string) => {
  // Validate path to prevent directory traversal attacks
  const safeBasePath = path.resolve(process.cwd(), "data/guides")
  const safePath = path.resolve(safeBasePath, curPath)
  if (!safePath.startsWith(safeBasePath + path.sep)) {
    throw new Error("Invalid path: directory traversal attempted")
  }

  // Get the names of the files and folders in this folder
  const folderContents = await fs.readdir(safePath)

  let fileInfo: string[] = []
  let folderInfo: string[] = []

  // Files end in either .md or .mdx, folders have no ending
  folderContents.forEach((item: string) => {
    if (!item.includes("md")) {
      // It's a file
      folderInfo.push(item)
    } else {
      // It's a folder
      if (item !== "index.md") {
        fileInfo.push(item)
      }
    }
  })

  const readTitle = async (
    name: string,
    relativePath: string
  ): Promise<FileTitlesType | null> => {
    const filePath = path.resolve(safePath, relativePath)
    // Ensure file is within the allowed directory
    if (!filePath.startsWith(safeBasePath + path.sep)) {
      return null // Skip files outside the allowed directory
    }
    const frontMatter = getMDFrontMatter(await fs.readFile(filePath, "utf-8"))
    return {
      title: frontMatter.title,
      href: `/guides/${curPath}/${name}`,
      order: frontMatter.order,
    }
  }

  // Read together, since each sequential read waits several event loop turns.
  // Promise.all keeps the order: files first, then folders by their index.md.
  const fileTitles = await Promise.all([
    ...fileInfo.map((name) => readTitle(name, name)),
    ...folderInfo.map((name) => readTitle(name, `${name}/index.md`)),
  ])

  return fileTitles.filter((item): item is FileTitlesType => item !== null)
}
