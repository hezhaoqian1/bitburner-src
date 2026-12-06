/**
 * React Subcomponent for displaying a location's UI, when that location has special
 * actions/options/properties
 *
 * Examples:
 *      - Bladeburner @ NSA
 *      - Grafting @ VitaLife
 *      - Create Corporation @ City Hall
 *
 * This subcomponent creates all of the buttons for interacting with those special
 * properties
 */
import React, { useCallback, useState, useEffect } from "react";
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

import type { Location } from "../Location";
import { Locations } from "../Locations";
import { CreateCorporationModal } from "../../Corporation/ui/modals/CreateCorporationModal";
import { AugmentationName, CompletedProgramName, FactionName, LocationName, ToastVariant } from "@enums";
import { Factions } from "../../Faction/Factions";
import { joinFaction } from "../../Faction/FactionHelpers";

import { Page, Router } from "../../ui/Router";
import { Player } from "@player";

import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { N00dles } from "../../utils/helpers/N00dles";
import { Exploit } from "../../Exploits/Exploit";
import { applyAugmentation } from "../../Augmentation/AugmentationHelpers";
import { CorruptibleText } from "../../ui/React/CorruptibleText";
import { HacknetNode } from "../../Hacknet/HacknetNode";
import { HacknetServer } from "../../Hacknet/HacknetServer";
import { GetServer } from "../../Server/AllServers";
import { ArcadeRoot } from "../../Arcade/ui/ArcadeRoot";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { canAccessBitNodeFeature, knowAboutBitverse } from "../../BitNode/BitNodeUtils";
import { useRerender } from "../../ui/React/hooks";
import { PromptEvent } from "../../ui/React/PromptManager";
import { canAcceptStaneksGift } from "../../CotMG/Helper";
import { getDarkscapeNavigator, hasDarknetAccess } from "../../DarkNet/api/DarknetEngineApi";
import { DarknetConstants } from "../../DarkNet/Constants";
import { formatMoney } from "../../ui/formatNumber";

interface SpecialLocationProps {
  loc: Location;
}

function SpecialLocationHint(bitNode: number): React.ReactElement {
  let message;
  switch (bitNode) {
    case 3:
      if (Player.bitNodeOptions.disableCorporation) {
        message = "You disabled Corporation via BitNode advanced options.";
      } else if (currentNodeMults.CorporationSoftcap < 0.15) {
        message = `Corporation is disabled in BN-${Player.bitNodeN}.`;
      }
      break;
    case 6:
    case 7:
      if (Player.bitNodeOptions.disableBladeburner) {
        message = "You disabled Bladeburner via BitNode advanced options.";
      } else if (currentNodeMults.BladeburnerRank === 0) {
        message = `Bladeburner is disabled in BN-${Player.bitNodeN}.`;
      }
      break;
  }
  if (!message && knowAboutBitverse()) {
    message = `You should check out ${
      bitNode !== 6 ? `BN-${bitNode}` : `BN-6 or BN-7`
    } to uncover more details about this place.`;
  }
  if (!message) {
    return <></>;
  }
  return (
    <>
      <br />
      <br />
      <Typography>{message}</Typography>
    </>
  );
}

