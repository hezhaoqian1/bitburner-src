/**
 * Root React component for the Augmentations UI page that display all of your
 * owned and purchased Augmentations and Source-Files.
 */
import React, { useEffect, useRef, useState } from "react";

import { buildInstalledAugmentationsSignature, InstalledAugmentations } from "./InstalledAugmentations";
import { PlayerMultipliers } from "./PlayerMultipliers";
import { PurchasedAugmentations } from "./PurchasedAugmentations";
import { SourceFilesElement } from "./SourceFiles";

import { canGetBonus } from "../../ExportBonus";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Container from "@mui/material/Container";
import { Settings } from "../../Settings/Settings";
import { ConfirmationModal } from "../../ui/React/ConfirmationModal";
import { Player } from "@player";
import { AugmentationName } from "@enums";
import { Augmentations } from "../Augmentations";
import { getAffordableNfgBeforeReset, getInstallFavorPreview } from "../augmentationPlanning";
import { CONSTANTS } from "../../Constants";
import { GetServer } from "../../Server/AllServers";
import { ServerConstants } from "../../Server/data/Constants";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { formatFavor, formatNumberNoSuffix, formatRam } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import { Info } from "@mui/icons-material";
import { Link } from "@mui/material";
import { AlertEvents } from "../../ui/React/AlertManager";
import { useRerender } from "../../ui/React/hooks";
import { Page, Router } from "../../ui/Router";
import { GameCycleEvents } from "../../GameCycleEvents";
import { Factions } from "../../Faction/Factions";
import { knowAboutBitverse } from "../../BitNode/BitNodeUtils";

function buildAugmentationsUiSignature(installedSig: string, installOpen: boolean): string {
  let queuedSig = "";
  for (let i = 0; i < Player.queuedAugmentations.length; ++i) {
    const aug = Player.queuedAugmentations[i];
    queuedSig += `${aug.name}:${aug.level};`;
  }

  let sfSig = "";
  for (const [sfNum, sfLvl] of Player.sourceFiles) {
    sfSig += `${sfNum}:${sfLvl}:${Player.activeSourceFileLvl(sfNum)};`;
  }

  let multsSig = "";
  for (const val of Object.values(Player.mults)) {
    multsSig += `${val},`;
  }

  let sig =
    `${installedSig}|q:${queuedSig}|ent:${Player.entropy}|bonus:${canGetBonus() ? 1 : 0}|` +
    `ord:${Settings.OwnedAugmentationsOrder}|sup:${Settings.SuppressBuyAugmentationConfirmation ? 1 : 0}|` +
    `sf:${sfSig}|exp:${Player.exploits.join(",")}|bn:${Player.bitNodeN}|` +
    `bb:${Player.canAccessBladeburner() ? 1 : 0}|fac:${Player.factions.length}|` +
    `finv:${Player.factionInvitations.length}|frum:${Player.factionRumors.size}|m:${multsSig}`;

  if (installOpen) {
    const home = GetServer(SpecialServers.Home);
    const homeMaxRam = home instanceof Server ? home.maxRam : 0;
    sig += `|money:${Player.money}|hram:${homeMaxRam}|rhram:${Player.bitNodeOptions.restrictHomePCUpgrade ? 1 : 0}`;
    for (let i = 0; i < Player.factions.length; ++i) {
      const facName = Player.factions[i];
      const fac = Factions[facName];
      if (fac) {
        sig += `|f:${facName}:${fac.playerReputation}:${fac.favor}`;
      }
    }
  }

  return sig;
}

