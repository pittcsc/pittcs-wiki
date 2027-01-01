// Read inside the server because `ps` only resolves 10 ms and costs a fork per
// reading.
process.on("message", () =>
  process.send({
    cpu: Object.values(process.cpuUsage()).reduce((a, b) => a + b, 0) / 1000,
    rss: process.memoryUsage.rss() / 2 ** 20,
  })
)
// Otherwise an interrupted benchmark leaves the server running.
process.on("disconnect", () => process.exit())
