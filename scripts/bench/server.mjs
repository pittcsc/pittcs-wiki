// Server benchmark: per-route-class latency, then mixed closed- and open-loop load.
//   node scripts/bench/server.mjs [--dir .] [--base ../other] [--port 4100] [--n 120] [--seconds 6] [--json out.json]
// Requires a finished `next build` in each directory. Run it with nothing else busy.
// With --base both servers run side by side and take turns in short blocks, so
// machine drift hits both equally; the change is printed next to its noise.
import { writeFileSync } from "node:fs"
import http from "node:http"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { arg, percentile, request, startServer } from "./lib.mjs"

const ROUNDS = 6
const port = Number(arg("port", 4100))
const perRound = Math.ceil(Number(arg("n", 120)) / ROUNDS)
const seconds = Number(arg("seconds", 6))
const rate = Number(arg("rate", 40)) // open-loop arrivals per second

const dirs = [arg("base"), arg("dir", ".")].filter(Boolean)
const builds = []
for (const [i, d] of dirs.entries()) {
  const dir = path.resolve(d)
  const server = await startServer(dir, port + i)
  const agent = new http.Agent({ keepAlive: true })
  const get = async (u) => {
    const r = await request(port + i, u, {
      agent,
      headers: { "accept-encoding": "identity" },
    })
    if (r.status !== 200) throw new Error(`${r.status} for ${u} in ${dir}`)
    return r
  }
  builds.push({ dir, server, agent, get, classes: {}, mixed: [], open: [] })
}

const xml = (await builds[0].get("/sitemap.xml")).body.toString()
const all = [...xml.matchAll(/<loc>https:\/\/pittcs\.wiki([^<]*)<\/loc>/g)].map(
  (m) => m[1]
)
const guides = all.filter((u) => u.startsWith("/guides/"))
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
  guide: guides, // every guide and guide folder
  guidesIndex: ["/guides"],
  courses: ["/courses"],
  course: all.filter((u) => /^\/courses\/[A-Z]/.test(u)),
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

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const sorted = (a) => [...a].sort((x, y) => x - y)
const quantiles = (a) =>
  Object.fromEntries(
    [50, 95, 99].map((p) => [`p${p}`, percentile(sorted(a), p)])
  )
/** Run fn and return the server CPU ms it used. */
const cpuOf = async (b, fn) => {
  const before = await b.server.stats()
  await fn()
  return (await b.server.stats()).cpu - before.cpu
}
/** Visit the builds in alternating order: AB, BA, AB, ... */
const eachBuild = async (round, fn) => {
  for (const b of round % 2 ? [...builds].reverse() : builds) await fn(b)
}

// Warm every class before measuring any: a class measured while V8 is still
// optimising shared framework code looks slower than it is.
for (const b of builds)
  for (const [name, urls] of Object.entries(classes)) {
    const first = await b.get(urls[0])
    b.classes[name] = {
      firstMs: first.ms,
      bytes: first.body.length,
      gzip: gzipSync(first.body).length,
      rounds: [],
    }
    for (let i = 0; i < Math.max(60, urls.length); i++)
      await b.get(urls[i % urls.length])
  }

for (let round = 0; round < ROUNDS; round++)
  for (const [name, urls] of Object.entries(classes))
    await eachBuild(round, async (b) => {
      const ms = []
      const ttfb = []
      const cpu = await cpuOf(b, async () => {
        for (let i = 0; i < perRound; i++) {
          const r = await b.get(urls[(round * perRound + i) % urls.length])
          ms.push(r.ms)
          ttfb.push(r.ttfb)
        }
      })
      b.classes[name].rounds.push({ ms, ttfb, cpuMs: cpu / perRound })
    })

// Deterministic weighted sequence so every build and run sees the same requests.
const bag = Object.entries(mix).flatMap(([k, w]) => Array(w).fill(k))
const random = (seed) => () =>
  (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
const pick = (rand) => {
  const name = bag[Math.floor(rand() * bag.length)]
  const urls = classes[name]
  return { name, url: urls[Math.floor(rand() * urls.length)] }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const slice = (seconds * 1000) / ROUNDS

/** 10 clients in a closed loop: saturates the server, so it measures capacity.
 *  Load continues, unrecorded, until every request begun in the window is done;
 *  otherwise the slowest ones finish on an idle server and look fast. */
const closed = async (b, rand, ms) => {
  const lat = []
  let done = 0
  let pending = 0
  const t0 = performance.now()
  const inWindow = () => performance.now() - t0 < ms
  const before = await b.server.stats()
  let end = null
  const atEnd = sleep(ms).then(async () => {
    end = await b.server.stats()
  })
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      while (inWindow() || pending) {
        const { name, url } = pick(rand)
        const counted = inWindow()
        if (counted) pending++
        const r = await b.get(url)
        if (inWindow()) done++
        if (!counted) continue
        pending--
        lat.push([name, r.ms])
      }
    })
  )
  await atEnd
  return {
    lat,
    rps: (done / ms) * 1000,
    cpuMs: (end.cpu - before.cpu) / done,
    rss: end.rss,
  }
}
/** Arrivals on a fixed schedule, timed from when each was due, so a stall is
 *  charged to every request it delays (no coordinated omission). */
