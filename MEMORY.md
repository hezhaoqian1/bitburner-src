# Bitburner Lab Persistent Memory (`MEMORY.md`)

## Session & Branch State

- **Workspace**: `D:\oss-labs\bitburner`
- **Active Branch**: `ai-lab/bitburner-refactor` (forked from `dev` @ `96b6854`; NEVER modify `dev`/`main`/`master`; **MUST run `git push github ai-lab/bitburner-refactor` after EVERY commit — NEVER `--force`, NEVER `--no-verify`, NEVER push to `origin`**)
- **Git Remotes**:
  - `github` -> `https://github.com/hezhaoqian1/bitburner-src.git` (sole push target)
  - `origin` -> `https://github.com/bitburner-official/bitburner-src` (read-only upstream reference — NEVER push)
- **Dev Server Port**: `16373` (`http://127.0.0.1:16373`)
- **Windows Toolchain**: Always use `npm.cmd` and `npx.cmd` in PowerShell 5.1; use `; if ($LASTEXITCODE -eq 0) { ... }` (PowerShell 5.1 does not support `&&`).
- **Resource Ops Cap (`DEC-007`, MANDATORY)**: Max **1 heavy local process** (full Jest / `tsc` / `webpack` / Chrome) at any instant; ALL Jest runs use `--maxWorkers=2` (or `--runInBand` for targeted files); close Chrome & `16373` server immediately after use.
- **Heartbeat (`DEC-024`)**: 15-minute daemon cron (`*/15 * * * *`, `task-2036`). When nothing needs action on wakeup, invoke ZERO tools and emit NO progress recap. Update `HOURLY_BRIEF.md` ONLY on new commits, milestones, or decisions.

## Subagent Operating Model (`DEC-024` — Ephemeral Per-Task Subagents)

- **Active Model**: Spawn fresh ephemeral subagents per independent task with `Model: "inherit"`:
  - `DeepCoder`: coding, refactoring, and automated regression tests (self-contained brief per task; never commits/pushes).
  - `DeepInvestigator`: strictly read-only codebase investigation, bug hunting, AND mandatory pre-commit Red-Team `git diff` audit (`VERDICT: APPROVE` / `REQUEST_CHANGES`).
- **Retired Persistent Subagent Sessions (Do NOT Reuse; Final Progress Archived Below)**:
  - `rpg-engine-agent` (`c55ae50a-...`): Completed Commits #1–#26 (`src/` fixes & Waves A–D) and drafted PR #5C (`7` `src/` files currently in working tree awaiting 2 Red-Team fixes).
  - `sim-test-agent` (`89aa8a0d-...`): Completed all lab test suites through Commit #27 (`cbb2065`) and created `test/lab/pr5c.killLeaksAndUiPerf.regression.test.ts` (proved `7/7` RED on clean `61f2649`).
  - `reviewer-agent` (`daaef564-...`): Audited & approved Commits #1–#27, issued the 8-finding `DEC-021` Spot-Check Dossier (`1.1`–`4.2`), and reviewed PR #5C identifying 2 blocking fixes (`RunningScript.clearLog()` `this.logUpd = true` + `TerminalRoot.tsx` `lastLineHeightRef` cache invalidation on live font/lineHeight change).

## Hard Gates & Non-Negotiable Invariants

1. **Zero Sloppiness**: No weakening/deleting upstream tests, no `.skip`, no `any`, `@ts-ignore`, `@ts-expect-error`, or new `eslint-disable`.
2. **100% Save Compatibility & Byte-Exact Parity (`DEC-015` / `DEC-022`)**: Never break `BitburnerSaveObject`, `Generic_toJSON/fromJSON`, `JsonSchemaValidator`, or legacy save migration (`test/jest/save-files/*`, `FullSave.test.ts`, `Save.test.ts` snapshots, `perfEquivalence.test.ts` 100-tick SHA-256 golden hashes).
3. **Mandatory Red-to-Green TDD (`DEC-022`)**: For every bug fix, write a reproducing test first, prove it FAILS (RED) before the fix, apply minimal fix, prove it PASSES (GREEN), and verify legacy saves stay 100% byte-identical.
4. **Two-Stage Commit Gate**: Full green tests (`59/59` native Jest `4,579 passed / 141 snapshots`, `perfEquivalence.test.ts`, all 3 `tsc` projects, `eslint --max-warnings 0`, `prettier --check`) AND explicit `VERDICT: APPROVE` from a fresh read-only `DeepInvestigator` before Director executes `git commit` + `git push github ai-lab/bitburner-refactor`.
5. **Non-Negotiable DOM & Serialization Invariants**:
   - Never rename/remove `id="terminal"`, `id="terminal-input"`, `id="overview-*-hook"`, `id="overview-extra-hook-0..2"`, `id="sidebar-extra-hook-0..3"`.
   - Never alter `makeSerializable` own enumerable instance fields on `Bladeburner`, `Division`, `HacknetServer`, `RunningScript`, or `BaseServer` unless excluded via `removedKeys`.
   - `Terminal.outputHistory` MUST remain a standard `Array`; `RunningScript.logs` MUST remain raw `React.ReactNode[]`.

