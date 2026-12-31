// CPU-profile the server under one route class and render a flame graph.
//   node scripts/bench/profile.mjs --dir . --urls /guides/career/resume,/ --out flame.svg [--port 4300] [--n 200]
// Writes the SVG, a sibling .cpuprofile, and prints self time by module and function.
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { arg, request, startServer } from "./lib.mjs"

const out = arg("out", "flame.svg")
const urls = arg("urls", "/").split(",")
const n = Number(arg("n", 200))
const port = Number(arg("port", 4300))
const tmp = mkdtempSync(path.join(os.tmpdir(), "prof-"))
const server = await startServer(path.resolve(arg("dir", ".")), port, [
  "--cpu-prof",
  `--cpu-prof-dir=${tmp}`,
])
for (let i = 0; i < n; i++) await request(port, urls[i % urls.length])
await server.stop()

// The server process is the one with the most samples.
const profiles = readdirSync(tmp).map((f) => ({
  f,
  p: JSON.parse(readFileSync(path.join(tmp, f), "utf8")),
}))
const { f, p } = profiles.sort(
  (a, b) => b.p.samples.length - a.p.samples.length
)[0]
const nodes = new Map(p.nodes.map((x) => [x.id, { ...x, self: 0, total: 0 }]))
p.samples.forEach((id, i) => (nodes.get(id).self += p.timeDeltas[i] / 1000))
const where = (u) =>
  u
    .replace(/^file:\/\//, "")
    .replace(/^.*\/node_modules\//, "")
    .replace(/^.*\/\.next\//, ".next/") || "(native)"
const mods = {}
const fns = {}
let busy = 0
for (const x of nodes.values()) {
  const { functionName: name, url, lineNumber, columnNumber } = x.callFrame
  if (name === "(idle)" || name === "(program)" || name === "(root)") continue
  busy += x.self
  mods[where(url)] = (mods[where(url)] || 0) + x.self
  const key = `${name || "(anon)"} ${where(url)}:${lineNumber + 1}:${columnNumber}`
  fns[key] = (fns[key] || 0) + x.self
}
const top = (o, k) =>
  Object.entries(o)
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
console.log(
  `${urls[0]}: ${(busy / n).toFixed(2)} ms busy CPU per request (startup included)`
)
for (const [k, v] of [...top(mods, 9), ["--", 0], ...top(fns, 16)])
  console.log(`${((v / busy) * 100).toFixed(1).padStart(6)}%  ${k}`)

const visit = (x) => {
  x.kids = (x.children || []).map((c) => visit(nodes.get(c)))
  x.total = x.self + x.kids.reduce((a, k) => a + k.total, 0)
  return x
}
const root = visit(
  [...nodes.values()].find((x) => x.callFrame.functionName === "(root)")
)
root.kids = root.kids.filter(
  (k) => !["(idle)", "(program)"].includes(k.callFrame.functionName)
)
root.total = root.kids.reduce((a, k) => a + k.total, 0)
const W = 1400
const H = 15
let depth = 0
const rects = []
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const draw = (x, left, d) => {
  const w = (x.total / root.total) * W
  if (w < 0.6 || d > 110) return
  depth = Math.max(depth, d)
  const { functionName, url, lineNumber } = x.callFrame
  const label = functionName || "(anon)"
  const hue = [...where(url)].reduce(
    (a, c) => (a * 31 + c.charCodeAt(0)) % 60,
    7
  )
  rects.push(
    `<g><title>${esc(`${label} ${where(url)}:${lineNumber + 1} ${x.total.toFixed(1)}ms ${((x.total / root.total) * 100).toFixed(1)}%`)}</title><rect x="${left.toFixed(1)}" y="${d * H}" width="${w.toFixed(1)}" height="${H - 1}" fill="hsl(${hue},85%,62%)"/>${w > 45 ? `<text x="${(left + 3).toFixed(1)}" y="${d * H + 11}">${esc(label.slice(0, Math.floor(w / 6.4)))}</text>` : ""}</g>`
  )
  for (const k of [...x.kids].sort((a, b) => b.total - a.total)) {
    draw(k, left, d + 1)
    left += (k.total / root.total) * W
  }
}
draw(root, 0, 0)
writeFileSync(
  out,
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${(depth + 1) * H}" font-family="monospace" font-size="10">${rects.join("")}</svg>`
)
renameSync(path.join(tmp, f), out.replace(/\.svg$/, ".cpuprofile"))
