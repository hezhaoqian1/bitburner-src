# Architecture & Human Decisions Log (`DECISIONS.md`)

> Records all explicit architectural decisions, lab rules, and hourly human guidance. Synced immediately to all 3 persistent subagents.

## 2026-11-27 — Round 0 Initial Lab Charter

- **DEC-001 (Branch & Isolation)**: All lab work stays strictly on `ai-lab/bitburner-refactor` (never touch `dev`/`main`/`master`). Only the Director executes `git commit`.
- **DEC-002 (Port Pinning)**: Local frontend dev server runs on fixed port `16373` (`http://127.0.0.1:16373`) for live interactive playtesting and browser verification.
- **DEC-003 (Zero-Conflict 4-Way Ownership)**:
  - Director: Root tracking docs, diff coordination, regression verification, sole `git commit`.
  - Slot 1 (`rpg-engine-agent`): `src/` only.
  - Slot 2 (`sim-test-agent`): `test/lab/` only.
  - Slot 3 (`reviewer-agent`): Read-only codebase audit & mandatory pre-commit `APPROVE`/`REQUEST_CHANGES` gate.
- **DEC-004 (Strict Quality & Compatibility Gates)**: Zero `any` / `@ts-ignore` / new `eslint-disable` / weakened tests; 100% save JSON/gz backward compatibility and Netscript API compatibility.
- **DEC-005 (Windows PowerShell Execution)**: Use `npm.cmd` and `npx.cmd` across all automation due to PowerShell script execution policy.

## 2026-11-27 13:04 (+08:00) — Hour 1 Human Check-In & Strategic Steering

