// Shared helpers for the benchmark and snapshot scripts. Node built-ins only.
import { spawn, execFileSync } from "node:child_process"
import http from "node:http"
import path from "node:path"

export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}

export function request(
  port,
  url,
  { agent, headers = {}, method = "GET", body } = {}
) {
  return new Promise((resolve, reject) => {
    const start = performance.now()
    const req = http.request(
      { host: "127.0.0.1", port, path: url, agent, headers, method },
      (res) => {
        const ttfb = performance.now() - start
        const chunks = []
        res.on("data", (c) => chunks.push(c))
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
            ttfb,
            ms: performance.now() - start,
          })
        )
        res.on("error", reject)
      }
    )
    req.on("error", reject)
    req.end(body)
  })
}

/** Start `next start` for an already built checkout; resolves once it answers. */
export async function startServer(dir, port, nodeArgs = []) {
  const bin = path.join(dir, "node_modules/next/dist/bin/next")
  const child = spawn(
    process.execPath,
    [...nodeArgs, bin, "start", "-p", String(port)],
    {
      cwd: dir,
      stdio: "ignore",
      env: { ...process.env, NODE_ENV: "production" },
    }
  )
  let exited = false
  child.on("exit", () => (exited = true))
  const began = performance.now()
  for (;;) {
    if (exited) throw new Error(`server for ${dir} exited (port ${port} busy?)`)
    try {
      await request(port, "/robots.txt")
      break
    } catch {
      if (performance.now() - began > 30000) throw new Error("server timeout")
      await new Promise((r) => setTimeout(r, 25))
    }
  }
  return {
    child,
    stop: () =>
      new Promise((resolve) => {
        if (exited) return resolve()
        child.on("exit", resolve)
        child.kill("SIGTERM")
      }),
  }
}

/** Cumulative CPU seconds and RSS (MB) of a process and its descendants. */
export function processStats(pid) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,time=,rss="], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/))
  const pids = new Set([String(pid)])
  for (let grew = true; grew; ) {
    grew = false
    for (const [p, pp] of rows)
      if (pids.has(pp) && !pids.has(p)) {
        pids.add(p)
        grew = true
      }
  }
  let cpu = 0
  let rss = 0
  for (const [p, , time, r] of rows) {
    if (!pids.has(p)) continue
    cpu += time.split(":").reduce((acc, part) => acc * 60 + Number(part), 0)
    rss += Number(r) / 1024
  }
  return { cpu, rss }
}

export const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
