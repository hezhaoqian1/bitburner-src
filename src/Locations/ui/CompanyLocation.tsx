/**
 * React Subcomponent for displaying a location's UI, when that location is a company
 *
 * This subcomponent renders all of the buttons for applying to jobs at a company
 */
import React, { useEffect, useState } from "react";
import { Paper, Box, Tooltip, Button, Typography } from "@mui/material";

import { Locations } from "../Locations";
import { CompanyName } from "@enums";

import { Companies } from "../../Company/Companies";
import type { CompanyPosition } from "../../Company/CompanyPosition";
import { CompanyPositions } from "../../Company/CompanyPositions";
import { getNextOfferedCompanyPosition } from "../../Company/GetNextCompanyPosition";
import { CONSTANTS } from "../../Constants";
import { Factions } from "../../Faction/Factions";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { isBackdoorInstalled, isBackdoorInstalledInCompanyServer } from "../../Server/ServerHelpers";

import { Reputation } from "../../ui/React/Reputation";
import { Favor } from "../../ui/React/Favor";
import { formatReputation } from "../../ui/formatNumber";
import { Page, Router } from "../../ui/Router";
import { Player } from "@player";
import { QuitJobModal } from "../../Company/ui/QuitJobModal";
import { CompanyWork } from "../../Work/CompanyWork";
import { useCycleRerender } from "../../ui/React/hooks";
import { calculateEffectiveRequiredReputation, companyNameAsLocationName } from "../../Company/utils";
import { JobSummary } from "../../Company/ui/JobSummary";
import { StatsTable } from "../../ui/React/StatsTable";
import { JobListings } from "../../Company/ui/JobListings";
import { addRepToFavor } from "../../Faction/formulas/favor";
import { getJobRequirements } from "../../Company/GetJobRequirements";
import { Settings } from "../../Settings/Settings";

interface IProps {
  companyName: CompanyName;
  embedded?: boolean;
}

