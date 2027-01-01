# Performance investigation

Constraint: documents must keep `Cache-Control: no-store` in production (PR #48),
so routes stay `force-dynamic`. Static prerendering is measured but not shipped.

- [x] Map architecture and workloads
- [x] Benchmark harness (`scripts/bench/`), correctness snapshot, baseline
- [x] Profile and rank bottlenecks
- [x] Wave 1: eight parallel investigations in isolated worktrees
- [x] Integrate winners one at a time, verify each against the snapshot
- [x] Reprofile, wave 2
- [x] Final report

Review: see `performance-report.md`.
