# Bitburner Lab Baseline (`ai-lab/bitburner-refactor`)

- **Timestamp**: 2026-11-27 12:18 (+08:00)
- **Base Commit**: `96b6854` (`dev` — `MISC: Remove accidental '$' in darknet literature file (#3245)`)
- **Lab Branch**: `ai-lab/bitburner-refactor`
- **Package Version**: `bitburner@3.0.2`
- **Runtime Toolchain**: Node `v24.19.0`, npm `11.17.0` (`npm.cmd ci` -> 1308 packages installed cleanly on Windows)
- **Dev Server Port**: Fixed `16373` (`http://127.0.0.1:16373`)

## Native Verification Gate Baseline (Unmodified Upstream)

| Check                           | Command                                                                                           | Exit Code | Result                                                                                                   |          Duration           |
| :------------------------------ | :------------------------------------------------------------------------------------------------ | :-------: | :------------------------------------------------------------------------------------------------------- | :-------------------------: |
| **Native Jest Suite**           | `npm.cmd test -- --verbose=false`                                                                 |    `0`    | **59/59 suites passed**, **4579 passed**, 4 skipped (upstream), 4583 total, **141/141 snapshots passed** | `134.75s` (concurrent load) |
| **TypeScript Typecheck**        | `npm.cmd run typecheck` (`test/tsconfig.json`, `tsconfig.declarationCheck.json`, `tsconfig.json`) |    `0`    | **0 errors** across all 3 projects                                                                       | `107.66s` (concurrent load) |
| **ESLint (`--max-warnings 0`)** | `npm.cmd run lint:report`                                                                         |    `0`    | **0 errors, 0 warnings** across `src` and `test`                                                         | `127.95s` (concurrent load) |
| **Webpack Dev Build**           | `npx.cmd webpack --mode development`                                                              |    `0`    | `webpack compiled successfully`                                                                          |          `40.14s`           |

### Baseline Observations

- Jest printed an upstream teardown warning: `A worker process has failed to exit gracefully and has been force exited` (likely un-cleared timers in tests/engine — tracked for audit).
- On this Windows host, PowerShell execution policy blocks `npm.ps1`/`npx.ps1`; all CLI commands must invoke `npm.cmd` / `npx.cmd`.

## Performance Micro-Benchmarks (Pre-Optimization Baseline)

