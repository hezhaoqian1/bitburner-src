# Bitburner Deep Refactoring & Evolution Roadmap (`ROADMAP.md`)

> Strictly 100% backward compatible with Bitburner v3.0.2 JSON/gz saves and all Netscript APIs. Every PR passes full Jest + Lab tests + Typecheck + ESLint + Build + Red-Team `reviewer-agent` `APPROVE`.
> Updated with `reviewer-agent` Round 1 《技术债与风险清单》(14 P0s, 13 P1s, 5 P2s).

## Track A: Core Game Subsystems — Numeric Safety & Decoupling

- [x] **PR #1 (COMMITTED — Slot 1 + Red-Team `APPROVE`)**: **Stock Market Order Processing & Numeric Hardening** (`src/StockMarket/`)
  - P0-10 (`OrderProcessing.tsx` splice during `for..of`), P1-11 (clock-skew freeze, `placeOrder` finite/positive validation, missing `Orders[symbol]` crash, `BuyingAndSelling` `NaN`/`Infinity` & `origCost` guards, `+Infinity` Netscript compat), P1-05 (`StockMarketPromise` reset on delete/init/load).
- [x] **PR #2A (COMMITTED `e4cc0e1` — Red-Team `APPROVE`)**: **Hacking, Grow, Weaken & Server Math Zero-NaN / Zero-Deadlock Hardening** (`src/Hacking.ts`, `src/Server/ServerHelpers.ts`, `src/Server/formulas/grow.ts`, `src/Server/Server.ts`, `src/PersonObjects/formulas/intelligence.ts`, `src/Netscript/NetscriptHelpers.tsx`)
- [x] **PR #2B (COMMITTED `fbca855` — Red-Team `APPROVE`)**: **Hacknet Formulas, Nodes, Servers & HashManager Hardening** (`src/Hacknet/`)
- [x] **PR #2C (COMMITTED `e9fa98b` — Red-Team `APPROVE`)**: **Work, Reputation & Sleeve Cycle-Caching Hardening** (`src/Work/`, `src/PersonObjects/formulas/reputation.ts`, `src/PersonObjects/Sleeve/Work/`)
- [x] **PR #4A (COMMITTED `8eb991f` — Red-Team `APPROVE`)**: **Netscript Worker Lifecycle, Forced-Kill Resource/RAM Recovery & `RunningScript` Save/Log Safety** (`src/NetscriptWorker.ts`, `src/Netscript/killWorkerScript.ts`, `src/Netscript/WorkerScript.ts`, `src/NetscriptFunctions.ts`, `src/Script/RunningScript.ts`)
- [x] **PR #4B (COMMITTED `a5d451a` — Red-Team `APPROVE`)**: **Netscript Timers (`asleep`/`spawn` 32-bit Overflow & Kill/Prestige Cleanup) + `NetscriptPort` Hardening** (`src/Netscript/SafeTimeout.ts`, `WorkerScript.ts`, `killWorkerScript.ts`, `NetscriptHelpers.tsx`, `NetscriptFunctions.ts`, `NetscriptWorker.ts`, `NetscriptPort.ts`)
- [ ] **PR #4C (Next — Slot 1, Small 4-File Slice)**: **Compiler `moduleCache` Eviction, `export *` / Prefix-Safe Static RAM & `APIWrapper` Hardening** (`src/NetscriptJSEvaluator.ts`, `src/Script/Script.ts`, `src/Script/RamCalculations.ts`, `src/Netscript/APIWrapper.ts`)
- [ ] **Live Browser E2E Playtest (`http://127.0.0.1:16373` — Running Now!)**: Build cleanly, play `hack n00dles` -> buy server -> write & run Netscript -> Stock Market UI -> import `v3.0.1.gz`, assert 0 console/page errors, screenshot, shut down cleanly.
- [x] **Balance Report (`BALANCE_REPORT.md` — Verified by Red-Team `APPROVE`)**: Authentic post-fix 48h multi-seed curves + strict DEC-011 Class I (设计如此) vs Class II (真 Bug) taxonomy.
- [ ] **PR #3 (Planned)**: **Engine Loop, Corporation, Gang & Bladeburner Correctness + Decoupling** (`src/engine.tsx`, `src/Prestige.ts`, `src/Corporation/`, `src/Gang/`, `src/Bladeburner/`)
  - P0-09 (`Engine.start` `this`-binding & try/catch resilience), P0-11 (`Division.processProducts` `break` -> `continue`), P0-12 (`Corporation.getCycleDividends` negative-profit `NaN` & Smart Supply negative-buy corruption), P0-13 (`Gang.ts` `return` -> `continue` & div-by-zero territory `NaN`, `Bladeburner.infiltrateSynthoidCommunities` `0^-0.5 = Infinity`), P1-05 (reset all 5 `PromisePair`s on prestige), P1-12 (`Bladeburner` training stamina/comms/log spam/overflow), P1-13 (`Corporation` `NaN` revenue/expenses & `Product.finishProduct` div-by-zero).
  - Structural decoupling of `Bladeburner.ts` (1531 LOC) and `Division.ts` (1110 LOC) into cohesive pure sub-modules while keeping 100% save key compatibility.

