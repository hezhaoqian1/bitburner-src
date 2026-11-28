# Bitburner 48-Hour Economic Balance Report (`BALANCE_REPORT.md`)

## 核心结论（TL;DR）

1. **股票共用波动率因子（`StockMarket.ts:279`）判定为「设计如此」，非 Bug，不修改**：源码中每只股票的**涨跌方向 `c = Math.random()` 在循环内独立抽取（`:316`）**，并不会强行同涨同跌；循环外的 `v = Math.random()`（`:279`）是全市场共享的 tick 波动幅度脉冲（模拟平静/剧烈市场周期），维持原版不变。
2. **公司广告自激分叉（`AdVert × Wilson` + `Market-TA.II`）实测结果**：
   - **有机开局（Profile B3a）**：纯 `$150B` 自筹启动（无外部注资），`3.32h` 触发 Round 1（`$140B`）开启烟草部，但未做极限 R2/R3 爆拉前 **48h 仅达 `W=4`、`Rev=$2.79M/s`**（未解锁 TA.II 的裸农业 48h 仅 `+0.32%`，无 TA.II 烟草 `-0.085%`），存在显著前期「死亡谷」。
   - **分叉阈值与爆发曲线（Profile B3b，同为 `$3.72e8/s` 起步的 6 城烟草 + `Market-TA.II`，纯靠经营现金买 AdVert）**：**`W=70`** 在 `+9.04` 个数量级处收敛饱和（`$4.04e17/s`）；**`W=77`** 冲至 `$6.38e35/s`（已超过 `W=81` 所需 `$4.84e33`，跨过临界门槛）；**`W=81`** 进入**自激双指数爆发**，仅用 **`32.8 分钟`（`0.55h`）** 收入暴涨 **`+48.32` 个数量级**（`$3.72e8/s → $7.73e56/s`，增速 **`+88.4 decades/hr`**）、`awareness` 冲至 `1.15e280`（再过 ~3 分钟触及 `Number.MAX_VALUE`）。此现象属原版机制设计，不擅改数值。
3. **48h 全系统概览与「真 Bug」闭环**：4S 股票在 12h 即占经典流派总财富 `96–99.6%`（24h 达 `100%`），直至触及 `maxShares` 流动性天花板；帮派无减通缉管理收入暴跌 `714×`，丢光领地触发 `0.002` 底限产生 `71.4×` 战力悬崖（均属设计如此）。已实证的 **3 类「真 Bug」**（`Gang.ts:242,255` `return`→`continue`、`Division.ts:817,865` 产品循环 `break` 与负 `smartSupplyStore`、`OfficeSpace.ts:145` `0*Infinity` / `Corporation.ts:195` 负分红 `NaN`）已于 **Commit #11 (`2bb3f00`)** 全部修复并获红队 `APPROVE`。
4. **48h 实测「明显超模路线」vs「后期边缘化/陷阱系统」速览**：
   - **明显超模（收益指数级碾压）**：① **4S 股票市场**——同 `$10M` 起步 48h 飙至 `$17.3T`（`1.73M×`、Hacknet 的 `53,500×`），12h 即垄断经典流派 `96–99.6%` 财富，仅受 `maxShares` 流动上限封顶；② **公司 `Wilson ≥ 81`（烟草）× `AdVert` + `Market-TA.II`**——跨过阈值后 32.8 分钟收入暴涨 `+48.32` 数量级（`+88.4 decades/hr`）直冲 `Number.MAX_VALUE`。
   - **后期现金价值归零 / 高危陷阱**：① **Hacknet Nodes (`$9,175/s` 硬顶) & Servers (`$95.5M/s` 现金等价)**——首小时回本神速（`1.48h`），但 12h 后财富占比 `<0.01%`（第 30 节点回本 `>130 天`），后期彻底退化为纯 Hash 工具；② **无 4S 盲炒股票**——48h 净亏 `-75.6%`（`$10M → $2.44M`）；③ **无 `Market-TA.II` 的公司经营**——裸农业 48h 仅 `+0.320%`（约 `15,000h` 回本）、无 TA.II 烟草倒亏 `-0.085%`；④ **无减通缉管理的帮派**——通缉惩罚令现金流骤降 `714×`，丢光领地后触及 `0.002` 底限跌落 `71.4×` 战力悬崖。

---

