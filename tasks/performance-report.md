# Performance report

Baseline `c097e02`, final `916dd65`. M1 Pro, Node 22.17, `next start`. **Nothing here was
measured on Netlify.** The traffic mix is an assumption (50% guides, 15% home, 10% `/courses`,
10% course pages, 15% other), because no analytics were available.

## Outcome

There is no site-wide 10x. Mixed throughput is **2.2 to 2.5x** higher. Two narrow paths pass or
approach 10x: the guide metadata script (12x) and agent search (6 to 7x).
Pages now sit at the floor set by Next.js 14.0.1 for dynamic rendering. The only route found to
~10x per page is static documents, which PR #48 removed because Netlify then dropped `no-store`.

## Baseline and final

Two paired runs, alternating builds. "Real" means beyond the noise measured between identical builds.

| Metric                       | Before         | After         | Real?                     |
| ---------------------------- | -------------- | ------------- | ------------------------- |
| Mixed throughput, 10 clients | 114 / 115 rps  | 289 / 254 rps | yes                       |
| Mixed p50                    | 67 / 69 ms     | 33 / 37 ms    | yes                       |
| Mixed p95                    | 177 / 173 ms   | 52 / 66 ms    | yes                       |
| Mixed p99                    | 1003 / 1088 ms | 61 / 78 ms    | yes, almost all one route |
| CPU per mixed request        | 12.3 / 11.0 ms | 4.4 / 4.9 ms  | yes                       |
| Peak RSS                     | 374 / 409 MB   | 345 / 352 MB  | borderline                |
| Guide p50 change             |                | -25% / -29%   | yes                       |
| `/courses` p50 change        |                | -52% / -55%   | yes                       |
| `/guides` p50 change         |                | -22% / -23%   | yes                       |
| Agent search p50 change      |                | -84% / -85%   | yes                       |
| Home, course page, `.md`     |                | no change     | within noise              |

First request in a fresh process (5 per route, medians; add ~200 ms boot, unchanged):

| Route        | Before | After |     | Route        | Before | After |
| ------------ | ------ | ----- | --- | ------------ | ------ | ----- |
| guide        | 165 ms | 89 ms |     | `/guides`    | 104 ms | 97 ms |
| guide folder | 121 ms | 90 ms |     | agent search | 74 ms  | 68 ms |
| `/courses`   | 122 ms | 89 ms |     | `.md`        | 55 ms  | 49 ms |
| course page  | 98 ms  | 83 ms |     | home         | 85 ms  | 82 ms |

Cold visit in headless Chrome (3 runs, bytes on the wire). First paint locally did not change.

| Page         | Before              | After               |
| ------------ | ------------------- | ------------------- |
| home         | 390 KB, 22 requests | 276 KB, 15 requests |
| resume guide | 293 KB, 19          | 214 KB, 15          |
| `/courses`   | 444 KB, 18          | 239 KB, 15          |
| course page  | 316 KB, 22          | 194 KB, 14          |
| 404          | 493 KB, 19          | 229 KB, 14          |
| scheduling   | 404 KB, 23          | 284 KB, 20          |
| `/sitemap`   | 370 KB, 53          | 196 KB, 14          |

## Ranked bottlenecks

| #   | Bottleneck                                          | Evidence                                        | Ceiling                            | Status    |
| --- | --------------------------------------------------- | ----------------------------------------------- | ---------------------------------- | --------- |
| 1   | Markdown re-rendered on every guide request         | 41% of guide CPU                                | guide cost falls to the page floor | fixed     |
| 2   | `/courses` serialised its data into the HTML twice  | 352 of 389 KB was scripts                       | same                               | fixed     |
| 3   | Agent search read ~74 files one by one per query    | ~10 of 11 ms; ~1 s under load, all of mixed p99 | ~0.9 ms                            | fixed     |
| 4   | Every visible link prefetched a dynamic page        | up to 132 requests per page                     | 0                                  | fixed     |
| 5   | Course catalogue shipped to browsers and middleware | 33 KB gz per course page                        | 0                                  | fixed     |
| 6   | First date format loads locale data                 | 11.5 ms per process                             | 0                                  | fixed     |
| 7   | React/Next `setTimeout(0)` chain                    | 9 to 10 timers, ~1.2 ms each                    | ~9 ms per page                     | framework |
| 8   | Next boot and first render                          | ~200 ms + ~80 ms                                | -                                  | framework |

## Accepted changes