## Track B: Netscript Runtime, Concurrency, Save Integrity & RAM Engine Hardening

- [ ] **PR #4 (Planned)**: **Netscript Runtime, Worker Lifecycle, Timers, Ports & RAM Engine Hardening**
  - P0-05 (`createAndAddWorkerScript` RAM rollback on throw + `loadAllRunningScripts` per-script error isolation).
  - P0-06 (`killWorkerScript` always delete from `workerScripts`, `atExit` re-entrancy & zombie prevention, clear `delay`/`delayReject`).
  - P0-07 (`NetscriptJSEvaluator` `moduleCache` eviction on rejected compilation + circular-import optimization).
  - P0-08 (`ns.spawn` & `ns.asleep` timer tracking/cleanup on kill & prestige + 32-bit `setTimeout` overflow protection).
  - P1-04 (`RamCalculations.ts` relative re-export resolution & `export * from` support).
  - P1-06 (`NetscriptPort.ts` clone-before-insert & empty/dead-waiter leak cleanup), P1-07 (`NSProxyHandler.get` `Object.hasOwn` & `field !== null`), P1-08 (consistent `roundToTwo` RAM accounting), P2-1 (`RunningScript.log` off-by-one & capacity trim).
- [ ] **PR #5 (Planned)**: **Save/Load Atomic Safety & Legacy Migration Fixes** (`src/SaveObject.ts`, `src/utils/SaveDataMigrationUtils.ts`, `src/utils/Validator.ts`, `src/Server/AllServers.ts`, `src/Script/RunningScript.ts`, `src/DarkNet/controllers/NetworkGenerator.ts`)
  - P0-04 (`SaveDataMigrationUtils.ts:607-614` Spring Water export forward-splice bug).
  - P1-10 (`lastNodeRest` typo, `try/finally` on `ExcludeRunningScriptsFromSave`, atomic `AllServers` swap, `Validator.ts` `NaN` check, `RunningScript.dataMap ?? {}`, empty `StockMarketSave` clean fallback, `VersionSave` reset).
  - Darknet Save/Load Non-Idempotence (`NetworkGenerator.ts:155-176`): rebuild `DarknetState.Network` deterministically from loaded `DarknetServer`s without random `balanceDarknetServers()` deletion or edge re-rolling.

## Track C: Headless Long-Term Economic Simulation & Verification Lab (`test/lab/`)

- [ ] **Lab Suite #1 (In Progress — Slot 2)**: **Save Roundtrip Fuzzing + Formulas Boundary + Micro-Benchmark Harness** (`test/lab/`)
- [ ] **Lab Suite #2 (Planned — Slot 2)**: **StockMarket + Formulas P0/P1 Regression Tests** (immediately locking regressions for PR #1 & PR #2, including multi-order splice, `numCycleForGrowthCorrected` ULP > 2^53, `mockPlayer`/`mockServer`, `Server.changeMaximumMoney`)
- [ ] **Lab Suite #3 (Planned — Slot 2)**: **Headless Accelerated Multi-Hour Economic Balance Simulator** (24h–72h accelerated ticks across Hacking, StockMarket, Hacknet, Gang, Bladeburner, Corporation; curves, zero `NaN`/`Infinity`, mid-run save/load determinism)
- [ ] **Lab Suite #4 (Planned — Slot 2)**: **Netscript Concurrency, Port, RAM & Leak Stress Suite** (`export *` RAM, `atExit` re-entrancy, deleted-server kill cleanup, `moduleCache` failure recovery, `spawn`/`asleep` prestige cleanup)

## Track D: Retro Cyberpunk Terminal UI & Player Experience Enhancements

- [ ] **PR #6 (Planned)**: **Terminal & LogBox Performance Overhaul + `saveValue(undefined)` Crash Fix**
  - P0-14 (Fix BOTH root causes of upstream `TerminalInput` `saveValue(undefined)` crash + move `TerminalRoot` `doScroll()` out of render with smart auto-scroll).
  - P1-01 (Stable monotonic IDs for Terminal & RunningScript logs, memoized `styles` in `LogBoxManager`, lazy `LogBoxProperties` + unmount cleanup — O(N²) -> O(1) per log line).
  - P1-02 (`LogBoxManager` `outerWidth` -> `innerHeight`, cancel resize debounce on unmount), P1-03 (Bash `Ctrl+N`/`Ctrl+D`, async TAB stale-value guard, `Terminal.timedAction` `clearTimeout`), P2-2 (`ANSIITypography` fast-path non-ANSI, hoist static color maps, remove `any`).
- [ ] **PR #7 (Planned)**: **Cyberpunk Terminal UX & Visual Network Topology / Asset Analytics + Live Browser Verification (`http://127.0.0.1:16373`)**
  - Terminal UX & shortcut upgrades + visual network topology / asset diagnostics keeping Bitburner's retro cyberpunk aesthetic.
  - Real browser verification on `http://127.0.0.1:16373`: launch app, execute terminal commands & script runs, inspect console = 0 errors, capture verification screenshots.
