// Preloaded into the server so the benchmark can read exact CPU time and RSS
// over IPC (`ps` only resolves 10 ms and costs a fork per reading).
process.on("message", () =>
  process.send({
    cpu: Object.values(process.cpuUsage()).reduce((a, b) => a + b, 0) / 1000,
    rss: process.memoryUsage.rss() / 2 ** 20,
  })
)
// Do not outlive an interrupted benchmark.
process.on("disconnect", () => process.exit())
