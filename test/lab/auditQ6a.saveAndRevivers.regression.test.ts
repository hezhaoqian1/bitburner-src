/**
 * Wave Q6 Track Q6-A Regression Suite (`Q6-1`, `Q6-2`, `Q6-3` — Legacy Save Import & Reviver Bugs).
 *
 * Reproduces and verifies 3 confirmed save-import & reviver bugs:
 *   Q6-1 (P1): `Player.hacknetNodes` unreconciled on save load crashes first tick
 *              (`processHacknetEarnings`) and Hacknet UI (`HacknetRoot`).
 *   Q6-2 (P1): `loadAllGangs()` accepts negative / out-of-bounds `power` & `territory`,
 *              compounding negative power and triggering `NaN` territory math in `Gang.ts`.
 *   Q6-3 (P2): `Stock.jsonReviver` fails to cap `playerShares + playerShortShares <= maxShares`
 *              and fails to zero stale `playerAvgPx` / `playerAvgShortPx` when shares === 0.
 */

import fs from "node:fs";
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { FactionName, LocationName } from "@enums";
import { Player } from "@player";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs, getDefaultAllGangs, loadAllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { GangConstants } from "../../src/Gang/data/Constants";
import { calculateMoneyGain, calculateRespectGain, calculateWantedLevelGain } from "../../src/Gang/formulas/formulas";
import { processHacknetEarnings, purchaseHacknet } from "../../src/Hacknet/HacknetHelpers";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { HacknetRoot } from "../../src/Hacknet/ui/HacknetRoot";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers, GetServer } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  SymbolToStockMap,
  deleteStockMarket,
  initStockMarket,
  loadStockMarket,
} from "../../src/StockMarket/StockMarket";
import { InitStockMetadata } from "../../src/StockMarket/data/InitStockMetadata";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function parseJsonRecord(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

function renderHacknetRootSafely(): void {
  const host = document.createElement("div");
  document.body.appendChild(host);
  try {
    act(() => {
      ReactDOM.render(React.createElement(TTheme, null, React.createElement(HacknetRoot)), host);
    });
  } finally {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
  }
}

describe("Wave Q6 Track Q6-A — Legacy Save Import & Reviver Regressions (Q6-1, Q6-2, Q6-3)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
    initGameEnvironment();
    FormatsNeedToChange.emit();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressTIXPopup = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when currentServer is unavailable
      }
    }
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("Q6-1 — Reconcile Player.hacknetNodes on save load & guard processHacknetEarnings", () => {
    test("Q6-1a: Hacknet-Server mode loadGame() strips dangling hostnames, non-HacknetServers, duplicates, and HacknetNode objects, updates capacity, and survives first tick & HacknetRoot render", async () => {
      Player.sourceFiles.set(9, 3);
      Player.money = 1e12;
      expect(purchaseHacknet()).toBe(0);
      expect(Player.hacknetNodes).toStrictEqual(["hacknet-server-0"]);

      const server0 = GetServer("hacknet-server-0");
      if (!(server0 instanceof HacknetServer)) {
        throw new Error("Expected hacknet-server-0 to be a HacknetServer");
      }
      const expectedCapacity = server0.hashCapacity;
      const server0Ip = server0.ip;

      const rawSave = parseJsonRecord(await decodeSaveData(await getSaveData(true)));
      const saveData = rawSave.data as Record<string, unknown>;
      const playerObj = parseJsonRecord(saveData.PlayerSave as string);
      const playerData = playerObj.data as Record<string, unknown>;

      // Inject dangling hostname, non-HacknetServer ("home"), duplicate hostname, IP alias, and stray HacknetNode
      const strayNode = JSON.parse(JSON.stringify(new HacknetNode("hacknet-node-stale"), Replacer)) as unknown;
      playerData.hacknetNodes = [
        strayNode,
        "hacknet-server-missing",
        "home",
        "hacknet-server-0",
        "hacknet-server-0",
        server0Ip,
      ];
      const hashManagerObj = playerData.hashManager as Record<string, unknown>;
      const hashManagerData = hashManagerObj.data as Record<string, unknown>;
      hashManagerData.capacity = 999_999;

      saveData.PlayerSave = JSON.stringify(playerObj);
      const corruptSave = await encodeJsonSaveString(JSON.stringify(rawSave));

      expect(await loadGame(corruptSave)).toBe(true);

      expect(Player.hacknetNodes).toStrictEqual(["hacknet-server-0"]);
      expect(Player.hashManager.capacity).toBe(expectedCapacity);

      // First tick must not throw and must produce finite hashes
      let hashes = 0;
      expect(() => {
        hashes = processHacknetEarnings(1);
      }).not.toThrow();
      expect(Number.isFinite(hashes)).toBe(true);
      expect(hashes).toBeGreaterThan(0);

      // Netscript and HacknetRoot UI must both work cleanly
      const ns = getNS();
      expect(ns.hacknet.numNodes()).toBe(1);
      expect(ns.hacknet.getNodeStats(0).name).toBe("hacknet-server-0");
      expect(() => renderHacknetRootSafely()).not.toThrow();
    });

    test("Q6-1b: Hacknet-Node mode loadGame() strips string hostnames and keeps valid HacknetNode instances without crashing first tick or HacknetRoot", async () => {
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(9);
      Player.money = 1e9;
      expect(purchaseHacknet()).toBe(0);
      expect(Player.hacknetNodes).toHaveLength(1);
      expect(Player.hacknetNodes[0]).toBeInstanceOf(HacknetNode);

      const rawSave = parseJsonRecord(await decodeSaveData(await getSaveData(true)));
      const saveData = rawSave.data as Record<string, unknown>;
      const playerObj = parseJsonRecord(saveData.PlayerSave as string);
      const playerData = playerObj.data as Record<string, unknown>;
      const validSerializedNode = (playerData.hacknetNodes as unknown[])[0];

      // Put dangling / server hostnames before and after the valid HacknetNode
      playerData.hacknetNodes = ["hacknet-server-0", "home", validSerializedNode, "missing-node"];
      saveData.PlayerSave = JSON.stringify(playerObj);
      const corruptSave = await encodeJsonSaveString(JSON.stringify(rawSave));

      expect(await loadGame(corruptSave)).toBe(true);

      expect(Player.hacknetNodes).toHaveLength(1);
      expect(Player.hacknetNodes[0]).toBeInstanceOf(HacknetNode);

      let earned = 0;
      expect(() => {
        earned = processHacknetEarnings(1);
      }).not.toThrow();
      expect(Number.isFinite(earned)).toBe(true);
      expect(earned).toBeGreaterThan(0);

      expect(() => renderHacknetRootSafely()).not.toThrow();
    });

    test("Q6-1c: processHacknetEarnings() defensively skips corrupt live entries in both Hacknet-Server and Hacknet-Node modes", () => {
      // Hacknet-Server mode with corrupt live entries alongside a valid HacknetServer
      Player.sourceFiles.set(9, 3);
      Player.money = 1e12;
      expect(purchaseHacknet()).toBe(0);
      Player.hacknetNodes.unshift(new HacknetNode("rogue-node"), "missing-server", "home");

      let hashes = 0;
      expect(() => {
        hashes = processHacknetEarnings(1);
      }).not.toThrow();
      expect(Number.isFinite(hashes)).toBe(true);
      expect(hashes).toBeGreaterThan(0);

      // Hacknet-Node mode with a corrupt string at index 0 before a valid HacknetNode
      setupBasicTestingEnvironment();
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(9);
      Player.money = 1e9;
      expect(purchaseHacknet()).toBe(0);
      Player.hacknetNodes.unshift("rogue-hostname", "home");

      let money = 0;
      expect(() => {
        money = processHacknetEarnings(1);
      }).not.toThrow();
      expect(Number.isFinite(money)).toBe(true);
      expect(money).toBeGreaterThan(0);
    });

    test("Q6-1d: Valid v3.0.1.gz fixture preserves exact hacknetNodes and saved hashManager.capacity without drift", async () => {
      const v301 = fs.readFileSync("test/jest/save-files/v3.0.1.gz");
      expect(await loadGame(v301)).toBe(true);
      expect(Player.hacknetNodes).toStrictEqual(["hacknet-server-0"]);
      expect(Player.hashManager.capacity).toBe(1000);
      expect(() => processHacknetEarnings(1)).not.toThrow();
    });
  });

  describe("Q6-2 — Sanitize AllGangs bounds on loadAllGangs() and guard Gang power/territory math", () => {
    test("Q6-2a: loadAllGangs() clamps negative power/territory, renormalizes out-of-bounds or unnormalized territory, and falls back to uniform when total <= 0", () => {
      // Case 1: Mixed negative power and negative territory
      const mixedCorrupt = getDefaultAllGangs();
      mixedCorrupt[FactionName.SlumSnakes] = { power: -500, territory: -0.5 };
      mixedCorrupt[FactionName.Tetrads] = { power: -10, territory: -0.25 };
      loadAllGangs(JSON.stringify(mixedCorrupt));

      expect(AllGangs[FactionName.SlumSnakes].power).toBe(0);
      expect(AllGangs[FactionName.Tetrads].power).toBe(0);
      expect(AllGangs[FactionName.SlumSnakes].territory).toBe(0);
      expect(AllGangs[FactionName.Tetrads].territory).toBe(0);
      let sum = 0;
      for (const name of GangConstants.Names) {
        expect(Number.isFinite(AllGangs[name].power)).toBe(true);
        expect(AllGangs[name].power).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(AllGangs[name].territory)).toBe(true);
        expect(AllGangs[name].territory).toBeGreaterThanOrEqual(0);
        expect(AllGangs[name].territory).toBeLessThanOrEqual(1);
        sum += AllGangs[name].territory;
      }
      expect(sum).toBeCloseTo(1, 12);
      expect(AllGangs[FactionName.TheSyndicate].territory).toBeCloseTo(1 / 5, 12);

      // Case 2: All territories <= 0 -> uniform 1/7 fallback
      const allNegative: Record<string, { power: number; territory: number }> = getDefaultAllGangs();
      for (const name of GangConstants.Names) {
        allNegative[name] = { power: -100, territory: -1 };
      }
      loadAllGangs(JSON.stringify(allNegative));
      let uniformSum = 0;
      for (const name of GangConstants.Names) {
        expect(AllGangs[name].power).toBe(0);
        expect(AllGangs[name].territory).toBeCloseTo(1 / GangConstants.Names.length, 12);
        uniformSum += AllGangs[name].territory;
      }
      expect(uniformSum).toBeCloseTo(1, 12);

      // Case 3: Out-of-bounds territory > 1 and overflowing finite sum (1e308)
      const overOne: Record<string, { power: number; territory: number }> = getDefaultAllGangs();
      for (const name of GangConstants.Names) {
        overOne[name] = { power: 5, territory: 0 };
      }
      overOne[FactionName.SlumSnakes].territory = 5;
      overOne[FactionName.Tetrads].territory = 15;
      loadAllGangs(JSON.stringify(overOne));
      expect(AllGangs[FactionName.SlumSnakes].territory).toBeCloseTo(0.25, 12);
      expect(AllGangs[FactionName.Tetrads].territory).toBeCloseTo(0.75, 12);

      const overflowSum: Record<string, { power: number; territory: number }> = getDefaultAllGangs();
      for (const name of GangConstants.Names) {
        overflowSum[name] = { power: 10, territory: 1e308 };
      }
      loadAllGangs(JSON.stringify(overflowSum));
      let overflowTotal = 0;
      for (const name of GangConstants.Names) {
        expect(Number.isFinite(AllGangs[name].territory)).toBe(true);
        expect(AllGangs[name].territory).toBeCloseTo(1 / GangConstants.Names.length, 12);
        overflowTotal += AllGangs[name].territory;
      }
      expect(overflowTotal).toBeCloseTo(1, 12);

      // Case 4: Valid normalized territories are NOT mutated (0 floating-point drift)
      const validExact: Record<string, { power: number; territory: number }> = getDefaultAllGangs();
      validExact[FactionName.SlumSnakes] = { power: 123.456, territory: 0.30000000000000004 };
      validExact[FactionName.Tetrads] = { power: 78.9, territory: 0.7 };
      for (const name of GangConstants.Names) {
        if (name !== FactionName.SlumSnakes && name !== FactionName.Tetrads) {
          validExact[name] = { power: 1, territory: 0 };
        }
      }
      loadAllGangs(JSON.stringify(validExact));
      expect(AllGangs[FactionName.SlumSnakes].territory).toBe(0.30000000000000004);
      expect(AllGangs[FactionName.Tetrads].territory).toBe(0.7);
    });

    test("Q6-2b: Gang.processTerritoryAndPowerGains() prevents negative power compounding and heals negative/NaN territory before formula math", () => {
      Player.sourceFiles.set(2, 3);
      Player.karma = GangConstants.GangKarmaRequirement;
      joinFaction(Factions[FactionName.SlumSnakes]);
      const ns = getNS();
      expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
      expect(ns.gang.recruitMember("Alice")).toBe(true);
      const gang = Player.gang;
      if (!gang) {
        throw new Error("Expected Player.gang to exist");
      }
      const alice = gang.members[0];
      alice.str = 100;
      alice.def = 100;
      alice.dex = 100;
      alice.agi = 100;
      ns.gang.setMemberTask("Alice", "Mug People");

      // Corrupt live AllGangs with negative power & negative territory
      AllGangs[FactionName.Tetrads].power = -1000;
      AllGangs[FactionName.Tetrads].territory = -0.5;
      AllGangs[FactionName.SlumSnakes].power = -50;
      AllGangs[FactionName.SlumSnakes].territory = -0.25;
      gang.territoryWarfareEngaged = true;

      // Run multiplicative gain branch (Math.random() < 0.5)
      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.1);
      gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

      // Power must NEVER compound negatively
      for (const name of GangConstants.Names) {
        expect(Number.isFinite(AllGangs[name].power)).toBe(true);
        expect(AllGangs[name].power).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(AllGangs[name].territory)).toBe(true);
        expect(AllGangs[name].territory).toBeGreaterThanOrEqual(0);
        expect(AllGangs[name].territory).toBeLessThanOrEqual(1);
      }

      // Run additive gain branch (Math.random() >= 0.5) with corrupted negative territory
      AllGangs[FactionName.TheSyndicate].power = 10;
      AllGangs[FactionName.TheSyndicate].territory = -2;
      randSpy.mockReturnValue(0.8);
      gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

      expect(AllGangs[FactionName.TheSyndicate].power).toBeGreaterThanOrEqual(10);
      let terrSum = 0;
      for (const name of GangConstants.Names) {
        expect(Number.isFinite(AllGangs[name].power)).toBe(true);
        expect(AllGangs[name].power).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(AllGangs[name].territory)).toBe(true);
        expect(AllGangs[name].territory).toBeGreaterThanOrEqual(0);
        expect(AllGangs[name].territory).toBeLessThanOrEqual(1);
        terrSum += AllGangs[name].territory;
      }
      expect(terrSum).toBeCloseTo(1, 10);

      // Degenerate all-negative territories must heal to uniform 1/7 and never feed NaN into gang formulas
      for (const name of GangConstants.Names) {
        AllGangs[name].territory = -0.5;
      }
      randSpy.mockReturnValue(0.2);
      gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

      let healedSum = 0;
      for (const name of GangConstants.Names) {
        expect(Number.isFinite(AllGangs[name].territory)).toBe(true);
        expect(AllGangs[name].territory).toBeGreaterThan(0);
        healedSum += AllGangs[name].territory;
      }
      expect(healedSum).toBeCloseTo(1, 10);

      const formulaGang = { respect: gang.respect, territory: gang.getTerritory(), wantedLevel: gang.wanted };
      const task = alice.getTask();
      expect(Number.isFinite(calculateRespectGain(formulaGang, alice, task))).toBe(true);
      expect(Number.isFinite(calculateMoneyGain(formulaGang, alice, task))).toBe(true);
      expect(Number.isFinite(calculateWantedLevelGain(formulaGang, alice, task))).toBe(true);
    });
  });

  describe("Q6-3 — Stock.jsonReviver caps total shares to maxShares & zeroes stale avg prices", () => {
    beforeEach(() => {
      Player.money = 1e15;
      Player.sourceFiles.set(8, 3);
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      Player.has4SData = true;
      Player.has4SDataTixApi = true;
      initStockMarket();
    });

    test("Q6-3a: Caps playerShares > maxShares (including after maxShares <= 0 resets to metadata) and zeroes displaced shorts", () => {
      const revived = JSON.parse(
        JSON.stringify({
          ctor: "Stock",
          data: {
            name: LocationName.AevumECorp,
            symbol: "ECP",
            price: 1000,
            lastPrice: 1000,
            maxShares: -50,
            totalShares: 0,
            cap: 1e9,
            mv: 1,
            spreadPerc: 1,
            b: true,
            otlkMag: 10,
            otlkMagForecast: 60,
            playerShares: 1e15,
            playerAvgPx: 1200,
            playerShortShares: 500,
            playerAvgShortPx: 4000,
            shareTxForMovement: 5000,
            shareTxUntilMovement: 5000,
          },
        }),
        Reviver,
      ) as Stock;

      expect(revived).toBeInstanceOf(Stock);
      expect(revived.maxShares).toBeGreaterThan(0);
      expect(revived.playerShares).toBe(revived.maxShares);
      expect(revived.playerShortShares).toBe(0);
      expect(revived.playerAvgShortPx).toBe(0);
      expect(revived.playerShares + revived.playerShortShares).toBeLessThanOrEqual(revived.maxShares);
    });

    test("Q6-3b: Caps playerShortShares when playerShares + playerShortShares > maxShares (even if each alone <= maxShares)", () => {
      const revived = JSON.parse(
        JSON.stringify({
          ctor: "Stock",
          data: {
            name: LocationName.AevumECorp,
            symbol: "ECP",
            price: 1000,
            lastPrice: 1000,
            maxShares: 1000,
            totalShares: 2000,
            cap: 1e9,
            mv: 1,
            spreadPerc: 1,
            b: true,
            otlkMag: 10,
            otlkMagForecast: 60,
            playerShares: 700,
            playerAvgPx: 2500,
            playerShortShares: 500,
            playerAvgShortPx: 3000,
            shareTxForMovement: 5000,
            shareTxUntilMovement: 5000,
          },
        }),
        Reviver,
      ) as Stock;

      expect(revived.playerShares).toBe(700);
      expect(revived.playerAvgPx).toBe(2500);
      expect(revived.playerShortShares).toBe(300);
      expect(revived.playerAvgShortPx).toBe(3000);
      expect(revived.playerShares + revived.playerShortShares).toBe(1000);
      expect(revived.maxShares - revived.playerShares - revived.playerShortShares).toBe(0);

      // When playerShares === maxShares, playerShortShares is capped to 0 and playerAvgShortPx is zeroed
      const fullLong = JSON.parse(
        JSON.stringify({
          ctor: "Stock",
          data: {
            name: LocationName.AevumECorp,
            symbol: "ECP",
            price: 1000,
            lastPrice: 1000,
            maxShares: 1000,
            totalShares: 2000,
            cap: 1e9,
            mv: 1,
            spreadPerc: 1,
            b: true,
            otlkMag: 10,
            otlkMagForecast: 60,
            playerShares: 1000,
            playerAvgPx: 2500,
            playerShortShares: 200,
            playerAvgShortPx: 3000,
            shareTxForMovement: 5000,
            shareTxUntilMovement: 5000,
          },
        }),
        Reviver,
      ) as Stock;

      expect(fullLong.playerShares).toBe(1000);
      expect(fullLong.playerShortShares).toBe(0);
      expect(fullLong.playerAvgShortPx).toBe(0);
    });

    test("Q6-3c: Zeroes stale playerAvgPx / playerAvgShortPx when share count === 0 across loadStockMarket() and ns.stock.getPosition()", () => {
      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));

      const ecpData = (rawSave[LocationName.AevumECorp] as Record<string, unknown>).data as Record<string, unknown>;
      ecpData.playerShares = 0;
      ecpData.playerAvgPx = 5000;
      ecpData.playerShortShares = 0;
      ecpData.playerAvgShortPx = 7500;

      const mgcpData = (rawSave[LocationName.Sector12MegaCorp] as Record<string, unknown>).data as Record<
        string,
        unknown
      >;
      mgcpData.playerShares = 100;
      mgcpData.playerAvgPx = 2222;
      mgcpData.playerShortShares = 0;
      mgcpData.playerAvgShortPx = 9999;

      const bldData = (rawSave[LocationName.Sector12BladeIndustries] as Record<string, unknown>).data as Record<
        string,
        unknown
      >;
      bldData.playerShares = 0;
      bldData.playerAvgPx = 8888;
      bldData.playerShortShares = 50;
      bldData.playerAvgShortPx = 1500;

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));
      expect(errSpy).not.toHaveBeenCalled();

      const ns = getNS();
      expect(ns.stock.getPosition("ECP")).toStrictEqual([0, 0, 0, 0]);
      expect(ns.stock.getPosition("MGCP")).toStrictEqual([100, 2222, 0, 0]);
      expect(ns.stock.getPosition("BLD")).toStrictEqual([0, 0, 50, 1500]);
    });

    test("Q6-3d: All 33 stocks in v3.0.1.gz load with valid share invariants and 0 drift", async () => {
      const v301 = fs.readFileSync("test/jest/save-files/v3.0.1.gz");
      expect(await loadGame(v301)).toBe(true);
      expect(Object.keys(SymbolToStockMap)).toHaveLength(InitStockMetadata.length);

      for (const meta of InitStockMetadata) {
        const stock = SymbolToStockMap[meta.symbol];
        expect(stock).toBeInstanceOf(Stock);
        expect(stock.playerShares + stock.playerShortShares).toBeLessThanOrEqual(stock.maxShares);
        if (stock.playerShares === 0) {
          expect(stock.playerAvgPx).toBe(0);
        }
        if (stock.playerShortShares === 0) {
          expect(stock.playerAvgShortPx).toBe(0);
        }
      }
      expect(SymbolToStockMap.ECP.playerShares).toBe(1000);
      expect(SymbolToStockMap.ECP.playerAvgPx).toBeGreaterThan(0);
    });
  });
});
