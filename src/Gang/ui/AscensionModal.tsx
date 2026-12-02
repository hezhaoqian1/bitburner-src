import React, { useEffect } from "react";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

import { GangMember } from "../GangMember";
import { formatNumberNoSuffix, formatPreciseMultiplier, formatRespect } from "../../ui/formatNumber";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { Modal } from "../../ui/React/Modal";
import { useGang } from "./Context";
import { useRerender } from "../../ui/React/hooks";
import { Player } from "@player";

type AscensionModalProps = {
  open: boolean;
  onClose: () => void;
  member: GangMember;
  onAscend: () => void;
};

/**
 * React Component for the content of the popup before the player confirms the
 * ascension of a gang member.
 */
export function AscensionModal({ open, onClose, member, onAscend }: AscensionModalProps): React.ReactElement {
  const gang = useGang();
  useRerender(1000);

  //Cleanup if modal is closed for other reasons, ie. ns.gang.ascendMember()
  useEffect(() => onClose, [onClose]);

  function confirm(): void {
    onAscend();
    const res = gang.ascendMember(member);
    dialogBoxCreate(
      <>
        {member.name} ascended!
        <br />
        {res.respect > 0 && (
          <div>
            <br />
            Your gang, {Player.gang?.facName}, lost {formatRespect(res.respect)} respect.
            <br />
          </div>
        )}
        <br />
        {member.name} gained the following stat multipliers for ascending:
        <br />
        <br />
        Hacking: x{formatPreciseMultiplier(res.hack)}
        <br />
        Strength: x{formatPreciseMultiplier(res.str)}
        <br />
        Defense: x{formatPreciseMultiplier(res.def)}
        <br />
        Dexterity: x{formatPreciseMultiplier(res.dex)}
        <br />
        Agility: x{formatPreciseMultiplier(res.agi)}
        <br />
        Charisma: x{formatPreciseMultiplier(res.cha)}
        <br />
      </>,
    );
    onClose();
  }

  // const ascendBenefits = props.member.getAscensionResults();
  const preAscend = member.getCurrentAscensionMults();
  const postAscend = member.getAscensionMultsAfterAscend();

  const safeRespect = Number.isFinite(gang.respect) && gang.respect > 1 ? gang.respect : 1;
  const safeEarnedRespect =
    Number.isFinite(member.earnedRespect) && member.earnedRespect > 0 ? member.earnedRespect : 0;
  const postRespect = Math.max(1, safeRespect - safeEarnedRespect);
  const actualRespectLost = Math.max(0, safeRespect - postRespect);
  const safeWanted = Number.isFinite(gang.wanted) && gang.wanted > 0 ? gang.wanted : 1;
  const postWantedPenaltyPct =
    actualRespectLost > 0 ? Math.max(0, Math.min(100, (1 - postRespect / (postRespect + safeWanted)) * 100)) : null;
  const largeRespectLoss = actualRespectLost > 0 && actualRespectLost >= 0.25 * safeRespect;

  return (
    <Modal open={open} onClose={onClose}>
      <Typography component="div">
        Are you sure you want to ascend this member? Their stats will reset back to 1.
        <br />
        Non-Augmentation Equipment (Weapons, Armor, Vehicles, Rootkits) is lost on Ascension, while{" "}
        <b>Gang Augmentations persist</b>.
        <br />
        {safeEarnedRespect > 0 && (
          <div>
            <br />
            Furthermore, your gang will lose {formatRespect(safeEarnedRespect)} respect (post-ascend Respect:{" "}
            {formatRespect(postRespect)}
            {postWantedPenaltyPct !== null
              ? `; post-ascend Wanted Penalty: -${formatNumberNoSuffix(postWantedPenaltyPct, 2)}%`
              : ""}
            ).
            {largeRespectLoss && (
              <Typography variant="body2" sx={{ color: "warning.main", mt: 0.75 }}>
                Warning: Ascending this member removes a large share of your Gang&apos;s Respect and will increase
                Wanted Penalty!
              </Typography>
            )}
            <br />
          </div>
        )}
        <br />
        In return, {member.name} will gain the following permanent boost to stat multipliers:
        <br />
        <br />
        Hacking: x{formatPreciseMultiplier(preAscend.hack)} =&gt; x{formatPreciseMultiplier(postAscend.hack)}
        <br />
        Strength: x{formatPreciseMultiplier(preAscend.str)} =&gt; x{formatPreciseMultiplier(postAscend.str)}
        <br />
        Defense: x{formatPreciseMultiplier(preAscend.def)} =&gt; x{formatPreciseMultiplier(postAscend.def)}
        <br />
        Dexterity: x{formatPreciseMultiplier(preAscend.dex)} =&gt; x{formatPreciseMultiplier(postAscend.dex)}
        <br />
        Agility: x{formatPreciseMultiplier(preAscend.agi)} =&gt; x{formatPreciseMultiplier(postAscend.agi)}
        <br />
        Charisma: x{formatPreciseMultiplier(preAscend.cha)} =&gt; x{formatPreciseMultiplier(postAscend.cha)}
        <br />
        <br />
      </Typography>
      <Button onClick={confirm}>Ascend</Button>
      <Button onClick={onClose}>Cancel</Button>
    </Modal>
  );
}
