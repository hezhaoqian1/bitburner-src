# Bitburner Lab Persistent Memory (`MEMORY.md`)

## Strict Commit Quality Auditor 子代理交接（`2bc12be4` → 新长期只读会话，2026-12-07 11:40）

- **换班原因（严格符合 `D:\oss-labs\SUBAGENT_POLICY.md` 条件 1）**：原 `Strict Commit Quality Auditor`（`2bc12be4`）已累计 `6.57 MB` 并在触发上下文压缩时遇网络 `EOF`；已完成截至 `Wave U28-B`（`7c7902e`）的全部协作方审查任务，安全交接给新长期只读会话。
- **当前仓库与分支现状**：
  - `ai-lab/bitburner-refactor` 当前本地 `HEAD = 300bef1`（`0131481` `Wave DN-2` + `300bef1` 合并 `Wave U28-B` 待推送 `github`；`a826409` 及之前已全量推送）。
  - 协作方 `oss-bitburner-2`（`ai-lab/bitburner-ux`）已审合至 `Wave U28-B`（`7c7902e`）；协作方下一步占坑 `Wave U29` 3 文件：`ErrorModal.tsx`、`AutoCompleteSearchBox.tsx`、`WorkerScriptAccordion.tsx`。
- **近期已落地的我方核心提交（重点回溯对象）**：
  - `ba8dbe5`（`Wave Q-Audit-6A`）：25 源文件嵌套 `jsonReviver` 非对象 `data` 返回 `null` + 股市单损坏项保组合。
  - `e78d31f`（`Wave M1-A2`）：`APIBreak.ts` + `3.0.0.ts` 词边界与平衡括号扫描器修复。
  - `ccaecba`（`Wave Q-Audit-6B1`）：公司 `Product.ts`、`Corporation.ts`、`helpers.ts`、`Actions.ts` 溢出与 `0*Infinity=NaN` 修复。
  - `fcfb198`（`Wave Q-Audit-6B2`）：`StaneksGift.ts`、`CotMG/formulas/effect.ts`、`Work/Formulas.ts` 溢出/次正规下溢/`0*Infinity=NaN` 修复。
  - `9f6afb7`（`Wave Q-Audit-6C`）：`upload.ts` 全阶段可取消 + `TerminalEvents.ts`/`Terminal.ts`/`PromptManager.tsx` 跨重置弹窗清理。
  - `5bb484c`（`Wave DN-1`）：`CodingContract.ts`、`Terminal/commands/run.ts`、`Formulas.ts` 暗网合同越权与 `Formulas.exe` 校验。
  - `37fa3b7`（`Wave SM-1`）：`Jsonable.ts`、`AllGangs.ts`、`SaveObject.ts` 存档自愈与 `importGame` 键序规范化。
  - `39fde51`（`Wave STK-1`）：`StockMarket.ts`、`Stock.ts`、`StockMarketHelpers.ts`、`BuyingAndSelling.tsx` 股市损坏自愈、做空 `Infinity+(-Infinity)` 与 `MAX_SAFE_INTEGER` 浮点吸收防护。
  - `0131481`（`Wave DN-2`）：`ScriptEditor/ui/utils.ts`、`ScriptEditorRoot.tsx`、`Terminal/commands/ls.tsx` 暗网冻结/未认证读写与 `.lit`/`.msg` 点击越权修复。
- **硬性职责与边界**：严格 0-Node 只读静态审查（严禁运行 `node`/`npm`/`npx`/`eslint`/`tsc`/`jest`），负责（1）对近期我方提交做从严对抗回溯审计，输出带精确 `file:line` 与复现路径的真问题直到修完重获 `APPROVE`；（2）持续对协作方 `ai-lab/bitburner-ux` 后续波次（如 `Wave U29`）做 0-Node 合入前终审（重点核查 0-SCC、Layer-4 DarkNet 边界、既有测试断言回归、剧透与 5Hz 性能门控）。

---

## Core Engine 子代理交接（`f7fffff9` → 新长期会话，2026-12-07 00:39）

- **换班原因（严格符合 `D:\oss-labs\SUBAGENT_POLICY.md` 条件 1）**：原 `Core Engine & Test Engineer`（`f7fffff9`）已累计 `11.09 MB` / `6,722` 行 / `14` 次上下文压缩，`cache_read_tokens` 达 **`394,485`（~397k tokens）**；已在 `376eac6`（`Wave M1-B`）之后、`0` 未提交改动的干净边界安全退休。
- **仓库与分支现状**：
  - 工作区 `D:\oss-labs\bitburner`（`bitburner@3.0.2`，Windows PowerShell 5.1，Node `v24.19.0`）。
  - 唯一工作分支 `ai-lab/bitburner-refactor`（远程唯一推送目标 `github` = `https://github.com/hezhaoqian1/bitburner-src.git`，**100% 同步**；**严禁改 `dev`/`main`/`master`，严禁 `--force`/`--no-verify`，子代理严禁自行 `git commit`/`git push`**，改完留干净未提交 diff 交主 agent 送红队 `1c037947` 0-Node 审完后单笔原子提交）。
  - 协作方 `oss-bitburner-2`（`D:\oss-labs\bitburner-2`，`ai-lab/bitburner-ux`）截至 `Wave U20-B`（`6fb68b9` + `16e0a5e`）已全部无冲突合入 `cddb9e5` 并推上云（`0` 待合提交）。