function CreateCorporation(): React.ReactElement {
  const [open, setOpen] = useState(false);
  if (!Player.canAccessCorporation() || currentNodeMults.CorporationSoftcap < 0.15) {
    return (
      <>
        <Typography>
          <i>A businessman is yelling at a clerk. You should come back later.</i>
        </Typography>
        {SpecialLocationHint(3)}
      </>
    );
  }
  const hasCorporation = Boolean(Player.corporation);
  const disabled = !Player.canAccessCorporation() || hasCorporation;
  const disabledReason = hasCorporation
    ? "You already own a Corporation."
    : !Player.canAccessCorporation()
    ? "Corporation is currently unavailable."
    : "";
  return (
    <>
      <Tooltip title={disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
        <span>
          <Button disabled={disabled} onClick={() => setOpen(true)}>
            Create a Corporation
          </Button>
        </span>
      </Tooltip>
      <CreateCorporationModal open={open} onClose={() => setOpen(false)} restart={false} />
    </>
  );
}

function RenderGlitch(): React.ReactElement {
  // If the user stays here for ~25 seconds, silently warp them to The Void.
  useEffect(() => {
    let delay = 0;
    // This is a sum of 25 exponential random variables, which is equivalent
    // to one Erlang-distributed random variable with mean 25sec and stddev 5sec.
    for (let i = 0; i < 25; ++i) {
      delay += -1000 * Math.log(1 - Math.random());
    }
    const id = setTimeout(() => Router.toPage(Page.Location, { location: Locations[LocationName.Void] }), delay);
    return () => clearTimeout(id);
  }, []);

  return (
    <Typography>
      <CorruptibleText content={"An eerie aura surrounds this area. You feel you should leave."} spoiler={false} />
    </Typography>
  );
}

function RenderVoid(): React.ReactElement {
  useEffect(() => {
    const id = setTimeout(() => {
      Player.giveAchievement("THE_VOID");
    }, 0);
    return () => clearTimeout(id);
  }, []);
  return <></>;
}

export function SpecialLocation(props: SpecialLocationProps): React.ReactElement {
  const rerender = useRerender();

  // Apply for Bladeburner division
  const joinBladeburnerDivision = useCallback(() => {
    Player.startBladeburner();
    dialogBoxCreate("You have been accepted into the Bladeburner division!");
    rerender();
  }, [rerender]);

  /** Click handler for Bladeburner button at Sector-12 NSA */
  function handleBladeburner(): void {
    if (Player.bladeburner) {
      // Enter Bladeburner division
      Router.toPage(Page.Bladeburner);
      return;
    }
    if (
      Player.skills.strength < 100 ||
      Player.skills.defense < 100 ||
      Player.skills.dexterity < 100 ||
      Player.skills.agility < 100
    ) {
      dialogBoxCreate("Rejected! Please apply again when you have 100 of each combat stat (str, def, dex, agi)");
      return;
    }
    if (
      Player.activeSourceFileLvl(7) >= 3 &&
      canAcceptStaneksGift().success &&
      !Player.hasAugmentation(AugmentationName.StaneksGift1)
    ) {
      PromptEvent.emit({
        txt:
          `After joining the Bladeburner division, you will immediately receive "${AugmentationName.BladesSimulacrum}"\n` +
          `augmentation and won't be able to accept Stanek's Gift. If you want to accept Stanek's Gift,\n` +
          `you must do that before joining the Bladeburner division.\n\n` +
          "Do you really want to join the Bladeburner division now?",
        resolve: (value: string | boolean) => {
          if (value !== true) {
            return;
          }
          joinBladeburnerDivision();
        },
      });
      return;
    }
    joinBladeburnerDivision();
  }

  /** Click handler for Secret lab button at New Tokyo VitaLife */
  function handleGrafting(): void {
    Router.toPage(Page.Grafting);
  }

  function renderBladeburner(): React.ReactElement {
    if (!Player.canAccessBladeburner() || currentNodeMults.BladeburnerRank === 0) {
      return SpecialLocationHint(6);
    }
    const text = Player.bladeburner ? "Enter Bladeburner Headquarters" : "Apply to Bladeburner Division";
    const combatStats: [string, number][] = [
      ["Strength", Player.skills.strength],
      ["Defense", Player.skills.defense],
      ["Dexterity", Player.skills.dexterity],
      ["Agility", Player.skills.agility],
    ];
    const missingStats = combatStats
      .map(([label, raw]): [string, number] => [label, Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0])
      .filter(([, val]) => val < 100);
    return (
      <>
        <br />
        <Button onClick={handleBladeburner}>{text}</Button>
        {!Player.bladeburner && (
          <>
            <Typography variant="body2" color="secondary" sx={{ mt: 0.75 }}>
              Requires 100 in all combat stats (Strength, Defense, Dexterity, Agility).
            </Typography>
            <Typography
              data-testid="nsa-combat-progress"
              variant="body2"
              sx={{ mt: 0.25, color: missingStats.length > 0 ? "warning.main" : "success.main" }}
            >
              {missingStats.length > 0
                ? `Missing: ${missingStats.map(([label, val]) => `${label} ${val}/100`).join(", ")}`
                : "Combat stats ready (100+ in all 4)."}
            </Typography>
          </>
        )}
      </>
    );
  }

  function renderNoodleBar(): React.ReactElement {
    function EatNoodles(): void {
      SnackbarEvents.emit("You ate some delicious noodles and feel refreshed", ToastVariant.SUCCESS, 2000);
      N00dles(); // This is the true power of the noodles.
      if (knowAboutBitverse()) {
        Player.giveExploit(Exploit.N00dles);
      }
      if (canAccessBitNodeFeature(5)) {
        Player.exp.intelligence *= 1.0000000000000002;
      }
      Player.exp.hacking *= 1.0000000000000002;
      Player.exp.strength *= 1.0000000000000002;
      Player.exp.defense *= 1.0000000000000002;
      Player.exp.agility *= 1.0000000000000002;
      Player.exp.dexterity *= 1.0000000000000002;
      Player.exp.charisma *= 1.0000000000000002;
      for (const node of Player.hacknetNodes) {
        if (node instanceof HacknetNode) {
          Player.gainMoney(node.moneyGainRatePerSecond * 0.001, "other");
        } else {
          const server = GetServer(node);
          if (!(server instanceof HacknetServer)) throw new Error(`Server ${node} is not a hacknet server.`);
          Player.hashManager.storeHashes(server.hashRate * 0.001);
        }
      }

      if (Player.bladeburner) {
        Player.bladeburner.rank += 0.00001;
      }

      if (Player.corporation) {
        Player.corporation.gainFunds(Player.corporation.revenue * 0.000001, "glitch in reality");
      }
    }

    return (
      <>
        <br />
        <Button onClick={EatNoodles}>Eat noodles</Button>
      </>
    );
  }

  function renderGrafting(): React.ReactElement {
    if (!Player.canAccessGrafting()) {
      return SpecialLocationHint(10);
    }
    return (
      <Button onClick={handleGrafting} sx={{ my: 5 }}>
        Enter the secret lab
      </Button>
    );
  }

  function handleCotMG(): void {
    const faction = Factions[FactionName.ChurchOfTheMachineGod];
    if (!Player.factions.includes(FactionName.ChurchOfTheMachineGod)) {
      joinFaction(faction);
    }
    if (
      !Player.augmentations.some((a) => a.name === AugmentationName.StaneksGift1) &&
      !Player.queuedAugmentations.some((a) => a.name === AugmentationName.StaneksGift1)
    ) {
      applyAugmentation({ name: AugmentationName.StaneksGift1, level: 1 });
    }

    Router.toPage(Page.StaneksGift);
  }

  function renderCotMG(): React.ReactElement {
    const toStanek = <Button onClick={() => Router.toPage(Page.StaneksGift)}>Open Stanek's Gift</Button>;
    // prettier-ignore
    const symbol = <Typography sx={{ lineHeight: '1em', whiteSpace: 'pre' }}>
      {"                 ``          "}<br />
      {"             -odmmNmds:      "}<br />
      {"           `hNmo:..-omNh.    "}<br />
      {"           yMd`      `hNh    "}<br />
      {"           mMd        oNm    "}<br />
      {"           oMNo      .mM/    "}<br />
      {"           `dMN+    -mM+     "}<br />
      {"            -mMNo  -mN+      "}<br />
      {"  .+-        :mMNo/mN/       "}<br />
      {":yNMd.        :NMNNN/        "}<br />
      {"-mMMMh.        /NMMh`        "}<br />
      {" .dMMMd.       /NMMMy`       "}<br />
      {"  `yMMMd.     /NNyNMMh`      "}<br />
      {"   `sMMMd.   +Nm: +NMMh.     "}<br />
      {"     oMMMm- oNm:   /NMMd.    "}<br />
      {"      +NMMmsMm-     :mMMd.   "}<br />
      {"       /NMMMm-       -mMMd.  "}<br />
      {"        /MMMm-        -mMMd. "}<br />
      {"       `sMNMMm-        .mMmo "}<br />
      {"      `sMd:hMMm.        ./.  "}<br />
      {"     `yMy` `yNMd`            "}<br />
      {"    `hMs`    oMMy            "}<br />
      {"   `hMh       sMN-           "}<br />
      {"   /MM-       .NMo           "}<br />
      {"   +MM:       :MM+           "}<br />
      {"    sNNo-.`.-omNy`           "}<br />
      {"     -smNNNNmdo-             "}<br />
      {"        `..`                 "}</Typography>
    if (Player.hasAugmentation(AugmentationName.StaneksGift3, true)) {
      return (
        <>
          <Typography>
            <i>
              Allison "Mother" Stanek: ...can ...you hear them too...? Come now, don't be shy and let me get a closer
              look at you. Yes wonderful, I see my creation has taken root without consequence or much ill effect it
              seems. Curious, just how much of a machine's soul do you house in that body?
            </i>
          </Typography>
          <br />
          {toStanek}
          <br />
          {symbol}
        </>
      );
    }
    if (Player.hasAugmentation(AugmentationName.StaneksGift2, true)) {
      return (
        <>
          <Typography>
            <i>
              Allison "Mother" Stanek: I see you've taken to my creation. So much that it could hardly be recognized as
              one of my own after your tinkering with it. I see you follow the ways of the Machine God as I do, and your
              mastery of the gift clearly demonstrates that. My hopes are climbing by the day for you.
            </i>
          </Typography>
          <br />
          {toStanek}
          <br />
          {symbol}
        </>
      );
    }
    if (Player.factions.includes(FactionName.ChurchOfTheMachineGod)) {
      return (
        <>
          <Typography>
            <i>Allison "Mother" Stanek: Welcome back my child!</i>
          </Typography>
          <br />
          {toStanek}
          <br />
          {symbol}
        </>
      );
    }

    if (!Player.canAccessCotMG()) {
      return (
        <>
          <Typography>
            A decrepit altar stands in the middle of a dilapidated church.
            <br />
            <br />A symbol is carved in the altar.
          </Typography>

          <br />
          {symbol}
          {SpecialLocationHint(13)}
        </>
      );
    }

    const installedBlockers = Player.augmentations.filter((a) => a.name !== AugmentationName.NeuroFluxGovernor).length;
    const queuedBlockers = Player.queuedAugmentations.filter(
      (a) => a.name !== AugmentationName.NeuroFluxGovernor,
    ).length;
    if (installedBlockers > 0 || queuedBlockers > 0) {
      const blockerParts: string[] = [];
      if (installedBlockers > 0) {
        blockerParts.push(`${installedBlockers} installed`);
      }
      if (queuedBlockers > 0) {
        blockerParts.push(`${queuedBlockers} queued`);
      }
      return (
        <>
          <Typography>
            <i>
              Allison "Mother" Stanek: Begone you filth! My gift must be the first modification that your body should
              have!
            </i>
          </Typography>
          <Box
            data-testid="cotmg-blocked-hint"
            sx={{ mt: 1.5, pl: 1.5, borderLeft: "2px solid", borderColor: "secondary.main" }}
          >
            <Typography variant="body2" color="secondary">
              Blocked by non-NeuroFlux Augmentations: {blockerParts.join(" and ")}.
            </Typography>
            <Typography variant="body2" color="secondary" sx={{ mt: 0.25 }}>
              Soft Reset keeps installed Augmentations — to accept Stanek&apos;s Gift, enter a new BitNode
              {knowAboutBitverse() ? " (or use b1t_flum3.exe)" : ""} and visit here before installing or queuing any
              non-NeuroFlux Augmentations.
            </Typography>
          </Box>
        </>
      );
    }

    return (
      <>
        <Typography>
          <i>
            Allison "Mother" Stanek: Welcome child, I see your body is pure. Are you ready to ascend beyond our human
            form? If you are, accept my gift.
          </i>
        </Typography>
        <Button onClick={handleCotMG}>Accept Stanek's Gift</Button>
        {symbol}
      </>
    );
  }

  function renderShadowedWalkway(): React.ReactElement {
    const price = DarknetConstants.DarkscapeNavigatorDiscountedPrice;
    function handleDarknetNavigator(): void {
      if (hasDarknetAccess()) {
        return;
      }
      if (!Number.isFinite(price) || price < 0 || !(Player.money >= price)) {
        dialogBoxCreate(`You don't have enough money to buy ${CompletedProgramName.darkscape}`);
        return;
      }
      Player.loseMoney(price, "other");
      getDarkscapeNavigator();
      dialogBoxCreate(`You bought ${CompletedProgramName.darkscape} for ${formatMoney(price)}.`);
      rerender();
    }
    const owned = hasDarknetAccess();
    const canAfford = Number.isFinite(price) && price >= 0 && Player.money >= price;
    const canBuyDarknetNavigator = canAfford && !owned;
    let disabledReason = "";
    if (owned) {
      disabledReason = `Already purchased — ${CompletedProgramName.darkscape} is installed.`;
    } else if (!canAfford) {
      const deficit = Number.isFinite(Player.money) && Number.isFinite(price) ? price - Player.money : Number.NaN;
      disabledReason =
        Number.isFinite(deficit) && deficit > 0
          ? `Not enough money (need ${formatMoney(deficit)} more).`
          : "Not enough money.";
    }
    return (
      <>
        <Typography>
          <br />
          <br />
          The city is dark and quiet. It stretches out below this decrepit walkway, a seemingly endless expanse of
          decaying concrete and rusted metal.
          <br />
          <br />
          Nearby, an ancient automat sits askew, its screen flickering with static, still covered with ads for the
          compact disks it sells for credits.
          <br />
          <br />
          On it, a faded sign reads:
          <br />
          <br />
          <i>
            Resistance, change, & freedom: powered by privacy. Darkscape Navigator is the only way to escape the
            oppression of the Great Firewall.
          </i>
        </Typography>
        <Box sx={{ mt: 2.5 }}>
          <Tooltip title={disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
            <span>
              <Button onClick={handleDarknetNavigator} disabled={!canBuyDarknetNavigator}>
                Buy {CompletedProgramName.darkscape} {owned ? " - Purchased" : `(${formatMoney(price)})`}
              </Button>
            </span>
          </Tooltip>
        </Box>
      </>
    );
  }

  let content: React.ReactElement | null = null;
  switch (props.loc.name) {
    case LocationName.NewTokyoVitaLife: {
      content = renderGrafting();
      break;
    }
    case LocationName.Sector12CityHall: {
      content = <CreateCorporation />;
      break;
    }
    case LocationName.Sector12NSA: {
      content = renderBladeburner();
      break;
    }
    case LocationName.NewTokyoNoodleBar: {
      content = renderNoodleBar();
      break;
    }
    case LocationName.ChongqingChurchOfTheMachineGod: {
      content = renderCotMG();
      break;
    }
    case LocationName.IshimaGlitch: {
      content = <RenderGlitch />;
      break;
    }
    case LocationName.NewTokyoArcade: {
      return <ArcadeRoot />;
    }
    case LocationName.Sector12CIA:
    case LocationName.NewTokyoDefComm: {
      content = (
        <>
          <br />
          <br />
          <br />
          <Button onClick={() => Router.toPage(Page.Go)}>IPvGO Subnet Takeover</Button>
        </>
      );
      break;
    }
    case LocationName.ChongqingShadowedWalkway: {
      content = renderShadowedWalkway();
      break;
    }
    case LocationName.Void: {
      return <RenderVoid />;
    }
    default:
      console.error(`Location ${props.loc.name} doesn't have any special properties`);
      return <></>;
  }

  return <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>{content}</Box>;
}
