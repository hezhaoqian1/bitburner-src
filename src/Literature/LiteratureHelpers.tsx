import Typography from "@mui/material/Typography";
import { Literatures } from "./Literatures";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { LiteratureName } from "@enums";
import { Player } from "@player";
import React from "react";

export function showLiterature(fn: LiteratureName): void {
  const litObj = Literatures[fn];
  if (litObj == null) {
    return;
  }
  let newRumorCount = 0;
  for (const factionName of litObj.factionRumors) {
    const beforeSize = Player.factionRumors.size;
    Player.receiveRumor(factionName);
    if (Player.factionRumors.size > beforeSize) {
      newRumorCount++;
    }
  }
  const txt = (
    <>
      <i>{litObj.title}</i>
      <br />
      <br />
      {litObj.text}
      <Typography variant="body2" color="secondary" sx={{ mt: 1.5 }}>
        File: <code>{litObj.filename}</code> &middot; Re-read on this server with <code>cat {litObj.filename}</code>.
      </Typography>
      {newRumorCount > 0 && (
        <Typography variant="body2" sx={{ color: "success.main", mt: 0.5 }}>
          {newRumorCount === 1
            ? "New faction rumor recorded — open Factions in the sidebar to view rumored factions."
            : `${newRumorCount} new faction rumors recorded — open Factions in the sidebar to view rumored factions.`}
        </Typography>
      )}
    </>
  );
  dialogBoxCreate(txt);
}