- **近期已完成并推送 `github` 的关键提交（截至 `cddb9e5`，切勿重复）**：
  - `b031b48`（`Wave Q-Audit-5A`）：`Terminal.ts` `actionGeneration` 阻断链式命令跨读档/重置、`addOffset.ts` 防 `Infinity-Infinity=NaN`、`Bladeburner.ts` `changeRank` 有限钳位 + `Q23-7` 空闲耐力告警修复。
  - `9e00a37`（`Wave R5-A`，暗网收官）：`DarkNet/effects/effects.ts` 4 处迷宫增强 `ignoreQueued = true`、`NetworkDisplayWrapper.tsx` 守卫 `labDepth`。
  - `4824d23`（`Wave R5-B`，存档迁移收官）：`APIBreak.ts` & `SaveDataMigrationUtils.ts` 全切 `GetAllServers(true)` 覆盖 `darkweb` 与暗网服。
  - `aa110a3`（`Wave Q-Audit-5D`）：`CodingContract/Contract.ts` 30 类 `isValidContractState()` + `getData()`/`getDescription()` 探针，`CompanyWork`/`GraftingWork`/`CreateProgramWork` `isObject(value.data)` 守卫。
  - `8fd94a3`（`Wave Q-Audit-5E`，全仓 15/15 Work/SleeveWork Reviver 收官）：`CrimeWork.ts` + 全部 9 个 `Sleeve*Work.ts` `if (!isObject(value.data)) return invalidWork();`。
  - `c4f9bd3`（`Wave M1-A`）：`APIBreak.ts` 行号去重/无状态词边界匹配/`[AUTO-MIGRATED]`/`[MANUAL ACTION REQUIRED]`/`[GENERAL NOTICE]` 摘要与终端前 5 条预览；`3.0.0/3.0.1/3.0.2.ts` 全量词边界正则 + `createDummyContract` 防语法改坏 + `ns.nFormat` 实例；`SaveDataMigrationUtils.ts` 4 处迁移提示清晰化。
  - `2e27904`（`Wave Q-Audit-5F`）：`CodingContract.jsonReviver` 非对象 `data` 返回 `null` 防整档崩溃 + 全部 30 类合约状态整型/边界/形状校验（含 600 实例往返零误判 + 真实 `v3.0.1.gz` 注入 `data: null`/`1e30`/`1e9`/`[10,5]`/非规则三角完整 `loadGame()` 217 ms 全绿）。
  - `a92e5bd`：合入协作方 `Wave U19-C`（`5944098` + `96928d8` `killall.ts` 延迟 `ns.spawn` 修复）+ `Wave U20-A`（`b0dea5a` 新手前 15 分钟防软锁）。
  - `bea32cd`（`Wave Q-Audit-5G`）：`src/Terminal/commands/mem.ts`（`+14/-0`）非 `darkweb` `DarknetServer` 鉴权与 `!(maxRam > 0)` 冻结守卫（`19/19` 0-SCC 全绿）。
  - `51b530b`（`Wave Q23-C`）：`src/NetscriptJSEvaluator.ts`（`+18/-4`）跳过 `http(s)://` 外部 ES 模块本地解析 + `addDependencyInfo` 传递依赖传播与缓存 `Map` 不变性。
  - `376eac6`（`Wave M1-B`）：`v1APIBreak.ts`、`v2APIBreak.ts`、`V2Modal.tsx` 全部 **`172/172`** 条 v1/v2 规则词边界加固与逐条正反测试（根治 `ns.tryWritePort`→`ns.tryWritePortPort`、`hp` 子串误报、`ns.stock.hasWseAccount()` v3 camelCase 提示、`GetAllServers(true)`、`Map` 原型安全、`\n\n` 排版、`V2Modal` 关闭重置 `v2ModalOpen = false`）。
  - `cddb9e5`：合入协作方 `Wave U20-B`（`6fb68b9` + `16e0a5e` 教程精简文案/单命令栏/折叠展开 + `uxWaveU1` `U1-4` 对齐）。
