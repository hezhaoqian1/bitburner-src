import React, { useEffect, useState } from "react";
import { ManagementSubpage } from "./ManagementSubpage";
import { TerritorySubpage } from "./TerritorySubpage";
import { EquipmentsSubpage } from "./EquipmentsSubpage";
import { Player } from "@player";
import { Context } from "./Context";
import { AllGangs } from "../AllGangs";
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

import { useCycleRerender } from "../../ui/React/hooks";
import Button from "@mui/material/Button";
import { Page, Router } from "../../ui/Router";
import { Factions } from "../../Faction/Factions";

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

  useCycleRerender();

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
