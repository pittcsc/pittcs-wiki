const path = require("path")

// Guides only change at deploy, so rendering them at build time spares every
// request, cold starts included, the markdown pipeline.
module.exports = function guideHtmlLoader(source) {
  const callback = this.async()
  // Otherwise webpack's cache keeps the old HTML when a markdown package is upgraded.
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

  const frontmatterEnd = source.startsWith("---")
    ? source.indexOf("---", 2)
    : -1
  const hasFrontmatter = frontmatterEnd !== -1
  return {
    // The closing "---" is kept on purpose: Markdown turns it into the line
    // between the guide's header and its text.
    article: toHtml(
      hasFrontmatter ? source.slice(frontmatterEnd, -1) : source,
      {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [rehypeRaw, rehypeSlug],
      }
    ),
    folder: isIndex
      ? toHtml(hasFrontmatter ? source.slice(frontmatterEnd + 3, -1) : source, {
          rehypePlugins: [rehypeRaw],
        })
      : "",
  }
}
