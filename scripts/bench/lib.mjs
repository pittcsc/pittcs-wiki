// Shared helpers for the benchmark and snapshot scripts. Node built-ins only.
import { spawn } from "node:child_process"
import { once } from "node:events"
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
    // A response that never ends must fail the run, not hang it.
    req.setTimeout(20000, () => req.destroy(new Error(`timeout: ${url}`)))
    req.end(body)
  })
}

const preload = path.join(import.meta.dirname, "stats.cjs")

/** Start `next start` for an already built checkout; resolves once it answers. */
export async function startServer(dir, port, nodeArgs = []) {
  const bin = path.join(dir, "node_modules/next/dist/bin/next")
  const child = spawn(
    process.execPath,
    ["--require", preload, ...nodeArgs, bin, "start", "-p", String(port)],
    {
      cwd: dir,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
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
    /** CPU ms used so far and current RSS in MB, from the server itself. */
    stats: async () => {
      child.send("stats")
      return (await once(child, "message"))[0]
    },
    stop: () =>
      new Promise((resolve) => {
        if (exited) return resolve()
        child.on("exit", resolve)
        child.kill("SIGTERM")
      }),
  }
}

/** Nearest-rank percentile of an ascending array. */
export const percentile = (sorted, p) =>
  sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]
