import type { Bladeburner } from "../Bladeburner";

import React from "react";
import { Button, Typography } from "@mui/material";
import { FactionName } from "@enums";
import { BlackOpElem } from "./BlackOpElem";
import { Page, Router } from "../../ui/Router";
import { CorruptibleText } from "../../ui/React/CorruptibleText";
import { numberOfBlackOperations } from "../data/BlackOperations";
import { finishBitNode } from "../../BitNode/BitNodeUtils";
import { Player } from "@player";

interface BlackOpPageProps {
  bladeburner: Bladeburner;
}

export function BlackOpPage({ bladeburner }: BlackOpPageProps): React.ReactElement {
  const blackOperations = bladeburner.blackOperationArray.slice(0, bladeburner.numBlackOpsComplete + 1).reverse();
  const completedCount = Number.isFinite(bladeburner.numBlackOpsComplete)
    ? Math.max(0, Math.min(bladeburner.numBlackOpsComplete, numberOfBlackOperations))
    : 0;

  return (
    <>
      <Typography variant="h6" color="primary" sx={{ mb: 0.75 }}>
        Completed {completedCount} / {numberOfBlackOperations} Black Operations
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 1.5 }}>
        Black Operations are unaffected by City Chaos and Synthoid Population — your stats, Bladeburner skills,
        Augmentations, Team, Stamina, and Rank determine success.
      </Typography>
      <Typography>
        Black Operations (Black Ops) are special, one-time covert operations. Each Black Op is unlocked by completing
        the one before it.
        <br />
        <br />
        <b>
          Your ultimate goal to climb through the ranks of {FactionName.Bladeburners} is to complete all of the Black
          Ops.
        </b>
        <br />
        <br />
        Like normal operations, you may use a team for Black Ops. Failing a Black Op will incur heavy HP and rank
        losses. Black Ops success is significantly affected by combat stats. Many Ops benefit from Hacking skill.
        Unaffected by Charisma.
      </Typography>

      {bladeburner.numBlackOpsComplete >= numberOfBlackOperations && (
        <Button
          sx={{ my: 1, p: 1 }}
          onClick={() => {
            if (!Player.bladeburner || Player.bladeburner.numBlackOpsComplete < numberOfBlackOperations) {
              return;
            }
            finishBitNode();
            Router.toPage(Page.BitVerse, { flume: false, quick: false });
          }}
        >
          <CorruptibleText content="Destroy w0r1d_d43m0n" spoiler={false}></CorruptibleText>
        </Button>
      )}

      {blackOperations.map((blackOperation) => (
        <BlackOpElem key={blackOperation.name} bladeburner={bladeburner} action={blackOperation} />
      ))}
    </>
  );
}