Measured via `$env:RUN_BENCH="1"; npx.cmd jest test/lab/baselineBench.test.ts --verbose` (`test/lab/benchmark.ts`, unmodified `src/` baseline except PR #1 StockMarket which is not benchmarked here):

| Benchmark                                         | Iterations | Total (ms) |   Avg (ms) |            Throughput | Details                                   |
| :------------------------------------------------ | ---------: | ---------: | ---------: | --------------------: | :---------------------------------------- |
| **Hacking + Grow formulas (9 fns/iter)**          |     50,000 |  `192.485` |  `0.00385` | `259,760.9 iters/sec` | 450,000 calls (~2.34M calls/sec)          |
| **`PortHandle` write+read (steady depth=50)**     |     20,000 |    `2.049` |  `0.00010` | `9,763,241.4 ops/sec` | `MaxPortCapacity=50`, pre-filled FIFO     |
| **`PortHandle` write+read (empty churn)**         |     20,000 |    `4.755` |  `0.00024` | `4,205,833.5 ops/sec` | Depth `0->1->0` Map insert/delete churn   |
| **`Terminal.append` at max capacity 500**         |      5,000 |    `0.974` |  `0.00019` | `5,131,889.6 ops/sec` | `MaxTerminalCapacity=500`, `splice(0, 1)` |
| **Full `getSaveData()` + `loadGame()` roundtrip** |          5 |  `154.559` | `30.91182` | `32.4 roundtrips/sec` | `avgPayloadBytes=19563`                   |
| **`Engine.updateGame(1)` headless tick**          |        500 |   `55.982` |  `0.11196` |  `8,931.4 cycles/sec` | Playtime delta `100000 ms`                |

## Lab Verification Suite Baseline (Round 1)

- `test/lab/saveRoundtrip.fuzz.test.ts`: **25 tests** (7 legacy `.gz` fixtures + 18 seeded double-roundtrip fuzz tests)
- `test/lab/formulas.boundary.test.ts`: **17 tests** (operational grids, monotonicity, extreme boundaries, 500 seeded property checks)
- `test/lab/baselineBench.test.ts`: **1 test** (smoke mode in default `npm.cmd test`, full telemetry under `RUN_BENCH=1`)
- **Total Lab Tests**: **43 passed / 43 total** (`npx.cmd jest test/lab`, 0 ESLint warnings, 0 TypeScript errors)

---

## Late-Game Performance Dual-Baseline (Pre-Optimization Lock @ `6c10a23`, 2026-11-27 21:53)

- **Authentic Heavy Endgame Save**: **`2,000` active running scripts**, **`155–156` servers (`115` running scripts, `600` unique keys on `home`)**, **StockMarket (33 stocks + 66 orders) + Gang (12 members + warfare) + Corporation (2 divs × 6 cities + 3 TA.II products) + Bladeburner (Operation) + `8` active Sleeves + Stanek's Gift + 20 Hacknet Servers + Darknet ALL active**.

### A. Game-Loop Logic (`test/lab/lateGameProfiler.test.ts`, `RUN_PROFILE=1`, 300 ticks)

- **`Engine.updateGame(1)`**: **`0.466 ms` mean** | `0.134 ms` p50 | **`2.202 ms` p95** | **`3.735 ms` p99** | **`7.169 ms` max**
- **Top 3 Heaviest Subsystems (amortized per tick, sum `0.2297 ms/tick`)**:
  1. **`sleeves.forEach(process(1)) [8]`**: **`0.0773 ms/tick` (`33.6%`)** (raw p95 `0.4304 ms`)
  2. **`corporation (store+process)`**: **`0.0371 ms/tick` (`16.1%`)** (raw p95 `0.3652 ms`)
  3. **`processHacknetEarnings(1) [20]`**: **`0.0313 ms/tick` (`13.6%`)**
     _(#4 `calculateAchievements()`: `0.0185 ms/tick` / `8.1%`, raw mean `0.0927 ms`, p95 `0.1813 ms`)_
- **Key Logic / Autosave Hot Paths**:
  - `getSaveData(false)` [WITH 2,000 scripts]: **`52.38 ms` mean / `61.7 ms` max** (`1.26 MB` JSON, `+32.0 ms` / `+157%` over `getSaveData(true)` `20.38 ms`)
  - `saveAllServers()` [2,000 scripts]: **`25.27 ms` mean / `27.4 ms` max**
  - `GetAllServers(false)` [116 srv]: **`14.06 µs/call`** (`71,104 ops/s`)
  - `BaseServer.isRunning(miss)` [600 keys]: **`12.59 µs/call`** (`79,431 ops/s`, 9.4× slower than hit)
  - `NS proxy` (`ns.port.peek` / `getServerMoneyAvailable` / `formulas.hackChance`): **`1.52 / 2.77 / 3.07 µs/call`** (`657k / 360k / 325k ops/s`)

### B. Real Chrome `16373` UI Rendering (`ui_perf_bench_16373.py before`, 0 console/page errors)

- **Active Scripts (`2,000` live scripts across `115` servers)**:
  - Cold switch (`10/page`, 3 trials): **`138.96 ms` mean** (max **`152.72 ms`**; Long Task max `72 ms`)
  - Heavy switch (`100 servers/page`): **`200.83 ms`** (Long Task `118 ms`)
  - Expand `home` (`100 scripts/page`): **`278.88 ms`** (Long Task `140 ms`)
  - **Every 400ms live poll refresh** (`2,800 ms` window): **6/6 ticks triggered Long Tasks averaging `132.2 ms` (max `150 ms`)**, **`793 ms` total main-thread blocking (`28.3%` frozen)**, `6` jank frames `>50 ms` (max gap `133.4 ms`)
  - Search filter typing: **`94.27 ms` mean** (max **`365.39 ms`**)
- **Terminal (`10,000` rendered DOM `<li>` lines, `MaxTerminalCapacity = 10000`)**:
  - 10,000-line `ns.tprint()` flood + paint: **`1,916.19 ms`** (max Long Task **`1,207 ms`**, total blocked **`1,642 ms`**)
  - Typing a character at 10,000 lines (idle output): **`33.27 ms` mean** (`p50 33.32 ms`, `max 35.18 ms`, 0 Long Tasks)
  - **Typing a character at 10,000 lines under live `ns.tprint()` (1 line / 100ms)**: **`915.60 ms` mean** | **`1,003.61 ms` p50** | **`2,212.80 ms` p95/max** (**39 Long Tasks totaling `17,372 ms` blocked** across 20 keystrokes!)

---

## Late-Game Performance Optimization Final Results (Waves A–D @ `62fe9a7`, 2026-11-28 03:34)

- **Wave A (`5b13af2`, Terminal 10k Virtualization)**:
  - 10,000-line flood: `1,916.19 ms` (`1,207 ms` max LT) -> **`197.52 ms` (`0` LT, `9.7×`)**
  - Typing under live 100ms `tprint`: `915.60 ms` mean / `2,212.80 ms` max (`39` LT) -> **`33.25 ms` mean / `34.36 ms` max (`0` LT, `27.5×–64.4×`)**
  - DOM & Heap @ 10k lines: `#terminal > li` `10,000 -> 77` (`-99.2%`), CDP `Nodes` `51,818 -> 5,242` (`-89.9%`), Post-GC JS Heap `126.62 MB -> 99.99 MB` (`-26.63 MB`)
  - 1h equivalent continuous `tprint` soak (`36,000` lines): steady-state `12k -> 36k` heap drift `+0.22 MB`, CDP node drift `-12`, `<li>` `82 -> 82` (flat, zero leak)
- **Wave B (`ee5bac3`, Active Scripts + `SidebarRoot`)**:
  - 400ms live poll (`2,800 ms` window, `home` expanded 100/page): `6` LT avg `132.2 ms` (`28.3%` frozen, `45 FPS`) -> **`0` LT, `0.0%` blocked, `60.0 FPS` locked (`16.8 ms` max frame gap)**
  - Search filter typing: `94.27 ms` mean / `365.39 ms` max -> **`58.35 ms` mean / `33.51 ms` p50 / `166.82 ms` max**
- **Wave C (`42bbd7f`, Byte-Exact Autosave)**:
  - `saveAllServers()` [2,000 scripts]: `25.27 ms` -> **`7.61 ms` (`3.32×`, `-69.9%`)**
  - `getSaveData(false)` [2,000 scripts]: `52.38 ms` -> **`32.15 ms` (`1.63×`, `-38.6%`)**; `perfEquivalence.test.ts` 100-tick SHA-256 100% bit-exact
- **Wave D (`62fe9a7`, Save-Load `compile()` Deduplication)**:
  - Headless `saveLoadProfiler.test.ts`: isolated `compile()` (575 copies) `96.40 ms` -> **`5.61 ms` (`17.2×`, `-94.2%`)**; `loadAllRunningScripts` `147.64 ms` -> **`71.87 ms` (`2.05×`, `-51.3%`)**; total 5m cold boot `321.37 ms` -> **`287.49 ms`**
  - Real Chrome `16373` counterbalanced 5-pair A/B (`load_perf_bench_16373_ab.py`, `2,000` scripts, `0` errors): `boot_after_dcl` `625.14 ms` -> **`536.55 ms` (`-88.59 ms`, `-14.2%`, 5/5 pairs faster)**; `ui_visible` `1,284.40 ms` -> **`1,202.63 ms` (`-81.77 ms`)**; `first_paint` `1,328.99 ms` -> **`1,243.82 ms` (`-85.17 ms`)**
