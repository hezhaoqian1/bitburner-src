import React, { useEffect, useRef, useState } from "react";
import { Stats } from "./Stats";
import { Console } from "./Console";
import { AllPages } from "./AllPages";
import type { Bladeburner } from "../Bladeburner";

import { AugmentationName, BladeburnerContractName, FactionName } from "@enums";
import { Player } from "@player";
import { Box, Button, Paper, Typography } from "@mui/material";
import { Factions } from "../../Faction/Factions";
import { useRerender } from "../../ui/React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";
import { BladeburnerConstants } from "../data/Constants";
import { numberOfBlackOperations } from "../data/BlackOperations";
import {
  BLADEBURNER_LOW_POP_THRESHOLD,
  BLADEBURNER_TAB,
  BladeburnerGuidanceEvents,
  type BladeburnerAlert,
  type BladeburnerTabIndex,
  getBladeburnerGuidanceSummary,
  isBladeburnerGuideHidden,
  setBladeburnerGuideDismissed,
} from "../bladeburnerGuidance";

function buildBladeburnerUiSignature(bb: Bladeburner): string {
  // Bonus time is shown in Stats only when storedCycles / CyclesPerSecond > 3 (> 15 cycles).
  // Normal 200ms cycles step storedCycles 0..4 between 1Hz bb.process() ticks and must not trigger idle renders.
  const bonusSecondsBucket =
    bb.storedCycles > 3 * BladeburnerConstants.CyclesPerSecond
      ? Math.floor(bb.storedCycles / BladeburnerConstants.CyclesPerSecond)
      : 0;
  const lastLog = bb.consoleLogs.length > 0 ? bb.consoleLogs[bb.consoleLogs.length - 1] : "";
  const bbFaction = Factions[FactionName.Bladeburners];
  const nextBlackOp =
    bb.numBlackOpsComplete >= 0 && bb.numBlackOpsComplete < bb.blackOperationArray.length
      ? bb.blackOperationArray[bb.numBlackOpsComplete]
      : null;

  let sig =
    `${bb.rank}|${bb.stamina}|${bb.maxStamina}|${bb.skillPoints}|${bb.city}|` +
    `${bb.teamSize}|${bb.teamLost}|${bb.numHosp}|${bb.moneyLost}|` +
    `${bb.action?.type ?? ""}:${bb.action?.name ?? ""}|${bb.actionTimeCurrent}|${bb.actionTimeOverflow}|${
      bb.actionTimeToComplete
    }|` +
    `${bb.numBlackOpsComplete}|${nextBlackOp?.teamCount ?? 0}|${bonusSecondsBucket}|` +
    `${bb.consoleLogs.length}:${lastLog}|${bbFaction.isMember ? 1 : 0}:${bbFaction.isBanned ? 1 : 0}|` +
    `${Player.currentWork !== null ? 1 : 0}|${
      Player.hasAugmentation(AugmentationName.BladesSimulacrum, true) ? 1 : 0
    }|` +
    `${Player.skills.hacking}:${Player.skills.strength}:${Player.skills.defense}:${Player.skills.dexterity}:` +
    `${Player.skills.agility}:${Player.skills.charisma}:${Player.skills.intelligence}|` +
    `${Player.mults.bladeburner_success_chance}:${Player.mults.bladeburner_max_stamina}:` +
    `${Player.mults.bladeburner_stamina_gain}:${Player.mults.bladeburner_analysis}`;

  for (const city of Object.values(bb.cities)) {
    sig += `|c:${city.pop}:${city.popEst}:${city.comms}:${city.chaos}`;
  }
  for (const level of Object.values(bb.skills)) {
    sig += `,${level}`;
  }
  for (const contract of Object.values(bb.contracts)) {
    sig += `|ct:${contract.count}:${contract.level}:${contract.maxLevel}:${contract.autoLevel}:${contract.successes}:${contract.failures}`;
  }
  for (const op of Object.values(bb.operations)) {
    sig += `|op:${op.count}:${op.level}:${op.maxLevel}:${op.autoLevel}:${op.successes}:${op.failures}:${op.teamCount}`;
  }

  return sig;
}

function getAlertColor(severity: BladeburnerAlert["severity"]): string {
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

export function BladeburnerRoot(): React.ReactElement {
  const rerender = useRerender();
  const [activeTab, setActiveTab] = useState<BladeburnerTabIndex>(BLADEBURNER_TAB.General);
  const [, setGuideRevision] = useState(0);

  useEffect(() => {
    return BladeburnerGuidanceEvents.subscribe(() => setGuideRevision((v) => v + 1));
  }, []);

  const bladeburner = Player.bladeburner;

  const lastSigRef = useRef<string>("");
  lastSigRef.current = bladeburner ? buildBladeburnerUiSignature(bladeburner) : "";

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const currentBb = Player.bladeburner;
      const nextSig = currentBb ? buildBladeburnerUiSignature(currentBb) : "";
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  if (!bladeburner) return <></>;

  const rawNextBlackOp =
    bladeburner.numBlackOpsComplete >= 0 && bladeburner.numBlackOpsComplete < bladeburner.blackOperationArray.length
      ? bladeburner.blackOperationArray[bladeburner.numBlackOpsComplete]
      : null;
  const nextBlackOp = rawNextBlackOp ? { name: rawNextBlackOp.name, reqdRank: rawNextBlackOp.reqdRank } : null;

  const trackingContract = bladeburner.contracts[BladeburnerContractName.Tracking];
  const trackingChanceRange = trackingContract ? trackingContract.getSuccessRange(bladeburner, Player) : null;

  const summary = getBladeburnerGuidanceSummary(bladeburner, {
    isFactionMember: Factions[FactionName.Bladeburners].isMember,
    isFactionBanned: Factions[FactionName.Bladeburners].isBanned,
    isPerformingRegularWork: Player.currentWork !== null,
    hasSimulacrum: Player.hasAugmentation(AugmentationName.BladesSimulacrum, true),
    chaosThreshold: BladeburnerConstants.ChaosThreshold,
    lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
    factionRankReq: BladeburnerConstants.RankNeededForFaction,
    trackingChanceRange,
    nextBlackOp,
    totalBlackOps: numberOfBlackOperations,
  });

  const guideHidden = isBladeburnerGuideHidden(summary.autoCollapsed);
  const visibleAlerts = guideHidden ? summary.alerts.filter((alert) => alert.critical) : summary.alerts;

  return (
    <Box display="flex" flexDirection="column" sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Box sx={{ display: "grid", gridTemplateColumns: "4fr 8fr", p: 1 }}>
        <Stats bladeburner={bladeburner} />
        <Console bladeburner={bladeburner} />
      </Box>

      <Paper sx={{ mx: 1, mb: 1, p: 1.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
          <Typography variant="h6" color="primary">
            {guideHidden
              ? visibleAlerts.length > 0
                ? "Bladeburner Live Alerts"
                : "Bladeburner Guide"
              : "Bladeburner Quick-Start & Live Alerts"}
          </Typography>
          <Button size="small" onClick={() => setBladeburnerGuideDismissed(!guideHidden)}>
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
                {alert.actionTab !== undefined && alert.actionLabel && (
                  <Button
                    size="small"
                    sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
                    onClick={() => setActiveTab(alert.actionTab ?? BLADEBURNER_TAB.General)}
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
            {summary.coreLoopSteps.map((step) => (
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

      <AllPages bladeburner={bladeburner} tab={activeTab} onTabChange={setActiveTab} />
    </Box>
  );
}