export function CompanyLocation(props: IProps): React.ReactElement {
  const embedded = props.embedded ?? false;
  const [quitOpen, setQuitOpen] = useState(false);
  const rerender = useCycleRerender();

  /**
   * We'll keep a reference to the Company that this component is being rendered for,
   * so we don't have to look it up every time
   */
  const company = Companies[props.companyName];
  if (company == null)
    throw new Error(`CompanyLocation component constructed with invalid company: ${props.companyName}`);

  /** Reference to the Location that this component is being rendered for */
  const location = Locations[props.companyName];
  if (location == null) {
    throw new Error(`CompanyLocation component constructed with invalid location: ${props.companyName}`);
  }

  /** Name of company position that player holds, if applicable */
  const jobTitle = Player.jobs[props.companyName] ? Player.jobs[props.companyName] : null;

  /**
   * CompanyPosition object for the job that the player holds at this company, if applicable
   */
  const currentPosition = jobTitle ? CompanyPositions[jobTitle] : null;

  useEffect(() => {
    if (Router.page() === Page.Location) {
      Player.gotoLocation(companyNameAsLocationName(props.companyName));
    }
  }, [props.companyName]);

  function startInfiltration(e: React.MouseEvent<HTMLElement>): void {
    if (!e.isTrusted) {
      return;
    }

    Player.initInfiltration(location);
    Router.toPage(Page.Infiltration);
  }

  function work(e: React.MouseEvent<HTMLElement>): void {
    if (!e.isTrusted) {
      return;
    }

    if (currentPosition) {
      Player.startWork(
        new CompanyWork({
          singularity: false,
          companyName: props.companyName,
        }),
      );
      Player.startFocusing();
      Router.toPage(Page.Work);
    }
  }

  const isEmployedHere = currentPosition != null;
  const qualifiesForAnyPosition =
    !isEmployedHere && company.companyPositions.size > 0
      ? [...company.companyPositions].some((posName) => {
          const pos = CompanyPositions[posName];
          return pos !== undefined && Player.isQualified(company, pos);
        })
      : true;

  const immediateNextPosition: CompanyPosition | null = getNextOfferedCompanyPosition(company, currentPosition);
  const isQualifiedForNextPosition =
    immediateNextPosition !== null && Player.isQualified(company, immediateNextPosition);
  let targetPromotionPosition: CompanyPosition | null = immediateNextPosition;
  if (isQualifiedForNextPosition && immediateNextPosition !== null) {
    let promoted: CompanyPosition = immediateNextPosition;
    const visited = new Set([promoted.name]);
    let candidate = getNextOfferedCompanyPosition(company, promoted);
    while (candidate !== null && !visited.has(candidate.name)) {
      if (!Player.isQualified(company, candidate)) break;
      visited.add(candidate.name);
      promoted = candidate;
      candidate = getNextOfferedCompanyPosition(company, promoted);
    }
    targetPromotionPosition = promoted;
  }
  const unmetPromotionReqs =
    immediateNextPosition !== null && !isQualifiedForNextPosition
      ? getJobRequirements(company, immediateNextPosition).filter((req) => !req.isSatisfied(Player))
      : [];

  const serverBackdoored = isBackdoorInstalledInCompanyServer(company.name);
  const relatedFaction = company.relatedFaction ? Factions[company.relatedFaction] : null;
  const baseCorpFactionRep = CONSTANTS.CorpFactionRepRequirement;
  const effectiveCorpFactionRep = calculateEffectiveRequiredReputation(company.name, baseCorpFactionRep);
  const backdooredCorpFactionRep = baseCorpFactionRep * CONSTANTS.CompanyRequiredReputationMultiplier;
  const safeCompanyRep =
    Number.isFinite(company.playerReputation) && company.playerReputation > 0 ? company.playerReputation : 0;
  const corpFactionRepRemaining = Math.max(0, effectiveCorpFactionRep - safeCompanyRep);
  const fulcrumSecretServer =
    company.name === CompanyName.FulcrumTechnologies ? GetServer(SpecialServers.FulcrumSecretTechnologies) : null;
  const needsFulcrumSecretBackdoor =
    company.name === CompanyName.FulcrumTechnologies &&
    !(fulcrumSecretServer !== null && isBackdoorInstalled(fulcrumSecretServer));

  const infiltrationFloors = location.infiltrationData?.maxClearanceLevel;
  const infiltrationTooltip =
    "Real-time keyboard minigame gauntlet" +
    (infiltrationFloors ? ` (${infiltrationFloors} floors)` : "") +
    ". Opens a safe briefing screen first — win Cash or Faction Reputation for any joined faction that offers work.";

  return (
    <>
      <Box
        sx={{
          display: "grid",
          width: embedded ? "100%" : "fit-content",
          minWidth: embedded ? 0 : "25em",
          pr: embedded ? 0 : { md: "180px" },
        }}
      >
        {serverBackdoored && (
          <Typography variant="body2" sx={{ color: "success.main", mt: 1 }}>
            25% backdoor reputation discount active
          </Typography>
        )}
        {isEmployedHere && (
          <Paper sx={{ p: "0.5em 1em", mt: 2, mb: 2 }}>
            <JobSummary company={company} position={currentPosition} />
            <StatsTable
              wide
              rows={[
                [
                  <Tooltip
                    key="repLabel"
                    title={
                      <>
                        You will have <Favor favor={addRepToFavor(company.favor, company.playerReputation)} /> company
                        favor upon resetting after installing Augmentations
                      </>
                    }
                  >
                    <Typography>Total reputation:</Typography>
                  </Tooltip>,
                  <Reputation key="rep" reputation={company.playerReputation} />,
                ],
                [
                  <Tooltip
                    key="favorLabel"
                    title={
                      <>
                        Company favor increases the rate at which you earn reputation for this company by 1% per favor.
                        Company favor is gained whenever you reset after installing Augmentations. The amount of favor
                        you gain depends on how much reputation you have with the company.
                      </>
                    }
                  >
                    <Typography>Company favor:</Typography>
                  </Tooltip>,
                  <Favor key="favor" favor={company.favor} />,
                ],
              ]}
            />
            <Typography variant="body2" color="secondary" sx={{ mt: 1, maxWidth: "48ch" }}>
              Reputation unlocks promotions (apply again once qualified) and becomes permanent Company Favor after
              resets.{company.relatedFaction ? " High reputation here can also earn a faction invitation." : ""}
            </Typography>
            {relatedFaction &&
              (relatedFaction.isMember ? (
                <Typography variant="body2" sx={{ color: "success.main", mt: 0.75, maxWidth: "48ch" }}>
                  Member of {relatedFaction.name}
                </Typography>
              ) : relatedFaction.isBanned ? (
                <Typography variant="body2" sx={{ color: "warning.main", mt: 0.75, maxWidth: "48ch" }}>
                  Related corporation faction is unavailable this run.
                </Typography>
              ) : relatedFaction.alreadyInvited ? (
                <Typography variant="body2" sx={{ color: "success.main", mt: 0.75, maxWidth: "48ch" }}>
                  Faction invitation received — check Factions to join!
                </Typography>
              ) : (
                <Box sx={{ mt: 0.75, maxWidth: "48ch" }}>
                  <Typography variant="body2" color="secondary">
                    {serverBackdoored
                      ? `Faction invitation at ${formatReputation(
                          effectiveCorpFactionRep,
                        )} rep (25% backdoor discount active)`
                      : `Faction invitation at ${formatReputation(effectiveCorpFactionRep)} rep (${formatReputation(
                          backdooredCorpFactionRep,
                        )} with server backdoor)`}
                  </Typography>
                  {corpFactionRepRemaining <= 0 ? (
                    <Typography
                      variant="body2"
                      sx={{ color: needsFulcrumSecretBackdoor ? "warning.main" : "success.main" }}
                    >
                      {needsFulcrumSecretBackdoor
                        ? "Reputation requirement met — also requires backdooring Fulcrum's hidden company server."
                        : "Reputation requirement met — invitation pending!"}
                    </Typography>
                  ) : (
                    <Typography variant="body2" color="secondary">
                      Current: {formatReputation(safeCompanyRep)} / {formatReputation(effectiveCorpFactionRep)} —{" "}
                      {formatReputation(corpFactionRepRemaining)} remaining
                    </Typography>
                  )}
                </Box>
              ))}
            {targetPromotionPosition !== null &&
              (isQualifiedForNextPosition ? (
                <Typography variant="body2" sx={{ color: Settings.theme.success, mt: 1 }}>
                  Promotion ready: <b>{targetPromotionPosition.name}</b> — click Promote below (promotions are not
                  automatic).
                </Typography>
              ) : (
                <Typography variant="body2" color="secondary" sx={{ mt: 1, maxWidth: "48ch" }}>
                  Next promotion (<b>{targetPromotionPosition.name}</b>) needs:{" "}
                  {unmetPromotionReqs.map((r) => r.toString()).join(", ")}.
                </Typography>
              ))}
          </Paper>
        )}

        {isEmployedHere && (
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
            <Button onClick={work}>Work</Button>
            <Button onClick={() => setQuitOpen(true)}>Quit</Button>
            <QuitJobModal
              companyName={props.companyName}
              company={company}
              onQuit={rerender}
              open={quitOpen}
              onClose={() => setQuitOpen(false)}
            />
          </Box>
        )}

        {!isEmployedHere && company.companyPositions.size > 0 && !qualifiesForAnyPosition && (
          <Typography variant="body2" sx={{ color: "warning.main", mt: 1, mb: 1, maxWidth: "56ch" }}>
            You don&apos;t meet the stat requirements for any role at {company.name} yet. Hover a job below to see its
            requirements, or start at Joe&apos;s Guns / FoodNStuff (no skill requirements).
          </Typography>
        )}

        {company.companyPositions.size > 0 && <JobListings company={company} currentPosition={currentPosition} />}

        {location.infiltrationData != null && (
          <Tooltip title={<Typography variant="body2">{infiltrationTooltip}</Typography>}>
            <Button onClick={startInfiltration}>Infiltrate Company</Button>
          </Tooltip>
        )}
      </Box>
    </>
  );
}
