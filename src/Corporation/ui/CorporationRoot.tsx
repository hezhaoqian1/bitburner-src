// React Components for the Corporation UI's navigation tabs
// These are the tabs at the top of the UI that let you switch to different
// divisions, see an overview of your corporation, or create a new industry
import React, { useEffect, useRef, useState } from "react";
import { MainPanel } from "./MainPanel";
import { NewDivisionTab } from "./NewDivisionTab";
import { Player } from "@player";
import { Context } from "./Context";
import { Overview } from "./Overview";
import type { Corporation } from "../Corporation";
import { getRecordEntries } from "../../Types/Record";

import Box from "@mui/material/Box";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import { useRerender } from "../../ui/React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";

function buildCorporationUiSignature(corp: Corporation, activeTab: string | number): string {
  // BonusTime is hidden unless storedCycles * 200ms > 15000ms (75 cycles); quantize to 1s (5 cycles) so normal 0..9
  // cycle progression never triggers full-tree Corporation re-renders (CorpStateProgressBar handles 5Hz progress bar).
  const bonusSecondsBucket = corp.storedCycles > 75 ? Math.floor(corp.storedCycles / 5) : 0;
  let sig =
    `${corp.name}|${corp.state.prevName}|${corp.state.nextName}|${corp.funds}|${corp.totalAssets}|` +
    `${corp.revenue}|${corp.expenses}|${corp.valuation}|${corp.public}|${corp.fundingRound}|` +
    `${corp.sharePrice}|${corp.numShares}|${corp.issuedShares}|${corp.investorShares}|${corp.totalShares}|` +
    `${corp.dividendRate}|${corp.shareSaleCooldown}|${corp.issueNewSharesCooldown}|` +
    `${corp.divisions.size}|${corp.unlocks.size}|${bonusSecondsBucket}`;

  for (const [, upg] of getRecordEntries(corp.upgrades)) {
    sig += `:${upg.level}`;
  }
  for (const divName of corp.divisions.keys()) {
    sig += `,${divName}`;
  }

  if (activeTab === "Overview") {
    sig += `|fac:${Player.factions.length}`;
    for (const div of corp.divisions.values()) {
      sig += `|d:${div.name}:${div.products.size}`;
      for (const [city, office] of getRecordEntries(div.offices)) {
        const energyHealthy = Number.isFinite(office.avgEnergy) && office.avgEnergy >= 90 ? 1 : 0;
        const moraleHealthy = Number.isFinite(office.avgMorale) && office.avgMorale >= 90 ? 1 : 0;
        const nextAssigned = office.numEmployees - office.employeeNextJobs.Unassigned;
        sig += `|o:${city}:${office.numEmployees}:${nextAssigned}:${energyHealthy}:${moraleHealthy}`;
      }
      for (const [city, wh] of getRecordEntries(div.warehouses)) {
        sig += `|w:${city}:${wh.sizeUsed}/${wh.size}:${wh.smartSupplyEnabled}`;
        for (const matName of div.producedMaterials) {
          const mat = wh.materials[matName];
          if (!mat) continue;
          sig += `|pm:${matName}:${mat.desiredSellAmount}:${mat.desiredSellPrice}:${mat.marketTa1}:${mat.marketTa2}`;
        }
      }
      if (div.makesProducts) {
        for (const [prodName, prod] of div.products) {
          sig += `|pp:${prodName}:${prod.marketTa1}:${prod.marketTa2}`;
          for (const [city, cd] of getRecordEntries(prod.cityData)) {
            sig += `:${city}:${cd.desiredSellAmount}:${cd.desiredSellPrice}`;
          }
        }
      }
    }
  } else if (typeof activeTab === "string") {
    const div = corp.divisions.get(activeTab);
    if (div) {
      sig +=
        `|div:${div.name}:${div.newInd}:${div.lastCycleRevenue}:${div.lastCycleExpenses}:${div.researchPoints}:` +
        `${div.awareness}:${div.popularity}:${div.numAdVerts}:${div.productionMult}:` +
        `${div.researched.size}:${div.products.size}`;
      for (const [city, office] of getRecordEntries(div.offices)) {
        sig +=
          `|o:${city}:${office.size}:${office.numEmployees}:${office.avgEnergy}:${office.avgMorale}:` +
          `${office.maxEnergy}:${office.maxMorale}:${office.teaPending}:${office.partyMult}:` +
          `${office.totalExperience}:${office.totalSalary}`;
        for (const [, count] of getRecordEntries(office.employeeJobs)) {
          sig += `,${count}`;
        }
        sig += ";";
        for (const [, count] of getRecordEntries(office.employeeNextJobs)) {
          sig += `,${count}`;
        }
      }
      for (const [city, wh] of getRecordEntries(div.warehouses)) {
        sig += `|w:${city}:${wh.level}:${wh.size}:${wh.sizeUsed}:${wh.smartSupplyEnabled}`;
        for (const [, mat] of getRecordEntries(wh.materials)) {
          sig +=
            `|m:${mat.stored}:${mat.quality}:${mat.demand}:${mat.competition}:${mat.productionAmount}:` +
            `${mat.actualSellAmount}:${mat.buyAmount}:${mat.importAmount}:${mat.exportedLastCycle}:` +
            `${mat.desiredSellAmount}:${mat.desiredSellPrice}:${mat.productionLimit}:${mat.marketPrice}:` +
            `${mat.uiMarketPrice}:${mat.marketTa1}:${mat.marketTa2}:${mat.exports.length}`;
        }
      }
      for (const [prodName, prod] of div.products) {
        sig +=
          `|p:${prodName}:${prod.finished}:${prod.developmentProgress}:${prod.rating}:` +
          `${prod.demand}:${prod.competition}:${prod.marketTa1}:${prod.marketTa2}`;
        for (const [city, cd] of getRecordEntries(prod.cityData)) {
          sig +=
            `:${city}:${cd.stored}:${cd.productionAmount}:${cd.actualSellAmount}:${cd.effectiveRating}:` +
            `${cd.productionCost}:${cd.desiredSellAmount}:${cd.desiredSellPrice}:${cd.productionLimit}:` +
            `${prod.uiMarketPrice[city]}`;
        }
      }
    }
  }

  return sig;
}

