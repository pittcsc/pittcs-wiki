// Correctness oracle: records status, headers and body of every public URL so two
// builds can be compared.
//   node scripts/bench/snapshot.mjs --dir . --port 4200 --out snap.json
// Covers documents, client navigations and prefetches, HEAD and gzip. It does not
// run a browser, so client-side behaviour and hydration still need a look.
//   node scripts/bench/snapshot.mjs --compare a.json b.json
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { arg, request, startServer } from "./lib.mjs"

// Things that legitimately differ between builds: asset hashes and the build id.
const normalise = (s) =>
  s
    .replace(/([-/])[0-9a-f]{16}\.(js|css)/g, "$1<hash>.$2")
    .replace(/(\/_next\/static\/)[\w-]{21}\//g, "$1<id>/")
    // "buildId" in a document's payload; first element of a navigation payload.
    .replace(/("buildId":"|^\[\{"\$":\[")[\w-]{21}(?=")/g, "$1<id>")
const BUILD_TIME = {
  "/sitemap.xml": /(?<=<lastmod>)[^<]+/g,
  "/api/search-index": /(?<="buildTime":")[^"]+/g,
}

/**
 * React flight payload as one canonical value. Row ids, row order, client module
 * ids and chunk lists all vary with stream timing or bundling, so references are
 * replaced by the rows they point at and modules by their export name.
 */
const parseFlight = (text) => {
  const buf = Buffer.from(text)
  const rows = new Map()
  for (let i = 0; i < buf.length; ) {
    const colon = buf.indexOf(":", i)
    if (colon === -1) throw new Error("row without an id")
    const id = buf.toString("utf8", i, colon)
    if (buf[colon + 1] === 0x54) {
      // T<hex byte length>,<text>
      const comma = buf.indexOf(",", colon)
      const end =
        comma + 1 + parseInt(buf.toString("utf8", colon + 2, comma), 16)
      if (comma === -1 || !(end <= buf.length)) throw new Error("cut-off text")
      rows.set(id, buf.toString("utf8", comma + 1, end))
      i = end
    } else {
      let end = buf.indexOf("\n", colon)
      if (end === -1) end = buf.length
      const [, tag, json] = /^([A-Z]*)(.*)$/s.exec(
        buf.toString("utf8", colon + 1, end)
      )
      const value = JSON.parse(json)
      rows.set(
        id,
        tag === "I" ? `<module ${value[2]}>` : tag ? { [tag]: value } : value
      )
      i = end + 1
    }
  }
  const seen = new Map()
  const inline = (v) => {
    if (typeof v === "string") {
      const [, kind, id] = /^\$([L@]?)([0-9a-f]+)$/.exec(v) ?? []
      if (!rows.has(id)) return v
      if (seen.has(id)) return `$${kind}<row ${seen.get(id)}>`
      seen.set(id, seen.size)
      return { [`$${kind}`]: inline(rows.get(id)) }
    }
    if (Array.isArray(v)) return v.map(inline)
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, inline(x)])
      )
    return v
  }
  const root = inline("$0")
  const unused = [...rows.keys()].filter((id) => !seen.has(id))
  return normalise(
    JSON.stringify([
      root,
      unused.map((id) => JSON.stringify(rows.get(id))).sort(),
    ])
  )
}

// A malformed payload is kept as it came, so it shows up as a difference
// instead of ending the run or passing unnoticed.
const canonicalFlight = (text) => {
  try {
    return parseFlight(text)
  } catch (error) {
    return `<malformed payload: ${error.message}> ${normalise(text)}`
  }
}

const PUSH = /<script>self\.__next_f\.push\((.*?)\)<\/script>/gs
const flightOf = (html) =>
  [...html.matchAll(PUSH)]
    .map((m) => JSON.parse(m[1]))
    .filter(([kind]) => kind === 1)
    .map(([, chunk]) => chunk)
    .join("")

// The parts of a response, from most to least noticeable. "visible" is what a
// reader or crawler sees, stylesheets included; "payload" is what React hydrates
// or navigates with; "assets" is which framework scripts are requested, which
// any bundling change alters, so it is counted but is not a failure.
const SCRIPTS =
  /<script[^>]* src="\/_next\/static\/[^>]*><\/script>|<link rel="preload" as="script"[^>]*>/g
const split = (url, type = "", body) => {
  if (BUILD_TIME[url]) body = body.replace(BUILD_TIME[url], "<build time>")
  if (type.startsWith("text/x-component"))
    return { visible: "", payload: canonicalFlight(body), assets: "" }
  if (!type.startsWith("text/html")) return { visible: normalise(body) }
  const flight = flightOf(body)
  const html = body.replace(PUSH, "")
  return {
    visible: normalise(
      html.replace(SCRIPTS, "").replace(/<!--[\s\S]*?-->/g, "")
    ),
    // Comments are React's text and Suspense boundaries.
    payload:
      (html.match(/<!--[\s\S]*?-->/g) ?? []).join("") +
      (flight && canonicalFlight(flight)),
    assets: normalise((html.match(SCRIPTS) ?? []).sort().join("\n")),
  }
}
// Vary per connection or request, or restate the (build-dependent) body.
const IGNORED_HEADERS = new Set([
  "date",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-length",
])
// Compared for presence only: their values follow file times and hashes.
const OPAQUE_HEADERS = new Set(["etag", "last-modified"])

