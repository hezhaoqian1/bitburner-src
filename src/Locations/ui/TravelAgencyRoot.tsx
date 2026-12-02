/**
 * React Subcomponent for displaying a location's UI, when that location is a Travel Agency
 *
 * TThis subcomponent renders all of the buttons for traveling to different cities
 */
import React, { useState } from "react";

import { AugmentationName, CityName, FactionName } from "@enums";
import { TravelConfirmationModal } from "./TravelConfirmationModal";

import { Augmentations } from "../../Augmentation/Augmentations";
import { getAugCost } from "../../Augmentation/AugmentationHelpers";
import { CONSTANTS } from "../../Constants";
import { Player } from "@player";
import {
  getFactionAugmentationGuidance,
  getFactionJoinProgress,
  isFactionInfoRevealed,
} from "../../Faction/factionGuidance";
import { getFactionAugmentationsFiltered } from "../../Faction/FactionHelpers";
import { Factions } from "../../Faction/Factions";
import { Page, Router } from "../../ui/Router";
import { Settings } from "../../Settings/Settings";
import { formatMoney } from "../../ui/formatNumber";

import { Money } from "../../ui/React/Money";
import { WorldMap } from "../../ui/React/WorldMap";
import { dialogBoxCreate } from "../../ui/React/DialogBox";

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import { useRerender } from "../../ui/React/hooks";

const CITY_MAP_LEGEND: readonly { symbol: string; name: CityName; factionName: FactionName }[] = [
  { symbol: "S", name: CityName.Sector12, factionName: FactionName.Sector12 },
  { symbol: "A", name: CityName.Aevum, factionName: FactionName.Aevum },
  { symbol: "V", name: CityName.Volhaven, factionName: FactionName.Volhaven },
  { symbol: "C", name: CityName.Chongqing, factionName: FactionName.Chongqing },
  { symbol: "N", name: CityName.NewTokyo, factionName: FactionName.NewTokyo },
  { symbol: "I", name: CityName.Ishima, factionName: FactionName.Ishima },
];

function isCityFactionBanned(city: CityName): boolean {
  const faction = Object.values(Factions).find((f) => f.name === (city as string));
  return Boolean(faction?.isBanned);
}

function travel(to: CityName): void {
  if (!Player.travel(to)) {
    return;
  }
  if (!Settings.SuppressTravelConfirmation) {
    dialogBoxCreate(`You are now in ${to}!`);
  }
  Router.toPage(Page.City);
}