const NeuroFluxDisplay = (): React.ReactElement => {
  const level = Player.augmentations.find((e) => e.name === AugmentationName.NeuroFluxGovernor)?.level ?? 0;

  const openBloodDonation = () => {
    AlertEvents.emit(
      <>
        <Typography variant="h5">Bitburner blood donation community program</Typography>
        <Typography>
          The blood donation program is a continuous real life event started on 2022-04-01. To participate, simply go
          donate blood, plasma, or platelets to a local organization and take a picture as proof (hide your personal
          information). Then, send the proof to hydroflame on reddit or discord.
        </Typography>
        <Typography>Currently accumulated {CONSTANTS.Donations} donations.</Typography>
      </>,
    );
  };
  return level > 0 ? (
    <Paper sx={{ p: 1 }}>
      <Typography variant="h5" color={Settings.theme.info}>
        NeuroFlux Governor - Level {level}
      </Typography>
      <Typography color={Settings.theme.info} whiteSpace={"pre-wrap"}>
        {Augmentations[AugmentationName.NeuroFluxGovernor].stats}
      </Typography>
      <Typography color={Settings.theme.info}>
        The power of {AugmentationName.NeuroFluxGovernor} increases with blood donations from players in real life.
        Learn more <Link onClick={openBloodDonation}>here</Link>
      </Typography>
    </Paper>
  ) : (
    <></>
  );
};

const EntropyDisplay = (): React.ReactElement => {
  return Player.entropy > 0 ? (
    <Paper sx={{ p: 1 }}>
      <Typography variant="h5" color={Settings.theme.error}>
        Entropy Virus - Level {Player.entropy}
      </Typography>
      <Typography color={Settings.theme.error}>
        <b>All multipliers decreased by:</b>{" "}
        {formatNumberNoSuffix((1 - CONSTANTS.EntropyEffect ** Player.entropy) * 100, 3)}% (multiplicative)
      </Typography>
    </Paper>
  ) : (
    <></>
  );
};

interface IProps {
  exportGameFn: () => void;
  installAugmentationsFn: () => void;
}