if (process.argv.includes("--compare")) {
  const i = process.argv.indexOf("--compare")
  const [a, b] = [1, 2].map((k) =>
    JSON.parse(readFileSync(process.argv[i + k], "utf8"))
  )
  const counts = {}
  for (const url of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [x, y] = [a[url], b[url]]
    const part = ["status", "headers", "visible", "payload", "assets"].find(
      (k) => JSON.stringify(x?.[k]) !== JSON.stringify(y?.[k])
    )
    if (!part) continue
    counts[part] = (counts[part] || 0) + 1
    if (part === "assets") continue
    const [p, q] = [x, y].map((r) =>
      !r
        ? "(missing)"
        : part === "visible" || part === "payload"
          ? r[part]
          : JSON.stringify(r[part])
    )
    let at = 0
    while (at < p.length && p[at] === q[at]) at++
    const from = Math.max(0, at - 60)
    console.log(
      `DIFF ${part} ${url}\n   a: ${p.slice(from, at + 120)}\n   b: ${q.slice(from, at + 120)}`
    )
  }
  const { assets = 0, ...rest } = counts
  const bad = Object.values(rest).reduce((m, n) => m + n, 0)
  console.log(
    `${Object.keys(a).length} responses, ${bad} differ${bad ? ` ${JSON.stringify(rest)}` : ""}, ${assets} more load different scripts`
  )
  process.exit(bad ? 1 : 0)
}

const port = Number(arg("port", 4200))
const server = await startServer(path.resolve(arg("dir", ".")), port)
const xml = (await request(port, "/sitemap.xml")).body.toString()
const pages = [
  ...xml.matchAll(/<loc>https:\/\/pittcs\.wiki([^<]*)<\/loc>/g),
].map((m) => m[1] || "/")
const guides = pages.filter((u) => u.startsWith("/guides/"))
const urls = new Set([
  ...pages,
  ...pages.map((u) => (u === "/" ? "/index.md" : `${u}.md`)),
  ...guides.map((u) => u.replace("/guides", "")), // category redirects
  ...guides.map((u) => `/guides/.${u.slice(7)}`), // odd but currently accepted
  "/guides/career/resume.md/",
  "/guides/nope",
  "/nope",
  "/courses/NOPE",
  "/courses/NOPE.md",
  "/courses/cs0445",
  "/guides/..%2f..%2fpackage",
  "/guides/%2e%2e%2f%2e%2e%2fpackage.json",
  "/guides/%E0%A4%A",
  "/api/markdown",
  "/api/markdown?path=/guides/career/resume",
  "/api/markdown/nope",
  "/api/search-index",
  "/llms.txt",
  "/robots.txt",
  "/sitemap.xml",
  "/sw.js",
  "/guide-metadata.json",
  "/zero-to-offer/intro",
  "/guides/zero-to-offer/ace-your-interview",
  "/guides/zero-to-offer/potpourri",
  "/guides/zero-to-offer/intro",
  "/.well-known/search",
  ...[
    "zero to offer",
    "cs 445",
    "resume",
    "İ",
    "a",
    "git rust",
    "zzzz",
    "ALGORITHMS",
  ].flatMap((q) =>
    ["", "&limit=25", "&limit=0", "&limit=abc", "&limit=2.5"].map(
      (l) => `/.well-known/search?q=${encodeURIComponent(q)}${l}`
    )
  ),
])
const snap = {}
const record = (url, r) => ({
  status: r.status,
  headers: Object.fromEntries(
    Object.entries(r.headers)
      .filter(([h]) => !IGNORED_HEADERS.has(h))
      .map(([h, v]) => [h, OPAQUE_HEADERS.has(h) ? "<set>" : v])
      .sort()
  ),
  ...split(
    url,
    r.headers["content-type"],
    (r.headers["content-encoding"] === "gzip"
      ? gunzipSync(r.body)
      : r.body
    ).toString()
  ),
})
// What the client router sends: a navigation from the home page, and a prefetch.
const RSC = {
  rsc: "1",
  "next-url": "/",
  "next-router-state-tree": encodeURIComponent(
    '["",{"children":["__PAGE__",{}]},null,null,true]'
  ),
}
const variants = [
  ...[...urls].map((url) => [url, url]),
  ...pages.flatMap((url) => [
    [`RSC ${url}`, url, { headers: RSC }],
    [
      `PREFETCH ${url}`,
      url,
      { headers: { ...RSC, "next-router-prefetch": "1" } },
    ],
  ]),
  ...["/", "/courses", "/api/search-index"].flatMap((url) => [
    [`GZIP ${url}`, url, { headers: { "accept-encoding": "gzip" } }],
    [`HEAD ${url}`, url, { method: "HEAD" }],
  ]),
]
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let v; (v = variants.shift()); ) {
      const [key, url, options] = v
      snap[key] = record(url, await request(port, url, options))
    }
  })
)
for (const body of [
  '{"query":"resume","limit":3}',
  '{"q":"git"}',
  "{}",
  "nope",
])
  snap[`POST search ${body}`] = record(
    "",
    await request(port, "/.well-known/search", {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
    })
  )
await server.stop()
writeFileSync(
  arg("out", "snapshot.json"),
  JSON.stringify(Object.fromEntries(Object.entries(snap).sort()))
)
const codes = {}
for (const s of Object.values(snap))
  codes[s.status] = (codes[s.status] || 0) + 1
console.log(`${Object.keys(snap).length} responses`, codes)