- **DEC-006 (Zero-NaN / Zero-Deadlock / 100% Save Compatibility First)**:
  - Top priority invariant: Guarantee **100% backward compatibility with existing player JSON/gz saves** and **zero `NaN` / zero deadlock / zero infinite loop** across the core game loop and formulas.
  - **Hour 2 Primary Vertical Focus**: Deep dive into **【黑客公式与股票经济平衡】** (land PR #1 Stock Market + Lab Save/Formula/24h Economic Simulator suites -> land PR #2 Hacking/Grow/Server/Hacknet/Work/Sleeve zero-NaN/zero-deadlock hardening -> land PR #3 Engine/Corp/Gang/Bladeburner zero-NaN/zero-deadlock & decoupling), then roll directly into **Netscript 并发调度与 RAM 回收 (PR #4)** once economic/formula safety is sealed.
  - **UI Live Verification Mandate**: Whenever UI/terminal changes land, launch `http://127.0.0.1:16373` in a real headless browser, exercise terminal workflows, capture verification screenshots, and assert **zero Console errors**.

## 2026-11-27 13:06 (+08:00) — Resource Alert & Ops Constraints (Mandatory Host Protection)

- **DEC-007 (Strict Memory/CPU Concurrency Caps — Do NOT Violate)**:
  1. **Test/Build Worker Caps**: ALL Jest runs MUST pass `--maxWorkers=2` (or `--runInBand` for small/targeted runs). NEVER run `tsc` and `eslint` concurrently — serialize `tsc`, `eslint`, and `jest` strictly one at a time.
  2. **Single Heavy-Task Lock**: At most **1 heavy task** (full Jest suite / benchmark / webpack build / full `tsc`) running across this repo at any instant. Subagents run ONLY targeted single-file/folder checks (`npx.cmd jest --runInBand <file>`) and MUST queue full-repo tests/typecheck/build through the Director.
  3. **No Lingering Processes & Lean Benchmarks**: Immediately close any dev server, watch process, or browser instance right after use. Keep benchmark iterations small-scale first to prevent memory spikes.

## 2026-11-27 13:46 (+08:00) — Surprise Anti-Sloppiness Quality Audit (`DEC-008`)

- **DEC-008 (Feature Freeze -> Fix >=3 Red-Team Real Hazards First)**:
  - **Pause all new gameplay/UI feature additions** immediately.
  - `reviewer-agent` conducts an uncompromising re-audit of all recent commits (`6d0570a`), PR #2 (`pr2_formulas_numeric.diff`), AND the 4 critical hazard classes:
    1. Legacy save import crashes on missing fields (`SaveObject.ts` / `AllServers.ts` / `RunningScript.ts` / `StockMarket.ts` / `SaveDataMigrationUtils.ts`).
    2. Floating-point precision / division-by-zero producing `NaN`.
    3. Unreleased resources after forced script `kill` (`killWorkerScript.ts` / `NetscriptWorker.ts` / `NetscriptPort.ts` / `NetscriptFunctions.ts` `asleep`/`spawn` timers).
    4. React terminal high-frequency refresh frame drops (`TerminalRoot.tsx` / `OutputTypes.tsx` / `ANSIITypography.tsx` / `LogBoxManager.tsx`).
  - Fix ALL verified hazards cleanly, add automated regression tests that strictly reproduce each hazard, and pass Red-Team `VERDICT: APPROVE` + serialized `DEC-007` full verification gate before resuming any new features.

## 2026-11-27 14:24 / Post-Quota-Reset Revival — Hourly Steering (`DEC-009`)

- **DEC-009 (Post-Quota Revival & Vertical Deepening)**:
  - Quota temporarily exhausted (`HTTP 429`) from `13:56`–`15:58 (+08:00)` pausing `reviewer-agent` and `sim-test-agent`; now revived on exact same persistent `conversationId`s.
  - **Priority Invariant**: Maintain 100% existing player save compatibility + zero `NaN` / zero deadlock in the core game loop.
  - **Immediate Execution Queue (Feature Freeze Maintained Under `DEC-008`, Resource Cap Under `DEC-007`)**:
    1. Clear Red-Team approval and commit **PR #2** (18-file Hacking/Grow/Server/Hacknet/Work/Sleeve zero-`NaN`/zero-deadlock hardening, already 59/59 upstream Jest + `tsc` green) + **Lab Suites #1–#2** (64/64 tests incl. 7 legacy `.gz` roundtrips, 18 seeded fuzz roundtrips, 19 StockMarket regressions, 48h headless economic simulator).
    2. Immediately attack **Netscript 并发调度、强制 kill 资源释放与 RAM 回收 (PR #4)** + **旧存档导入缺失字段安全与迁移修复 (PR #5)** + **Corp/Gang/Bladeburner/Engine 零 NaN/死锁修复 (PR #3)** — resolving every DEC-008 hazard with reproducing regression tests.
    3. Then land **终端大日志渲染性能修复 (PR #6)** (`TerminalRoot` 渲染期 `doScroll` 泄漏、稳定 key 恢复 `React.memo`、`LogBoxManager` 内联对象、`TerminalInput` `saveValue(undefined)` 双根因修复) and execute real headless browser verification on `http://127.0.0.1:16373` with screenshot & **zero Console errors**.

## 2026-11-27 16:18 (+08:00) — Director Strategic Steering & Deep-Investment Amendment (`DEC-010`)

- **DEC-010 (Small Subsystem Commits + 48h `BALANCE_REPORT.md` + Netscript PR #4 + Unlimited Depth Investment)**:
  1. **Small Cohesive Subsystem PRs & Fast Commit Cadence**: Stop bundling 18+ files into mega-PRs. Immediately split PR #2 into 3 cohesive subsystem commits (`Hacking/Grow/Server`, `Hacknet`, `Work/Sleeve`), and keep all future PRs small and modular (review a small cohesive slice, commit immediately).
  2. **Upgrade Headless Simulator to Economic Balance Discovery (`BALANCE_REPORT.md`)**: Run **48h** simulations for both Profile A and Profile B, chart per-income-source share curves over time, uncover **1–2+ concrete economic balance anomalies** (e.g., exponential runaway or long-term near-zero plateau), document root-cause analysis in root `BALANCE_REPORT.md`, and evaluate minimal 100%-save-compatible numeric fixes before applying any balance change.
  3. **Engineering Priority After Balance Report**: Prioritize **Netscript 并发调度与 kill 后 RAM/资源回收 (PR #4)** over new UI panels; keep all new UI panels strictly frozen.
  4. **Deep-Investment Mandate (Amending Earlier Quota Caution)**: **DO NOT skimp on quota or tokens.** Invest deeply: `reviewer-agent` MUST conduct thorough, full-context line-by-line reviews (reading surrounding files, invariants, and callers deeply); subagents should run deep parallel archaeology, design comparisons, thorough test suites, and multi-seed fuzzing/simulation sweeps.
  5. **Sole Hard Constraint (`DEC-007` Maintained)**: Host RAM protection remains mandatory — at most **1 heavy local process** (full Jest / full `tsc` / webpack build / heavy benchmark) running at any moment, with concurrency capped at `--maxWorkers=2` (`--runInBand` for subagents).

## 2026-11-27 16:48 (+08:00) — Design-vs-Bug Balance Evidence, Live 16373 Playtest & Spawn/Kill Soak (`DEC-011`)

- **DEC-011 (Evidence-Backed Balance Taxonomy + Live Browser E2E on `16373` + Long-Run Spawn/Kill RAM/Heap Soak)**:
  1. **Design-vs-Bug Classification in `BALANCE_REPORT.md`**: Every economic finding MUST be backed by 48h empirical curves AND cross-checked against source comments, `git blame` / `git log`, and upstream `bitburner-official/bitburner-src` issues/PRs to strictly separate **"Intentional Design (设计如此)"** (propose minimal options only, NEVER arbitrarily tune vanilla numbers) from **"Genuine Bug (真 bug)"** (fix via standard PR + test + Red-Team review flow). Specifically investigate `StockMarket.ts:279` (`const v = Math.random()` outside stock loop).
  2. **Live Browser End-to-End Playtest (`http://127.0.0.1:16373`)**: Spin up frontend on port `16373` once the active test gate finishes, play through the real game flow (hack `n00dles`, buy server, write & run a Netscript script, inspect Stock Market UI, import legacy `v3.0.1.gz` save), assert **zero console/page errors**, capture verification screenshots, and **immediately shut down both server & browser** after playtest.
  3. **Long-Run Script Spawn/Kill RAM-Drift & Leak Soak**: Add a high-iteration repeated script spawn/kill soak scenario (thousands of cycles) verifying zero `server.ramUsed` drift, zero `workerScripts`/`runningScriptMap`/`NetscriptPorts` retention, bounded `recentScripts`, and bounded heap growth.
  4. **Resource Cap Maintained**: Full depth investment continues; strictly 1 heavy local process at a time (`DEC-007`).

## 2026-11-27 17:18 (+08:00) — Executive Balance Conclusions, Immediate 16373 Playtest & Late-Game Performance Profiling (`DEC-012`)

- **DEC-012 (TL;DR-First `BALANCE_REPORT.md` + Immediate Live 16373 E2E Playtest + Late-Game Tick Hotspot Optimization)**:
  1. **`BALANCE_REPORT.md` Executive Summary First**: Lead with concise, direct conclusions at the very top (explicit verdict on `StockMarket.ts:279` = Intentional Design; empirical onset hour & post-bifurcation income curve of Corp AdVert×Wilson runaway), followed by full data & tables.
  2. **Immediate Live Browser Playtest on `http://127.0.0.1:16373`**: Execute right now on the freshly built 8-commit bundle (`a5d451a` PR #4B included!) using installed Chrome + Playwright — play `hack n00dles`, buy server, write & run Netscript script, open Stock Market page, import `v3.0.1.gz`, verify zero console/page errors, capture & inspect screenshots, and close browser & server cleanly.
  3. **Next Major Direction — Late-Game Performance Profiling & Zero-Behavior-Drift Optimization**: Build a realistic endgame stress state (**2,000+ concurrent running scripts, 100+ servers, all subsystems active: StockMarket, 12-member Gang, Corp, Bladeburner, 8 Sleeves, Stanek, Darknet, Hacknet**), measure per-tick `Engine.updateGame` latency and per-subsystem hotspot breakdown (plus save latency), and optimize the heaviest real hotspots with **100% save compatibility and 100% behavioral parity**.
  4. **Full Depth + Single Heavy Local Process (`DEC-007` + `DEC-010`)**: Keep going deep on reviews and profiling while running only one heavy local process at a time (`--maxWorkers=2`).

### DEC-013 — Hourly Steering: Save Safety First, Deep Thrust on Netscript Runtime & Late-Game Performance + Class II Bugs (2026-11-27 17:48)

- **Trigger**: Hourly Chief-Designer Check-In (`17:48`) after 10 merged commits (`29ba481`) and verified `16373` live Chrome playtest (`8bfecef`).
- **Decisions**:
  1. **Invariant Priority #1**: Maintain 100% backward compatibility with all existing player saves (`test/jest/save-files/*`, `FullSave.test.ts`, `Save.test.ts` snapshots) and zero `NaN` / zero deadlock across the game loop.
  2. **Chosen Single Deepest Focus for Next Hour**: **Netscript 并发调度 / 运行时热路径与后期性能纵深攻坚（Late-Game Perf Wave 1A/1B + 2,000-script Profiler 前后对比）+ Class II 真 Bug 修复（PR #3A/3B）**.
     - Sequencing: Lock a clean pre-optimization baseline in `test/lab/lateGameProfiler.test.ts` BEFORE mutating hot-path perf files (`APIWrapper`/`AllServers`/`Achievements`/`RunningScript`/`BaseServer`), while executing zero-overlap **PR #3A (Corp/Gang Class II genuine bugs)** in parallel so both tracks stay 100% productive with apples-to-apples benchmark attribution.
  3. **Live Browser Verification (`http://127.0.0.1:16373`)**: Already executed and verified at `17:29` (`8bfecef`, 3 screenshots inspected, `0` Console/Page errors, port closed). New UI panels remain frozen (`DEC-010`); if any subsequent commit touches UI/Terminal/LogBox rendering hot paths, re-run `16373` Chrome verification immediately and close server/browser afterward.
  4. **Ops Cap Preserved (`DEC-007` + `DEC-010`)**: Full investment in deep audits and testing; strictly at most 1 heavy local process (`--maxWorkers=2` / single `tsc` / single `jest`) at any instant.

### DEC-014 — Push Every Commit to GitHub + Late-Game Performance Dual-Benchmark (Logic + UI Rendering) First (2026-11-27 21:06)

- **Trigger**: Director directive (`21:06`) confirming `CORP/GANG` + `NETSCRIPT` quality and shifting full focus to **Late-Game Performance** (both game-loop logic AND React/UI rendering) measured BEFORE optimization.
- **Decisions**:
  1. **Mandatory GitHub Sync**: Commit the 5 approved PR #3B files (Commit #13), push `ai-lab/bitburner-refactor` to `github` immediately, and **push `git push github ai-lab/bitburner-refactor` after EVERY commit going forward**.
  2. **Measure First on a Realistic Late-Game Save (Zero Optimization Until Baseline Locked)**:
     - Construct an authentic heavy endgame save: **2,000+ running scripts, 100+ servers, StockMarket + Gang + Corporation + Bladeburner + 8 Sleeves ALL active**.
     - **Logic Benchmark**: Measure `Engine.updateGame` per-tick latency broken down by subsystem; rank the **Top 3 heaviest subsystems**.
     - **UI Rendering Benchmark (Real Chrome on `http://127.0.0.1:16373`)**:
       - Measure **Active Scripts page** switch latency & render time with **2,000+ running scripts**;
       - Measure **Terminal** render/input responsiveness after **10,000+ lines** printed.
  3. **Optimize Only Against Measured Data & Log Before/After in `HOURLY_BRIEF.md`**:
     - Optimize both top logic hotspots AND Active Scripts / Terminal rendering bottlenecks without breaking 100% save compatibility or exact gameplay behavior (old saves MUST produce identical results).
     - Record exact Before vs After metrics in `HOURLY_BRIEF.md` and `BASELINE.md`; re-verify UI optimizations live on `16373` and shut down server/browser immediately after each run (`DEC-007`).
  4. **Ops Cap Preserved (`DEC-007` + `DEC-010`)**: Full analytical depth; max 1 heavy local process (`--maxWorkers=2`) at a time.

### DEC-015 — Report Full Baseline in HOURLY_BRIEF First + Strict Render-Only-Visible & Byte-Exact N-Tick Equivalence Principles (2026-11-27 21:37)

- **Trigger**: Director directive (`21:37`) confirming GitHub sync and dual-benchmark strategy, setting strict governance before any optimization edits begin.
- **Decisions**:
  1. **Baseline-First Gate**: Do NOT start editing optimization code until BOTH Logic and UI baselines are measured and the three headline numbers are written into `HOURLY_BRIEF.md` (and presented to the Director):
     - Top 3 heaviest subsystems per tick in `Engine.updateGame` (`ms` & `%` each);
     - Active Scripts page switch latency & per-poll refresh latency (`ms`) with 2,000+ running scripts;
     - Terminal per-keystroke input-to-paint latency (`ms`) after 10,000+ lines.
  2. **UI Rendering Optimization Principle**: Prioritize **"render only what is visible" (virtualized/windowed lists + eliminating pointless re-renders)**; NEVER alter game logic to chase UI performance.
  3. **Logic Optimization Principle**: Every logic optimization MUST be paired with a **same-save N-tick byte-for-byte state equivalence test** (capturing exact deterministic save JSON before optimization and asserting byte-for-byte identical state after running the same seeded save for N ticks post-optimization!).
  4. **Mandatory GitHub Push**: Keep pushing `git push github ai-lab/bitburner-refactor` after every commit (`DEC-014`).

### DEC-016 — Baseline Confirmed: UI Wave A (Terminal) -> UI Wave B (Active Scripts) -> Autosave-Only Wave C; Drop 0.x ms Tick Micro-Opts (2026-11-27 22:07)

- **Trigger**: Director review (`22:07`) of locked `6c10a23` Dual-Baseline in `HOURLY_BRIEF.md`.
- **Decisions**:
  1. **Wave A (Immediate — Terminal Virtualization)**: Target `<50 ms` per-keystroke latency at `10,000` lines even under live background `ns.tprint()`, and crush the `1,916 ms` 10k flood. Re-benchmark live on `http://127.0.0.1:16373` using the exact same `2,000`-script save, write Before/After into `HOURLY_BRIEF.md`, commit & `git push github ai-lab/bitburner-refactor`.
  2. **Wave B (Second — Active Scripts Rendering)**: Target `0` Long Tasks on every 400ms poll (down from `132 ms` / `28.3%` frozen) and snappy switch/expand/search at `2,000` scripts. Re-benchmark live on `16373` using the same save, write Before/After into `HOURLY_BRIEF.md`, commit & push.
  3. **Wave C (Autosave `52.4 ms` ONLY — Skip `0.x ms` Game-Loop Micro-Optimizations)**:
     - **Cancel/defer** `Sleeve`, `Corporation`, `Hacknet`, `Achievements`, and `Engine.decrementAllCounters` tick micro-optimizations (total tick is `0.47 ms`; not worth touching game logic).
     - **Keep ONLY Autosave optimization (`getSaveData(false)` `52.4 ms` mean / `61.7 ms` max, `saveAllServers()` `25.3 ms`)**, strictly verified byte-for-byte identical via `perfEquivalence.test.ts` SHA-256 + `Save.test.ts` snapshots!
  4. **Mandatory GitHub Push**: Run `git push github ai-lab/bitburner-refactor` immediately after every commit.

### DEC-017 — Mandatory Terminal Virtualization Functional E2E Verification & Ctrl+F Trade-Off Note (2026-11-27 22:37)

- **Trigger**: Director review (`22:37`) confirming Autosave-only Wave C and requiring strict real-browser functional verification of Terminal virtualization before closing Wave A.
- **Mandatory Wave A Verification Items (Verified Live in Chrome `16373`)**:
  1. **Multi-line drag-selection & copy/paste**, including extending a selection across lines that scroll offscreen (preserve active `window.getSelection()` anchor node inside the mounted virtual window so scrolling never collapses selection!).
  2. **Scroll anchoring**: auto-scroll to bottom on new output when pinned at bottom; NEVER yank user back to bottom when scrolled up inspecting older history during live `ns.tprint()`.
  3. **Rich Terminal Output**: `Link` hyperlinks, ANSI SGR/256-color/RGB colors, and `ns.tprintRaw()` React/HTML elements render and behave identically inside virtualized `#terminal`.
  4. **`Ctrl+F` Inherent Trade-Off**: Verify whether Bitburner has built-in terminal output search (`Ctrl+R` searches command history only, not output log) and document the offscreen `Ctrl+F` trade-off explicitly in `HOURLY_BRIEF.md`.
  5. **Re-benchmark all 3 metrics** on the same `2,000`-script save in Chrome `16373`, record Before/After in `HOURLY_BRIEF.md`, commit & `git push github ai-lab/bitburner-refactor`.

### DEC-018 — Wave A DOM/Memory Telemetry + 1-Hour Continuous `tprint` Memory Soak Before Closing Wave A (2026-11-27 23:07)

- **Trigger**: Director directive (`23:07`) confirming Wave A v2/v3 quality and adding two mandatory stability metrics before updating `HOURLY_BRIEF.md` and advancing to Wave B.
- **Decisions**:
  1. **10,000-Line DOM & Memory Before/After**: Measure and report `#terminal` DOM node counts (`<li>` & `#terminal *`), total page Chrome CDP `Nodes`, `JSEventListeners`, and post-GC `JSHeapUsedSize (MB)` at 10,000 lines before vs after virtualization.
  2. **1-Hour Continuous `tprint` Memory Soak**: Run an accelerated real-Chrome continuous background `ns.tprint()` soak equivalent to >=1 hour of live output (`36,000+` lines across `72` real-render batches = `3.6×` full 10k buffer turnovers with real React commits & evictions), sampling post-GC JS heap, DOM nodes, and event listeners at every checkpoint to prove memory stays **flat** (zero leaks).
  3. **Update `HOURLY_BRIEF.md`** with all 3 latency deltas + DOM/memory + 1h soak curve + `Ctrl+F`/`grep -p` note, commit & `git push github ai-lab/bitburner-refactor`, then immediately proceed to **Wave B (Active Scripts)**.

### DEC-019 — UI Wave B Merged & Pushed -> Execute Autosave Wave C -> Profile Late-Game Save Load / Cold Boot Pipeline (2026-11-28 02:35)

- **Trigger**: Director confirmation (`02:35`) of Wave A & Wave B Chrome `16373` results (`36ms` live typing, `-99%` DOM nodes, flat 36k-line soak, `0` Long Tasks / `60.0 FPS` Active Scripts polling) and direction for next phase.
- **Decisions**:
  1. **UI Wave B v2 (`ee5bac3`)**: Committed and pushed to GitHub (`Commit #19`, Red-Team `APPROVE`, 59/59 native Jest, 3 `tsc`, webpack clean).
  2. **Wave C (Immediate — Autosave `52.4 ms` ONLY)**: Implement zero-`Replacer` V8 `FastJsonStringifier` serialization across `RunningScript`, `BaseServer`, `AllServers`, `SaveObject`, `GenericReviver`, and `JSONReviver`; strictly verified **100.000% byte-for-byte SHA-256 identical** via `perfEquivalence.test.ts` (against `6c10a23` golden hashes) + `Save.test.ts` snapshots. Commit & `git push github ai-lab/bitburner-refactor`.
  3. **Next Measurement-First Target — Late-Game Save Load / Cold Boot (`读档全链路`)**:
     - Profile opening & loading our heavy `2,000`-script / `155`-server / `8`-Sleeve endgame save from cold start to interactive usability, breaking down: **Import/IndexedDB -> Gzip Decompress (`decodeSaveData`) -> JSON Parse & `Reviver` Deserialization (per subsystem) -> Resuming 2,000 Scripts (`loadAllRunningScripts`) -> First Interactive Render & Paint in Chrome `16373`**.
     - Report exact millisecond breakdown in `HOURLY_BRIEF.md` FIRST to decide whether load-path optimization is high-value before editing any load code.

### DEC-020 — Wave D Deduplicated `compile()` + Chrome Cold-Boot Before/After -> Final Performance Summary -> Return to Correctness (PR #5) (2026-11-28 03:05)

- **Trigger**: Director review (`03:05`) of Wave B (`ee5bac3`), Wave C (`42bbd7f`), and `saveLoadProfiler.test.ts` (`33143cf`: `321 ms` cold load, `147.6 ms` `loadAllRunningScripts`, `96.4 ms` redundant `compile()`).
- **Decisions**:
  1. **Wave D (Final Performance Slice — Deduplicate `compile()` on Load)**:
     - Cache parsed/transformed script analysis cleanly by `(fileType/transformMode, rawCode)` in `NetscriptJSEvaluator.ts` so identical scripts copied across 100+ servers compile once while preserving 100% exact per-server/per-directory relative-import resolution, `script.invalidateModule()` invalidation, failed-import `moduleCache` eviction, and bounded cache size.
     - Measure **Before vs After** in BOTH `saveLoadProfiler.test.ts` (`RUN_LOAD_PROFILE=1`) AND **real Chrome `16373` cold boot** (page open -> interactive `#terminal-input`).
  2. **Close Performance Track With Complete Summary in `HOURLY_BRIEF.md`**:
     - Write a unified Before/After Late-Game Performance Summary Table covering all 4 pillars: **Terminal, Active Scripts, Autosave, and Save Load / Cold Boot**.
  3. **Return to Correctness Track**:
     - Clear remaining confirmed real engine bugs (`PR #5`: `SaveDataMigrationUtils.ts:437,607-614`, `Validator.ts:28-60`, `StockMarket.ts:143-170`, `NetscriptFunctions/StockMarket.ts:209-223`, `DarkNet/controllers/NetworkGenerator.ts:155-176` idempotent `loadDarknet`, `APIBreak.ts:89` unnecessary rewrite, `ScriptHelpers.ts:32,61,87` `onlineRunningTime <= 0`).
  4. **Mandatory GitHub Push**: Push `git push github ai-lab/bitburner-refactor` immediately after every commit.

### DEC-021 — Surprise Quality Spot-Check: Show Top 2 Real Diffs + Red-Team Re-Audit Finding >=3 Real Hazards -> Fix, Regress & Re-Approve (2026-11-28 03:35)

- **Trigger**: Director quality spot-check (`03:35`) verifying real engineering rigor across the past hour (`ee5bac3`, `42bbd7f`, `33143cf`, `62fe9a7`) and the entire branch.
- **Decisions**:
  1. **Real Diff & Boundary Test Evidence**: Present the exact `git show` diffs for the 2 most core Netscript / runtime functions changed in the past hour (`NetscriptJSEvaluator.ts` `getParsedScript`/`generateLoadedModule` in `62fe9a7` and `RunningScript.ts` `jsonReplacer` + `SaveObject.ts` `getSaveData` in `42bbd7f`) alongside their boundary/equivalence tests.
  2. **Strict Red-Team Re-Audit (`>=3` Genuine Hazards)**: `reviewer-agent` ruthlessly re-audits recent commits and core paths for (a) legacy save import missing-field crashes, (b) floating-point precision / div-by-zero NaN, (c) unreleased resources after forced script `kill`, and (d) React terminal/UI high-frequency refresh frame drops — reporting exact file paths & line numbers.
  3. **Feature Freeze Until Clean**: Pause all new gameplay features; fix all identified hazards cleanly, write automated regression tests that reproduce each hazard, pass full Red-Team `VERDICT: APPROVE` + native Jest/tsc/eslint/prettier gates.
  4. **Strict Git Push Discipline**: After EVERY commit, `git push github ai-lab/bitburner-refactor` (`hezhaoqian1/bitburner-src`). NEVER `--force`, NEVER `--no-verify` (never bypass git hooks), NEVER push anything to upstream `origin` (`bitburner-official/bitburner-src`).

### DEC-022 — Performance Track Signed Off -> Red-to-Green TDD Correctness Track (PR #5 + DEC-021 Hazards) With Legacy Save Byte-Exact Parity (2026-11-28 04:05)

- **Trigger**: Director sign-off (`04:05`) on the completed 4-pillar Performance Summary in `HOURLY_BRIEF.md` and strict methodology mandate for PR #5 correctness work.
- **Decisions**:
  1. **Performance Track Closed**: All 4 pillars (Terminal, Active Scripts, Autosave, Save Load / Cold Boot) are officially signed off.
  2. **Mandatory Red-to-Green TDD Verification for Every Bug Fix**: For every bug in PR #5 (`SaveDataMigrationUtils`, `Validator`, `StockMarket`, `Darknet`, `BaseServer`/`PlayerObject`/`Gang`/`Corporation`/`NetscriptFunctions` + `DEC-021` kill-leak & UI hazards):
     - Write a reproducing automated test FIRST;
     - Run it BEFORE the fix to prove it **FAILS (RED)** on the unpatched code;
     - Apply the minimal fix and prove it **PASSES (GREEN)**;
     - Run legacy save byte-for-byte parity checks (`perfEquivalence.test.ts`, `Save.test.ts`, `FullSave.test.ts`) to confirm normal/valid legacy saves are unaffected!
  3. **Strict GitHub Push**: Push `git push github ai-lab/bitburner-refactor` after every commit (never `--force`, never `--no-verify`, never `origin`).

### DEC-023 — Hourly Steering & Quality Spot-Check Consolidation: Finish PR #5B + PR #5C (Kill-Leak, Save-Crash, NaN & Tail/Terminal UI) With Red-to-Green TDD & 16373 Live Check (2026-11-28 05:40)

- **Trigger**: Hourly Chief-Designer Check-Ins (`04:35`, `05:35`) and Quality Spot-Check (`05:05`) consolidating after transient proxy/API outage (`04:23`–`05:40`).
- **Decisions**:
  1. **Invariant #1**: 100% legacy save backward compatibility + byte-exact normal-save parity (`perfEquivalence.test.ts`, `Save.test.ts`, `FullSave.test.ts`) + zero `NaN` / zero deadlock.
  2. **Primary Vertical Focus (Feature Freeze Active)**: Complete **Netscript 强制 kill 资源释放 + 存档零崩溃/零 NaN + Tail/Terminal UI 高频防掉帧纵深攻坚** across PR #5A tests -> **PR #5B** (`DEC-021` Findings 1.1–1.3 & 2.1–2.3) -> **PR #5C** (`DEC-021` Findings 3.1 `ns.prompt` kill cleanup, 3.2 `LogBoxManager` & `NetscriptPort.nextWrite` kill cleanup, 4.1 `LogWindow` `React.memo`/`logUpd`/rAF `renderTail`, 4.2 `TerminalRoot` skip already-measured `getBoundingClientRect`), every single bug proved **RED before fix -> GREEN after fix**!
  3. **Live Browser Verification (`http://127.0.0.1:16373`)**: Because PR #5C touches `PromptManager.tsx`, `LogBoxManager.tsx`, and `TerminalRoot.tsx`, run real Chrome `16373` interactive terminal/tail verification + screenshot + **zero Console/Page errors** and close Chrome/server immediately afterward (`DEC-007`).
  4. **Strict Git Push Discipline**: Push ONLY `git push github ai-lab/bitburner-refactor` (`hezhaoqian1/bitburner-src`) after every commit; NEVER `--force`, NEVER `--no-verify`, NEVER push to `origin`. Synced to all 3 persistent subagents.

### DEC-024 — New Lab Ops Model: 15m Silent Heartbeat + Fresh Ephemeral `DeepCoder`/`DeepInvestigator` Subagents (`Model: inherit`) + Strict Red-to-Green PR #5 Completion (2026-11-28 18:37)

- **Trigger**: Director ops update (`18:24` / `18:37`) refining heartbeat cadence, subagent lifecycle, and `HOURLY_BRIEF.md` update discipline.
- **Decisions**:
  1. **15-Minute Silent Heartbeat**: Replaced the 5-minute cron with a 15-minute cron (`*/15 * * * *`). When nothing needs action on a heartbeat wakeup, invoke ZERO tools and emit NO progress recap. Update `HOURLY_BRIEF.md` ONLY on new commits, milestones, or decisions.
  2. **Fresh Ephemeral Subagents (`Model: "inherit"`)**: Retire the 3 persistent subagent sessions (`rpg-engine-agent`, `sim-test-agent`, `reviewer-agent`) after recording their state into `MEMORY.md`. Spawn fresh `invoke_subagent` instances per task using `DeepCoder` (coding/tests) and `DeepInvestigator` (read-only investigation & pre-commit Red-Team diff audit), with full self-contained context and parallelism where independent (respecting `DEC-007` single heavy local process cap).
  3. **Pre-Commit Gate & Git Push**: Every commit MUST be audited and explicitly `APPROVE`d by a fresh read-only `DeepInvestigator`, verified with full gates + legacy save byte-exact parity, and pushed via `git push github ai-lab/bitburner-refactor` (never `--force`, never `--no-verify`, never `origin`).
  4. **Immediate Execution**: Inspect branch & uncommitted PR #5C working tree -> close PR #5C's 2 Red-Team fixes, review, verify, commit & push -> continue remaining PR #5 real bugs (Darknet idempotent `loadDarknet` + `SaveDataMigrationUtils`/`Validator`/`StockMarket`/`Factions`/`Companies` audit) strictly Red-before-fix -> Fix -> Green -> Legacy Save byte-exact parity!

### DEC-025 — PR #5C Multi-Tail Flood Live Verification on `16373` + Strict Red-to-Green TDD on Darknet & Save/Load Findings (2026-11-28 18:54)

- **Trigger**: Director confirmation (`18:54`) of the parallel ephemeral subagent model and live test criteria for PR #5C.
- **Decisions**:
  1. **PR #5C Merge & Real `16373` Multi-Tail Stress Screenshot**: After closing the 2 Red-Team fixes, passing fresh `DeepInvestigator` `APPROVE`, full `59/59` Jest + `perfEquivalence` + `tsc` + `eslint` gates, and committing/pushing PR #5C, launch `http://127.0.0.1:16373` in real Chrome, open **multiple tail windows**, blast rapid `ns.print()` / `ns.clearLog()` / `ns.ui.renderTail()` logs, verify responsiveness + kill cleanup + `0` Console/Page errors, capture & inspect a screenshot, and close Chrome/server immediately (`DEC-007`).
  2. **Darknet & Save/Load Findings**: For every verified real bug returned by the 2 `DeepInvestigator`s, write a reproducing test first, prove RED before fix, apply minimal fix, prove GREEN after fix, verify legacy save byte-exact parity, pass fresh `DeepInvestigator` `APPROVE`, commit & `git push github ai-lab/bitburner-refactor`.

### DEC-026 — Small One-Bug-Per-Commit Cadence (No Batching) + Parallel Ephemeral `DeepCoder`/`DeepInvestigator` Rollout (2026-11-28 19:31)

- **Trigger**: Director directive (`19:31`) checking Darknet/Save fix progress and mandating immediate small per-bug commits ("修完一个就合一个，别攒着，每个都带上改之前挂、改之后过的测试，能并行的活多开几个子代理").
- **Decisions**:
  1. Immediately finish PR #5C (currently in final full gate + Chrome `16373` multi-tail flood + fresh `DeepInvestigator` diff review), commit & push.
  2. Immediately clear the verified high-severity, zero-drift bugs from both completed `DeepInvestigator` dossiers **one cohesive bug per commit & immediate `git push github ai-lab/bitburner-refactor`** (no batching!), each strictly Red-before-fix -> Fix -> Green -> `perfEquivalence` `v3.0.1.gz` byte-exact parity -> fresh read-only `DeepInvestigator` `APPROVE`.
  3. Parallelize independent work using multiple fresh `DeepCoder` / `DeepInvestigator` subagents (`Workspace: "share"` when coding in parallel, keeping heavy local process cap `DEC-007` respected).

### DEC-027 — Darknet Interface Convergence + Mandatory Feature-Flag Guardrails for Experimental Changes (2026-11-28 21:45)

- **Trigger**: Director directive (`21:44`) after Stock Bug #3.1 landed: test & commit currently pending working-tree files, then converge the tangled Darknet call chains (`src/NetscriptFunctions/Darknet.ts` <-> `src/DarkNet/{controllers,effects,models,utils,ui}`) while gating all new experimental capabilities/routing behind explicit feature flags so mainline never breaks.
- **Decisions**:
  1. **Commit Pending Darknet Bug #9 Immediately**: Finish final read-only re-verification on Darknet Bug #9 (`webstorm.ts`, `NetscriptFunctions/Darknet.ts`, `darknet.labyrinthFreezeWebstorm.regression.test.ts`), commit locally, and push all commits to `github` once keyring auth is refreshed. (Keep the 6 untracked lab docs `BALANCE_REPORT.md`/`BASELINE.md`/`DECISIONS.md`/`HOURLY_BRIEF.md`/`MEMORY.md`/`ROADMAP.md` untracked unless explicitly asked to commit them.)
  2. **Darknet Interface Convergence**: Map and converge the sprawling 15-module Darknet call chain into a clean internal Darknet facade/boundary (unifying server resolution/access/connection checks, safe neighbor traversal without `GetServerOrThrow` crashes, and clear ownership of `DarknetState` mutations) in small, zero-drift commits.
  3. **Mandatory Feature Flags for Experimental Behavior**: Create a clean, typed, default-OFF feature-flag registry (e.g., `src/DarkNet/DarknetFeatureFlags.ts` — zero save-schema mutation) gating any experimental Darknet interface/behavior changes so mainline gameplay, native Jest suites, and `v3.0.1.gz` `perfEquivalence` remain 100% invariant when flags are OFF, with dedicated tests covering both flag OFF (vanilla parity) and flag ON.
  4. **Continue Parallel Single-Bug Fixes**: Keep in-flight Darknet #10, Go SaveLoad #2.4A, Migration #1.2, and Stock #3.5 running to completion, merging each individually with RED->GREEN + `v3.0.1.gz` 0% drift + read-only `APPROVE`.

### DEC-028 — Long-Lived Per-Role Subagents, Darknet 0-SCC Convergence Completion & Controlled Lifting of Feature Freeze (2026-11-29 02:55)

- **Trigger**: Director ops & product steering (`2026-11-29 01:00–02:30`): (1) replace ephemeral subagent rotation with long-lived per-role sessions (`D:\oss-labs\SUBAGENT_POLICY.md`); (2) split large multi-layer refactors into clean per-layer commits (`models+utils` / `controllers` / `effects` / `UI` / `API` / `import-only` / `tests`) with zero vendored files; (3) audit full-repo cross-boundary circular references beyond `src/DarkNet/**`'s internal 0-SCC; (4) begin introducing well-tested, default-OFF feature-flagged new mechanics now that mainline stability is rock-solid.
- **Decisions**:
  1. **Subagent Policy (`D:\oss-labs\SUBAGENT_POLICY.md`, supersedes `DEC-024` rotation)**: Keep one long-lived session per role (`Darknet Convergence Engineer`, `Lab Red-Team Reviewer`), reusing via `send_message`. Rotate ONLY when context is nearly full, 2 consecutive rounds produce zero verifiable output, or a role completely changes domain — writing a `MEMORY.md` handoff ONLY when rotating.
  2. **Darknet Convergence (`PR-D1`–`PR-D4`) Closed & Verified**:
     - `PR-D1` (`cc3ed5d`, `25d1e33`): Layer-0 default-OFF `DarknetFeatureFlags.ts`, Layer-2 `darknetLabyrinthMeta.ts`, unified `checkDarknetServer`, Site #6 `induceServerMigration` IP crash fix.
     - `PR-D2` (`9049c6b`..`9554613`, 7 clean per-layer commits): Literal **0 internal SCCs** across all 42 `src/DarkNet/**` files, 0 `GetServerOrThrow` sites inside `src/DarkNet/**`, Layer-4 `DarknetStateApi` + `DarknetNetscriptApi` convergence.
     - `PR-D3` (`dfeb97b`, `cc32391`, `5755a60`): Default-OFF `idempotentDarknetLoadPreserveTopology`, `darknetDiagnostics`, `strictDarknetTargetValidation` with 12 dual OFF/ON tests.
     - `PR-D4` (`0a70599`, `f3b0c38`, `e359dab`): Bounded `getAllOpenPositions`, call-budget-capped `addLowLevelServersIfNeeded`, `generateDarknetServerName` live-server/empty-string collision guard.
  3. **Full-Repo Cross-Boundary SCC Hardening (`PR-D5`, in-flight)**: Extract `romanNumeralEncoder` to 0-import `src/DarkNet/utils/romanNumeral.ts` (pulling `ServerGenerator.ts` out of the 208-file core SCC), route `StockMarket.ts` & remaining external callers through `src/DarkNet/api/`, strip self-loops in `loadDarknetPreservingTopology()`, and enforce a full-repo TypeScript Tarjan SCC ratchet in `darknet.danglingNeighborAndFacade.regression.test.ts`.
  4. **First Flag-Gated New Mechanics (`PR-D6`, queued after `PR-D5`)**: With mainline verified at `0%` `v3.0.1.gz` drift across 75 commits, introduce default-OFF, zero-save-schema-mutation Darknet mechanics: (a) wire `fixedDarknetGridAdjacencyMath` (fixing vanilla `??`/`-` precedence bugs in vertical adjacency & connection probability); (b) Layer-2 `darknetPathfinding.ts` (`findDarknetShortestPath`, `analyzeDarknetTopologyHealth`, and **Darknet Signal Relay Chain** mechanic behind `darknetSignalRelay` rewarding stasis-linked/backdoored relay backbones with bounded auth-speed & timeout-reduction bonuses), backed by full dual OFF/ON + balance-clamp + `v3.0.1.gz` 0% drift tests.