- **Updated**: 2026-11-27 18:07 (+08:00) | **Branch**: `ai-lab/bitburner-refactor` (`2bb3f00`)
- **Methodology (`DEC-011`)**: Cross-validated **authentic 48-hour headless multi-seed/multi-profile simulations** (`test/lab/balanceAnalyzer.test.ts`, `RUN_BALANCE=1`, physically-valid sequential HGW cycles, properly pre-trained Gang members, deterministic Mulberry32 PRNG, **zero `NaN` / zero `Infinity` / zero `exceptionAlert`**, **bit-exact 24h full-singleton-reset save/load**) against **exact source-level formula archaeology, source comments, git history, and upstream issue/community documentation** to strictly separate **Class I: Intentional Design (设计如此)** from **Class II: Genuine Engine Bugs (真 bug)**.
- **Balance Governance Policy**: Vanilla Bitburner balance numbers are **NOT modified unilaterally**. Only confirmed Class II engine bugs enter the normal PR + regression + Red-Team fix pipeline; Class I findings list minimal, strictly save-compatible options for maintainer/player consideration only.

---

## Executive Summary: Strict Design-vs-Bug Taxonomy

| Finding                                                                                                      |    Classification     | Empirical 48h Quantification                                                                                                                                                                                        | Source Evidence & Author Intent                                                                                                                                                                                         | Action                                                                                                                           |
| :----------------------------------------------------------------------------------------------------------- | :-------------------: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **4S Stock Market Exponential Dominance & Hard Float Ceiling**                                               | **Class I: 设计如此** | `96.0–99.6%` share by `12h`, `99.5–100%` by `24h–48h`; `$10M -> $17.3T` (`1.73M×`, `53,500×` Hacknet), then hits `25–67%` `maxShares` liquidity cap                                                                 | `Stock.ts:141,147-152`, `StockMarket.ts:306-309` (`"Soft Limit"` comment), `StockMarketHelpers.ts:87-139`                                                                                                               | **Report only** (do not alter vanilla balance)                                                                                   |
| **Stock Market Tick Volatility Pulse (`const v = Math.random()` outside loop)**                              | **Class I: 设计如此** | Contributes to cross-seed variance (`$6.88T`–`$10.1T` at `48h`)                                                                                                                                                     | `StockMarket.ts:279,316`: **direction `c = Math.random()` IS inside the 33-stock loop** (stocks do NOT move up/down together); `v` outside loop is a synchronized macro tick volatility pulse (quiet vs volatile ticks) | **Do NOT change**                                                                                                                |
| **Corporation Bimodal Cliff (Bare Agri `0.32%` / Non-TA.II Tobacco `-0.085%` vs Wilson×AdVert `1e100+`)**    | **Class I: 设计如此** | Bare `$150B` Agri: `+0.320%`/48h (`~15,000h` payback); Non-TA.II Tobacco: `-0.085%` (`-$2,844/s -> -$734/s`, avg `-$1,006/s`); Wilson `W >= 81` (Tobacco) / `W >= 62` (Restaurant) bifurcates to `Number.MAX_VALUE` | `Division.ts:957-962` (explicit `Number.MAX_VALUE` clamps), `Corporation.ts:393-398` (`ShadyAccounting`/`GovPartnership` zeroing `tributeModifier`), upstream Wilson/AdVert rebalance history                           | **Report only** (do not alter vanilla balance)                                                                                   |
| **Gang `0%`-Territory `71.4×` Floor (`0.002`) & Wanted-Penalty Cliff**                                       | **Class I: 设计如此** | Unmanaged wanted collapses cash **`714×`** (`$17,022/s -> $23.85/s`); even `16.13`-power delayed gang loses `100%` territory by `12h` -> `71.4×` power drop                                                         | `Gang.ts:373` (explicit `Math.max(0.002, territory)` floor) + `GangMember.ts:90-92` (`calculatePower`); community/upstream standard meta requires delaying warfare until high power + ascension                         | **Report only** (optional minimal softening documented below)                                                                    |
| **Hacknet Node (`$9,175/s`) & Server (`$95.5M/s`) Post-2h Obsolescence**                                     | **Class I: 设计如此** | Equal `$10M`: **`1.48h` payback**, `$321M–$323M` in 48h (`32–33×` ROI), `<0.01%` share by `12h`; Node #30 = `>130d` payback                                                                                         | `Hacknet/data/Constants.ts:1-52`: authored hard caps position Nodes as hour-1 passive income and Servers as utility hash engines                                                                                        | **Report only** (do not alter vanilla balance)                                                                                   |
| **Gang Clash Loop Early `return` (`Gang.ts:242,255`)**                                                       | **Class II: 真 Bug**  | Aborts all subsequent gangs' territory clashes for an entire 20s tick whenever a `0`-territory gang loses a clash roll                                                                                              | `Gang.ts:224,238,242,255`: `:238` uses `continue;` for single clash skip, whereas `:242`/`:255` erroneously use `return;`                                                                                               | **FIXED in `2bb3f00`** (`return` -> `continue`)                                                                                  |
| **Corporation `processProducts` `break` (`Division.ts:817`)**                                                | **Class II: 真 Bug**  | Freezes production & sales of every finished product located after an unfinished product in `Division.products` Map                                                                                                 | `Division.ts:803-821`: `break;` exits entire loop instead of gating 1-at-a-time development via `let developedOne = false` + `continue;`                                                                                | **FIXED in `2bb3f00`** (`developedOne` + `continue`)                                                                             |
| **Corporation `OfficeSpace.ts:145` (`0 * Infinity = NaN`) & `Corporation.ts:195` (Negative Dividend `NaN`)** | **Class II: 真 Bug**  | `totalExperience / 0 = Infinity` bypasses `                                                                                                                                                                         |                                                                                                                                                                                                                         | 0`, then `0 \* Infinity = NaN`poisons`employeeProductionByJob.total`; negative profit `Math.pow(neg, 1 - tributeModifier) = NaN` | `OfficeSpace.ts:145,171`, `Division.ts:865,870-873`, `Corporation.ts:189-196` | **FIXED in `2bb3f00`** (pure numeric safety, zero balance drift) |