const open = async (b, rand, ms) => {
  const lat = []
  const inFlight = []
  const t0 = performance.now()
  for (let due = 0; (due -= (Math.log(1 - rand()) * 1000) / rate) < ms; ) {
    const { url } = pick(rand)
    const wait = t0 + due - performance.now()
    if (wait > 0) await sleep(wait)
    inFlight.push(b.get(url).then(() => lat.push(performance.now() - t0 - due)))
  }
  await Promise.all(inFlight)
  return { lat }
}
// The first seconds under concurrency grow the heap; keep them out of the result.
for (const b of builds) await closed(b, random(7), 3000)
for (let round = 0; round < ROUNDS; round++) {
  await eachBuild(round, async (b) =>
    b.mixed.push(await closed(b, random(round + 1), slice))
  )
  await eachBuild(round, async (b) =>
    b.open.push(await open(b, random(round + 101), slice))
  )
}
for (const b of builds) {
  b.agent.destroy()
  await b.server.stop()
}

const results = builds.map((b) => ({
  dir: b.dir,
  node: process.version,
  classes: Object.fromEntries(
    Object.entries(b.classes).map(([name, { rounds, ...rest }]) => {
      const ms = rounds.flatMap((r) => r.ms)
      return [
        name,
        {
          ...rest,
          ...quantiles(ms),
          mean: mean(ms),
          ttfb50: quantiles(rounds.flatMap((r) => r.ttfb)).p50,
          cpuMs: mean(rounds.map((r) => r.cpuMs)),
        },
      ]
    })
  ),
  mixed: {
    rps: mean(b.mixed.map((r) => r.rps)),
    ...quantiles(b.mixed.flatMap((r) => r.lat.map(([, ms]) => ms))),
    cpuMsPerReq: mean(b.mixed.map((r) => r.cpuMs)),
    peakRssMB: Math.max(...b.mixed.map((r) => r.rss)),
  },
  // Per class, because the mixed p99 is whichever class is slowest: a class with
  // a 2% share sits right on it.
  loadedP50: Object.fromEntries(
    Object.keys(classes).map((name) => [
      name,
      quantiles(
        b.mixed.flatMap((r) =>
          r.lat.filter(([k]) => k === name).map((x) => x[1])
        )
      ).p50,
    ])
  ),
  open: quantiles(b.open.flatMap((r) => r.lat)),
}))

const f = (x) => Number(x.toFixed(2))
const round2 = (o) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))
for (const r of results) {
  console.log(r.dir)
  console.table(
    Object.fromEntries(
      Object.entries(r.classes).map(([k, v]) => [k, round2(v)])
    )
  )
  console.table({ mixed: round2(r.mixed), open: round2(r.open) })
  console.table({ "p50 under mixed load": round2(r.loadedP50) })
}

// Change of --dir against --base over all samples, and the range the paired
// rounds spanned. Six rounds agree in sign by chance once in 32, so believe a
// change only if the range excludes zero AND it beats the noise of an A/A run
// (--base and --dir the same build).
let change
if (builds.length === 2) {
  const [a, b] = builds
  const pct = (x, y) => (y / x - 1) * 100
  const compare = (x, y, xs, ys, of) => {
    const d = sorted(xs.map((r, i) => pct(of(r), of(ys[i]))))
    return { "change %": f(pct(x, y)), "min %": f(d[0]), "max %": f(d.at(-1)) }
  }
  const [ra, rb] = results
  change = {}
  for (const name of Object.keys(classes)) {
    const [p, q] = results.map((r) => r.classes[name])
    const [xs, ys] = [a, b].map((s) => s.classes[name].rounds)
    change[`${name} p50`] = compare(
      p.p50,
      q.p50,
      xs,
      ys,
      (r) => quantiles(r.ms).p50
    )
    change[`${name} cpu`] = compare(p.cpuMs, q.cpuMs, xs, ys, (r) => r.cpuMs)
  }
  change["mixed rps"] = compare(
    ra.mixed.rps,
    rb.mixed.rps,
    a.mixed,
    b.mixed,
    (r) => r.rps
  )
  change["mixed cpu"] = compare(
    ra.mixed.cpuMsPerReq,
    rb.mixed.cpuMsPerReq,
    a.mixed,
    b.mixed,
    (r) => r.cpuMs
  )
  change["open p50"] = compare(
    ra.open.p50,
    rb.open.p50,
    a.open,
    b.open,
    (r) => quantiles(r.lat).p50
  )
  console.table(change)
}
if (arg("json"))
  writeFileSync(
    arg("json"),
    JSON.stringify(
      change ? { base: results[0], ...results[1], change } : results[0],
      null,
      2
    )
  )
