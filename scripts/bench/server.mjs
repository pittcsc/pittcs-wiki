// Server benchmark: per-route-class latency, then mixed closed-loop throughput.
//   node scripts/bench/server.mjs [--dir .] [--port 4100] [--n 120] [--seconds 8] [--json out.json]
// Requires a finished `next build` in --dir. Run it with nothing else busy.
import { writeFileSync } from "node:fs"
import http from "node:http"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { arg, percentile, processStats, request, startServer } from "./lib.mjs"

const dir = path.resolve(arg("dir", "."))
const port = Number(arg("port", 4100))
const n = Number(arg("n", 120))
const seconds = Number(arg("seconds", 8))

const server = await startServer(dir, port)
const xml = (await request(port, "/sitemap.xml")).body.toString()
const all = [...xml.matchAll(/<loc>https:\/\/pittcs\.wiki([^<]*)<\/loc>/g)].map(
  (m) => m[1]
)
const guides = all.filter((u) => u.startsWith("/guides/"))
const courses = all.filter((u) => /^\/courses\/[A-Z]/.test(u))
const queries = [
  "zero to offer",
  "cs 445",
  "internship",
  "resume",
  "algorithms",
  "git",
  "minor",
]

const classes = {
  home: ["/"],
  guide: guides, // every guide and guide folder, evenly
  guidesIndex: ["/guides"],
  courses: ["/courses"],
  course: courses,
  agentSearch: queries.map(
    (q) => `/.well-known/search?q=${encodeURIComponent(q)}`
  ),
  markdown: guides.map((g) => `${g}.md`),
  searchIndex: ["/api/search-index"],
}
// Assumed traffic mix (no analytics available): mostly guides, then courses.
const mix = {
  guide: 50,
  home: 15,
  courses: 10,
  course: 10,
  guidesIndex: 5,
  searchIndex: 5,
  markdown: 3,
  agentSearch: 2,
}

const agent = new http.Agent({ keepAlive: true, maxSockets: 10 })
const get = (u) =>
  request(port, u, { agent, headers: { "accept-encoding": "identity" } })

const out = { dir, node: process.version, classes: {} }
for (const [name, urls] of Object.entries(classes)) {
  const first = await get(urls[0])
  for (let i = 0; i < Math.max(40, urls.length); i++)
    await get(urls[i % urls.length])
  const samples = []
  const ttfb = []
  const before = processStats(server.child.pid)
  for (let i = 0; i < n; i++) {
    const r = await get(urls[i % urls.length])
    if (r.status !== 200)
      throw new Error(`${r.status} for ${urls[i % urls.length]}`)
    samples.push(r.ms)
    ttfb.push(r.ttfb)
  }
  const after = processStats(server.child.pid)
  samples.sort((a, b) => a - b)
  ttfb.sort((a, b) => a - b)
  out.classes[name] = {
    firstMs: first.ms,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    p99: percentile(samples, 99),
    mean: samples.reduce((a, b) => a + b, 0) / n,
    ttfb50: percentile(ttfb, 50),
    cpuMs: ((after.cpu - before.cpu) * 1000) / n,
    bytes: first.body.length,
    gzip: gzipSync(first.body).length,
  }
}

// Deterministic weighted sequence so every run sees the same requests.
const bag = Object.entries(mix).flatMap(([k, w]) => Array(w).fill(k))
let seed = 42
const rand = () =>
  (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const pick = () => {
  const urls = classes[bag[Math.floor(rand() * bag.length)]]
  return urls[Math.floor(rand() * urls.length)]
}
const lat = []
const before = processStats(server.child.pid)
const t0 = performance.now()
let peakRss = 0
const timer = setInterval(
  () => (peakRss = Math.max(peakRss, processStats(server.child.pid).rss)),
  1000
)
await Promise.all(
  Array.from({ length: 10 }, async () => {
    while (performance.now() - t0 < seconds * 1000) {
      const r = await get(pick())
      if (r.status !== 200) throw new Error(String(r.status))
      lat.push(r.ms)
    }
  })
)
clearInterval(timer)
const wall = (performance.now() - t0) / 1000
const after = processStats(server.child.pid)
lat.sort((a, b) => a - b)
out.mixed = {
  rps: lat.length / wall,
  p50: percentile(lat, 50),
  p95: percentile(lat, 95),
  p99: percentile(lat, 99),
  cpuMsPerReq: ((after.cpu - before.cpu) * 1000) / lat.length,
  cpuUtil: (after.cpu - before.cpu) / wall,
  peakRssMB: peakRss,
}
agent.destroy()
await server.stop()

const f = (x) => Number(x.toFixed(2))
console.table(
  Object.fromEntries(
    Object.entries(out.classes).map(([k, v]) => [
      k,
      Object.fromEntries(Object.entries(v).map(([a, b]) => [a, f(b)])),
    ])
  )
)
console.table({
  mixed: Object.fromEntries(
    Object.entries(out.mixed).map(([a, b]) => [a, f(b)])
  ),
})
if (arg("json")) writeFileSync(arg("json"), JSON.stringify(out, null, 2))