---

## Quantitative 48-Hour Empirical Curves (Authentic Post-Fix `RUN_BALANCE=1`)

### 1. Profile A1 — 3-Seed 48h Classic Economy (Physically-Valid Sequential HGW + 8 Hacknet Nodes + 4S StockMarket)

|    Hour | Seed 1 NetWorth (Hack / HN / Stock %) | Seed 2 NetWorth (Hack / HN / Stock %) | Seed 3 NetWorth (Hack / HN / Stock %) | Hacking `$/hr` (Target)      | Stock `maxShares` Sat% |
| ------: | :------------------------------------ | :------------------------------------ | :------------------------------------ | :--------------------------- | :--------------------- |
|  **1h** | `$9.28e+6` (54.4 / 32.6 / 13.0%)      | `$9.60e+6` (50.8 / 30.4 / 18.8%)      | `$7.46e+6` (62.3 / 37.7 / 0.0%)       | `$2.42M` (`foodnstuff`)      | `0 / 0 / 0%`           |
|  **2h** | `$1.93e+7` (38.3 / 20.1 / 41.5%)      | `$1.86e+7` (40.4 / 21.1 / 38.6%)      | `$1.94e+7` (38.6 / 19.9 / 41.5%)      | `$3.16M` (`sigma-cosmetics`) | `0 / 0 / 0%`           |
|  **4h** | `$4.41e+7` (14.2 / 14.8 / 71.0%)      | `$2.91e+7` (23.1 / 23.9 / 53.0%)      | `$3.52e+7` (18.7 / 19.2 / 62.2%)      | `$19.4k` (`sigma-cosmetics`) | `0 / 0 / 0%`           |
| **12h** | `$5.60e+9` (0.1 / 0.3 / 99.6%)        | `$5.88e+8` (1.0 / 3.0 / 96.0%)        | `$3.96e+9` (0.1 / 0.4 / 99.4%)        | `$23.5k` (`sigma-cosmetics`) | `0 / 0 / 0%`           |
| **24h** | `$1.69e+12` (0.0 / 0.0 / 100.0%)      | `$1.96e+11` (0.0 / 0.0 / 100.0%)      | `$5.27e+11` (0.0 / 0.0 / 100.0%)      | `$25.4k` (`sigma-cosmetics`) | `14 / 0 / 20%`         |
| **36h** | `$4.73e+12` (0.1 / 0.0 / 99.9%)       | `$3.65e+12` (0.1 / 0.0 / 99.9%)       | `$4.83e+12` (0.1 / 0.0 / 99.9%)       | `$223M` (`phantasy`)         | `33 / 14 / 40%`        |
| **48h** | `$6.88e+12` (0.5 / 0.0 / 99.5%)       | `$1.01e+13` (0.3 / 0.0 / 99.7%)       | `$7.43e+12` (0.4 / 0.0 / 99.6%)       | `$2.41B` (`phantasy`)        | `25 / 40 / 67%`        |