export function TravelAgencyRoot(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState(CityName.Sector12);
  useRerender(1000);

  const canAffordTicket = Player.canAfford(CONSTANTS.TravelCost);
  const ticketCostLabel = formatMoney(CONSTANTS.TravelCost);
  const ownedOrQueuedAugs = new Set<AugmentationName>();
  for (const aug of Player.augmentations) {
    ownedOrQueuedAugs.add(aug.name);
  }
  for (const aug of Player.queuedAugmentations) {
    ownedOrQueuedAugs.add(aug.name);
  }

  function startTravel(city: CityName): void {
    if (!Player.canAfford(CONSTANTS.TravelCost)) {
      return;
    }
    if (Settings.SuppressTravelConfirmation) {
      travel(city);
      return;
    }
    setOpen(true);
    setDestination(city);
  }

  return (
    <Box sx={{ pr: { md: "200px" }, mb: 4 }}>
      <Typography variant="h4">Travel Agency</Typography>
      <Box mx={2}>
        <Typography>
          From {Player.city}, you can travel to any other city! A ticket costs{" "}
          <Money money={CONSTANTS.TravelCost} forPurchase={true} />.
        </Typography>
        <Typography variant="body2" color="secondary" sx={{ mt: 0.75, mb: 0.5, maxWidth: "75ch" }}>
          Each city has its own Companies, Tech Vendors, training locations, and City Faction. Visiting any city has no
          penalty, but joining a City Faction locks out rival City Factions until your next Augmentation install:
        </Typography>
        <Typography variant="body2" sx={{ mb: 1, maxWidth: "75ch", color: "warning.main" }}>
          Compatible groups: &#123;Sector-12, Aevum&#125; vs &#123;Chongqing, New Tokyo, Ishima&#125; vs
          &#123;Volhaven&#125;.
        </Typography>
        {Settings.DisableASCIIArt ? (
          <>
            {Object.values(CityName)
              .filter((city: string) => city != Player.city)
              .map((city: string) => {
                const match = Object.entries(CityName).find((entry) => entry[1] === city);
                if (match === undefined) throw new Error(`could not find key for city '${city}'`);
                const destCity = city as CityName;
                const banned = isCityFactionBanned(destCity);
                const disabledReason = !canAffordTicket ? `Not enough money (${ticketCostLabel} required).` : "";
                return (
                  <React.Fragment key={city}>
                    <Tooltip title={disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
                      <span>
                        <Button disabled={!canAffordTicket} onClick={() => startTravel(destCity)} sx={{ m: 1 }}>
                          <Typography>
                            Travel to {city}
                            {banned ? " (City Faction unavailable this run)" : ""}
                          </Typography>
                        </Button>
                      </span>
                    </Tooltip>
                    <br />
                  </React.Fragment>
                );
              })}
          </>
        ) : (
          <>
            <WorldMap
              currentCity={Player.city}
              onTravel={(city: CityName) => startTravel(city)}
              canAfford={canAffordTicket}
              ticketCostLabel={ticketCostLabel}
            />
            <Typography variant="body2" color="secondary" sx={{ mt: 1, maxWidth: "75ch" }}>
              Cities:{" "}
              {CITY_MAP_LEGEND.map((entry, idx) => (
                <React.Fragment key={entry.name}>
                  {idx > 0 ? " · " : ""}
                  <strong>{entry.symbol}</strong> {entry.name}
                  {entry.name === Player.city ? " (here)" : ""}
                </React.Fragment>
              ))}
            </Typography>
          </>
        )}

        <Box sx={{ mt: 2 }}>
          <Typography variant="h6" color="primary">
            City Faction Status (This Run)
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
            Rival city groups only lock each other out for this reset — installing Augmentations clears all City Faction
            lockouts so you can join a different group next run.
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" },
              gap: 1,
            }}
          >
            {CITY_MAP_LEGEND.map(({ name: city, factionName }) => {
              const faction = Factions[factionName];
              const isHere = city === Player.city;
              const revealed = faction != null && isFactionInfoRevealed(faction);
              const guidance =
                revealed && faction
                  ? getFactionAugmentationGuidance({
                      factionName: faction.name,
                      availableAugs: getFactionAugmentationsFiltered(faction),
                      augmentations: Augmentations,
                      getRepCost: (aug) => getAugCost(aug).repCost,
                      ownedOrQueuedAugs,
                    })
                  : null;
              const joinProgress =
                revealed && faction && !faction.isMember && !faction.alreadyInvited && !faction.isBanned
                  ? getFactionJoinProgress(faction.getInfo().inviteReqs, Player)
                  : null;
              const augSummary =
                guidance === null
                  ? null
                  : guidance.unownedCount === 0
                  ? "All unique augs owned"
                  : `${guidance.unownedCount} unowned ${guidance.unownedCount === 1 ? "aug" : "augs"}${
                      guidance.exclusiveCount > 0 ? ` (${guidance.exclusiveCount} exclusive)` : ""
                    }`;

              return (
                <Paper key={city} sx={{ p: 1 }}>
                  <Typography variant="subtitle2" color="primary">
                    {city}
                    {isHere ? " (here)" : ""}
                  </Typography>
                  {faction?.isMember ? (
                    <>
                      <Typography variant="body2" sx={{ color: "success.main" }}>
                        Joined{augSummary ? ` · ${augSummary}` : ""}
                      </Typography>
                      {guidance && guidance.focusTags.length > 0 && (
                        <Typography variant="body2" color="secondary">
                          Focus: {guidance.focusTags.join(" · ")}
                        </Typography>
                      )}
                    </>
                  ) : faction?.alreadyInvited ? (
                    <>
                      <Typography variant="body2" sx={{ color: "info.main" }}>
                        Invited{augSummary ? ` · ${augSummary}` : ""}
                      </Typography>
                      {guidance && guidance.focusTags.length > 0 && (
                        <Typography variant="body2" color="secondary">
                          Focus: {guidance.focusTags.join(" · ")}
                        </Typography>
                      )}
                    </>
                  ) : faction?.isBanned ? (
                    <Typography variant="body2" sx={{ color: "warning.main" }}>
                      Locked out this run
                    </Typography>
                  ) : revealed ? (
                    <>
                      <Typography variant="body2" color="secondary">
                        Available{augSummary ? ` · ${augSummary}` : ""}
                      </Typography>
                      {guidance && guidance.focusTags.length > 0 && (
                        <Typography variant="body2" color="secondary">
                          Focus: {guidance.focusTags.join(" · ")}
                        </Typography>
                      )}
                      {joinProgress && joinProgress.totalCount > 0 && (
                        <Typography
                          variant="body2"
                          sx={{
                            color: joinProgress.allMet ? "success.main" : Settings.theme.secondary,
                            whiteSpace: "normal",
                            overflowWrap: "break-word",
                          }}
                        >
                          {joinProgress.allMet
                            ? "Join requirements met — invitation pending!"
                            : `Needs: ${joinProgress.missingLabels.join(", ")}`}
                        </Typography>
                      )}
                    </>
                  ) : (
                    <Typography variant="body2" color="secondary">
                      Available (unexplored)
                    </Typography>
                  )}
                </Paper>
              );
            })}
          </Box>
        </Box>
      </Box>
      <TravelConfirmationModal
        city={destination}
        cityFactionBanned={isCityFactionBanned(destination)}
        travel={() => travel(destination)}
        open={open}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}
