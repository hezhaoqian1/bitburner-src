import type { Bladeburner } from "../Bladeburner";
import type { BladeburnerTabIndex } from "../bladeburnerGuidance";

import React from "react";
import { Box, Tab, Tabs } from "@mui/material";

import { formatBigNumber } from "../../ui/formatNumber";
import { BLADEBURNER_TAB } from "../bladeburnerGuidance";
import { GeneralActionPage } from "./GeneralActionPage";
import { ContractPage } from "./ContractPage";
import { OperationPage } from "./OperationPage";
import { BlackOpPage } from "./BlackOpPage";
import { SkillPage } from "./SkillPage";

interface IProps {
  bladeburner: Bladeburner;
  tab?: BladeburnerTabIndex;
  onTabChange?: (tab: BladeburnerTabIndex) => void;
}

export function AllPages({ bladeburner, tab, onTabChange }: IProps): React.ReactElement {
  const [internalTab, setInternalTab] = React.useState<BladeburnerTabIndex>(BLADEBURNER_TAB.General);
  const value = tab ?? internalTab;

  function handleChange(_event: React.SyntheticEvent, nextTab: BladeburnerTabIndex): void {
    if (onTabChange) {
      onTabChange(nextTab);
    } else {
      setInternalTab(nextTab);
    }
  }

  const hasUnspentSp = Number.isFinite(bladeburner.skillPoints) && bladeburner.skillPoints > 0;
  const skillsLabel = hasUnspentSp ? `Skills (${formatBigNumber(bladeburner.skillPoints)} SP)` : "Skills";

  const nextBlackOp =
    bladeburner.numBlackOpsComplete >= 0 && bladeburner.numBlackOpsComplete < bladeburner.blackOperationArray.length
      ? bladeburner.blackOperationArray[bladeburner.numBlackOpsComplete]
      : null;
  const blackOpReady =
    nextBlackOp !== null && Number.isFinite(bladeburner.rank) && bladeburner.rank >= nextBlackOp.reqdRank;
  const blackOpsLabel = blackOpReady ? "BlackOps (Ready!)" : "BlackOps";

  return (
    <>
      <Tabs variant="fullWidth" value={value} onChange={handleChange}>
        <Tab label="General" />
        <Tab label="Contracts" />
        <Tab label="Operations" />
        <Tab label={blackOpsLabel} />
        <Tab label={skillsLabel} />
      </Tabs>
      <Box sx={{ p: 1 }}>
        {value === 0 && <GeneralActionPage bladeburner={bladeburner} />}
        {value === 1 && <ContractPage bladeburner={bladeburner} />}
        {value === 2 && <OperationPage bladeburner={bladeburner} />}
        {value === 3 && <BlackOpPage bladeburner={bladeburner} />}
        {value === 4 && <SkillPage bladeburner={bladeburner} />}
      </Box>
    </>
  );
}
