import React, { useEffect, useRef, useState } from "react";

import { Box, Typography, Button, Container, Paper } from "@mui/material";

import { Player } from "@player";

import { canAccessBitNodeFeature } from "../../../BitNode/BitNodeUtils";
import { Companies } from "../../../Company/Companies";
import { CONSTANTS } from "../../../Constants";
import { Factions } from "../../../Faction/Factions";
import { GameCycleEvents } from "../../../GameCycleEvents";
import { formatMoney } from "../../../ui/formatNumber";
import { useRerender } from "../../../ui/React/hooks";
import { Settings } from "../../../Settings/Settings";
import type { Sleeve } from "../Sleeve";
import { SleeveElem } from "./SleeveElem";
import { FAQModal } from "./FAQModal";
import {
  computeSleeveGuidance,
  isSleeveGuideHidden,
  setSleeveGuideDismissed,
  SleeveGuidanceEvents,
  type SleeveAlert,
} from "../sleeveGuidance";
import { SleeveWorkType } from "../Work/Work";

function serializeSleeveWork(sleeve: Sleeve): string {
  const work = sleeve.currentWork;
  if (work === null) return "idle";
  switch (work.type) {
    case SleeveWorkType.RECOVERY:
      return "rec";
    case SleeveWorkType.SYNCHRO:
      return "syn";
    case SleeveWorkType.SUPPORT:
      return "sup";
    case SleeveWorkType.CLASS: {
      const rates = work.calculateRates(sleeve);
      return `cls:${work.location}:${work.classType}:${rates.money}:${rates.hackExp}:${rates.strExp}:${rates.defExp}:${rates.dexExp}:${rates.agiExp}:${rates.chaExp}`;
    }
    case SleeveWorkType.COMPANY: {
      const job = Player.jobs[work.companyName];
      const favor = Companies[work.companyName]?.favor ?? 0;
      const rates = job ? work.getGainRates(sleeve, job) : null;
      return `cmp:${work.companyName}:${job ?? ""}:${favor}:${
        rates
          ? `${rates.money}:${rates.reputation}:${rates.hackExp}:${rates.strExp}:${rates.defExp}:${rates.dexExp}:${rates.agiExp}:${rates.chaExp}`
          : ""
      }`;
    }
    case SleeveWorkType.FACTION: {
      const favor = Factions[work.factionName]?.favor ?? 0;
      const rates = work.getExpRates(sleeve);
      const repRate = work.getReputationRate(sleeve);
      return `fac:${work.factionName}:${work.factionWorkType}:${favor}:${repRate}:${rates.hackExp}:${rates.strExp}:${rates.defExp}:${rates.dexExp}:${rates.agiExp}:${rates.chaExp}`;
    }
    case SleeveWorkType.CRIME: {
      const crime = work.getCrime();
      const gains = work.getExp(sleeve);
      return `crm:${work.crimeType}:${work.cyclesWorked}:${work.cyclesNeeded()}:${
        work.tasksCompleted
      }:${crime.successRate(sleeve)}:${gains.money}:${gains.hackExp}:${gains.strExp}:${gains.defExp}:${gains.dexExp}:${
        gains.agiExp
      }:${gains.chaExp}`;
    }
    case SleeveWorkType.INFILTRATE:
      return `inf:${work.cyclesWorked}:${work.cyclesNeeded()}`;
    case SleeveWorkType.BLADEBURNER: {
      const bb = Player.bladeburner;
      let chanceSig = "";
      if (bb) {
        const action = bb.getActionFromTypeAndName(work.actionId.type, work.actionId.name);
        if (action) {
          const [minChance, maxChance] = action.getSuccessRange(bb, sleeve);
          chanceSig = `${minChance}:${maxChance}`;
        }
      }
      return `bb:${work.actionId.type}:${work.actionId.name}:${work.cyclesWorked}:${work.cyclesNeeded(sleeve)}:${
        work.tasksCompleted
      }:${chanceSig}`;
    }
  }
}