export function AugmentationsRoot(props: IProps): React.ReactElement {
  const [installOpen, setInstallOpen] = useState(false);
  const rerender = useRerender();

  const installedSig = buildInstalledAugmentationsSignature();
  const installOpenRef = useRef<boolean>(installOpen);
  installOpenRef.current = installOpen;
  const lastSigRef = useRef<string>("");
  lastSigRef.current = buildAugmentationsUiSignature(installedSig, installOpen);

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const nextInstalledSig = buildInstalledAugmentationsSignature();
      const nextSig = buildAugmentationsUiSignature(nextInstalledSig, installOpenRef.current);
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  function doExport(): void {
    props.exportGameFn();
    rerender();
  }

  function exportBonusStr(): string {
    if (canGetBonus()) return "(+1 favor to all factions)";
    return "";
  }

  function doInstall(): void {
    if (!Settings.SuppressBuyAugmentationConfirmation) {
      setInstallOpen(true);
    } else {
      props.installAugmentationsFn();
    }
  }

  const queuedCount = Player.queuedAugmentations.length;

  // Summarize valid queued augmentations cleanly only while the install confirmation modal is open
  const queuedSummaryItems: string[] = [];
  let queuedValidCount = 0;
  if (installOpen) {
    const runningLevels = new Map<AugmentationName, number>();
    for (const installed of Player.augmentations) {
      if (!Augmentations[installed.name] || !Number.isInteger(installed.level) || installed.level < 1) continue;
      runningLevels.set(installed.name, Math.max(runningLevels.get(installed.name) ?? 0, installed.level));
    }
    let queuedNfgLevels = 0;
    for (const queuedAug of Player.queuedAugmentations) {
      if (!Augmentations[queuedAug.name]) continue;
      const isRepeatable =
        queuedAug.name === AugmentationName.NeuroFluxGovernor || queuedAug.name === AugmentationName.TheThread;
      const currentLevel = runningLevels.get(queuedAug.name) ?? 0;
      if (
        !Number.isInteger(queuedAug.level) ||
        queuedAug.level <= currentLevel ||
        (!isRepeatable && (currentLevel !== 0 || queuedAug.level !== 1))
      ) {
        continue;
      }
      runningLevels.set(queuedAug.name, queuedAug.level);
      queuedValidCount++;
      if (queuedAug.name === AugmentationName.NeuroFluxGovernor) {
        queuedNfgLevels++;
      } else if (queuedAug.name === AugmentationName.TheThread) {
        const existingIdx = queuedSummaryItems.findIndex((item) => item.startsWith(AugmentationName.TheThread));
        const label = `${AugmentationName.TheThread} (Level ${queuedAug.level})`;
        if (existingIdx >= 0) {
          queuedSummaryItems[existingIdx] = label;
        } else {
          queuedSummaryItems.push(label);
        }
      } else {
        queuedSummaryItems.push(queuedAug.name);
      }
    }
    if (queuedNfgLevels > 0) {
      const finalNfgLevel = runningLevels.get(AugmentationName.NeuroFluxGovernor) ?? queuedNfgLevels;
      queuedSummaryItems.push(
        queuedNfgLevels > 1
          ? `${AugmentationName.NeuroFluxGovernor} (+${queuedNfgLevels} levels)`
          : `${AugmentationName.NeuroFluxGovernor} - Level ${finalNfgLevel}`,
      );
    }
  }
  const visibleQueuedItems = queuedSummaryItems.slice(0, 5);
  const extraQueuedItemsCount = Math.max(0, queuedSummaryItems.length - visibleQueuedItems.length);

  const favorPreview = installOpen ? getInstallFavorPreview(Player) : [];
  const visibleFavorPreview = favorPreview.slice(0, 5);
  const extraFavorPreviewCount = Math.max(0, favorPreview.length - visibleFavorPreview.length);
  const affordableNfg = installOpen ? getAffordableNfgBeforeReset(Player) : null;

  // Hard cap: display at most 2 prioritized pre-reset tips in the install modal to avoid overwhelming players.
  const installModalTips: React.ReactElement[] = [];
  if (installOpen) {
    if (affordableNfg) {
      installModalTips.push(
        <Typography key="nfg" data-testid="install-modal-tip" variant="body2" sx={{ color: "warning.main", mb: 1 }}>
          {Number.isFinite(Player.money) && Player.money > 0 ? (
            <>
              Tip: You still have <Money money={Player.money} /> unspent — you can buy NeuroFlux Governor - Level{" "}
              {affordableNfg.nextLevel} from {affordableNfg.factionName} before cash resets.
            </>
          ) : (
            <>
              Tip: You can buy NeuroFlux Governor - Level {affordableNfg.nextLevel} from {affordableNfg.factionName}{" "}
              before cash resets.
            </>
          )}
        </Typography>,
      );
    }

    if (installModalTips.length < 2 && Number.isFinite(Player.money) && Player.money > 0) {
      const home = GetServer(SpecialServers.Home);
      const maxAllowedRam = Player.bitNodeOptions.restrictHomePCUpgrade ? 128 : ServerConstants.HomeComputerMaxRam;
      if (home instanceof Server && Number.isFinite(home.maxRam) && home.maxRam > 0 && home.maxRam < maxAllowedRam) {
        const ramCost = Player.getUpgradeHomeRamCost();
        if (Number.isFinite(ramCost) && ramCost > 0 && Player.canAfford(ramCost)) {
          installModalTips.push(
            <Typography
              key="home-ram"
              data-testid="install-modal-tip"
              variant="body2"
              sx={{ color: "warning.main", mb: 1 }}
            >
              Tip: You can afford a permanent &apos;home&apos; RAM upgrade ({formatRam(home.maxRam)} -&gt;{" "}
              {formatRam(home.maxRam * 2)} for <Money money={ramCost} />) at a Tech Vendor before cash resets.
            </Typography>,
          );
        }
      }
    }

    const isFirstResetSingleAug =
      Player.bitNodeN === 1 &&
      Player.sourceFiles.size === 0 &&
      Player.augmentations.length === 0 &&
      queuedValidCount === 1;
    if (installModalTips.length < 2 && isFirstResetSingleAug) {
      installModalTips.push(
        <Typography
          key="first-reset-batch"
          data-testid="install-modal-tip"
          variant="body2"
          color="secondary"
          sx={{ mb: 1 }}
        >
          First reset tip: Installing 1 Augmentation works, though batching 2–4 Augmentations together (buying most
          expensive first) makes your next run faster.
        </Typography>,
      );
    }
  }

  const canNavigateToFactions =
    queuedCount === 0 &&
    (Player.factions.length > 0 ||
      Player.factionInvitations.length > 0 ||
      Player.factionRumors.size > 0 ||
      knowAboutBitverse() ||
      Object.values(Factions).some((entry) => Number.isFinite(entry.favor) && entry.favor > 0));

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, pr: { md: "180px" } }}>
      <Typography variant="h4">Augmentations</Typography>
      <Box sx={{ mb: 1 }}>
        <Paper sx={{ p: 1 }}>
          <Typography variant="h5" color="primary" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
            Purchased Augmentations
            <Tooltip
              title={
                <>
                  <Typography>
                    Below is a list of all Augmentations you have purchased but not yet installed. Click the button
                    below to install them.
                  </Typography>
                  <Typography>
                    WARNING: Installing your Augmentations resets most of your progress, including:
                  </Typography>
                  <br />
                  <Typography>- Stats/Skill levels and Experience</Typography>
                  <Typography>- Money</Typography>
                  <Typography>- Scripts on every computer but your home computer</Typography>
                  <Typography>- Cloud servers</Typography>
                  <Typography>- Hacknet</Typography>
                  <Typography>- Faction/Company reputation</Typography>
                  <Typography>- Stocks</Typography>
                  <br />
                  <Typography>
                    Installing Augmentations lets you start over with the perks and benefits granted by all of the
                    Augmentations you have ever installed. Also, you will keep any scripts and RAM/Core upgrades on your
                    home computer (but you will lose all programs besides NUKE.exe)
                  </Typography>
                </>
              }
            >
              <Info sx={{ ml: 1, mb: 0.5 }} color="info" />
            </Tooltip>
          </Typography>
          <ConfirmationModal
            open={installOpen}
            onClose={() => setInstallOpen(false)}
            onConfirm={props.installAugmentationsFn}
            additionalButton={
              <Button sx={{ ml: 1 }} onClick={() => setInstallOpen(false)}>
                Cancel
              </Button>
            }
            confirmationText={
              <Box sx={{ mb: 1.5 }}>
                {queuedValidCount > 0 && (
                  <Typography sx={{ mb: 1 }}>
                    <b>
                      Installing {queuedValidCount} Augmentation{queuedValidCount === 1 ? "" : "s"}:
                    </b>{" "}
                    {visibleQueuedItems.join(", ")}
                    {extraQueuedItemsCount > 0 ? ` (+${extraQueuedItemsCount} more)` : ""}
                  </Typography>
                )}
                {visibleFavorPreview.length > 0 && (
                  <Box sx={{ mb: 1.25 }}>
                    <Typography variant="body2" color="secondary" sx={{ fontWeight: "bold" }}>
                      Faction Favor gained on install:
                    </Typography>
                    {visibleFavorPreview.map((entry) => (
                      <Typography key={entry.factionName} variant="body2" color="secondary">
                        - {entry.factionName}: {formatFavor(entry.currentFavor)} -&gt;{" "}
                        {formatFavor(entry.projectedFavor)} (+{formatFavor(entry.favorGain)})
                        {entry.unlocksDonations && (
                          <>
                            {" "}
                            <Box component="span" sx={{ color: "success.main", fontWeight: "bold" }}>
                              — Donations unlocked!
                            </Box>
                          </>
                        )}
                      </Typography>
                    ))}
                    {extraFavorPreviewCount > 0 && (
                      <Typography variant="body2" color="secondary">
                        (+{extraFavorPreviewCount} more)
                      </Typography>
                    )}
                  </Box>
                )}
                {installModalTips}
                <Box
                  sx={{
                    pl: 1.5,
                    borderLeft: "2px solid",
                    borderColor: "success.main",
                    mb: 1.25,
                  }}
                >
                  <Typography variant="body2" sx={{ color: "success.main", fontWeight: 700, mb: 0.25 }}>
                    You will keep (permanent):
                  </Typography>
                  <Typography variant="body2">- All installed Augmentations (permanently active)</Typography>
                  <Typography variant="body2">
                    - Faction Favor converted from your reputation (speeds up next run)
                  </Typography>
                  <Typography variant="body2">- All scripts on &apos;home&apos;</Typography>
                  <Typography variant="body2">- &apos;home&apos; RAM and CPU cores</Typography>
                </Box>
                <Box
                  sx={{
                    pl: 1.5,
                    borderLeft: "2px solid",
                    borderColor: "secondary.main",
                    mb: 1.25,
                  }}
                >
                  <Typography variant="body2" color="secondary" sx={{ fontWeight: 700, mb: 0.25 }}>
                    Resets for the new run:
                  </Typography>
                  <Typography variant="body2" color="secondary">
                    - Money and stocks
                  </Typography>
                  <Typography variant="body2" color="secondary">
                    - Skills and experience
                  </Typography>
                  <Typography variant="body2" color="secondary">
                    - Every server except home (Cloud servers, TOR router, Hacknet, and programs besides NUKE.exe)
                  </Typography>
                  <Typography variant="body2" color="secondary">
                    - Factions, reputation, and current work activity
                  </Typography>
                </Box>
                <Typography variant="body2" color="secondary">
                  Starting a new run to install Augmentations is the core progression loop — each cycle makes you
                  permanently stronger and faster to rebuild.
                </Typography>
              </Box>
            }
          />
          {queuedCount > 0 && (
            <Typography variant="body2" color="secondary" sx={{ mb: 1 }}>
              Installing activates your queued Augmentations permanently and converts earned faction reputation into
              permanent Favor for faster progress next run. Your scripts and RAM/core upgrades on &apos;home&apos; are
              kept.
            </Typography>
          )}
          <Box sx={{ display: "grid", width: "100%", gridTemplateColumns: "1fr 1fr" }}>
            <Tooltip
              title={
                <Typography>
                  {queuedCount === 0
                    ? "Purchase Augmentations from a Faction first to enable installing. To reset for Faction Favor without buying Augmentations, use Options -> Soft Reset."
                    : `Install your ${queuedCount} queued Augmentation${
                        queuedCount === 1 ? "" : "s"
                      } and start a new run with permanent upgrades and Favor.`}
                </Typography>
              }
            >
              <span>
                <Button sx={{ width: "100%" }} disabled={queuedCount === 0} onClick={doInstall}>
                  Install Augmentations
                </Button>
              </span>
            </Tooltip>
            <Tooltip title={<Typography>It's always a good idea to backup/export your save!</Typography>}>
              <Button sx={{ width: "100%", color: Settings.theme.successlight }} onClick={doExport}>
                Backup Save {exportBonusStr()}
              </Button>
            </Tooltip>
          </Box>
        </Paper>
        {queuedCount > 0 ? (
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 3fr" }}>
            <PurchasedAugmentations />
            <PlayerMultipliers />
          </Box>
        ) : (
          <Paper sx={{ p: 1 }}>
            <Typography>No Augmentations have been purchased yet</Typography>
            {canNavigateToFactions && (
              <Box sx={{ mt: 0.75 }}>
                <Typography variant="body2" color="secondary">
                  Open Factions to work for Reputation and buy Augmentations (most expensive first), then return here to
                  install them together.
                </Typography>
                <Button size="small" sx={{ mt: 0.75 }} onClick={() => Router.toPage(Page.Factions)}>
                  Go to Factions
                </Button>
              </Box>
            )}
          </Paper>
        )}
      </Box>

      <Box
        sx={{
          my: 1,
          display: "grid",
          gridTemplateColumns: `repeat(${
            +!!((Player.augmentations.find((e) => e.name === AugmentationName.NeuroFluxGovernor)?.level ?? 0) > 0) +
            +!!(Player.entropy > 0)
          }, 1fr)`,
          gap: 1,
        }}
      >
        <NeuroFluxDisplay />
        <EntropyDisplay />
      </Box>

      <Box>
        <InstalledAugmentations installedSignature={installedSig} sortOrder={Settings.OwnedAugmentationsOrder} />
      </Box>
      <SourceFilesElement />
    </Container>
  );
}
