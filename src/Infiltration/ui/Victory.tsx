import React, { useRef, useState } from "react";
import { Box, Button, MenuItem, Paper, Select, SelectChangeEvent, Tooltip, Typography } from "@mui/material";

import { Player } from "@player";
import { FactionName } from "@enums";

import type { Infiltration } from "../Infiltration";
import type { VictoryModel } from "../model/VictoryModel";
import { inviteToFaction } from "../../Faction/FactionHelpers";
import { Factions } from "../../Faction/Factions";
import { Modal } from "../../ui/React/Modal";
import { Money } from "../../ui/React/Money";
import { Reputation } from "../../ui/React/Reputation";
import { formatNumberNoSuffix } from "../../ui/formatNumber";
import {
  calculateInfiltratorsRepReward,
  calculateSellInformationCashReward,
  calculateTradeInformationRepReward,
} from "../formulas/victory";
import { getEnumHelper } from "../../utils/EnumHelper";
import { isFactionWork } from "../../Work/FactionWork";
import { calculateReward, decreaseMarketDemandMultiplier } from "../formulas/game";

interface IProps {
  state: Infiltration;
  stage: VictoryModel;
}

// Use a module-scope variable to save the faction choice.
let defaultFactionChoice: FactionName | "none" = "none";

export function Victory({ state }: IProps): React.ReactElement {
  const workFactions = Player.factions.filter((f) => Factions[f]?.getInfo().offersWork());
  /**
   * Use the working faction as the default choice in 2 cases:
   * - The player has not chosen a faction.
   * - The current default choice is not in the eligible work-offering faction list (e.g. after prestige or non-work faction).
   */
  if (defaultFactionChoice === "none" || !workFactions.includes(defaultFactionChoice)) {
    const currentWorkFaction = isFactionWork(Player.currentWork) ? Player.currentWork.factionName : null;
    defaultFactionChoice =
      currentWorkFaction !== null && workFactions.includes(currentWorkFaction) ? currentWorkFaction : "none";
  }
  const [factionName, setFactionName] = useState<string>(defaultFactionChoice);
  const safeFactionName: FactionName | "none" = workFactions.find((f) => f === factionName) ?? "none";
  const claimedRef = useRef(false);
  const [claimed, setClaimed] = useState(false);
  const [confirmQuitOpen, setConfirmQuitOpen] = useState(false);

  function claimOnce(): boolean {
    if (claimedRef.current) {
      return false;
    }
    claimedRef.current = true;
    setClaimed(true);
    return true;
  }

  function finishInfiltration(): void {
    handleInfiltrators();
    decreaseMarketDemandMultiplier(state.gameStartTimestamp, state.maxLevel);
    state.cancel();
  }

  function quitInfiltration(): void {
    if (!claimOnce()) {
      return;
    }
    setConfirmQuitOpen(false);
    finishInfiltration();
  }

  const soa = Factions[FactionName.ShadowsOfAnarchy];
  const reward = calculateReward(state.startingSecurityLevel);
  const repGain = calculateTradeInformationRepReward(
    reward,
    state.maxLevel,
    state.startingSecurityLevel,
    state.gameStartTimestamp,
  );
  const moneyGain = calculateSellInformationCashReward(
    reward,
    state.maxLevel,
    state.startingSecurityLevel,
    state.gameStartTimestamp,
  );
  const infiltrationRepGain = calculateInfiltratorsRepReward(
    soa,
    state.maxLevel,
    state.startingSecurityLevel,
    state.gameStartTimestamp,
  );

  const isMemberOfInfiltrators = Player.factions.includes(FactionName.ShadowsOfAnarchy);

  function sell(): void {
    if (!claimOnce()) {
      return;
    }
    Player.gainMoney(moneyGain, "infiltration");
    finishInfiltration();
  }

  function trade(): void {
    if (!getEnumHelper("FactionName").isMember(safeFactionName) || !workFactions.includes(safeFactionName)) {
      return;
    }
    if (!claimOnce()) {
      return;
    }
    Factions[safeFactionName].playerReputation += repGain;
    defaultFactionChoice = safeFactionName;
    finishInfiltration();
  }

  function changeDropdown(event: SelectChangeEvent): void {
    setFactionName(event.target.value);
  }

  function handleInfiltrators(): void {
    inviteToFaction(Factions[FactionName.ShadowsOfAnarchy]);
    if (isMemberOfInfiltrators) {
      soa.playerReputation += infiltrationRepGain;
    }
  }

  const hasWorkFactions = workFactions.length > 0;
  let tradeDisabledTooltip = "";
  if (!hasWorkFactions) {
    tradeDisabledTooltip = "Join a faction that offers work first to trade intel for reputation.";
  } else if (safeFactionName === "none") {
    tradeDisabledTooltip = "Select a faction from the dropdown to trade intel for reputation.";
  }

  return (
    <Paper sx={{ p: 1, textAlign: "center", display: "flex", alignItems: "center", flexDirection: "column" }}>
      <Typography variant="h4">Infiltration successful!</Typography>
      <Typography variant="h5" color="primary" width="75%">
        You{" "}
        {isMemberOfInfiltrators ? (
          <>
            have gained {formatNumberNoSuffix(infiltrationRepGain, 2)} rep for {FactionName.ShadowsOfAnarchy} and{" "}
          </>
        ) : (
          <></>
        )}
        can trade the confidential information you found for money or reputation.
      </Typography>
      <Box sx={{ width: "fit-content" }}>
        <Box sx={{ width: "100%" }}>
          <Select value={safeFactionName} onChange={changeDropdown} sx={{ mr: 1 }}>
            {(defaultFactionChoice === "none" || safeFactionName === "none") && (
              <MenuItem key={"none"} value={"none"}>
                {"none"}
              </MenuItem>
            )}
            {workFactions.map((f) => (
              <MenuItem key={f} value={f}>
                {f}
              </MenuItem>
            ))}
          </Select>
          <Tooltip title={tradeDisabledTooltip ? <Typography>{tradeDisabledTooltip}</Typography> : ""}>
            <span>
              <Button disabled={claimed || safeFactionName === "none"} onClick={trade}>
                Trade for&nbsp;
                <Reputation reputation={repGain} />
                &nbsp;reputation
              </Button>
            </span>
          </Tooltip>
        </Box>
        {!hasWorkFactions && (
          <Typography variant="body2" color="secondary" sx={{ mt: 0.75, mb: 0.5 }}>
            Join a faction first to trade intel for reputation, or sell for cash below.
          </Typography>
        )}
        <Button disabled={claimed} onClick={sell} sx={{ width: "100%" }}>
          Sell for&nbsp;
          <Money money={moneyGain} />
        </Button>
      </Box>
      <Tooltip title={<Typography>Leave without claiming cash or reputation (still lowers market demand).</Typography>}>
        <span style={{ width: "100%" }}>
          <Button
            color="warning"
            disabled={claimed}
            onClick={() => {
              if (!claimedRef.current) {
                setConfirmQuitOpen(true);
              }
            }}
            sx={{ width: "100%", mt: 1 }}
          >
            Quit
          </Button>
        </span>
      </Tooltip>
      <Modal open={confirmQuitOpen && !claimed} onClose={() => setConfirmQuitOpen(false)}>
        <Typography variant="h6">Leave Without Claiming Reward?</Typography>
        <Typography sx={{ my: 1 }}>
          You have not claimed your cash or faction reputation reward yet. Quitting now forfeits this reward and still
          lowers market demand.
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
          <Button color="warning" onClick={quitInfiltration}>
            Forfeit &amp; Quit
          </Button>
          <Button onClick={() => setConfirmQuitOpen(false)}>Cancel</Button>
        </Box>
      </Modal>
    </Paper>
  );
}