- **核心硬性纪律（接班必守）**：
  1. **严格单 Node 进程串行（低内存红线）**：全场任意时刻只能跑 **1 个 Node 进程**（Prettier → ESLint `--max-warnings 0` → `tsc --noEmit` → 单文件 Jest `--runInBand` 逐个串行，**严禁重叠**；常规开发**禁止**跑全仓 Jest，仅跑直接受影响的单文件 `--runInBand` 套件）。
  2. **PowerShell 5.1 语法**：禁止 `&&`/`||`（用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`），用 `npx.cmd`。
  3. **严格先红后绿 TDD**：先建 `test/lab/*.regression.test.ts(x)` 并实跑记录**改前明确 RED 失败**，再改 `src/` 并验证全绿。
  4. **0-SCC 与暗网分层**：`git diff -U0 src/` 新增**任意 1 条**内部运行时模块 `import` 时，**必须**跑 `npx.cmd jest --runInBand test/lab/darknet.danglingNeighborAndFacade.regression.test.ts`（19/19）；`0` 新增运行时 import 可跳过；`src/DarkNet/ui/*` 严禁直接导入 `src/DarkNet/api/*`。
  5. **卫生与踩坑提醒**：
     - 严禁 `any`、`@ts-ignore`、`@ts-expect-error`、新增 `eslint-disable`、`.skip`/`.only`、`@jest-environment`（`jest.config.js` 已全局配 `./FixJSDOMEnvironment.ts`）。
     - 凡调 `getSaveData`/`loadGame` 的测试须保存/设置 `Settings.SuppressLoadPopups = true` 并在 `afterEach` 还原，防 1000ms 定时器泄漏；MUI 组件用项目 `<ThemeProvider>`/`withTheme` 包裹，`<Modal>` portal 查 `document.body`，测试结束 `unmountComponentAtNode` + `host.remove()`。
     - 100% 保持旧存档向后兼容与 `test/jest/Save.test.ts`（`v3.0.1.gz` `2/2` snapshots）零漂移；绝不修改磁盘上任何 `.gz` fixture 文件。
     - Bitburner v3.0.2 股市布尔 API 为 camelCase：`ns.stock.hasWseAccount()`、`hasTixApiAccess()`、`has4SData()`、`has4SDataTixApi()`（大写版已在 3.0.0 移除）。
     - **绝不混提**：存档迁移与暗网改动严禁混在同一波次。
- **与协作方 `oss-bitburner-2` 的严格禁碰文件区（Wave U21 进行中）**：
  - 严禁修改：`src/Milestones/ui/MilestonesRoot.tsx`、`src/ScriptEditor/ui/scriptEditorHelpers.ts`、`src/ScriptEditor/ui/NoOpenScripts.tsx`、`src/Server/ServerPurchases.ts`、`src/Locations/ui/TechVendorLocation.tsx`、`src/ui/InteractiveTutorial/InteractiveTutorialRoot.tsx`。
- **下一步待做队列（按优先级，每波单笔小改动）**：
  1. **`Wave M2`**（运行时已移除/废弃 API 清晰报错 + `deprecationWarning()` 调用方 `script@host (PID N)` 溯源 + `loadGame()` 跨存档重置：`src/NetscriptFunctions/Darknet.ts`、`StockMarket.ts`、`NetscriptFunctions.ts`、`src/utils/DeprecationHelper.ts`、`src/SaveObject.ts` 等；已在 `SYNC.md:374` 获协作方零冲突绿灯）。
  2. **`Wave Q-Audit-5B`**（`src/Corporation/ui/modals/BuybackSharesModal.tsx` `useMemo` 消除 5Hz 千万次循环卡死 + `src/Faction/ui/FactionRoot.tsx` & `Info.tsx` 消除 10Hz 双重渲染）。
  3. **`Wave Q-Audit-5C`**（`src/PersonObjects/Grafting/ui/GraftingRoot.tsx`、`src/Programs/ui/ProgramsRoot.tsx` 5Hz 签名门控 — **跳过 `MilestonesRoot.tsx` 直到协作方 U21 合入**）。
  4. **`Wave Q23-D`**（`src/Terminal/commands/grep.ts` `-h`/上下文计数、`src/Alias.ts` + `src/Terminal/commands/alias.ts` + `src/NetscriptFunctions/UserInterface.tsx` 禁建保留 `--all` 别名与 `ns.ui.openCodeEditor` 补前导 `"/"` — 注意不改分号链式解析，兼容 U21）。
- **常用单进程复现/校验命令**：
  - `npx.cmd prettier --check <files>`
  - `npx.cmd eslint --max-warnings 0 <files>`
  - `npx.cmd tsc --noEmit`
  - `npx.cmd jest --runInBand <single-test-file>`
  - 里程碑全仓唯一允许命令：`npx.cmd jest --maxWorkers=1 --workerIdleMemoryLimit=1GB`

---

## Wave Q15–Q16 收官（12 项存档迁移/离线收益 + 8 份真实 `.gz` E2E）& Wave U9-B1..U12-A 合入（2026-12-02 11:36）

- **当前分支与推送状态**：`ai-lab/bitburner-refactor`（最新代码提交 `436b742`，本交接提交后累计 `461` 提交，本地领先 `github` `81` 个提交；**GitHub 登录未恢复前严禁 `git push`，仅做本地提交**）。
- **硬性低内存串行红线（2026-12-02 用户最新指令）**：
  - 全场任意时刻最多 **1 个重型 Node 进程**（`prettier`/`eslint`/`tsc`/`jest`/`webpack` 严禁并发，必须严格串行）。
  - 当前主机空闲内存仅 ~1.x GB：**本轮只跑定向 `--runInBand`，暂停全仓 Jest**；待内存宽松后全仓 Jest 强制仅用 **`--maxWorkers=1 --workerIdleMemoryLimit=1GB`**。
- **Wave Q15（6 个真 Bug）+ Wave Q16（12 个真 Bug + 8 份真实旧存档 E2E）全部红队 `APPROVE` 闭环 -> 累计 199 个 Q 系列真 Bug 清零**：
  - `Q15-1`（`458c133`/`79e4d00`）：`GameRoot` 强杀防僵尸与保留暗网 `blockedRam`；`killServerScripts` 接入 Terminal `killall`、`ns.killall`、`ns.cloud.deleteServer` 清理挂起 `ns.spawn`。
  - `Q15-2`（`56827fd`/`834cf89`）：`SaveObject.ts` `AliasesSave`/`GlobalAliasesSave` 可选化 + `reconcilePlayerPurchasedServers()`；`Player.purchasedServers` `.toWellFormed()` 去重；`StylesSchema` `exclusiveMinimum: 0`；`Bladeburner.jsonReviver` 按 `skill.maxLvl` 截断。
  - `Q16-A`（`193d9f5`/`41e5bc2`）：`Engine.load`/`Engine.start` 非有限 `lastUpdate`/负离线收益/`Infinity` 派系声望饱和 `MAX_VALUE`；`Go.storeCycles`/`waitCycle` 防 `-1` 下溢；`StaneksGift.process(0)` 不烧奖励周期。
  - `Q16-B`（`853fb56`/`53c3bbc`）：`ScriptHelpers.ts` **1,000× ms/s 离线脚本收益修复** + **离线 `weaken` `threads²` 修复** + `dataMap` 非普通服容错；`NetscriptWorker.ts` 隔离 `home` autoexec；`Sleeve`/`Corporation`/`Bladeburner` 离线周期加固。
  - `Q16-C`（`7e55cf3`/`1307fed`）：`CreateProgramWork`/`GraftingWork` 离线周期封顶（含 1-ULP 兜底）闭环 4,320× 智力经验漏洞；`CompanyWork`/`FactionWork`/`ClassWork`/`GraftingWork` 封堵非有限/负周期（付费课程退款/`Infinity` 声望）。
  - `Q16-D`（`1fdc0c9`/`555efd0`）：`v2APIBreak.ts` 移除中途 `exportGame()`（消 1 条 SCC 环边）+ `getScriptIncome` 正则；`PlayerObject.ts` `WeakMap` + `SaveDataMigrationUtils.ts` 保 pre-v17 堆叠 NFG 与 pre-v21 重复嫁接/校验/幂等 `v22PlayerBreak`/重算倍率；`BaseServer.ts` pre-v2.3 文件碰撞唯一命名与 `rawOldName`；`applyEntropy` `0/0` HP `NaN`。
  - `Q16-E`（`436b742`）：`test/lab/auditQ16e.realLegacySavesOfflineE2E.regression.test.ts` 实测全部 8 份真实 `.gz` 旧存档 1 小时离线导入与二次存读全绿（`v3.0.1.gz` 与 `v2.8.1_SF1.1_SF10.3.gz` 脚本产钱与引擎离线黑客收益精确 `1.0000000000` 1:1 比例、`v3.0.1.gz` 0 周期零烧损 0% 漂移）。
- **搭档 `oss-bitburner-2` 合入状态（`ai-lab/bitburner-ux` 领先 `0`）**：已全部审合 `U9-B1+0fc8080+U10` (`2d7921b`, `192/192`), `U9-B2` (`3fd5401`, `195/195`), `U11-A` (`9d16472`, `197/197`), `U11-B` (`4fe401a`, `--maxWorkers=1` `199/199` / `5,831` passed), `U12-A` (`d54bf62`, 定向 `8/8` / `69/69` 绿) 并全部回执 `SYNC.md`。搭档下一步推进 Wave U12-B (`Bladeburner/ui`)，与我方 Wave Q17 完全零交集。
- **下一阶段队列**：
  1. **Wave Q17（暗网 8 个真 Bug，由 `86597f59` 核实；股市 26 文件审计 0 未修 P0/P1）**：
     - `Q17-A`（5 `src/` 文件，4× P0）：`src/NetscriptFunctions/Singularity.ts` (`installBackdoor` 冻结暗网绕过)、`src/Terminal/commands/run.ts` (`*.cache` 鉴权/冻结/4s 活服，同步更新 `test/lab/darknet.openCache.regression.test.ts:522,551`)、`src/Terminal/commands/grep.ts` (读及 `-O` 写暗网守卫)、`src/Terminal/commands/{cat,download}.ts` (暗网守卫与 `exportScripts` zip 后重验)。
     - `Q17-B`（5 `src/` 文件，4× P1）：`src/DarkNet/controllers/NetworkGenerator.ts` (`5 - NET_WIDTH = -3` 行 0/1 播种与 `clearDarknet` 孤立节点)、`src/DarkNet/controllers/ServerGenerator.ts` (`parseSimpleArithmeticExpression` 科学计数法 46× 算错)、`src/DarkNet/effects/effects.ts` + `src/NetscriptFunctions/Darknet.ts` (`induceServerMigration`/`chargeServerMigration` 静滞/冻结误清充能与虚报迁移)、`src/DarkNet/effects/authentication.ts` + `src/NetscriptFunctions/Darknet.ts` (`ns.dnet.authenticate` `Infinity` 挂死 / 吞 `451 NotEnoughCharisma` / 1/50 XP 日志)。
  2. **4-Pillar 剩余项**：`NaN`/精度（`formatNumber` `1e33`、`AugmentationHelpers`/`augmentationPlanning`、`Corporation/helpers` `MAX`、`skill.ts`、`HacknetNodes`/`HacknetServers`、`Share`/`PlayerObjectGeneralMethods`）、7 个 Sleeve Work reviver (`C1-3`)、5Hz UI 掉帧（`C4-1..5`，避开搭档 `Bladeburner/ui`）。
- **活跃长期子代理（均 `inherit` 健康复用）**：`f7fffff9`（编码）、`1c037947`（红队）、`86597f59`（审计）；15m 后台心跳 `task-1224`。

---

## Wave Q14 收官 + Wave U9-A3 合入 + 4-Pillar & Wave Q15 队列（2026-12-02 06:14）

- **当前分支与推送状态**：`ai-lab/bitburner-refactor`（最新代码提交 `45688d9`，本交接提交后累计 `429` 提交，本地领先 `github` `49` 个提交；**GitHub 登录未恢复前严禁 `git push`，仅做本地提交**）。
- **硬性资源红线（2026-12-02 用户新增）**：全仓 Jest 必须独占单进程且强制带 **`--maxWorkers=2 --workerIdleMemoryLimit=1GB`**（严禁并行跑多个 Jest，单套件调试仅用 `--runInBand`）。
- **Wave Q14 已完成提交（12 个真 Bug [6× P0, 6× P1] 全量 RED→GREEN + 红队 `APPROVE`，累计 181 个 Q 系列真 Bug 清零）**：
  - `Q14-A`（`6ab8aa5` / `620a776`，剩余 5 个 Coding Contracts，红队一审 `APPROVE`）：`MergeOverlappingIntervals`/`SpiralizeMatrix`/`FindAllValidMathExpressions`/`GenerateIPAddresses`/`SanitizeParenthesesInExpression` 改密排 `Object.hasOwn` 索引循环与 `solver` 入口校验，封堵稀疏数组 `TypeError` 崩溃、超大稀疏数组和 `NaN`/`±Infinity` 烧次数（保留 `SpiralizeMatrix` `[12.34]`）。
  - `Q14-B`（`1b7e869` / `7d39be2`，Terminal 暗网与 `backdoor` 5 文件，红队一审 `APPROVE`）：`rm`/`mv`/`cp`/`common/editor` 补齐非 `darkweb` 暗网认证/冻结守卫，`rm` 异步 `PromptEvent` 复验活服/暗网状态，`backdoor` 补冻结预检与 `timedAction` 后活服/权限/冻结复验。
  - `Q14-C`（`373938d` / `23a9862`，云服务器/Paths/`upload` 5 文件，红队一审 `APPROVE`）：`isPowerOfTwo` 消除 32 位位运算截断（根治 0 元白嫖小数 RAM 与 `CloudServerMaxRam` 绕过），`ServerPurchases` 去 `Math.round` 并拦截 UI IP 主机名防读档丢服崩溃；`Directory.directoryExistsOnServer(root)` 返 `true` 解空服 `cd /` 死胡同；`GlobbedFiles` 改 `O(N*M)` 双指针消除 ReDoS；`upload` 补全入口及 3 处 `await` 后暗网与活服守卫。
  - `Q14-D`（`45e135c` / `45688d9`，IPvGO/Gang 公式/`ns.flags` 5 文件，红队二审 `APPROVE`）：`netscriptGoImplementation` 替换 `.find()` 假值崩溃、`validateBoardState` 校前后棋盘尺寸、`setTestingBoardState` 支持 19×19、`Go.ts:85` 改 `typeof _boardState === "boolean"` 恢复 `getValidMoves(false)`；`NetscriptHelpers.gangTask` 校验嵌套 `territory`、`Gang/formulas/formulas.ts` 防 `0**-1.2=Infinity`/`NaN`/负 `reputationGain`；`Flags.ts` 密排快照防 schema `TypeError`/getter TOCTOU 且用 `Object.defineProperty` 阻断 `__proto__` 污染。
- **搭档协作状态**：
  - Wave U9-A3 块 4（`3484070`）已过红队静审无冲突合入（`032212b`，全仓 `187/187` 绿）并已在 `SYNC.md` 回复。
  - Wave U9-B1 块 5（`a67bd99`）红队 `1c037947` 静审抓出 1 处暗网绕过阻塞项（`NoOpenScripts.tsx:90-95` 与 `ScriptEditorRoot.tsx:462-505` `openFileInEditor` 绕过 `Q14-B` 非 `darkweb` 暗网鉴权/冻结守卫），已在 `SYNC.md` 发出精准返工说明，待搭档补丁后复审合入。
- **全仓总验（`45688d9`）**：**`189/189` Jest 全绿（`5,771` passed、4 pre-existing skipped、`141/141` snapshots、`0` failed、0 open-handle 告警）**、双 `tsc` 0 错、`webpack --mode development` 25.2s 成功、0-SCC `19/19` 零新增边、`perfEquivalence` 100-tick **0% 漂移**。
- **已验证待修队列（按用户指令优先修完 4-Pillar 实锤缺陷再紧接 Wave Q15 存档迁移/离线收益；全部避开搭档 Wave U10 文件）**：
  - **4-Pillar 实锤队列（由独立只读 `f69585a5` 扫出，1× P0 + 15× P1）**：
    - `Q15-1` [P0+P1]（脚本强杀泄漏 `C3-1`/`C3-2`）：`GameRoot.tsx:172-183` 调 `killAllWorkerScripts()` 再清图；`Terminal/commands/killall.ts` 委托 `killServerScripts`；`NetscriptFunctions.ts:ns.killall` 与 `Cloud.ts:deleteServer` 补 `cancelPendingSpawnsForServer` + 有限轮清扫。
    - `Q15-2` [P1]（浮点/精度 `NaN` `C2-1`/`C2-2a`/`C2-4`/`C2-6a`）：`formatNumber.ts` `1e33` 边界 `"NaNundefined"` & `fractionalDigits=0`；`AugmentationHelpers.ts` `$0 * Infinity = NaN`（`augmentationPlanning.ts` 待 `a67bd99` 合入后或搭档顺带补）；`Corporation/helpers.ts` `calculateMaxAffordableUpgrade` 676 处差一与 `Infinity`；`skill.ts` `calculateSkillProgress(NaN)` 与百倍早溢。
    - `Q15-3` [P1]（旧存档导入崩溃 `C1-1`/`C1-2`/`C1-4`/`C1-5`）：`SaveObject.ts` `GlobalAliasesSave`/`AliasesSave` 降为可选 + `Player.purchasedServers` `.toWellFormed()` 与 `AllServers` 对账；`StylesSchema.ts` `exclusiveMinimum: 0`；`Bladeburner.jsonReviver` 按 `skill.maxLvl` 截断。
    - `Q15-4` [P1]（Hacknet/Share/Money `NaN` `C2-5`/`C2-6b/c` + Sleeve 7 个 Work reviver `C1-3`）。
    - `Q15-5` [P1]（UI 高频 5Hz 掉帧 `C4-4`/`C4-1`/`C4-2`/`C4-3a-c`/`C4-5`：Gang 12 个关闭 `AscensionModal` 定时器、Corp 40–50 关闭弹窗、`DonateOption` 5Hz 重建 DOM/`Info` 重复刷新/`AugmentationsPage`/`FactionsRoot`/`CharacterStats`/`GraftingRoot` — 避开搭档 Wave U10 的 `AugmentationsRoot`/`InstalledAugmentations`）。
  - **Wave Q16 存档迁移 & 离线收益重磅队列（由 `86597f59` 扫出，9× P0 + 3× P1）**：
    - `Q16-A`（`engine.tsx`/`Go.ts`/`goAI.ts`/`StaneksGift.ts`：`Engine.load` 非有限 `lastUpdate` 抹 `NaN`、负离线收入扣钱、`Infinity` 派系声望重载清零、Go `-1`、Stanek 0-cycle 扣时间）；
    - `Q16-B`（`ScriptHelpers.ts`/`NetscriptWorker.ts`/`Sleeve.ts`/`Corporation.ts`/`Bladeburner.ts`：离线脚本 **1,000× ms/秒单位错配** + 离线 `weaken` **`threads²` 双倍相乘** + `dataMap` 抛错、autoexec 离线归因、Sleeve/Corp/BB 周期防 `NaN`/崩溃）；
    - `Q16-C`（`CreateProgramWork`/`GraftingWork` 离线 **4,320× 智力经验漏洞** + `CompanyWork`/`FactionWork`/`ClassWork` `NaN` 与负周期倒找钱）；
    - `Q16-D`（`v2APIBreak` 移中途误调 `exportGame()` 坏备份 + 消循环依赖、pre-v17 NFG 叠层保留、pre-v21 嫁接重入/漏重算、pre-v2.3 `BaseServer` 同名文件覆盖、`applyEntropy` `0/0` HP `NaN`）。
- **活跃长期子代理**：`f7fffff9`（编码）、`1c037947`（红队）、`86597f59`（审计），均 `inherit` 健康复用；一次性重复审计代理 `f69585a5` 任务已完成并交接归档。

---

## Wave Q13 收官 + Wave U9 块 1–3 合入（2026-12-02 04:12）

- **当前分支与推送状态**：`ai-lab/bitburner-refactor`（最新代码提交 `d9af6f0`，本交接提交后累计 `417` 提交，本地领先 `github` `37` 个提交；**GitHub 登录未恢复前严禁 `git push`，仅做本地提交**）。
- **Wave Q13 已完成提交（12 个真 Bug [6× P0, 6× P1] 全量 RED→GREEN + 红队 `APPROVE`，累计 169 个 Q 系列真 Bug 清零）**：
  - `Q13-A`（`6c6708b` / `5254672`，Hacknet & HashManager 3 项，红队二审 `APPROVE`）：`getHashUpgradeLevel` 与 `HashManager` 补 `Object.hasOwn`；全部 9 个 Hacknet 节点索引 API 与 `getHacknetNode` 强制 `helpers.integer`；`HashUpgrade.getCost` 防负数/非有限/`0 * Infinity = NaN` 并在 `HashManager.upgrade`/`refundUpgrade` 校整数计数。
  - `Q13-B`（`b8359eb` / `6e83a87`，Coding Contracts 4 项，红队二审 `APPROVE`）：`Proper2ColoringOfAGraph` & `LargestRectangle` 改索引循环封堵稀疏数组跳过并在 `solver` 入口兜底校验；`Contract.ts:formatInvalidAnswer` 嵌套 `try/catch` 安全格式化 `Symbol`/`BigInt`/循环/抛错 `Symbol.toStringTag`；`SquareRoot` 与 `Compression I` 边界修补。
  - `Q13-C`（`a6fab12` / `6ee46cb`，Terminal 安全与 `.cct` 运行器 3 项，红队一审 `APPROVE`）：`TerminalCommands` 与 `HelpTexts` 补 `Object.hasOwn` 防 `constructor`/`__proto__` 锁死终端；Terminal `wget` 补暗网认证/冻结 + 异步后活服恒等与取消竞态保护及安全错误格式化；`Terminal` 引入单调 `contractPromptToken` + `prestige()` 重置，`run <file>.cct` 改 `try/finally` 与严格 `postPromptServer === server && postPromptServer.getContract(path) === contract` 实例恒等校验。
  - `Q13-D`（`f0d36e2` / `432554c`，Core Netscript & `formatNumber` 3 项，红队一审 `APPROVE`）：`getRamCost` 逐层 `Object.hasOwn` + 叶子尾段校验、`disableLog`/`enableLog`/`isLogEnabled` 补 `Object.hasOwn`；`ns.wget` 补暗网认证/会话/冻结 + 异步后活服重检与安全错误格式化；`formatSize` 改 `nAbs` 算单位索引并直除避免 `n * base ** unitOffset` 溢出，修复负数 `"NaNundefined"` 与 `1e306` 误显 `"∞EB"`，`formatMoney(n, true)` 补 `!Number.isFinite(n) || Math.abs(n) >= 0.001`。
  - **测试确定性修复（`f6e60da`，红队 `APPROVE`）**：根治 `auditQ10d` 因 `populateDarknet()` 先插 `labyrinth` 导致偶发抽中无连边孤立节点的 RNG 波动，统一 `auditQ10d`/`auditQ13c`/`auditQ13d` 的 `getNonDarkwebDarknetServer()` 要求 `!s.isStationary && s.serversOnNetwork.length > 0 && GetReachableServer(s.hostname) === s`（连跑 `10/10` 全通）。
- **搭档 `oss-bitburner-2` Wave U9 块 1–3 合入（`d9af6f0`，红队 `1c037947` 静审 `APPROVE`）**：合入 `0da3166`（`Tabs.tsx` 过滤脏状态真 Bug）、`a3e33bd`（`augmentationPlanning.ts` Horn/Sidney 最优批量规划 + `AugmentationsPage` 降序排序高亮 + NFG 防坑）、`f98555d`（中期阵营/邀请/捐款计算器/`MilestonesRoot` 实时刷新）；0 冲突、0 新增 SCC、Q12-B 不变量 100% 保留，已在 `D:\oss-labs\bitburner-board\SYNC.md` 回复。
- **全仓总验（`d9af6f0`）**：**`184/184` Jest 全绿（`5,752` passed、4 pre-existing skipped、`141/141` snapshots、`0` failed、0 open-handle 告警）**、双 `tsc` 0 错、`webpack --mode development` 20.9s 成功、0-SCC `19/19` 零新增边、`perfEquivalence` 100-tick **0% 漂移**。
- **活跃子代理（按 2026-12-02 `SUBAGENT_POLICY.md` 持续复用，均健康无上下文吃紧）**：
  - 编码 `Core Engine & Test Engineer` (`f7fffff9`)、只读红队 `Red-Team Diff Reviewer` (`1c037947`)、只读审计 `Codebase Bug Auditor` (`86597f59`) 全部 `inherit` 复用。
  - **下一步 Wave Q14（已审计 12 个已核实真 Bug [6× P0, 6× P1]，分 4 小批，与搭档 Wave U9-A3 零交集）**：`Q14-A`（剩余 5 个 Coding Contracts 稀疏数组崩溃/非有限值）→ `Q14-B`（Terminal `rm`/`mv`/`cp`/`editor`/`backdoor` 暗网鉴权与异步保护）→ `Q14-C`（`isPowerOfTwo` 32 位截断 0 元白嫖云服务器 RAM / UI IP 主机名丢档崩溃、`Directory` 空服 `cd /`、`GlobbedFiles` ReDoS、`upload` 暗网校验）→ `Q14-D`（IPvGO `.find()` 假值崩溃与 19×19 测试盘、Gang 公式 `TypeError`/`Infinity`/负声望、`ns.flags` 崩溃与 `__proto__` 污染）。*(另记 `NetworkGenerator.ts:93-94` `5 - NET_WIDTH = -5` 留待 Q15 排查。)*

---

## Wave Q12 收官 & Red-Team Reviewer 轮换交接（2026-12-02 01:19）

- **当前分支与推送状态**：`ai-lab/bitburner-refactor`（最新代码提交 `663d1b6`，本交接提交后累计 `401` 提交，本地领先 `github` `21` 个提交；**GitHub 登录未恢复前严禁 `git push`，仅做本地提交**）。
- **Wave Q12 已完成提交（10 个真 Bug [4× P0, 6× P1] 全量 RED→GREEN + 红队 `APPROVE`，累计 157 个真 Bug 清零）**：
  - `Q12-A`（`3b5ad08` / `47626fe`）：`setFocus(false)`、全部 7 个工作启动器 `!focus` 与 `GameRoot.determineStartPage()` 补调 `Player.stopFocusing()`；`Work/Formulas.ts` `calculateCompanyWorkStats` 补乘 SF15 L2 `sf15Mult`；新增环安全 `getNextOfferedCompanyPosition` 接通 `applyToCompany`/`getCompanyPositionInfo`/`applyForJob`/`getNextCompanyPosition`/`JobListings`/`CompanyLocation`。
  - `Q12-B`（`ecb39b1` / `a103a1a`）：`inviteToFaction`/`joinFaction`/`ns.singularity.joinFaction` 全面校验 `isBanned`，敌对派系与 CotMG 禁令同步清理 `alreadyInvited`/`factionInvitations`，`loadFactions()` 恢复 CotMG 禁令并过滤失效/被禁邀请；`favorToRep`/`repToFavor`/`addRepToFavor` 防 `NaN`/负值抛 `clampNumber`；`AugmentationsPage` 修免费增体排序反逻辑与 SoA 过滤倍率。
  - `Q12-C`（按主题拆 4 小提交：`57ab850` Programs、`3ef8134` Singularity BN15、`8d843cc` Augmentations、`663d1b6` Tests）：`CreateProgramWork` 逆向遍历 `*-INC`、`BaseServer.pushProgram` 清扫完整程序对应的 `${program}-*-INC`、`ProgramsRoot` 隐藏已拥有程序进度；BN15 `getAugmentationFactions("The Red Pill")` 排除 `Daedalus`；`PlayerObject.jsonReviver`/`applyAugmentation`/`getAugLevel`/`installAugmentations`/`reapplyAllAugmentations`/`Prestige`/`PlayerMultipliers`/`PurchasedAugmentations` 全面去重、交叉校验与防 `NaN`/缺失增体。
  - **全仓总验**：**`177/177` Jest 全绿（`5,712` passed、4 pre-existing skipped、`141/141` snapshots、`0` failed、0 open-handle 告警）**、双 `tsc` 0 错、`webpack --mode development` 18.7s 成功、0-SCC `19/19` 零新增边、`v3.0.1.gz` 100-tick **0% 漂移**。
- **Red-Team Diff Reviewer 接班必读标准（原 `c577c7f2` 已触发自动压缩，连审 Q11–Q12 共 10 轮后退休交接）**：
  - 严格只读逐行审校 `git diff` + 周边所有调用方与不变量，严查：① 遗漏的同级调用方（如 `getCompanyPositionInfo` / `getAugLevel`）；② 内存态重复/乱序/`NaN`/小数条目污染（如 `[NFG(5), NFG(2)]`、`Math.max(0, NaN)`）；③ 老存档迁移顺序与多对象交叉校验（`SaveObject.ts` 后置水合、`loadFactions`）；④ React 渲染期 `setState`、stale 闭包引用与 `Map` 实例恒等校验；⑤ 0 新增 SCC 边、0 存档 Schema/own-property 变动、0 禁用写法（`any`/`@ts-ignore`/`@ts-expect-error`/新增 `eslint-disable`/`.skip`/`@jest-environment jsdom`）、0 测试定时器泄漏（`Settings.SuppressLoadPopups`）。
  - 每次提交粒度保持单主题小拆（用户明确要求别攒大工作区）。
- **活跃子代理与下一步**：编码子代理 `f7fffff9`（~405k tokens 未压缩）继续复用；审计子代理 `86597f59` 正在深扫 **Wave Q13（Hacknet / HashManager / Coding Contracts / Core Netscript & Terminal）**；Q13 首个批次交审时新起长期只读 `Red-Team Diff Reviewer`（`inherit`）接班。

---

## Wave Q11 收官 & Core Engine 子代理交接（2026-12-01 23:48）

- **当前分支与推送状态**：`ai-lab/bitburner-refactor`（最新代码提交 `239d3c0`，本交接提交后累计 `392` 提交，本地领先 `github` `12` 个提交；**GitHub 登录未恢复前严禁 `git push`，仅做本地提交**）。
- **Wave Q11 已完成提交（20 个真 Bug [11× P0, 9× P1] 全部 RED→GREEN + 红队 `APPROVE`，累计 147 个真 Bug 清零）**：
  - `Q11-A`（`d048187` / `a2c25be`，Bladeburner `BB-1..BB-4`）：`Object.hasOwn` 护盾、`startAction` 先校 `getAvailability`、`processAction` 失败重跑清 `actionTimeCurrent`/`actionTimeOverflow`、`loadData` 有限值校验、`TeamSizeModal` 实时同步钳位、`executeAutomateConsoleCommand` 有限非负校验。
  - `Q11-B`（`e844926` / `57a8eb7`，Corp Core `CORP-1..3, 6, 7a`）：Smart Supply 负 `freeSpace` 钳位与 `worseAmt = Infinity`、4 处 `weightedAverageFinite` + `addFiniteCap`、`determineCycleValuation` `+Infinity` 饱和与私有 `Infinity % 1e6` 防护、`OfficeSpace.autoAssignJob` 整数非负与 `-0` 规范、`PRODUCTION` 清陈旧 `productionAmount`、**`SaveObject.ts`（后置于 `evaluateVersionCompatibility` 后）与 `Actions.createDivision` 两趟同步 `IndustryResearchTrees`**（`jsonReviver` 保持零副作用）。
  - `Q11-C`（`a5caca5` / `7dc0667`，Corp UI `CORP-4, 5, 6 UI, 7b`）：`SellSharesModal`/`BuybackSharesModal` 先校验后算 + `precomputedCost`、`SellDivisionModal` 按 `Map` 实例恒等校验 + `try/catch`、`CityTabs` 零渲染期 `setState` 并直接遍历过滤后的 `officeCities`（`MainPanel` 加 `key={division.name}`）、`DivisionOffice` 实读 `employeeNextJobs`、`UpgradeOfficeSizeModal` `150 -> >0` 成对价格。
  - `Q11-D`（`2ac8384` / `4092cba`，NetscriptHelpers & Stanek `NH-1..3, SG-1..2`）：`validateSourceFileOverrides` 强制非负整数 + `-0` 规范、`runOptions.ramOverride` 非有限值与 `roundToTwo` 溢出防护（**保留 `spawnDelay: Infinity`**）、`validateHGWOptions` `=== undefined || === null`、`Fragment.copy()` 深拷贝 2D `shape`、`StaneksGift` `hasChargedFragment()` 按需置 `justCharged`。
  - `Q11-E`（`a9e328e` / `82b03cc`，Casino & Infiltration `CA-1..3, IN-1..2`）：`WHRNG` 零/非有限归一与负数取绝对值、`Roulette` 100 次有界重掷 + `spinTimeoutRef` 防末帧覆写、`Blackjack` 同步 `roundActive`/`activeBet`、`SlotMachine` `playingRef`/`activeBetRef` + `locks === index` 软锁修补 + 9 线汇总单次 `win(totalPayout)`、`Infiltration` 幂等 `cleanedUp` + `initInfiltration`/`prestigeAugmentation`/`loadGame` 清场 + `i >= durations.length - 1`、`BackwardModel`/`CheatCodeModel`/`BribeModel`/`getArrow` 忽略修饰/锁定键并兼容大写 WASD/HJKL。
  - `test/lab/` 对齐（`239d3c0`）：`auditR2` 动态查找 Go 棋盘首个在线空位；`economicSimulator` 修 `setMemberTask` 置于 `gainExperience(25000)` 之前及单调递增 `nextMemberIdx`。
  - **全仓总验**：**`174/174` Jest 全绿（`5,695` passed、4 pre-existing skipped、`141/141` snapshots、`0` failed）**、双 `tsc` 0 错、`webpack --mode development` 29.7s 成功、0-SCC 零新增边、`perfEquivalence` 100-tick **0% 漂移**。
- **Core Engine & Test Engineer 接班必读坑点（原 `c8906e96` 退休交接）**：
  - **Jest/React/MUI**：`test/lab/` 禁加 `/** @jest-environment jsdom */`；MUI 组件包 `<TTheme>`，`<Modal>` portal 从 `document.body` 查；依赖每 tick 刷新 `ref` 的 fake timer（如 `SlotMachine.stepRef`）须逐 tick 分开包在 `act()` 中推进；独立渲染有状态组件之间须 `unmountComponentAtNode(host)`。
  - **读档测试定时器**：凡调用 `getSaveData`/`loadGame` 须在 `beforeEach` 保存并设 `Settings.SuppressLoadPopups = true`、`afterEach` 还原，防 `createBetaUpdateText()` 泄漏 1000ms `setTimeout`。
  - **静态门禁与类型**：改动/新增文件必须零错误通过 `prettier --check`、`eslint --max-warnings 0`、以及 `npx.cmd tsc --noEmit -p test/tsconfig.json`（过滤到本次改动文件；旧测试 `auditQ8*`/`Q9*`/`Q10d`/`uxWaveU5` 有历史类型错勿碰）；禁止 `delete obj[dynamicKey]`（`@typescript-eslint/no-dynamic-delete`）；测共享全局对象（如 `Shapes.S`）突变时须在 `finally` 还原防 RED 污染后续用例；保留 `spawnDelay: Infinity`（`timersAndPorts.pr4b`）；原生公司单测路径为 `test/jest/Corporation.test.ts`。
  - **顺带观察项（非阻塞）**：`Blackjack.tsx:351-353` 结果文本仍读 `this.state.bet`；`Roulette.tsx` `play()` 尚无同步 `playingRef`；`DivisionOffice` 同级 `ThrowPartyModal`/`HireEmployee` 可在后续 UI 扫雷顺带核查。
- **下一步（Wave Q12 已审计完待落地）**：10 个已核实真 Bug（4× P0、6× P1），分 `Q12-A`（Singularity & Work：`Q12-SW-1..3`）、`Q12-B`（Company & Faction：`Q12-CF-1..4`）、`Q12-C`（Augmentation & Programs：`Q12-AP-1..3`）三批推进。

---

## 会话交接（2026-12-01）

- **仓库与分支现状**：`D:\oss-labs\bitburner`（`bitburner@3.0.2`，Node `v24.19.0`），唯一工作分支 `ai-lab/bitburner-refactor`（基于 `dev` @ `96b6854`）。**严禁改动 `dev`/`main`/`master`，唯一推送目标为 `github`（`https://github.com/hezhaoqian1/bitburner-src.git`，认证正常），严禁推送 `origin`、严禁 `--force`/`--no-verify`**。