- **Verified Structural Observation**: Even under strictly physical sequential HGW (`stolen <= moneyAvailable`), selecting targets purely by `(moneyMax * pct * chance) / hackTime` without weighting `serverGrowth` causes a **163× throughput trough** on `sigma-cosmetics` (`serverGrowth = 10`, `$3.16M/hr -> $19.4k/hr`) before a **100,000× jump** on `phantasy` (`serverGrowth = 35`, `$2.41B/hr`), while 4S StockMarket dominates `96%–100%` of wealth from hour 12 through hour 48.

### 2. Profile A2 — Equal-`$10M` Pure Capital Showdown (48h, Same Seed `0x48a20001`)

|    Hour |        4S Stock Market ($) |    Naive Pre-4S Stock ($) |                     Hacknet Nodes Cum ($) |             Hacknet Servers Hash->`$` ($) |
| ------: | -------------------------: | ------------------------: | ----------------------------------------: | ----------------------------------------: |
|  **1h** |                 `$1.81e+7` |                `$6.28e+6` |                                `$6.69e+6` |                                `$6.00e+6` |
|  **4h** |                 `$5.65e+7` |                `$4.10e+6` |                                `$2.67e+7` |                                `$2.60e+7` |
| **12h** |                 `$7.84e+8` |                `$2.44e+6` |                                `$8.02e+7` |                                `$8.00e+7` |
| **24h** |                `$2.22e+11` |                `$2.44e+6` |                                `$1.60e+8` |                                `$1.61e+8` |
| **48h** | **`$1.73e+13`** (`1.73M×`) | **`$2.44e+6`** (`-75.6%`) | **`$3.21e+8`** (`32.1×`, `1.49h` payback) | **`$3.23e+8`** (`33.3×`, `1.48h` payback) |

### 3. Profile B1 — 48h Integrated Endgame (Trained Gang Members + Bit-Exact 24h Save/Reset/Load)

|    Hour | Gang Resp |       Gang `$/s` | WantPen | Gang Pwr (Terr%)  | Corp Net/s (Funds)      | BB Rank (Stam%) | S0 Shock / S1 Sync |
| ------: | --------: | ---------------: | ------: | :---------------- | :---------------------- | :-------------- | :----------------- |
|  **1h** |    `1.05` |          `$2.24` | `0.000` | `3.94` (`14.3%`)  | `-$3,497` (`$4.08e+10`) | `5091` (`73%`)  | `96.8` / `3.2`     |
|  **4h** |   `607.2` |        `$922.35` | `0.004` | `16.13` (`14.3%`) | `-$3,363` (`$4.08e+10`) | `5179` (`84%`)  | `87.0` / `9.6`     |
|  **8h** |  `34,589` | **`$17,022.33`** | `0.100` | `3.90` (`9.5%`)   | `-$3,361` (`$4.08e+10`) | `5214` (`92%`)  | `74.0` / `18.3`    |
| **12h** |  `42,079` |         `$88.59` | `0.008` | `1.13` (`0.0%`)   | `-$1,977` (`$4.07e+10`) | `5239` (`95%`)  | `61.1` / `26.9`    |
| **24h** |  `42,554` |         `$37.32` | `0.002` | `2.93` (`0.0%`)   | `-$1,462` (`$4.07e+10`) | `5334` (`97%`)  | `22.1` / `52.9`    |
| **48h** |  `43,124` |         `$23.85` | `0.001` | `6.93` (`0.0%`)   | `-$2,556` (`$4.06e+10`) | `6004` (`99%`)  | `0.0` / `100.0`    |

### 4. Profile B2 — Controlled Gang (3-Way) & Corporation (2-Way) Sweeps

- **Gang 3-Way Sweep (`B2a`, properly pre-trained `str/hack > 1`)**:
  - **Hours 1–4**: **Hacking Gang (`NiteSec`) beats Combat Gang by `45×` in early cash** (`$41.03–$68.93/s`, 6 members vs Combat `$0.91–$15.17/s`, 4 members).
  - **Hours 8–48**: **Combat Gang overtakes in mid/late cash & power** (`8h: $359.02/s vs $90.87/s`; `48h: 4.28 vs 2.23 power`), while BOTH early-warfare (`0h -> 0.0% terr by 4h`) and 6h-delayed warfare (`11.85 power -> 0.0% terr by 12h`) get crushed by unchecked NPC gang power compounding without ascension.