export function CorporationRoot(): React.ReactElement {
  const rerender = useRerender();
  const [divisionName, setDivisionName] = useState<string | number>("Overview");

  const corporation = Player.corporation;

  const canExpand = corporation !== null && corporation.divisions.size < corporation.maxDivisions;
  const activeTab: string | number =
    corporation === null
      ? "Overview"
      : divisionName === "Overview"
      ? "Overview"
      : divisionName === -1
      ? canExpand
        ? -1
        : "Overview"
      : typeof divisionName === "string" && corporation.divisions.has(divisionName)
      ? divisionName
      : "Overview";

  const activeTabRef = useRef<string | number>(activeTab);
  activeTabRef.current = activeTab;
  const lastSigRef = useRef<string>("");
  lastSigRef.current = corporation ? buildCorporationUiSignature(corporation, activeTab) : "";

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const currentCorp = Player.corporation;
      const nextSig = currentCorp ? buildCorporationUiSignature(currentCorp, activeTabRef.current) : "";
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  if (corporation === null) return <></>;

  function handleChange(_event: React.SyntheticEvent, tab: string | number): void {
    setDivisionName(tab);
  }

  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Context.Corporation.Provider value={corporation}>
        <Tabs variant="scrollable" value={activeTab} onChange={handleChange} scrollButtons>
          <Tab label={corporation.name} value={"Overview"} />
          {[...corporation.divisions.values()].map((div) => (
            <Tab key={div.name} label={div.name} value={div.name} />
          ))}
          {canExpand && <Tab label={"Expand"} value={-1} />}
        </Tabs>
        {activeTab === "Overview" && (
          <Overview rerender={rerender} onOpenExpand={canExpand ? () => setDivisionName(-1) : undefined} />
        )}
        {activeTab === -1 && <NewDivisionTab setDivisionName={setDivisionName} />}
        {typeof activeTab === "string" && activeTab !== "Overview" && (
          <MainPanel rerender={rerender} divisionName={activeTab + ""} />
        )}
      </Context.Corporation.Provider>
    </Box>
  );
}