### 1. 已完成工作（含提交号，截至 `54e449e` 共 379 个代码/文档提交，全量已推 `github`）

- **后期性能 4 大支柱（Waves A–D）**：Terminal 10k 虚拟化 `9.7×`（`5b13af2`）、Active Scripts `60.0 FPS` 0 长任务（`ee5bac3`）、2k 脚本 Autosave `3.32×`（`42bbd7f`）、冷启动 LRU `parseCache` `17.2×`（`62fe9a7`）；`v3.0.1.gz` 与合成后期存档 100-tick SHA-256 **0% 漂移**。
- **暗网架构收敛与 11 大默认关闭中继机制（`PR-D1`–`PR-D29`）**：全仓外部调用收敛至 Layer-4 门面 `src/DarkNet/api/*`（0 内部 SCC、0 核心 SCC 外部绕过）；落地 11 枚默认 `OFF` 中继支柱、3 阶画布叠加层（`PR-D26`）、只读加成明细弹窗（`PR-D29`）及 9 个只读 `ns.dnet` 战术 API，零存档 Schema 变动。
- **新手与第二周目全链路体验（Waves U1–U8，`33f0437..b9ef190`）**：完整覆盖开机教程/编辑器/自动黑服（U1–U4）、首次安装增强与首轮重置衔接（U4–U5）、首次刷声望/公司打工/写端口程序（U6：`5883e65..04d219a`）、犯罪/股市/家用电脑 RAM & 核心升级（U7：`c2f83ab..3141aaf`）、第二周目 Hacknet/跨城互斥/编程合约/潜入（U8：`154cde8..b9ef190`，含真 Bug `#115` `c979f49` 修复 `CodingContractModal` 空框回车误扣次数）。全波次均经 Chrome `16373` 实机对照验屏（0 Console/Page Error）与红队 `APPROVE`。
- **十轮深度真 Bug 排雷（Waves Q1–Q10，累计 127 个真 Bug RED→GREEN 清零）**：
  - `Q1–Q9` + `CodingContractModal` 回车 Bug：累计修复 115 个真 Bug（存档迁移、Reviver、股市、暗网、Netscript、Gang/Corp/Bladeburner/IPvGO 等）。
  - **本轮刚闭环的 Wave Q10（12 个真 Bug：6× P0、6× P1，全部一审红队 `APPROVE`，AST/Emit SCC `+0/+0`）**：
    - `Q10-D`（`ef5c1a6`、`a306c95`）：`Alias.ts` 有界 DAG 防指数 DoS；Terminal `scp` 与 Netscript `scp`/`rm`/`mv` 补齐 Darknet 认证与冻结校验；`ps -g` 非法正则捕获、`run --ram-override Infinity` 与 `ns.growthAnalyzeSecurity` `cores` 校验。
    - `Q10-B`（`a85bee5`、`7122094`、`833e62f`）：修 `goAI.ts` 字符串枚举恒真致 AI 下非法/自杀子；校验 `komi` 阻断读档抹平全 7 对手 `Go.stats`；坐标 `Number.isInteger` 校验、`playTwoMoves` 防重、`Go.prestigeSourceFile()` 清 `storedCycles`。
    - `Q10-A`（`535f2e4`、`b60c5b0`）：`ns.gang.setMemberTask` 合法 `"Unassigned"` 返 `true` 且错类型任务返 `false`；`getRecruitsAvailable()` 改整数阈值循环消除负数与 `5^k` 差一；修 `Infinity - Infinity = NaN`、加固 `GangMember` reviver、移除 `getInstallResult` 误绑 `canAscend()`。
    - `Q10-C`（`0cce23b`、`54e449e`）：Netscript 与 UI 阻断重复嫁接双扣款/清进度、对齐 `GraftingRoot` Congruity 队列提示与 `finish(false)` 重装防护；修 `Sleeve.findPurchasableAugs()` `>` 差一；修派系捐款 `Infinity`/`0/0` NaN 与零声望扣款。
  - **最新全仓验证**：`169/169` Jest 套件全绿（`5,666` passed、4 pre-existing skipped、`141/141` snapshots、`0` failed）。

