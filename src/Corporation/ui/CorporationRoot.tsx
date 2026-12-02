// React Components for the Corporation UI's navigation tabs
// These are the tabs at the top of the UI that let you switch to different
// divisions, see an overview of your corporation, or create a new industry
import React, { useState } from "react";
import { MainPanel } from "./MainPanel";
import { NewDivisionTab } from "./NewDivisionTab";
import { Player } from "@player";
import { Context } from "./Context";
import { Overview } from "./Overview";

import Box from "@mui/material/Box";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import { useCycleRerender } from "../../ui/React/hooks";

export function CorporationRoot(): React.ReactElement {
  const rerender = useCycleRerender();
  const [divisionName, setDivisionName] = useState<string | number>("Overview");

  const corporation = Player.corporation;
  if (corporation === null) return <></>;

  function handleChange(_event: React.SyntheticEvent, tab: string | number): void {
    setDivisionName(tab);
  }

  const canExpand = corporation.divisions.size < corporation.maxDivisions;
  const activeTab: string | number =
    divisionName === "Overview"
      ? "Overview"
      : divisionName === -1
      ? canExpand
        ? -1
        : "Overview"
      : typeof divisionName === "string" && corporation.divisions.has(divisionName)
      ? divisionName
      : "Overview";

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
