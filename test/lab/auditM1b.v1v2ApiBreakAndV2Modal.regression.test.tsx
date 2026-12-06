import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import type { ScriptKey } from "../../src/utils/helpers/scriptKey";
import { AddToAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { TTheme } from "../../src/Themes/ui/Theme";
import { v1APIBreak } from "../../src/utils/v1APIBreak";
import { v2APIBreak } from "../../src/utils/v2APIBreak";
import * as V2ModalModule from "../../src/utils/V2Modal";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

const V1_AUTO_REWRITE_RULES: readonly [string, string, string][] = [
  ["ns.getHackTime", "((...a)=>ns.getHackTime(...a)/1000)", "nsXgetHackTime"],
  ["ns.getGrowTime", "((...a)=>ns.getGrowTime(...a)/1000)", "nsXgetGrowTime"],
  ["ns.getWeakenTime", "((...a)=>ns.getWeakenTime(...a)/1000)", "nsXgetWeakenTime"],
  ["ns.bladeburner.getActionTime", "((...a)=>ns.bladeburner.getActionTime(...a)/1000)", "nsXbladeburnerXgetActionTime"],
  ["ns.hackAnalyzePercent", "((...a)=>ns.hackAnalyze(...a)*100)", "nsXhackAnalyzePercent"],
  ["ns.hackChance", "ns.hackAnalyzeChance", "nsXhackChance"],
  ["ns.tryWrite", "ns.tryWritePort", "ns.tryWritePort"],
  ["formulas.basic.calculateSkill", "formulas.skills.calculateSkill", "formulasXbasicXcalculateSkill"],
  ["formulas.basic.calculateExp", "formulas.skills.calculateExp", "formulasXbasicXcalculateExp"],
  ["formulas.basic.hackChance", "formulas.hacking.hackChance", "formulasXbasicXhackChance"],
  ["formulas.basic.hackExp", "formulas.hacking.hackExp", "formulasXbasicXhackExp"],
  ["formulas.basic.hackPercent", "formulas.hacking.hackPercent", "formulasXbasicXhackPercent"],
  ["formulas.basic.growPercent", "formulas.hacking.growPercent", "formulasXbasicXgrowPercent"],
  ["formulas.basic.hackTime", "formulas.hacking.hackTime", "formulasXbasicXhackTime"],
  ["formulas.basic.growTime", "formulas.hacking.growTime", "formulasXbasicXgrowTime"],
  ["formulas.basic.weakenTime", "formulas.hacking.weakenTime", "formulasXbasicXweakenTime"],
];

const V1_DETECT_RULES: readonly [string, string, readonly string[]][] = [
  ["getHackTime", "returns milliseconds", ["getHackTimeMs", "mygetHackTime"]],
  ["getGrowTime", "returns milliseconds", ["getGrowTimeMs", "mygetGrowTime"]],
  ["getWeakenTime", "returns milliseconds", ["getWeakenTimeMs", "mygetWeakenTime"]],
  ["getActionTime", "returns milliseconds", ["getActionTimeMs", "mygetActionTime"]],
  ["hackAnalyzePercent", "renamed 'hackAnalyze' and returns decimal", ["hackAnalyzePercentV2"]],
  ["hackChance", "renamed 'hackAnalyzeChance'", ["hackChanceV2", "myhackChance"]],
  ["basic.calculateSkill", "renamed 'skills.calculateSkill'", ["basicXcalculateSkill", "basic.calculateSkillV2"]],
  ["basic.calculateExp", "renamed 'skills.calculateExp'", ["basicXcalculateExp", "basic.calculateExpV2"]],
  ["basic.hackChance", "renamed 'hacking.hackChance'", ["basicXhackChance", "basic.hackChanceV2"]],
  ["basic.hackExp", "renamed 'hacking.hackExp'", ["basicXhackExp", "basic.hackExpV2"]],
  ["basic.hackPercent", "renamed 'hacking.hackPercent'", ["basicXhackPercent", "basic.hackPercentV2"]],
  ["basic.growPercent", "renamed 'hacking.growPercent'", ["basicXgrowPercent", "basic.growPercentV2"]],
  ["basic.hackTime", "renamed 'hacking.hackTime'", ["basicXhackTime", "basic.hackTimeV2"]],
  ["basic.growTime", "renamed 'hacking.growTime'", ["basicXgrowTime", "basic.growTimeV2"]],
  ["basic.weakenTime", "renamed 'hacking.weakenTime'", ["basicXweakenTime", "basic.weakenTimeV2"]],
  ["write", "needs to be awaited", ["overwrite", "tryWritePort", "writePort"]],
  ["scp", "needs to be awaited", ["description", "script", "myscp"]],
  ["sleep", "Can no longer be called simultaneously.", ["asleep", "sleepMs"]],
  ["hacking_skill", "renamed 'hacking'", ["hacking_skill_bonus", "my_hacking_skill"]],
  ["tryWrite", "renamed 'tryWritePort'", ["tryWritePort", "tryWriteAsync"]],
];

const V2_EXPLICIT_RULES: readonly {
  jsCall: string;
  scriptCall: string;
  expectedHeading: string;
  expectedReasonSubstring: string;
  nearMissJs: readonly string[];
  nearMissScript: readonly string[];
}[] = [
  {
    jsCall: `ns.workForCompany()`,
    scriptCall: `workForCompany()`,
    expectedHeading: `/ns\\.workForCompany/g`,
    expectedReasonSubstring: "companyName is now not-optional",
    nearMissJs: [`ns.workForCompanyV2()`, `nsXworkForCompany()`],
    nearMissScript: [`workForCompanyV2()`, `myworkForCompany()`],
  },
  {
    jsCall: `ns.getScriptExpGain()`,
    scriptCall: `getScriptExpGain()`,
    expectedHeading: `/ns\\.getScriptExpGain/g`,
    expectedReasonSubstring: "getTotalScriptExpGain",
    nearMissJs: [`ns.getScriptExpGainTotal()`, `nsXgetScriptExpGain()`],
    nearMissScript: [`getScriptExpGainTotal()`, `mygetScriptExpGain()`],
  },
  {
    jsCall: `ns.getScriptIncome()`,
    scriptCall: `getScriptIncome()`,
    expectedHeading: `/ns\\.getScriptIncome/g`,
    expectedReasonSubstring: "getTotalScriptIncome",
    nearMissJs: [`ns.getScriptIncomeTotal()`, `nsXgetScriptIncome()`],
    nearMissScript: [`getScriptIncomeTotal()`, `mygetScriptIncome()`],
  },
  {
    jsCall: `ns.scp("a.js", "home", "n00dles")`,
    scriptCall: `scp("a.js", "home", "n00dles")`,
    expectedHeading: `/ns\\.scp/g`,
    expectedReasonSubstring: "scp(files, destination, optionally_source)",
    nearMissJs: [`ns.scpHelper()`, `nsXscp()`],
    nearMissScript: [`description`, `script`, `scpHelper()`],
  },
  {
    jsCall: `ns.stock.buy("ECP", 10)`,
    scriptCall: `stock.buy("ECP", 10)`,
    expectedHeading: `/ns\\.stock\\.buy/g`,
    expectedReasonSubstring: "ns.stock.buyStock",
    nearMissJs: [`ns.stock.buyStock("ECP", 10)`, `ns.stock.buyShort("ECP", 10)`, `nsXstockXbuy("ECP", 10)`],
    nearMissScript: [`stock.buyStock("ECP", 10)`, `stock.buyShort("ECP", 10)`],
  },
  {
    jsCall: `ns.stock.sell("ECP", 10)`,
    scriptCall: `stock.sell("ECP", 10)`,
    expectedHeading: `/ns\\.stock\\.sell/g`,
    expectedReasonSubstring: "ns.stock.sellStock",
    nearMissJs: [`ns.stock.sellStock("ECP", 10)`, `ns.stock.sellShort("ECP", 10)`, `nsXstockXsell("ECP", 10)`],
    nearMissScript: [`stock.sellStock("ECP", 10)`, `stock.sellShort("ECP", 10)`],
  },
  {
    jsCall: `ns.stock.short("ECP", 10)`,
    scriptCall: `stock.short("ECP", 10)`,
    expectedHeading: `/ns\\.stock\\.short/g`,
    expectedReasonSubstring: "ns.stock.buyShort",
    nearMissJs: [`ns.stock.shortPosition("ECP")`, `ns.stock.buyShort("ECP", 10)`, `nsXstockXshort("ECP", 10)`],
    nearMissScript: [`stock.shortPosition("ECP")`, `stock.buyShort("ECP", 10)`],
  },
  {
    jsCall: `ns.corporation.bribe("Sector-12", 1e9, 0)`,
    scriptCall: `corporation.bribe("Sector-12", 1e9, 0)`,
    expectedHeading: `/ns\\.corporation\\.bribe/g`,
    expectedReasonSubstring: "only money",
    nearMissJs: [`ns.corporation.bribeAll()`, `nsXcorporationXbribe()`],
    nearMissScript: [`corporation.bribeAll()`, `corporationXbribe()`],
  },
];

const V2_SINGULARITY_FNS: readonly string[] = [
  "applyToCompany",
  "b1tflum3",
  "checkFactionInvitations",
  "commitCrime",
  "connect",
  "createProgram",
  "destroyW0r1dD43m0n",
  "donateToFaction",
  "getAugmentationBasePrice",
  "getAugmentationCost",
  "getAugmentationPrereq",
  "getAugmentationPrice",
  "getAugmentationRepReq",
  "getAugmentationsFromFaction",
  "getAugmentationStats",
  "getCompanyFavor",
  "getCompanyFavorGain",
  "getCompanyRep",
  "getCrimeChance",
  "getCrimeStats",
  "getCurrentServer",
  "getDarkwebProgramCost",
  "getDarkwebPrograms",
  "getFactionFavor",
  "getFactionFavorGain",
  "getFactionRep",
  "getOwnedAugmentations",
  "getOwnedSourceFiles",
  "getUpgradeHomeCoresCost",
  "getUpgradeHomeRamCost",
  "goToLocation",
  "gymWorkout",
  "hospitalize",
  "installAugmentations",
  "installBackdoor",
  "isBusy",
  "isFocused",
  "joinFaction",
  "manualHack",
  "purchaseAugmentation",
  "purchaseProgram",
  "purchaseTor",
  "quitJob",
  "setFocus",
  "softReset",
  "stopAction",
  "travelToCity",
  "universityCourse",
  "upgradeHomeCores",
  "upgradeHomeRam",
  "workForCompany",
  "workForFaction",
];

const V2_MULTS: readonly string[] = [
  "hacking_chance_mult",
  "hacking_speed_mult",
  "hacking_money_mult",
  "hacking_grow_mult",
  "hacking_mult",
  "hacking_exp_mult",
  "strength_mult",
  "strength_exp_mult",
  "defense_mult",
  "defense_exp_mult",
  "dexterity_mult",
  "dexterity_exp_mult",
  "agility_mult",
  "agility_exp_mult",
  "charisma_mult",
  "charisma_exp_mult",
  "hacknet_node_money_mult",
  "hacknet_node_purchase_cost_mult",
  "hacknet_node_ram_cost_mult",
  "hacknet_node_core_cost_mult",
  "hacknet_node_level_cost_mult",
  "company_rep_mult",
  "faction_rep_mult",
  "work_money_mult",
  "crime_success_mult",
  "crime_money_mult",
  "bladeburner_max_stamina_mult",
  "bladeburner_stamina_gain_mult",
  "bladeburner_analysis_mult",
  "bladeburner_success_chance_mult",
];

const V2_GET_PLAYER_FIELDS: readonly [string, string][] = [
  // 26 work-system fields -> ns.singularity.getCurrentWork()
  ["workChaExpGained", "ns.singularity.getCurrentWork()"],
  ["currentWorkFactionName", "ns.singularity.getCurrentWork()"],
  ["workDexExpGained", "ns.singularity.getCurrentWork()"],
  ["workHackExpGained", "ns.singularity.getCurrentWork()"],
  ["createProgramReqLvl", "ns.singularity.getCurrentWork()"],
  ["workStrExpGained", "ns.singularity.getCurrentWork()"],
  ["companyName", "ns.singularity.getCurrentWork()"],
  ["crimeType", "ns.singularity.getCurrentWork()"],
  ["workRepGained", "ns.singularity.getCurrentWork()"],
  ["workChaExpGainRate", "ns.singularity.getCurrentWork()"],
  ["workType", "ns.singularity.getCurrentWork()"],
  ["workStrExpGainRate", "ns.singularity.getCurrentWork()"],
  ["isWorking", "ns.singularity.getCurrentWork()"],
  ["workRepGainRate", "ns.singularity.getCurrentWork()"],
  ["workDefExpGained", "ns.singularity.getCurrentWork()"],
  ["currentWorkFactionDescription", "ns.singularity.getCurrentWork()"],
  ["workHackExpGainRate", "ns.singularity.getCurrentWork()"],
  ["workAgiExpGainRate", "ns.singularity.getCurrentWork()"],
  ["workDexExpGainRate", "ns.singularity.getCurrentWork()"],
  ["workMoneyGained", "ns.singularity.getCurrentWork()"],
  ["workMoneyLossRate", "ns.singularity.getCurrentWork()"],
  ["workMoneyGainRate", "ns.singularity.getCurrentWork()"],
  ["createProgramName", "ns.singularity.getCurrentWork()"],
  ["workDefExpGainRate", "ns.singularity.getCurrentWork()"],
  ["workAgiExpGained", "ns.singularity.getCurrentWork()"],
  ["className", "ns.singularity.getCurrentWork()"],
  // 7 skills -> ns.getPlayer().skills.<stat>
  ["hacking", "ns.getPlayer().skills.hacking"],
  ["strength", "ns.getPlayer().skills.strength"],
  ["defense", "ns.getPlayer().skills.defense"],
  ["dexterity", "ns.getPlayer().skills.dexterity"],
  ["agility", "ns.getPlayer().skills.agility"],
  ["charisma", "ns.getPlayer().skills.charisma"],
  ["intelligence", "ns.getPlayer().skills.intelligence"],
  // 7 exp -> ns.getPlayer().exp.<stat>
  ["hacking_exp", "ns.getPlayer().exp.hacking"],
  ["strength_exp", "ns.getPlayer().exp.strength"],
  ["defense_exp", "ns.getPlayer().exp.defense"],
  ["dexterity_exp", "ns.getPlayer().exp.dexterity"],
  ["agility_exp", "ns.getPlayer().exp.agility"],
  ["charisma_exp", "ns.getPlayer().exp.charisma"],
  ["intelligence_exp", "ns.getPlayer().exp.intelligence"],
  // 2 hp fields
  ["hp", "ns.getPlayer().hp.current"],
  ["max_hp", "ns.getPlayer().hp.max"],
  // 4 stock API flags -> ns.stock.<fn>()
  ["hasWseAccount", "ns.stock.hasWseAccount()"],
  ["hasTixApiAccess", "ns.stock.hasTixApiAccess()"],
  ["has4SData", "ns.stock.has4SData()"],
  ["has4SDataTixApi", "ns.stock.has4SDataTixApi()"],
];

function getV2Report(): string {
  return GetServerOrThrow(SpecialServers.Home).textFiles.get("V2_0_0_API_BREAK.txt" as TextFilePath)?.text ?? "";
}

describe("Wave M1-B — Exhaustive v1/v2 API Break Safety (172 Rules), Multi-Server Scanning & V2Modal Lifecycle", () => {
  let host: HTMLDivElement | null = null;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    jest.spyOn(V2ModalModule, "openV2Modal").mockImplementation(() => {});
  });

  afterEach(() => {
    if (host) {
      act(() => {
        if (host) {
          ReactDOM.unmountComponentAtNode(host);
        }
      });
      host.remove();
      host = null;
    }
    jest.restoreAllMocks();
    clearDarknet();
    prestigeDarknetState(true);
  });

  test("v1APIBreak — ALL 16 auto-rewrite rules migrate accurately (with */ comment safety + multi-server) and leave near-misses/tryWritePort 100% untouched", () => {
    expect(V1_AUTO_REWRITE_RULES).toHaveLength(16);

    const home = GetServerOrThrow(SpecialServers.Home);
    const safeNoDetectPath = "already-safe-no-detect.js" as ScriptFilePath;
    const safeNoDetectCode = [
      `export async function main(ns) {`,
      ...V1_AUTO_REWRITE_RULES.flatMap(([expr, , unescapedOrMigrated], idx) => [
        `  const u_${idx} = ${unescapedOrMigrated}(1, "x");`,
        `  const s_${idx} = ${expr}Extra(1);`,
      ]),
      `}`,
    ].join("\n");
    const safePrefixedPath = "already-safe-prefixed.js" as ScriptFilePath;
    const safePrefixedCode = [
      `export async function main() {`,
      ...V1_AUTO_REWRITE_RULES.map(([expr], idx) => `  const p_${idx} = my_${expr}(1);`),
      `}`,
    ].join("\n");
    home.writeToScriptFile(safeNoDetectPath, safeNoDetectCode);
    home.writeToScriptFile(safePrefixedPath, safePrefixedCode);

    v1APIBreak();

    expect(home.scripts.get(safeNoDetectPath)?.code).toStrictEqual(safeNoDetectCode);
    expect(home.scripts.get(safePrefixedPath)?.code).toStrictEqual(safePrefixedCode);
    expect(home.scripts.has("BACKUP_already-safe-no-detect.js" as ScriptFilePath)).toStrictEqual(false);
    expect(home.scripts.has("BACKUP_already-safe-prefixed.js" as ScriptFilePath)).toStrictEqual(false);
    expect(home.textFiles.get("v1_DETECTED_CHANGES.txt" as TextFilePath)?.text ?? "").not.toContain(safeNoDetectPath);

    // Genuine v1 calls for all 16 rules on home (including */ block comment hazard) + 1 on a remote DarknetServer
    home.scripts.clear();
    home.textFiles.clear();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    const dnet = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());

    for (let i = 0; i < V1_AUTO_REWRITE_RULES.length; ++i) {
      const [legacyExpr] = V1_AUTO_REWRITE_RULES[i];
      const file = `v1-rule-${i}.js` as ScriptFilePath;
      const original = `export async function main(ns) {\n  /* keep */ ${legacyExpr}("n00dles");\n}`;
      home.writeToScriptFile(file, original);
    }
    const dnetFile = "dnet-v1.js" as ScriptFilePath;
    const dnetOriginal = `export async function main(ns) {\n  ns.tryWrite(1, "hello");\n}`;
    dnet.writeToScriptFile(dnetFile, dnetOriginal);

    v1APIBreak();

    for (let i = 0; i < V1_AUTO_REWRITE_RULES.length; ++i) {
      const [legacyExpr, replacement] = V1_AUTO_REWRITE_RULES[i];
      const file = `v1-rule-${i}.js` as ScriptFilePath;
      const backupFile = `BACKUP_v1-rule-${i}.js` as ScriptFilePath;
      const original = `export async function main(ns) {\n  /* keep */ ${legacyExpr}("n00dles");\n}`;
      const rewritten = home.scripts.get(file)?.code ?? "";

      expect(home.scripts.get(backupFile)?.code).toStrictEqual(original);
      expect(rewritten).toContain(`${replacement}("n00dles");`);
      expect(rewritten).not.toContain("ns.tryWritePortPort");
      expect(rewritten).toContain("original line");
      // Comment preview must neutralize inner `*/` so block comments stay syntactically valid
      expect(rewritten).not.toContain(` *   /* keep */ ${legacyExpr}`);
    }

    // Remote DarknetServer script was also rewritten & backed up
    expect(dnet.scripts.get(dnetFile)?.code).toContain(`ns.tryWritePort(1, "hello");`);
    expect(dnet.scripts.get(`BACKUP_${dnetFile}` as ScriptFilePath)?.code).toStrictEqual(dnetOriginal);
  });

  test("v1APIBreak — ALL 20 detect rules report exact reason (home plain + remote labeled) with zero substring false positives", () => {
    expect(V1_DETECT_RULES).toHaveLength(20);

    const home = GetServerOrThrow(SpecialServers.Home);
    const nearMissCode = [
      `export async function main() {`,
      ...V1_DETECT_RULES.flatMap(([, , nearMisses], idx) =>
        nearMisses.map((nm, j) => `  const nm_${idx}_${j} = "${nm}";`),
      ),
      `}`,
    ].join("\n");
    home.writeToScriptFile("v1-nearmiss.js" as ScriptFilePath, nearMissCode);

    v1APIBreak();
    expect(home.textFiles.has("v1_DETECTED_CHANGES.txt" as TextFilePath)).toStrictEqual(false);

    // Now test genuine usage of every single one of the 20 detect rules + a remote server entry
    home.scripts.clear();
    home.textFiles.clear();
    for (let i = 0; i < V1_DETECT_RULES.length; ++i) {
      const [name] = V1_DETECT_RULES[i];
      home.writeToScriptFile(`detect-${i}.js` as ScriptFilePath, `export async function main() {\n  ref.${name}();\n}`);
    }
    const remote = new Server({ hostname: "remote-v1-box", ip: "10.8.0.1", maxRam: 16 });
    remote.writeToScriptFile("worker.js" as ScriptFilePath, `export async function main(ns) {\n  ns.sleep(100);\n}`);
    AddToAllServers(remote);

    v1APIBreak();

    const report = home.textFiles.get("v1_DETECTED_CHANGES.txt" as TextFilePath)?.text ?? "";
    for (let i = 0; i < V1_DETECT_RULES.length; ++i) {
      const [name, reason] = V1_DETECT_RULES[i];
      expect(report).toContain(`// Detected change ${name}, reason: ${reason}`);
      expect(report).toContain(`detect-${i}.js:2`);
    }
    expect(report).toContain("worker.js@remote-v1-box:2");
  });

  test("v2APIBreak — ALL 8 explicit rules (.js matchJS + legacy .script matchScript) match genuine calls with actionable replacement and reject near-misses", () => {
    expect(V2_EXPLICIT_RULES).toHaveLength(8);
    const home = GetServerOrThrow(SpecialServers.Home);

    // Negative check: near-misses & already-migrated calls produce ZERO offenders
    home.writeToScriptFile(
      "clean-explicit.js" as ScriptFilePath,
      V2_EXPLICIT_RULES.flatMap((r) => r.nearMissJs).join("\n"),
    );
    home.writeToScriptFile(
      "clean-explicit.script" as ScriptFilePath,
      V2_EXPLICIT_RULES.flatMap((r) => r.nearMissScript).join("\n"),
    );
    v2APIBreak();
    const cleanReport = getV2Report();
    expect(cleanReport).not.toContain("clean-explicit.js");
    expect(cleanReport).not.toContain("clean-explicit.script");

    // Positive check for each rule in both .js and .script
    for (let i = 0; i < V2_EXPLICIT_RULES.length; ++i) {
      const rule = V2_EXPLICIT_RULES[i];
      home.scripts.clear();
      home.textFiles.clear();
      home.writeToScriptFile(`exp-${i}.js` as ScriptFilePath, rule.jsCall);
      home.writeToScriptFile(`exp-${i}.script` as ScriptFilePath, rule.scriptCall);

      v2APIBreak();
      const report = getV2Report();
      expect(report).toContain(rule.expectedHeading);
      expect(report).toContain(rule.expectedReasonSubstring);
      expect(report).toContain(`\texp-${i}.js\n`);
      expect(report).toContain(`\texp-${i}.script\n`);
    }
  });

  test("v2APIBreak — ALL 52 singularity rules + ALL 30 mults rules flag genuine usage with exact replacement and reject near-misses", () => {
    expect(V2_SINGULARITY_FNS).toHaveLength(52);
    expect(V2_MULTS).toHaveLength(30);

    const home = GetServerOrThrow(SpecialServers.Home);

    // Negative check across all 52 singularity + all 30 mults near-misses
    const nearMissLines = [
      ...V2_SINGULARITY_FNS.flatMap((fn) => [`nsX${fn}();`, `ns.${fn}Extra();`]),
      ...V2_MULTS.flatMap((m) => [`const a = obj.${m}_extra;`, `const b = obj.extra_${m};`]),
    ];
    home.writeToScriptFile("clean-sing-mults.js" as ScriptFilePath, nearMissLines.join("\n"));
    v2APIBreak();
    expect(getV2Report()).not.toContain("clean-sing-mults.js");

    // Positive check: all 52 singularity rules + all 30 mults rules
    home.scripts.clear();
    home.textFiles.clear();
    home.writeToScriptFile("all-sing.js" as ScriptFilePath, V2_SINGULARITY_FNS.map((fn) => `ns.${fn}();`).join("\n"));
    home.writeToScriptFile("all-mults.js" as ScriptFilePath, V2_MULTS.map((m) => `const v_${m} = p.${m};`).join("\n"));

    v2APIBreak();
    const report = getV2Report();
    for (const fn of V2_SINGULARITY_FNS) {
      expect(report).toContain(`/ns\\.${fn}/g`);
      expect(report).toContain(`ns.${fn} was moved to ns.singularity.${fn}`);
    }
    for (const mult of V2_MULTS) {
      const targetMult = mult.slice(0, mult.length - 5);
      expect(report).toContain(`/${mult}/g`);
      expect(report).toContain(`ns.getPlayer().${mult} was moved to ns.getPlayer().mults.${targetMult}`);
    }
  });

  test("v2APIBreak — ALL 46 getPlayerFields rules give accurate guidance, avoid hp/substring false positives, scan all servers, separate intro with blank line, and handle prototype-key filenames", () => {
    expect(V2_GET_PLAYER_FIELDS).toHaveLength(46);

    const home = GetServerOrThrow(SpecialServers.Home);

    // Negative check: hp traps + prefix/suffix collisions for all 46 fields
    const safeLines = [
      `const url = "https://example.com";`,
      `const url2 = "http://localhost";`,
      `const filepath = "/alpha/graph.txt";`,
      ...V2_GET_PLAYER_FIELDS.flatMap(([f]) => [`const a = p.${f}Extra;`, `const b = p.my_${f};`]),
    ];
    home.writeToScriptFile("clean-player-fields.js" as ScriptFilePath, safeLines.join("\n"));
    v2APIBreak();
    expect(getV2Report()).not.toContain("clean-player-fields.js");

    // Positive check: all 46 fields + remote server + DarknetServer runningScriptMap reset + prototype filenames
    home.scripts.clear();
    home.textFiles.clear();
    home.writeToScriptFile(
      "all-fields.js" as ScriptFilePath,
      V2_GET_PLAYER_FIELDS.map(([f], idx) => `const x_${idx} = p.${f};`).join("\n"),
    );
    home.writeToScriptFile("constructor.js" as ScriptFilePath, `const a = p.hp;`);
    home.writeToScriptFile("toString.js" as ScriptFilePath, `const b = p.hp;`);
    home.writeToScriptFile("__proto__.js" as ScriptFilePath, `const c = p.hp;`);

    const remote = new Server({ hostname: "pserv-0", ip: "10.8.0.2", maxRam: 64, purchasedByPlayer: true });
    remote.writeToScriptFile("trader.js" as ScriptFilePath, `ns.stock.buy("ECP", 5);`);
    AddToAllServers(remote);

    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    const dnet = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    const dnetPath = "dnet-v2.js" as ScriptFilePath;
    dnet.writeToScriptFile(dnetPath, `ns.connect("n00dles");`);
    const dnetScript = dnet.scripts.get(dnetPath);
    if (!dnetScript) {
      throw new Error("Expected dnet-v2.js");
    }
    const fakeRs = new RunningScript(dnetScript, 2, []);
    dnet.runningScriptMap.set(dnetScript.filename as ScriptKey, new Map([[1, fakeRs]]));

    v2APIBreak();
    const report = getV2Report();

    // Blank line separating intro sentence from the first rule + plural grammar
    expect(report).toContain("potential API breaks.");
    expect(report).toContain("Not everything here is broken.\n\n/");

    // All 46 fields matched with exact accurate replacement guidance (including ns.stock.* for WSE/TIX/4S!)
    for (const [field, expectedGuidance] of V2_GET_PLAYER_FIELDS) {
      expect(report).toContain(`/${field}/g`);
      expect(report).toContain(expectedGuidance);
    }

    // Home keeps plain filename; remote & darknet servers include @hostname; prototype filenames safe
    expect(report).toContain("\tall-fields.js\n");
    expect(report).toContain("\tconstructor.js\n");
    expect(report).toContain("\ttoString.js\n");
    expect(report).toContain("\t__proto__.js\n");
    expect(report).toContain("\ttrader.js@pserv-0\n");
    expect(report).toContain(`\tdnet-v2.js@${dnet.hostname}\n`);

    // runningScriptMap cleared across ALL servers including DarknetServers
    expect(dnet.runningScriptMap.size).toStrictEqual(0);
  });

  test("V2Modal renders fixed grammar + cat V2_0_0_API_BREAK.txt hint and resets v2ModalOpen on dismiss so remounting stays closed", () => {
    jest.restoreAllMocks();
    host = document.createElement("div");
    document.body.appendChild(host);

    const renderModal = (): void => {
      act(() => {
        if (host) {
          ReactDOM.render(React.createElement(TTheme, null, React.createElement(V2ModalModule.V2Modal)), host);
        }
      });
    };

    const unmountModal = (): void => {
      act(() => {
        if (host) {
          ReactDOM.unmountComponentAtNode(host);
        }
      });
    };

    // Open modal & mount
    V2ModalModule.openV2Modal();
    renderModal();

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("NOTICE FOR BREAKING CHANGES IN V2");
    expect(bodyText).toContain("where most of the API breaks have occurred.");
    expect(bodyText).toContain("cat V2_0_0_API_BREAK.txt");

    // Click "I understand" -> dismisses modal AND resets module-level v2ModalOpen = false
    const understandBtn = Array.from(document.body.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "I understand",
    );
    expect(understandBtn).toBeDefined();
    act(() => {
      understandBtn?.click();
    });

    // Unmount and remount WITHOUT calling openV2Modal() -> MUST remain closed!
    unmountModal();
    renderModal();
    expect(document.body.textContent ?? "").not.toContain("NOTICE FOR BREAKING CHANGES IN V2");

    // Explicitly calling openV2Modal() again re-opens on next mount; dismiss afterward for clean state
    unmountModal();
    V2ModalModule.openV2Modal();
    renderModal();
    expect(document.body.textContent ?? "").toContain("NOTICE FOR BREAKING CHANGES IN V2");
    const dismissAgain = Array.from(document.body.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "I understand",
    );
    act(() => {
      dismissAgain?.click();
    });
  });
});