- **Corporation 2-Way Sweep (`B2b`, `$150B` seed)**:
  - **Bare Agriculture**: `+$2,296/s` (`1h`) -> `+$3,126/s` (`48h`, **`+0.320%` 48h ROI**, `~15,000h` payback).
  - **Expanded Agri + Tobacco Product (`Cig-1` sold at raw `MP` without `Market-TA.II`)**: `-$2,844/s` (`1h`) -> `-$734/s` (`48h`, avg **`-$1,006/s`**, **`-0.085%` 48h ROI**).

### 5. Profile B3 — Empirical Corporation Tobacco `Wilson × AdVert + Market-TA.II` Bifurcation (`RUN_BALANCE=1`)

- **Profile B3a (48h Organic `$150B` Self-Funded Agri + Tobacco Climb, Zero Artificial Cash)**:
  - Investor Round 1 (`$140B`) triggers at **`3.32h`**, funding Tobacco expansion; without min-maxed Agriculture Round-2/3 boost exploits, organic 48h progression finishes at **`W = 4`**, `AdVert = 30`, `3 products (rating 332.7)`, **`Rev/s = $2.79M/s`**, `Funds = $23.3B` — empirically confirming the early-game R&D / Investor-Round valley before `Market-TA.II` + `W = 81` (`$4.84e33`).
- **Profile B3b (Controlled 1h AdVert-Only Phase-Transition Sweep — Identical 6-City Tobacco + `Market-TA.II`, Start `Rev/s = $3.72e8/s`, Pure Operating-Cash AdVert Buys, Guard at `1e280`)**:

|                 Wilson Level | Start `Rev/s` |      End `Rev/s` | AdVerts Bought |  End Awareness | End Popularity |          `log10(Rev Gain)` | `1e280` Ceiling Hit                                          |
| ---------------------------: | ------------: | ---------------: | -------------: | -------------: | -------------: | -------------------------: | :----------------------------------------------------------- |
|  **`W = 70` (Sub-critical)** |   `$3.72e8/s` |     `$4.04e17/s` |          `393` |      `1.18e58` |      `7.77e58` |                **`+9.04`** | No — saturated (`1.06^A` overtakes rev)                      |
| **`W = 77` (Near-critical)** |   `$3.72e8/s` |     `$6.38e35/s` |        `1,081` |     `1.77e161` |     `4.13e163` |               **`+27.23`** | No — yet ALREADY exceeds `W=81` cost (`$4.84e33`)            |
| **`W = 81` (Supercritical)** |   `$3.72e8/s` | **`$7.73e56/s`** |        `1,829` | **`1.15e280`** | **`9.84e283`** | **`+48.32` (`+88.4/hr`!)** | **`32.8 min` (`0.55h`)** (~3m later hits `Number.MAX_VALUE`) |

- **Verified**: Zero `NaN`, zero `Infinity`, zero `exceptionAlert` across both B3a and B3b; empirical transition matches the closed-form threshold (`W >= 81` for Tobacco `α = 0.20`) to the exact integer.

---

## Minimal Recommended Path Forward (100% Save-Compatible)

1. **Confirmed Class II Genuine Bugs — FIXED in Commit #11 (`2bb3f00`)**:
   - `src/Gang/Gang.ts:242, 255`: `return;` -> `continue;` (stop zero-territory clash from aborting other gangs' clashes) + `total > 0` normalization guard.
   - `src/Corporation/Division.ts:817, 865`: preserve 1-product-at-a-time development via `let developedOne = false;` + `continue;`, clamp `maxAmt >= 0`, gate `smartSupplyStore` on `prod > 0`, and guard `marketCycles <= 0`.
   - `src/Corporation/OfficeSpace.ts:145, 171` & `Corporation.ts:189-203`: eliminate `0 * Infinity = NaN` and negative/zero dividend `Math.pow` `NaN`/`1`.
2. **Preserve 100% Vanilla Balance for All Class I Mechanics** (`StockMarket.ts:279` macro volatility pulse `v`, `Gang.ts:373` `0.002` floor, `Division.ts:957-962` Wilson×AdVert scaling, `Hacknet` ceilings). If maintainers ever choose to reduce the harshest player traps without altering saves, the minimal options are: (a) raising `Gang.ts:373`'s `0%`-territory floor from `0.002` to `0.02`, and (b) surfacing a non-intrusive telemetry hint when a product sells at raw `MP` without `Market-TA.II` or when Gang `WantPen < 0.10`.