## Merged Commit Ledger (`dev..HEAD` = 41 Commits: `#1–#27` Pushed to `github`; `#28–#41` Committed Locally `ahead 14`, Awaiting GitHub Keyring Refresh)

1. `6d0570a` — `STOCK: Fix concurrent splice in order processing and harden numeric/clock/promise safety`
2. `e4cc0e1` — `FORMULAS: Harden hacking/grow/server math against NaN, div-by-zero, and ULP infinite loops`
3. `fbca855` — `HACKNET: Prevent billion-iteration cost DoS, recursion, and NaN/overflow corruption`
4. `e9fa98b` — `WORK: Guard infinite crime loops, div-by-zero, negative favor, and Sleeve cycle caching`
5. `70dbdac` — `TEST: Add lab save roundtrip fuzzing, formulas/stock regressions, 24h economic simulator, and benchmarks`
6. `8eb991f` — `NETSCRIPT: Harden worker lifecycle, forced-kill RAM/map cleanup, and RunningScript reviver/logs`
7. `a5d451a` — `NETSCRIPT: Add overflow-safe timers, asleep/spawn cleanup, and NetscriptPort leak guards`
8. `8bfecef` — `TEST: Add PR #2 formulas/hacknet/work and PR #4A worker/soak regression suites`
9. `b2ee807` — `TEST: Add PR #4B overflow-safe timers, asleep/spawn cleanup, and NetscriptPort regression suite`
10. `29ba481` — `NETSCRIPT: Evict failed moduleCache, fix export * / dot-prefix RAM, and preserve APIWrapper prototype`
11. `2bb3f00` — `CORP/GANG: Fix territory clash early-return, product loop break, 0*Infinity NaN, and negative dividends`
12. `62e4724` — `TEST: Add 48h multi-seed economic balance analyzer and Corp Wilson x AdVert bifurcation suite`
13. `6c10a23` — `ENGINE/BLADEBURNER: Fix Engine.start this-binding/resilience, Bladeburner NaN/Infinity guards, and Prestige promise resets`
14. `9290872` — `TEST: Add 2000-script late-game profiler and 100-tick byte-exact SHA-256 equivalence suite`
15. `c3dc2ca` — `TEST: Add PR #3A/3B Gang, Corporation, Bladeburner, Engine, and Prestige Class II bug regressions`
16. `4340945` — `TEST: Add PR #4C evaluator cache, export * RAM, and APIWrapper prototype regressions`
17. `5b13af2` — `UI/TERMINAL: Add bottom-anchored terminal virtualization, ANSI fast path, selection pinning, and input fixes` (Wave A — signed off)
18. `cabb1a9` — `TEST: Add UI Wave A OutputTypes, Terminal timedAction, and ANSIITypography regressions`
19. `ee5bac3` — `UI/ACTIVESCRIPTS: Lazy-collect scripts, memoize accordions/pagination, and fingerprint-gate SidebarRoot` (Wave B — signed off)
20. `42bbd7f` — `SAVE: Accelerate 2000-script autosave via zero-Replacer V8 FastJsonStringifier (byte-exact)` (Wave C — signed off)
21. `33143cf` — `TEST: Add 2000-script and v3.0.1.gz save-load and cold-boot stage profiler`
22. `62fe9a7` — `NETSCRIPT: Deduplicate SWC/Acorn script parsing on save load via bounded LRU parseCache` (Wave D — signed off)
23. `322421e` — `TEST: Add Wave D compile parseCache deduplication and invalidation regression suite` (`11/11` passed)
24. `a2f30a8` — `ENGINE: Fix save migration, Validator NaN, StockMarket load, offline div-by-zero, and APIBreak rewrite` (PR #5A)
25. `50274cd` — `TEST: Add PR #5A migration/validator/stock/offline/APIBreak regressions and update v3.0.1.gz mtime hash` (`15/15` passed)
26. `61f2649` — `ENGINE: Guard null metadata/bitNodeOptions/Darknet OOB crashes and Gang/Corp/Script NaN div-by-zero` (PR #5B: `DEC-021` Findings `1.1`–`2.3`)
27. `cbb2065` — `TEST: Add PR #5B save-import crash and Gang/Corp/Script div-by-zero NaN regressions` (`9/9` RED -> `9/9` GREEN + 100% byte-exact `perfEquivalence`)
28. `c964760` — `NETSCRIPT/UI: Fix prompt/port/LogBox force-kill leaks, rAF renderTail, and TerminalRoot row cache` (PR #5C; Red-Team `APPROVE`; Chrome `16373` 4-tail flood `56.9 FPS`, `0` LT, `0` console errors)
29. `d399840` — `TEST: Add PR #5C prompt/port/LogBox kill-leak and TerminalRoot row-cache regressions` (`16/16` passed, `0` open handles)
30. `f43f363` — `DARKNET: Reset DarknetState in loadDarkNet to prevent ghost-server leaks and guard getDarkNetSave` (Darknet Bug #1; Red-Team `APPROVE`)
31. `29110bb` — `TEST: Add Darknet loadDarkNet ghost-server leak and getDarkNetSave regression suite` (`9/9` RED -> GREEN, `82/82` passed, `v3.0.1.gz` 0% drift)
32. `c65a463` — `ENGINE: Harden v22PlayerBreak and ver<25 migration against exp wipe and NaN corruption` (Migration Bug #1.1; Red-Team `APPROVE`)
33. `af032a2` — `TEST: Add v22PlayerBreak and ver<25 save migration NaN/exp-preservation regression suite` (`12/12` RED -> GREEN, `57/57` passed, `v3.0.1.gz` 0% drift)
34. `6011372` — `STOCK: Guard SymbolToStockMap, Orders, and Darknet stockPromotions against prototype bypass` (Stock Bug #3.1; Red-Team `APPROVE`)
35. `0a23e4c` — `TEST: Add StockMarket prototype-bypass and Darknet stockPromotions regression suite` (`5/17` RED -> `17/17` GREEN, `335/335` passed, `v3.0.1.gz` 0% drift)
36. `0d8253c` — `DARKNET: Prevent freezeServer and launchWebstorm from soft-locking darkweb or labyrinth servers` (Darknet Bug #9; Red-Team `APPROVE`)
37. `c1b0ee3` — `TEST: Add Darknet freezeServer and launchWebstorm labyrinth protection regression suite` (`7/8` RED -> `8/8` GREEN, 5× flake stress `40/40`, `255/255` Darknet + `v3.0.1.gz` 0% drift, final re-verify `APPROVE`)
38. `52cc68d` — `DARKNET: Consume and reward canonical CacheFilePath in ns.dnet.openCache` (Darknet Bug #10; Red-Team `APPROVE`)
39. `00f81cc` — `TEST: Add Darknet openCache canonical-path exploit regression suite` (`16/18` RED -> `18/18` GREEN, `291/291` passed, `v3.0.1.gz` 0% drift)
40. `8613d12` — `GO: Fix cheatCountForWhite corruption, storedCycles reload leak, finished-game deadlock, and stats validation` (Go SaveLoad Bug #2.4A; Red-Team `APPROVE`)
41. `39b4284` — `TEST: Add Go SaveLoad roundtrip, reload-leak, deadlock, and validation regression suite` (`31/31` regressions + `129/129` passed, `6/6` snapshots, `v3.0.1.gz` 0% drift)

## Active In-Flight Queue & Blocker

- **GitHub Push Blocker**: Windows keyring GitHub token for `hezhaoqian1` is invalid (`gh auth status` & `git-credential-manager` both fail non-interactively); `#28–#41` (`ahead 14`) are ready to push immediately once user re-authenticates (`gh auth refresh -h github.com` or interactive `git push github ai-lab/bitburner-refactor`).
- **Darknet Interface Convergence & Feature Flags (`DEC-027`)**:
  - `Darknet Convergence Architect` (`DeepInvestigator`, read-only): mapping `NetscriptFunctions/Darknet.ts` & `src/DarkNet/**` into an acyclic internal facade + zero-schema-impact default-OFF `DarknetFeatureFlags.ts`.
- **In Isolated `share` Worktrees (`DeepCoder`)**:
  - Migration Bug #1.2 (`ver < 44` Spring Water `numberOfOfficesAndWarehouses` leak, fractional `warehouse.level` `RangeError`, non-finite refund drop).
  - Stock Bug #3.5 (`Player.money = NaN` bypassing all 4 `ns.stock.purchase*` checks).
  - SaveObject & Infiltration Bug #2.4B (`AllGangs`/`ExportBonus`/`VersionSave` in-session leaks + `Infiltration` `0 * Infinity = NaN` `clampNumber` crash).
