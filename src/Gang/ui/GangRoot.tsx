import React, { useEffect, useRef, useState } from "react";
import { ManagementSubpage } from "./ManagementSubpage";
import { TerritorySubpage } from "./TerritorySubpage";
import { EquipmentsSubpage, getEquipmentAffordabilitySignature } from "./EquipmentsSubpage";
import { Player } from "@player";
import { Context } from "./Context";
import { AllGangs } from "../AllGangs";
import type { Gang } from "../Gang";
import { GangConstants } from "../data/Constants";
import {
  computeGangGuidance,
  GANG_TAB,
  GangGuidanceEvents,
  type GangAlert,
  type GangTabIndex,
  isGangGuideHidden,
  setGangGuideDismissed,
} from "../gangGuidance";

import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import Typography from "@mui/material/Typography";

import { useRerender } from "../../ui/React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";
import Button from "@mui/material/Button";
import { Page, Router } from "../../ui/Router";
import { Factions } from "../../Faction/Factions";

function buildGangUiSignature(gang: Gang, activeTab: GangTabIndex): string {
  const ownTerritory = AllGangs[gang.facName];
  const factionRep = Factions[gang.facName]?.playerReputation ?? 0;
  // BonusTime is hidden unless storedCycles > maxCyclesToProcess (25); quantize to 1s (5 cycles) so normal 0..9
  // cycle progression never triggers idle full-tree Gang re-renders while still catching the 25 -> 26 crossing.
  const bonusSecondsBucket =
    gang.storedCycles > GangConstants.maxCyclesToProcess ? Math.floor(gang.storedCycles / 5) : 0;
  let sig =
    `${gang.facName}|${gang.respect}|${gang.wanted}|${gang.respectGainRate}|${gang.wantedGainRate}|` +
    `${gang.moneyGainRate}|${gang.territoryWarfareEngaged}|${gang.territoryClashChance}|` +
    `${gang.notifyMemberDeath}|${bonusSecondsBucket}|${factionRep}|` +
    `${ownTerritory?.power ?? 0}|${ownTerritory?.territory ?? 0}|${gang.members.length}`;

  for (const name of Object.keys(AllGangs)) {
    if (name === gang.facName) continue;
    const other = AllGangs[name];
    sig += `|${name}:${other.power}:${other.territory}`;
  }

  for (let i = 0; i < gang.members.length; ++i) {
    const m = gang.members[i];
    sig +=
      `|${m.name}:${m.task}:${Math.floor(m.earnedRespect)}:${m.hack}:${m.str}:${m.def}:${m.dex}:${m.agi}:${m.cha}:` +
      `${Math.floor(m.hack_exp)}:${Math.floor(m.str_exp)}:${Math.floor(m.def_exp)}:` +
      `${Math.floor(m.dex_exp)}:${Math.floor(m.agi_exp)}:${Math.floor(m.cha_exp)}:` +
      `${m.hack_asc_points}:${m.str_asc_points}:${m.def_asc_points}:` +
      `${m.dex_asc_points}:${m.agi_asc_points}:${m.cha_asc_points}:` +
      `${m.upgrades.length}:${m.augmentations.length}`;
  }

  if (activeTab === GANG_TAB.Equipment) {
    sig += `|disc:${gang.getDiscount()}|aff:${getEquipmentAffordabilitySignature(gang)}`;
  }

  return sig;
}

function getAlertColor(severity: GangAlert["severity"]): string {
  switch (severity) {
    case "error":
      return "error.main";
    case "warning":
      return "warning.main";
    case "success":
      return "success.main";
    case "info":
      return "info.main";
  }
}

/** React Component for all the gang stuff. */
export function GangRoot(): React.ReactElement {
  const gang = (function () {
    if (Player.gang === null) throw new Error("Gang should not be null");
    return Player.gang;
  })();
  const [value, setValue] = useState<GangTabIndex>(GANG_TAB.Management);
  const [, setGuideRevision] = useState(0);

  useEffect(() => {
    return GangGuidanceEvents.subscribe(() => setGuideRevision((v) => v + 1));
  }, []);

  function handleChange(__event: React.SyntheticEvent, tab: GangTabIndex): void {
    setValue(tab);
  }

  const rerender = useRerender();
  const activeTabRef = useRef<GangTabIndex>(value);
  activeTabRef.current = value;
  const lastSigRef = useRef<string>("");
  lastSigRef.current = buildGangUiSignature(gang, value);

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const currentGang = Player.gang;
      if (!currentGang) return;
      const nextSig = buildGangUiSignature(currentGang, activeTabRef.current);
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  const guidance = computeGangGuidance(gang, AllGangs);
  const guideHidden = isGangGuideHidden(guidance.autoCollapsed);
  const visibleAlerts = guideHidden ? guidance.alerts.filter((alert) => alert.critical) : guidance.alerts;

  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Context.Gang.Provider value={gang}>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <Tabs
            variant="fullWidth"
            value={value}
            onChange={handleChange}
            sx={{ minWidth: "fit-content", maxWidth: "45%" }}
          >
            <Tab label="Management" />
            <Tab label="Equipment" />
            <Tab label="Territory" />
          </Tabs>
          <Button
            sx={{ ml: 2 }}
            onClick={() => {
              Router.toPage(Page.Faction, { faction: Factions[gang.facName] });
            }}
          >
            Faction
          </Button>
        </Box>

        <Paper sx={{ my: 1, p: 1.5 }}>
          <Box
            sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}
          >
            <Typography variant="h6" color="primary">
              {guideHidden
                ? visibleAlerts.length > 0
                  ? "Gang Live Alerts"
                  : "Gang Guide"
                : "Gang Quick-Start & Live Alerts"}
            </Typography>
            <Button size="small" onClick={() => setGangGuideDismissed(!guideHidden)}>
              {guideHidden ? "Show Guide" : "Hide Guide"}
            </Button>
          </Box>

          {visibleAlerts.length > 0 && (
            <Box sx={{ mt: 0.75, display: "grid", gap: 0.5 }}>
              {visibleAlerts.map((alert) => (
                <Box
                  key={alert.id}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 1.5,
                  }}
                >
                  <Typography variant="body2" sx={{ color: getAlertColor(alert.severity), flex: 1, minWidth: 0 }}>
                    {alert.message}
                  </Typography>
                  {alert.actionTab !== undefined && alert.actionLabel && alert.actionTab !== value && (
                    <Button
                      size="small"
                      sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
                      onClick={() => setValue(alert.actionTab ?? GANG_TAB.Management)}
                    >
                      Open {alert.actionLabel}
                    </Button>
                  )}
                </Box>
              ))}
            </Box>
          )}

          {!guideHidden && (
            <Box sx={{ mt: 1, display: "grid", gap: 0.5 }}>
              {guidance.coreLoopSteps.map((step) => (
                <Typography key={step.id} variant="body2" color="primary">
                  <b>{step.title}</b>{" "}
                  <Box component="span" sx={{ color: "secondary.main" }}>
                    — {step.detail}
                  </Box>
                </Typography>
              ))}
            </Box>
          )}
        </Paper>

        {value === GANG_TAB.Management && <ManagementSubpage />}
        {value === GANG_TAB.Equipment && <EquipmentsSubpage />}
        {value === GANG_TAB.Territory && <TerritorySubpage />}
      </Context.Gang.Provider>
    </Box>
  );
}