| Commit    | Change                                  | Measured effect                                               | Trade-off                                                  |
| --------- | --------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------- |
| `68f4c45` | Guides rendered to HTML at build time   | guide CPU 19-23 to 7-8 ms, first request 132 to 75 ms         | webpack loader to maintain                                 |
| `04185af` | No course data in `/courses` HTML       | p50 28 to 14 ms, 74 to 8 KB gz                                | data lives in the JS bundle                                |
| `ea4a98d` | Agent search index kept in memory       | p50 10.1 to 1.3 ms                                            | 1.6 MB; first query unchanged                              |
| `2390a4c` | Folder listings read concurrently       | folder p95 under load 404-589 to 152-160 ms (with search)     | none                                                       |
| `a76544b` | Site map tree built once per process    | `/guides` + `/sitemap` p50 17.6 to 14.4 ms                    | warm instances only                                        |
| `81f4242` | Course pages rendered on the server     | JS 150 to 107 KB gz (with next row); fixes 8 hydration errors | "as of" uses the server's date                             |
| `0082438` | Id list for middleware and course links | middleware 360 to 100 KB                                      | second generated file                                      |
| `1cc7002` | Scheduling graph really loads lazily    | first-load JS 224 to 111 KB gz                                | graph data trimmed to its 8 courses                        |
| `7bdcf62` | Links no longer prefetch                | 132 to 0 prefetches                                           | none against the original: a click always fetched the page |
| `2f9cd8d` | Search index loads when search is used  | 78 KB less per page locally                                   | first results slower on slow networks (~130 to ~600 ms)    |
| `811750c` | Smaller images                          | slow 4G LCP: home 1950 to 1624 ms, 404 2758 to 880 ms         | lossy WebP, PSNR above 41 dB                               |
| `410d9e2` | Dates without Intl                      | first request -11 to -13 ms                                   | English only, as before                                    |
| `2c61bef` | Unused parser left out of the bundle    | first request about -5 ms                                     | none known                                                 |
| `ef56271` | Metadata from two git processes         | 5.5 to 0.45 s, identical output                               | longer script                                              |

`916dd65` fixes three regressions found by an independent review: a stray file beside a guide broke
the build, Enter pressed before search results arrived was lost, and wrong-case guide URLs gave a
500 on macOS (now 404, as on Linux).

Later review fixes: guides without frontmatter or a final newline render in full, and the build stops
if git history can't be read. The speed figures above were measured at `916dd65`, before these.

## Rejected experiments

| Experiment                                          | Result                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| Static documents                                    | 0.8 to 2.1 ms p50, but loses `no-store` on Netlify (PR #48)                    |
| Replace `setTimeout(0)` with `setImmediate`         | home 13 to 4 ms, no throughput gain; patches a global timer                    |
| Async footer                                        | 1 to 2 ms p50 on some pages, no throughput gain; relies on a Next 14.0.1 quirk |
| In-memory markdown cache                            | warm guide CPU 15.1 to 8.6 ms, nothing on first views; build time wins         |
| Cached HTML string                                  | 0.3 to 0.5 ms better than cached elements                                      |
| Concurrent reads in search                          | p99 ~1000 to ~171 ms; replaced by the index                                    |
| Larger / smaller V8 heap                            | +2-5% rps for ~40% more memory / -16% rps                                      |
| Async-context-frame flag                            | about +20% rps; needs a newer Node than `.nvmrc` pins                          |
| Compile cache                                       | boot ~240 to ~200 ms; needs Node 22, unlikely to persist on Netlify            |
| Narrower middleware matcher                         | no measurable change                                                           |
| Build-time frontmatter index                        | 4 to 8 ms, first request only                                                  |
| Faster course lookups                               | scans cost about 1 microsecond                                                 |
| Hero preload at high priority, CSS purge, AVIF hero | no net gain, or a compatibility risk                                           |

A first version of `7bdcf62` prefetched whole pages on hover, focus or touch (hovered click 342 to
124 ms). It was dropped: Next reuses such a page for five minutes, so a click 40 seconds after a hover
made no request, and a tab left open across a deploy could show the old page.

## Correctness

- `scripts/bench/snapshot.mjs` compares 1,369 responses. Status codes and compared headers match the
  original, and every HTML document keeps `no-store`. Visible changes: image URLs on home and 404
  pages, and an automatic image preload hint missing from two guides.
- React payload differences are expected where components moved between client and server.
- The oracle was tested by injecting 11 faults: the first version caught 3, the current one all 11.
- Build, lint, types, formatting and 10 tests pass.

## Not verified

- Speed on Netlify. On the deploy preview, 13 routes return the same status and cache headers as the
  live site, and the main pages load in Chrome without errors.
- The commit step of the weekly course update. The script itself was run in a separate copy and wrote
  203 courses with matching ids.
- The browser benchmark on Node 20. Build and tests pass there in CI.
- In `next dev`, the first refresh right after editing a guide can briefly show the old text.

## Existing issues, left alone

- `/courses/syllabi` is in the sitemap but returns 404; `/sitemap` links to `/api` and `/.well-known`.
- `lastModified` in `guide-metadata.json` is the first commit's date, not the last.
- Going from a course back to `/courses` keeps the old tab title.
- `build.yml` duplicates `ci.yml`.

## Reproduce

```bash
git worktree add ../base c097e02
(cd ../base && npm ci && npx next build) && npx next build
node scripts/bench/server.mjs --base ../base --dir .   # paired, ~80 s, needs a quiet machine
node scripts/bench/cold.mjs --base ../base --dir . --n 5
node scripts/bench/browser.mjs --dir .                 # needs Chrome
node scripts/bench/profile.mjs --dir . --urls /guides/career/resume --out flame.svg
node scripts/bench/snapshot.mjs --dir ../base --out a.json
node scripts/bench/snapshot.mjs --dir . --out b.json
node scripts/bench/snapshot.mjs --compare a.json b.json
```

Minimum change to believe: home/guide p50 9%, course page 10%, `/courses` 3%, throughput 5%, CPU 20 to 40%.
