//   node scripts/bench/browser.mjs [--dir .] [--port 4440] [--runs 3] [--mobile 1]
//     [--scroll 1] [--throttle 1] [--pages /,/courses] [--json out.json]
// Each visit uses a fresh browser context, so nothing is cached. --scroll exists
// because links and images may only load once they come into view.
// Set CHROME to the browser binary if it is not in the default macOS location.
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { arg, startServer } from "./lib.mjs"

// Checked first, so that no server or browser is left running by the failure.
if (!globalThis.WebSocket)
  throw new Error("Use Node 22, or Node 20 with --experimental-websocket")

const port = Number(arg("port", 4440))
const runs = Number(arg("runs", 3))
const mobile = arg("mobile", "0") === "1"
const scroll = arg("scroll", "0") === "1"
const throttle = arg("throttle", "0") === "1"
const pages = arg(
  "pages",
  "/,/guides/career/resume,/guides,/courses,/courses/CS0445,/nope,/guides/academics/scheduling,/sitemap"
).split(",")

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]

const server = await startServer(path.resolve(arg("dir", ".")), port)
const profile = mkdtempSync(path.join(tmpdir(), "bench-chrome-"))
const chrome = spawn(
  process.env.CHROME ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--disable-extensions",
    "--disable-background-networking",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] }
)
const wsUrl = await new Promise((resolve, reject) => {
  let err = ""
  chrome.on("exit", () => reject(new Error(`chrome exited: ${err}`)))
  chrome.stderr.on("data", (d) => {
    err += d
    const m = err.match(/DevTools listening on (ws:\S+)/)
    if (m) resolve(m[1])
  })
})
const ws = new WebSocket(wsUrl)
await new Promise((r) => (ws.onopen = r))
let nextId = 0
const waiting = new Map()
let onEvent = () => {}
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data)
  if (!m.id) return onEvent(m)
  const { resolve, reject } = waiting.get(m.id)
  waiting.delete(m.id)
  m.error ? reject(new Error(m.error.message)) : resolve(m.result)
}
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++nextId
    waiting.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })

async function visit(url) {
  const { browserContextId } = await send("Target.createBrowserContext")
  const { targetId } = await send("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  })
  const { sessionId } = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })
  const cmd = (method, params) => send(method, params, sessionId)
  const reqs = new Map()
  let last = performance.now()
  onEvent = ({ method, params, sessionId: s }) => {
    if (s !== sessionId || !method.startsWith("Network.")) return
    last = performance.now()
    if (method === "Network.requestWillBeSent") {
      const h = params.request.headers
      reqs.set(params.requestId, {
        url: params.request.url,
        type: params.type,
        prefetch: "Next-Router-Prefetch" in h,
        rsc: "RSC" in h,
        bytes: 0,
        done: false,
      })
    }
    const r = reqs.get(params.requestId)
    if (!r) return
    if (method === "Network.responseReceived") {
      r.mime = params.response.mimeType
      r.status = params.response.status
      // The router never reads the body of a prefetch that answered with an
      // error, so Chrome never reports it as finished.
      if (r.rsc && r.status >= 400) r.done = true
    }
    if (method === "Network.dataReceived") r.bytes += params.encodedDataLength
    if (method === "Network.loadingFinished") {
      r.bytes = params.encodedDataLength
      r.done = true
    }
    if (method === "Network.loadingFailed") r.done = true
  }
  await cmd("Network.enable")
  await cmd("Page.enable")
  await cmd("Emulation.setDeviceMetricsOverride", {
    width: mobile ? 390 : 1440,
    height: mobile ? 844 : 900,
    deviceScaleFactor: mobile ? 3 : 1,
    mobile,
  })
  if (throttle)
    // Lighthouse's "Slow 4G", so results can be compared with its reports
    await cmd("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1638.4 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    })
  await cmd("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__lcp = {}; new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__lcp = { ms: e.startTime, what: e.url || e.element?.tagName }
    }).observe({ type: "largest-contentful-paint", buffered: true })`,
  })
  const idle = async () => {
    const t = performance.now()
    while (performance.now() - t < 30000) {
      await sleep(50)
      if (
        performance.now() - last > 700 &&
        [...reqs.values()].every((r) => r.done)
      )
        return
    }
    throw new Error(
      `${url} never went idle: ${[...reqs.values()]
        .filter((r) => !r.done)
        .map((r) => r.url)}`
    )
  }
  const before = await server.stats()
  await cmd("Page.navigate", { url: `http://localhost:${port}${url}` })
  await idle()
  const js = async (expression) =>
    (
      await cmd("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
    ).result.value
  const timing = await js(`({ lcp: window.__lcp.ms, what: window.__lcp.what,
    fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime })`)
  if (scroll) {
    await js(`(async () => { for (let y = 0; y < document.body.scrollHeight; y += innerHeight) {
      scrollTo(0, y); await new Promise((r) => setTimeout(r, 200)) } })()`)
    last = performance.now()
    await idle()
  }
  const after = await server.stats()
  await send("Target.closeTarget", { targetId })
  await send("Target.disposeBrowserContext", { browserContextId })

  const kind = (r) =>
    r.prefetch
      ? "prefetch"
      : r.url.includes("/api/search-index")
        ? "search"
        : r.type === "Document"
          ? "html"
          : r.type === "Stylesheet"
            ? "css"
            : r.type === "Script"
              ? "js"
              : r.type === "Font" || r.mime?.includes("font")
                ? "font"
                : r.type === "Image" || r.mime?.startsWith("image/")
                  ? "image"
                  : "other"
  const byKind = {}
  const list = [...reqs.values()].filter((r) => r.url.startsWith("http"))
  for (const r of list) {
    const k = (byKind[kind(r)] ||= { requests: 0, bytes: 0 })
    k.requests++
    k.bytes += r.bytes
  }
  return {
    ...timing,
    requests: list.length,
    bytes: list.reduce((n, r) => n + r.bytes, 0),
    cpuMs: after.cpu - before.cpu,
    byKind,
    list: list.map((r) => ({
      kind: kind(r),
      status: r.status,
      bytes: r.bytes,
      url: r.url.replace(`http://localhost:${port}`, ""),
    })),
  }
}

const out = {}
try {
  // Otherwise the first page is charged for the server's start-up work.
  await visit(pages[0])
  for (const page of pages) await visit(page)
  for (const page of pages) {
    const all = []
    for (let i = 0; i < runs; i++) all.push(await visit(page))
    const r = all[all.length - 1]
    r.lcp = median(all.map((x) => x.lcp ?? NaN))
    r.fcp = median(all.map((x) => x.fcp ?? NaN))
    r.cpuMs = median(all.map((x) => x.cpuMs))
    out[page] = r
    const kinds = Object.entries(r.byKind)
      .map(([k, v]) => `${k} ${v.requests}/${(v.bytes / 1024).toFixed(1)}K`)
      .join("  ")
    console.log(
      `${page}: ${r.requests} req ${(r.bytes / 1024).toFixed(0)}K  fcp ${r.fcp?.toFixed(0)} lcp ${r.lcp?.toFixed(0)} (${String(r.what).split("/").pop().slice(0, 50)})  server cpu ${r.cpuMs.toFixed(0)}ms\n    ${kinds}`
    )
  }
} finally {
  await server.stop()
  chrome.removeAllListeners("exit")
  const exited = new Promise((r) => chrome.on("exit", r))
  chrome.kill()
  await exited
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
if (arg("json")) writeFileSync(arg("json"), JSON.stringify(out, null, 1))
