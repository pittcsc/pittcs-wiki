// Cold-start benchmark: what the first request in a fresh server process costs.
//   node scripts/bench/cold.mjs [--dir .] [--base ../other] [--port 4500] [--n 8] [--routes home,guide] [--prime /robots.txt] [--json out.json]
// Every sample is a new `next start` process, and the builds take turns.
//   boot    spawn until Next is ready, before any request (the app has no say in it)
//   first   the first request; its CPU includes background JIT and GC threads
//   second  the same request again, so first - second is the one-off cost
// --prime requests that URL first, which moves the one-off cost of Next itself and
// the middleware out of `first` and leaves the cost of the route.
// The files are in the OS page cache, so a real cold disk is slower than this.
import { writeFileSync } from "node:fs"
import path from "node:path"
import { arg, percentile, request, startServer } from "./lib.mjs"

const port = Number(arg("port", 4500))
const n = Number(arg("n", 8))
const prime = arg("prime")
const dirs = [arg("base"), arg("dir", ".")]
  .filter(Boolean)
  .map((d) => path.resolve(d))
const routes = {
  home: "/",
  guide: "/guides/career/resume",
  folder: "/guides/career",
  guidesIndex: "/guides",
  courses: "/courses",
  course: "/courses/CS0445",
  agentSearch: "/.well-known/search?q=cs%20445",
  markdown: "/guides/career/resume.md",
}
const names = arg("routes", Object.keys(routes).join(",")).split(",")

async function sample(dir, url) {
  const spawned = performance.now()
  const server = await startServer(dir, port, [], { cold: true })
  const boot = performance.now() - spawned
  try {
    if (prime) await request(port, prime)
    const before = await server.stats()
    const first = await request(port, url)
    const after = await server.stats()
    const second = await request(port, url)
    if (first.status !== 200) throw new Error(`${first.status} for ${url}`)
    return {
      boot,
      first: first.ms,
      firstCpu: after.cpu - before.cpu,
      second: second.ms,
      rss: after.rss,
    }
  } finally {
    await server.stop()
  }
}

const samples = dirs.map(() => names.map(() => []))
for (const dir of dirs) await sample(dir, "/") // fill the page cache
for (let round = 0; round < n; round++)
  for (const [r, name] of names.entries())
    for (let i = 0; i < dirs.length; i++) {
      const b = (i + round) % dirs.length // AB, BA, AB, ...
      samples[b][r].push(await sample(dirs[b], routes[name]))
    }

const f = (x) => Number(x.toFixed(1))
const spread = (rows, key) => {
  const s = rows.map((x) => x[key]).sort((a, b) => a - b)
  return {
    p50: percentile(s, 50),
    p25: percentile(s, 25),
    p75: percentile(s, 75),
  }
}
const text = ({ p50, p25, p75 }) => `${f(p50)} (${f(p25)}-${f(p75)})`
const keys = ["boot", "first", "firstCpu", "second", "rss"]
const results = dirs.map((dir, d) => ({
  dir,
  boot: spread(samples[d].flat(), "boot"),
  routes: Object.fromEntries(
    names.map((name, r) => [
      name,
      Object.fromEntries(keys.map((k) => [k, spread(samples[d][r], k)])),
    ])
  ),
}))
console.log(`median (quartiles) of ${n} processes per route, ms; rss in MB`)
for (const r of results) {
  console.log(`${r.dir}\nboot over all samples: ${text(r.boot)}`)
  console.table(
    Object.fromEntries(
      names.map((name) => [
        name,
        Object.fromEntries(keys.map((k) => [k, text(r.routes[name][k])])),
      ])
    )
  )
}
if (dirs.length === 2) {
  // Paired by round, so drift during the run cancels out. As in server.mjs,
  // believe a change only if it beats an A/A run of the same build.
  const change = {}
  for (const [r, name] of names.entries())
    for (const key of ["first", "firstCpu"]) {
      const diff = samples[1][r].map((x, i) => ({
        ms: x[key] - samples[0][r][i][key],
      }))
      change[`${name} ${key}`] = {
        "change ms": text(spread(diff, "ms")),
        "rounds faster": `${diff.filter((x) => x.ms < 0).length}/${n}`,
      }
    }
  console.table(change)
}
if (arg("json"))
  writeFileSync(arg("json"), JSON.stringify({ prime, n, results }, null, 2))
