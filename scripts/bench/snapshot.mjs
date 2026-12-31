// Correctness oracle: records status, headers and body of every public URL so two
// builds can be compared.
//   node scripts/bench/snapshot.mjs --dir . --port 4200 --out snap.json
//   node scripts/bench/snapshot.mjs --compare a.json b.json
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { arg, request, startServer } from "./lib.mjs"

// Things that legitimately differ between builds: hashes, build ids, build times.
const normalise = (s) =>
  s
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<time>")
    .replace(/-[0-9a-f]{16}\.(js|css)/g, "-<hash>.$1")
    .replace(/\/css\/[0-9a-f]{16}\.css/g, "/css/<hash>.css")
    .replace(/(buildId\\?":\\?")[^"\\]+/g, "$1<id>")
// The visible document without framework scripts: what a reader or crawler sees.
const visible = (s) =>
  s
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/<link rel="(preload|stylesheet)"[^>]*>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
const HEADERS = [
  "content-type",
  "cache-control",
  "location",
  "vary",
  "x-robots-tag",
]

if (process.argv.includes("--compare")) {
  const i = process.argv.indexOf("--compare")
  const [a, b] = [1, 2].map((k) =>
    JSON.parse(readFileSync(process.argv[i + k], "utf8"))
  )
  let bad = 0
  let scriptsOnly = 0
  for (const url of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [x, y] = [a[url], b[url]]
    const why =
      !x || !y
        ? "missing"
        : x.status !== y.status
          ? `status ${x.status} -> ${y.status}`
          : JSON.stringify(x.headers) !== JSON.stringify(y.headers)
            ? `headers ${JSON.stringify(x.headers)} -> ${JSON.stringify(y.headers)}`
            : visible(x.body) !== visible(y.body)
              ? "visible body differs"
              : null
    if (why) {
      bad++
      let at = 0
      if (x && y) {
        const [p, q] = [visible(x.body), visible(y.body)]
        while (at < p.length && p[at] === q[at]) at++
        console.log(`DIFF ${url}: ${why}`)
        if (why.startsWith("visible"))
          console.log(
            `   a: ${p.slice(at - 60, at + 120)}\n   b: ${q.slice(at - 60, at + 120)}`
          )
      } else console.log(`DIFF ${url}: ${why}`)
    } else if (x.body !== y.body) scriptsOnly++
  }
  console.log(
    `${Object.keys(a).length} urls, ${bad} differ, ${scriptsOnly} differ only in scripts/preloads`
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
const queue = [...urls]
const record = (r) => ({
  status: r.status,
  headers: Object.fromEntries(
    HEADERS.filter((h) => r.headers[h]).map((h) => [h, r.headers[h]])
  ),
  body: normalise(r.body.toString()),
})
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let u; (u = queue.shift()); ) snap[u] = record(await request(port, u))
  })
)
for (const body of [
  '{"query":"resume","limit":3}',
  '{"q":"git"}',
  "{}",
  "nope",
])
  snap[`POST search ${body}`] = record(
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
console.log(`${Object.keys(snap).length} urls`, codes)