### 2. 手上未完成项与子代理状态

- **未提交代码 / 未完成文件**：**无**。工作区完全干净，本交接提交后与 `github` 100% 同步，`16373` 端口已关闭。
- **子代理与后台任务**：无在跑子代理，原会话 15 分钟心跳已停用。新会话按 `D:\oss-labs\SUBAGENT_POLICY.md` 按角色重建长期子代理即可（常用角色：编码实现 `self` + 只读红队审校 `research` + 只读审计 `research`）。

### 3. 踩过的坑（必读避坑）

- **PowerShell 5.1 语法**：不支持 `&&`；统一用 `npx.cmd` / `npm.cmd`，命令间用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`。
- **资源串行红线（`DEC-007`）**：同一时刻只跑 **1 个重进程**（全仓 Jest / `tsc` / `webpack` / Chrome）；全仓 Jest 固定 `--maxWorkers=2`，单套件用 `--runInBand`；Chrome 与 `16373` 验完立即关闭。
- **Jest 环境陷阱**：`test/lab/*.test.ts(x)` **禁止**加 `/** @jest-environment jsdom */`（会覆盖仓库自定义环境里的 `structuredClone` polyfill 导致 `Settings.ts` 崩溃）。
- **`Player.activeSourceFiles` 是 getter**：测 BN1 新存档必须清 `Player.sourceFiles.clear()` 与 `Player.bitNodeOptions.sourceFileOverrides.clear()`，清 `activeSourceFiles` 无效。
- **MUI / 黑底主题 / 布局**：黑底禁用 `color="text.secondary"`（几乎不可见，用 `secondary`/`warning.main`/`success.main`）；页面容器须加 `pr: { md: "180px" }`（全宽 `<Box>` 用 `"200px"`）避让右侧浮动 `<Overview>`；MUI `<TextField onKeyDown>` 挂在外层 `<div>` 上，`event.currentTarget.value` 为 `undefined`，须读 React state；Playwright 悬停带 Tooltip 的按钮会改写 `aria-label`，按可见文本定位。
- **引擎细节**：`loadGo(data)` 接收 JSON 字符串（须传 `JSON.stringify(getGoSave())`）；`addSessionToServer(server, pid)` 第一参是 `DarknetServer` 实例而非主机名；外部文件引用暗网只能走 `src/DarkNet/api/*`，否则触发 0-SCC 门禁失败。

### 4. 下一步建议方向

1. **Wave Q11（中后期系统深度排雷）**：继续扫此前覆盖较少的 Bladeburner、Corporation UI/Netscript、Stanek's Gift、Casino/Infiltration 细节，并顺手补齐 Q10-D 红队标注的非阻塞顺带项 `src/Netscript/NetscriptHelpers.tsx:287-296`（`RunOptions.ramOverride` 非有限值校验）。
2. **中后期系统体验打磨（可选，视用户指定）**：BN1 主线（U1–U8）已全部闭环，如需继续 UX 线可切入 Gang / Corporation / Bladeburner / Sleeve 上手引导。

### 5. 常用测试、类型检查与基准命令（PowerShell 5.1）

```powershell
# 单套件回归（推荐 RED->GREEN 阶段）
npx.cmd jest --runInBand test/lab/<suite>.test.ts

# 全仓回归（串行执行，提交前/收波必跑）
npx.cmd jest --maxWorkers=2

# 格式、Lint 与三套 TypeScript 检查
npx.cmd prettier --check <files>
npx.cmd eslint --max-warnings 0 <files>
npx.cmd tsc --noEmit -p tsconfig.json
npx.cmd tsc --noEmit -p tsconfig.declarationCheck.json

# 100-tick 零漂移校验 & 性能基准 & 暗网 0-SCC 架构门禁
npx.cmd jest --runInBand test/lab/perfEquivalence.test.ts test/lab/lateGameProfiler.test.ts test/lab/baselineBench.test.ts
npx.cmd jest --runInBand test/lab/darknet.danglingNeighborAndFacade.regression.test.ts

# 开发打包与推送（严禁推 origin / --force / --no-verify）
npx.cmd webpack --mode development
git push github ai-lab/bitburner-refactor
```

---

_(以下为早期 `#1–#41` 归档记录；最新进度、分支同步与子代理状态一律以上方「会话交接（2026-12-01）」和 [HOURLY_BRIEF.md](file:///D:/oss-labs/bitburner/HOURLY_BRIEF.md) 为准。)_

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
