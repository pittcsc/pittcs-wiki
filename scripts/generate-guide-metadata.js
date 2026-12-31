#!/usr/bin/env node

const { execFileSync } = require("child_process")
const fs = require("fs").promises
const path = require("path")
const matter = require("gray-matter")

const guidesDir = path.join(process.cwd(), "data/guides")
const outputDir = path.join(process.cwd(), "public")
const outputFile = path.join(outputDir, "guide-metadata.json")

/**
 * Count words in markdown content (excluding frontmatter)
 */
function countWords(markdown) {
  const endOfFrontmatter = markdown.indexOf("---", 3)
  const content =
    endOfFrontmatter > 0 ? markdown.substring(endOfFrontmatter + 3) : markdown

  // Remove markdown formatting
  const cleaned = content
    .replace(/```[\s\S]*?```/g, "") // code blocks
    .replace(/^#+\s+/gm, "") // headers
    .replace(/[*_~`\[\]()#]/g, "") // formatting
    .replace(/\n/g, " ") // newlines to spaces
    .trim()

  const words = cleaned.split(/\s+/).filter((w) => w.length > 0)
  return words.length
}

/**
 * Calculate reading time in minutes (200 words per minute)
 */
function calculateReadingTime(wordCount) {
  return Math.max(1, Math.ceil(wordCount / 200))
}

/**
 * Remove frontmatter from markdown content for comparison
 */
function removeFrontmatter(content) {
  const endOfFrontmatter = content.indexOf("---", 3)
  if (endOfFrontmatter > 0) {
    return content.substring(endOfFrontmatter + 3).trim()
  }
  return content.trim()
}

/**
 * Calculate change percentage between two file contents (line-by-line)
 * Returns a value between 0 and 100 representing the percentage of lines changed
 */
function calculateChangePercentage(originalContent, newContent) {
  // Remove frontmatter for comparison
  const original = removeFrontmatter(originalContent)
  const updated = removeFrontmatter(newContent)

  // Split into lines
  const originalLines = original
    .split("\n")
    .filter((line) => line.trim().length > 0)
  const updatedLines = updated
    .split("\n")
    .filter((line) => line.trim().length > 0)

  // If original is empty, any content is 100% change
  if (originalLines.length === 0) {
    return updatedLines.length > 0 ? 100 : 0
  }

  // Use a simple line-by-line comparison
  // Count how many lines from original are still present (allowing for some reordering)
  let matchingLines = 0
  const originalLineSet = new Set(
    originalLines.map((line) => line.trim().toLowerCase())
  )
  const updatedLineSet = new Set(
    updatedLines.map((line) => line.trim().toLowerCase())
  )

  // Count lines that appear in both
  for (const line of originalLineSet) {
    if (updatedLineSet.has(line)) {
      matchingLines++
    }
  }

  // Calculate percentage of lines that changed
  // Changed = (total original lines - matching lines) / total original lines
  const changedLines = originalLines.length - matchingLines
  const changePercentage = (changedLines / originalLines.length) * 100

  // Also account for new lines added
  const newLines = updatedLines.length - originalLines.length
  if (newLines > 0) {
    // Add new lines as additional change
    const additionalChange = (newLines / originalLines.length) * 100
    return Math.min(100, changePercentage + additionalChange)
  }

  return Math.min(100, changePercentage)
}

/**
 * Get all markdown files from guides directory recursively
 */
async function getGuideFiles(dirPath, arrayOfFiles = []) {
  try {
    const files = await fs.readdir(dirPath)

    for (const file of files) {
      const filePath = path.join(dirPath, file)
      const stat = await fs.stat(filePath)

      if (stat.isDirectory()) {
        arrayOfFiles = await getGuideFiles(filePath, arrayOfFiles)
      } else if (
        (file.endsWith(".md") || file.endsWith(".mdx")) &&
        file !== "index.md"
      ) {
        arrayOfFiles.push(filePath)
      }
    }
  } catch (error) {
    console.error(`Error reading directory ${dirPath}:`, error.message)
  }

  return arrayOfFiles
}

function runGit(args, input) {
  return execFileSync("git", args, { input, maxBuffer: Infinity })
}

/**
 * Path relative to the repository root, with the forward slashes git uses
 */
function toGitPath(filePath) {
  return path.relative(process.cwd(), filePath).split(path.sep).join("/")
}

/**
 * Commits (newest first) that touched each file, keyed by its current path.
 * Same result as running `git log --follow -- <file>` for every file, but one
 * git process reads the history once for all of them.
 */
function readHistories(gitPaths) {
  const histories = new Map(gitPaths.map((p) => [p, { all: [] }]))
  // The name each file had at the point in history reached so far
  const nameAtCommit = new Map(gitPaths.map((p) => [p, p]))

  // With -z every field is NUL-terminated; \x01 marks the start of a commit
  const output = runGit([
    "log",
    "--find-copies-harder", // --follow also follows copies of unchanged files
    "--name-status",
    "-z",
    "--format=%x01%H%x00%aI%x00%aN%x00%aE",
  ]).toString("utf-8")

  for (const record of output.split("\x01").slice(1)) {
    const [hash, date, author_name, author_email, ...changes] =
      record.split("\0")

    // Changed path -> previous path (the same unless renamed or copied)
    const previousNames = new Map()
    for (let i = 0; i < changes.length; ) {
      const status = changes[i].trim()
      if (status.startsWith("R") || status.startsWith("C")) {
        previousNames.set(changes[i + 2], changes[i + 1])
        i += 3
      } else if (status) {
        previousNames.set(changes[i + 1], changes[i + 1])
        i += 2
      } else {
        i++
      }
    }

    for (const gitPath of gitPaths) {
      const previousName = previousNames.get(nameAtCommit.get(gitPath))
      if (previousName === undefined) continue
      nameAtCommit.set(gitPath, previousName)
      histories.get(gitPath).all.push({ hash, date, author_name, author_email })
    }
  }

  return histories
}

/**
 * File contents for `<commit>:<path>` specs, read by a single git process.
 * Specs that do not exist (e.g. before a rename) are left out of the result.
 */
function readContents(specs) {
  const contents = new Map()
  if (specs.length === 0) return contents

  const output = runGit(["cat-file", "--batch"], specs.join("\n") + "\n")
  let offset = 0
  for (const spec of specs) {
    // Each entry is "<oid> blob <size>\n<content>\n" or "<spec> missing\n"
    const headerEnd = output.indexOf("\n", offset)
    const header = output.toString("utf-8", offset, headerEnd)
    offset = headerEnd + 1
    if (header.endsWith(" missing")) continue
    const size = Number(header.split(" ")[2])
    contents.set(spec, output.toString("utf-8", offset, offset + size))
    offset += size + 1
  }
  return contents
}

/**
 * Read everything getGitMetadata needs from git, for all guides at once
 */
function readGitHistory(guideFiles) {
  try {
    const histories = readHistories(guideFiles.map(toGitPath))
    const specs = [...histories].flatMap(([gitPath, { all }]) =>
      all.map((commit) => `${commit.hash}:${gitPath}`)
    )
    return { histories, contents: readContents(specs) }
  } catch (error) {
    console.warn("Error reading git history:", error.message)
    return { histories: new Map(), contents: new Map() }
  }
}

/**
 * Extract git metadata for a file with smart author attribution
 */
async function getGitMetadata(filePath, { histories, contents }) {
  try {
    const relativePath = toGitPath(filePath)

    // Get all commits for this file (newest first)
    const logs = histories.get(relativePath)

    if (!logs || logs.all.length === 0) {
      console.warn(`No git history found for ${relativePath}`)
      return {
        author: "Unknown",
        authorEmail: "",
        originalAuthor: "Unknown",
        originalAuthorEmail: "",
        updaters: [],
        updaterEmails: [],
        lastModified: new Date().toISOString(),
        created: new Date().toISOString(),
        commits: 0,
      }
    }

    const reversedCommits = logs.all.reverse() // Oldest first
    const firstCommit = reversedCommits[0]
    const lastCommit = logs.all[0] // Most recent

    // Get the original file content (from first commit)
    let originalContent = contents.get(`${firstCommit.hash}:${relativePath}`)
    if (originalContent === undefined) {
      originalContent = ""
      // If we can't get original content, try current file
      try {
        originalContent = await fs.readFile(filePath, "utf-8")
      } catch (e) {
        console.warn(`Could not read original content for ${relativePath}`)
      }
    }

    // Track original author and updaters
    let originalAuthor = firstCommit.author_name || "Unknown"
    let originalAuthorEmail = firstCommit.author_email || ""
    const updatersSet = new Set() // Use Set to deduplicate
    const updaterEmailsSet = new Set()

    // Process each commit to determine authorship
    let currentPrimaryAuthor = originalAuthor
    let currentPrimaryAuthorEmail = originalAuthorEmail
    let lastKnownContent = originalContent

    for (let i = 1; i < reversedCommits.length; i++) {
      const commit = reversedCommits[i]
      const commitAuthor = commit.author_name || "Unknown"
      const commitAuthorEmail = commit.author_email || ""

      // Skip if same author as primary (no need to check)
      if (commitAuthor === currentPrimaryAuthor) {
        continue
      }

      // Get file content at this commit
      const commitContent = contents.get(`${commit.hash}:${relativePath}`)
      if (commitContent === undefined) {
        // If we can't get commit content, skip this commit
        continue
      }

      // Calculate change percentage from the last known content
      const changePercentage = calculateChangePercentage(
        lastKnownContent,
        commitContent
      )

      // If ≥70% changed, this author becomes the new primary
      if (changePercentage >= 70) {
        currentPrimaryAuthor = commitAuthor
        currentPrimaryAuthorEmail = commitAuthorEmail
        // Reset updaters when a new primary author takes over
        updatersSet.clear()
        updaterEmailsSet.clear()
        lastKnownContent = commitContent
      } else {
        // <70% change, add to updaters (if different from primary)
        if (commitAuthor !== currentPrimaryAuthor) {
          updatersSet.add(commitAuthor)
          if (commitAuthorEmail) {
            updaterEmailsSet.add(commitAuthorEmail)
          }
        }
        lastKnownContent = commitContent
      }
    }

    // Final check: compare current file with last known content
    try {
      const currentContent = await fs.readFile(filePath, "utf-8")
      const finalChangePercentage = calculateChangePercentage(
        lastKnownContent,
        currentContent
      )

      // If current file differs significantly from last commit, check if we need to update
      if (finalChangePercentage >= 70) {
        // This would be uncommitted changes, but we'll use the last commit author
        // In practice, this handles the case where the file was modified but not committed
        // We'll stick with the tracked primary author
      }
    } catch (error) {
      // File might not exist or be readable, continue with what we have
    }

    return {
      author: currentPrimaryAuthor, // For backward compatibility
      authorEmail: currentPrimaryAuthorEmail,
      originalAuthor: currentPrimaryAuthor,
      originalAuthorEmail: currentPrimaryAuthorEmail,
      updaters: Array.from(updatersSet),
      updaterEmails: Array.from(updaterEmailsSet),
      lastModified: new Date(lastCommit.date).toISOString(),
      created: new Date(firstCommit.date).toISOString(),
      commits: logs.all.length,
    }
  } catch (error) {
    console.warn(`Error getting git metadata for ${filePath}:`, error.message)
    return {
      author: "Unknown",
      authorEmail: "",
      originalAuthor: "Unknown",
      originalAuthorEmail: "",
      updaters: [],
      updaterEmails: [],
      lastModified: new Date().toISOString(),
      created: new Date().toISOString(),
      commits: 0,
    }
  }
}

/**
 * Generate metadata for all guides
 */
async function generateMetadata() {
  try {
    console.log("🔍 Scanning guide files...")
    const guideFiles = await getGuideFiles(guidesDir)
    console.log(`Found ${guideFiles.length} guide files`)

    const gitHistory = readGitHistory(guideFiles)
    const metadata = {}

    for (const filePath of guideFiles) {
      const relativePath = path
        .relative(guidesDir, filePath)
        .replace(/\.(md|mdx)$/, "")
      const guideId = `guide-${relativePath}`

      try {
        const fileContent = await fs.readFile(filePath, "utf-8")
        const { data: frontmatter } = matter(fileContent)
        const wordCount = countWords(fileContent)
        const readingTime = calculateReadingTime(wordCount)
        const gitData = await getGitMetadata(filePath, gitHistory)

        metadata[guideId] = {
          path: relativePath,
          author: frontmatter.author || gitData.author,
          authorEmail: gitData.authorEmail,
          originalAuthor:
            frontmatter.author || gitData.originalAuthor || gitData.author,
          originalAuthorEmail:
            gitData.originalAuthorEmail || gitData.authorEmail,
          updaters: gitData.updaters || [],
          updaterEmails: gitData.updaterEmails || [],
          lastModified: gitData.lastModified,
          created: frontmatter.date || gitData.created,
          wordCount,
          readingTime,
          commits: gitData.commits,
        }

        console.log(
          `✓ ${relativePath} (${wordCount} words, ${readingTime} min read)`
        )
      } catch (error) {
        console.error(`✗ Error processing ${relativePath}:`, error.message)
      }
    }

    // Ensure output directory exists
    await fs.mkdir(outputDir, { recursive: true })

    // Write metadata file
    await fs.writeFile(outputFile, JSON.stringify(metadata, null, 2), "utf-8")

    console.log(`\n✅ Guide metadata generated: ${outputFile}`)
    console.log(`📊 Total guides processed: ${Object.keys(metadata).length}`)
  } catch (error) {
    console.error("❌ Error generating guide metadata:", error)
    process.exit(1)
  }
}

// Run the script
generateMetadata()
