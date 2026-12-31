const path = require("path")

// Webpack loader for `import("...md?html")`: renders a guide's markdown to HTML
// at build time, so requests (cold starts included) never run the markdown
// pipeline. The guide pages insert the result where they used to render
// <Markdown>. In `next dev`, webpack re-runs this when a guide is edited.
module.exports = function guideHtmlLoader(source) {
  const callback = this.async()
  // Re-render cached guides when the markdown packages are upgraded.
  this.addDependency(path.resolve(__dirname, "../package-lock.json"))
  render(source, this.resourcePath.endsWith("index.md")).then((html) => {
    callback(
      null,
      `export const article = ${JSON.stringify(html.article)}\n` +
        `export const folder = ${JSON.stringify(html.folder)}`
    )
  }, callback)
}

async function render(source, isIndex) {
  // These packages are ES modules, so they cannot be require()d here.
  const [
    { createElement },
    { renderToStaticMarkup },
    { default: Markdown },
    { default: remarkGfm },
    { default: rehypeRaw },
    { default: rehypeSlug },
  ] = await Promise.all([
    import("react"),
    import("react-dom/server"),
    import("react-markdown"),
    import("remark-gfm"),
    import("rehype-raw"),
    import("rehype-slug"),
  ])
  const toHtml = (markdown, plugins) =>
    renderToStaticMarkup(createElement(Markdown, plugins, markdown))

  // Where the closing "---" starts, or -1 if the guide has no frontmatter
  const frontmatterEnd = source.startsWith("---")
    ? source.indexOf("---", 2)
    : -1
  const hasFrontmatter = frontmatterEnd !== -1
  return {
    // The guide's own page. Starts at the closing "---", which Markdown turns into
    // the line between the guide's header and its text.
    article: toHtml(
      hasFrontmatter ? source.slice(frontmatterEnd, -1) : source,
      {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [rehypeRaw, rehypeSlug],
      }
    ),
    // The introduction above a folder's guide cards (index.md only)
    folder: isIndex
      ? toHtml(hasFrontmatter ? source.slice(frontmatterEnd + 3, -1) : source, {
          rehypePlugins: [rehypeRaw],
        })
      : "",
  }
}