function buildSleeveRootSignature(): string {
  const disableExpAndAug = Boolean(Player.bitNodeOptions.disableSleeveExpAndAugmentation);
  const guidance = computeSleeveGuidance(Player.sleeves, {
    disableSleeveExpAndAugmentation: disableExpAndAug,
  });
  const guideHidden = isSleeveGuideHidden(guidance.autoCollapsed);
  const travelMoneySig =
    !Number.isNaN(Player.money) && Player.money >= CONSTANTS.TravelCost
      ? "ok"
      : Number.isFinite(Player.money)
      ? formatMoney(Math.max(0, CONSTANTS.TravelCost - Player.money))
      : "nan";

  let jobsSig = "";
  for (const [company, title] of Object.entries(Player.jobs)) {
    jobsSig += `${company}:${title};`;
  }

  let sig =
    `${Player.sleeves.length}|${disableExpAndAug ? 1 : 0}|${guideHidden ? 1 : 0}|${travelMoneySig}|` +
    `${Player.city}|${Player.bitNodeN}|${canAccessBitNodeFeature(5) ? 1 : 0}|${Settings.DisableASCIIArt ? 1 : 0}|` +
    `${Settings.disableSuffixes ? 1 : 0}:${Settings.useEngineeringNotation ? 1 : 0}:${Settings.fractionalDigits}:${
      Settings.CurrencySymbol
    }:${Settings.CurrencySymbolAfterValue ? 1 : 0}|` +
    `${Player.factions.join(",")}|${jobsSig}|${Player.gang?.facName ?? ""}|${Player.bladeburner ? 1 : 0}`;

  for (let i = 0; i < Player.sleeves.length; ++i) {
    const s = Player.sleeves[i];
    // MoreStatsModal renders Bonus Time strictly when storedCycles > 10 (1-second display resolution = 5 cycles),
    // and EarningsElement renders "(boosted by bonus time)" strictly when storedCycles > 50.
    const bonusSecondsBucket = s.storedCycles > 10 ? Math.floor(s.storedCycles / 5) : 0;
    const bonusBoosted = s.storedCycles > 50 ? 1 : 0;
    const sk = s.skills;
    const ex = s.exp;
    let multsSig = "";
    for (const val of Object.values(s.mults)) {
      multsSig += `${val},`;
    }
    sig +=
      `|s${i}:${s.city}:${s.shock}:${s.sync}:${s.memory}:${s.augmentations.length}:${bonusSecondsBucket}:${bonusBoosted}:` +
      `${s.hp.current}/${s.hp.max}:` +
      `${sk.hacking},${sk.strength},${sk.defense},${sk.dexterity},${sk.agility},${sk.charisma},${sk.intelligence}:` +
      `${ex.hacking},${ex.strength},${ex.defense},${ex.dexterity},${ex.agility},${ex.charisma},${ex.intelligence}:` +
      `${multsSig}:${serializeSleeveWork(s)}`;
  }

  return sig;
}

function alertColor(severity: SleeveAlert["severity"]): string {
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

export function SleeveRoot(): React.ReactElement {
  const [FAQOpen, setFAQOpen] = useState(false);
  const rerender = useRerender();

  const lastSigRef = useRef<string>("");
  lastSigRef.current = buildSleeveRootSignature();

  useEffect(() => SleeveGuidanceEvents.subscribe(rerender), [rerender]);

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const nextSig = buildSleeveRootSignature();
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  const guidance = computeSleeveGuidance(Player.sleeves, {
    disableSleeveExpAndAugmentation: Boolean(Player.bitNodeOptions.disableSleeveExpAndAugmentation),
  });
  const guideHidden = isSleeveGuideHidden(guidance.autoCollapsed);
  const visibleAlerts = guideHidden ? guidance.alerts.filter((alert) => alert.critical) : guidance.alerts;

  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Container disableGutters maxWidth="md" sx={{ mx: 0 }}>
        <Typography variant="h4">Sleeves</Typography>
        <Typography>
          Duplicate Sleeves are MK-V Synthoids (synthetic androids) into which your consciousness has been copied. In
          other words, these Synthoids contain a perfect duplicate of your mind.
          <br />
          <br />
          Sleeves can be used to perform different tasks simultaneously.
          <br />
          <br />
        </Typography>
        {Player.bitNodeOptions.disableSleeveExpAndAugmentation && (
          <Typography color={Settings.theme.warning}>
            You enabled the "Disable Sleeves' experience and augmentation" option. Your sleeves will not gain
            experience, and they won't be able to install augmentations.
            <br />
            <br />
          </Typography>
        )}
      </Container>

      <Button onClick={() => setFAQOpen(true)}>FAQ</Button>

      <Paper sx={{ p: 1.5, mt: 1.5, mb: 1.5 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="h6" color="primary">
              Sleeves Quick-Start &amp; Fleet Alerts
            </Typography>
            <Typography variant="body2" color="secondary">
              {guidance.totalSleeves > 0
                ? `${guidance.totalSleeves} sleeve${guidance.totalSleeves === 1 ? "" : "s"} · ${
                    guidance.idleCount
                  } idle · ${guidance.shockedCount} shocked`
                : "No Sleeves owned yet."}
            </Typography>
          </Box>
          <Button size="small" onClick={() => setSleeveGuideDismissed(!guideHidden)}>
            {guideHidden ? "Show Guide" : "Hide Guide"}
          </Button>
        </Box>

        {visibleAlerts.length > 0 && (
          <Box sx={{ mt: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
            {visibleAlerts.map((alert) => (
              <Typography key={alert.id} variant="body2" sx={{ color: alertColor(alert.severity) }}>
                • {alert.message}
              </Typography>
            ))}
          </Box>
        )}

        {!guideHidden && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" },
              gap: 1,
              mt: 1.25,
            }}
          >
            {guidance.coreLoopSteps.map((step) => (
              <Box key={step.id} sx={{ p: 1, border: "1px solid", borderColor: "divider" }}>
                <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>
                  {step.title}
                </Typography>
                <Typography variant="body2" color="secondary">
                  {step.detail}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Paper>

      <Box display="grid" sx={{ gridTemplateColumns: { xs: "1fr", lg: "repeat(2, 1fr)" }, gap: 1.5, mt: 1 }}>
        {Player.sleeves.map((sleeve, i) => (
          <SleeveElem key={i} index={i} rerender={rerender} sleeve={sleeve} />
        ))}
      </Box>
      <FAQModal open={FAQOpen} onClose={() => setFAQOpen(false)} />
    </Box>
  );
}
