import React, { useEffect, useRef, useState } from "react";

import { TextField } from "@mui/material";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import InfoIcon from "@mui/icons-material/Info";

import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import {
  calculateCurrentShareBonus,
  calculateShareBonusWithAdditionalThreads,
  completePendingUIShareJob,
  registerPendingUIShareJob,
  ShareBonusTime,
  startSharing,
} from "../../NetworkShare/Share";
import { formatRam, formatNumber } from "../../ui/formatNumber";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { roundToTwo } from "../../utils/helpers/roundToTwo";

export function ShareOption({ rerender }: { rerender: () => void }): React.ReactElement {
  const [ram, setRam] = useState<number>(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const rawHome = GetServer(SpecialServers.Home);
  if (!(rawHome instanceof Server)) {
    return <></>;
  }
  const home = rawHome;
  const rawFreeRam = home.maxRam - home.ramUsed;
  const freeRAM = Number.isFinite(rawFreeRam) && rawFreeRam > 0 ? rawFreeRam : 0;
  const maxShareableRam = Math.floor(freeRAM / 4) * 4;
  const threads = Math.floor(ram / 4);
  const ramUsage = roundToTwo(4 * threads);
  const currentBonus = calculateCurrentShareBonus();
  const previewBonus = calculateShareBonusWithAdditionalThreads(threads, home.cpuCores);
  const canShare = threads > 0 && ramUsage <= freeRAM + 0.001;
  const shareDisabledReason =
    maxShareableRam < 4
      ? "Not enough free RAM on your home computer (need at least 4 GB free)."
      : threads <= 0
      ? "Enter at least 4 GB of free RAM to share (rounded down to multiples of 4 GB)."
      : "Not enough free RAM on your home computer.";

  const formatShareBonus = (bonus: number): string => {
    const safeBonus = Number.isFinite(bonus) && bonus >= 1 ? bonus : 1;
    const pct = Math.max(0, (safeBonus - 1) * 100);
    return `x${formatNumber(safeBonus, 2)} (+${formatNumber(pct, 1)}%)`;
  };

  function onShare(): void {
    if (threads === 0) {
      return;
    }
    if (!Number.isFinite(threads) || threads < 0) {
      dialogBoxCreate("Invalid RAM amount.");
      return;
    }
    const currentFreeRAM = home.maxRam - home.ramUsed;
    if (ramUsage > currentFreeRAM + 0.001) {
      dialogBoxCreate("Not enough RAM.");
      return;
    }

    home.updateRamUsed(roundToTwo(home.ramUsed + ramUsage));
    const end = startSharing(threads, home.cpuCores);
    let finished = false;
    const finishSharing = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      end();
    };
    const jobId = window.setTimeout(() => {
      finishSharing();
      if (completePendingUIShareJob(jobId)) {
        home.updateRamUsed(roundToTwo(home.ramUsed - ramUsage));
      }
      if (mountedRef.current) {
        rerender();
      }
    }, ShareBonusTime);
    registerPendingUIShareJob(jobId, () => {
      window.clearTimeout(jobId);
      finishSharing();
    });
    rerender();
  }

  return (
    <Paper sx={{ my: 1, p: 1 }}>
      <Typography>
        You can share free RAM of your home computer with your factions to boost active faction work reputation gain.
        Each time you share your free RAM, you get a boost for {ShareBonusTime / 1000} seconds. After that, you lose the
        boost and get back your shared RAM. You can share free RAM of other servers that you have admin rights to by
        using the ns.share() API.
        <br />
        Free RAM on home computer: {formatRam(freeRAM)}.
        <br />
        Current bonus: {formatShareBonus(currentBonus)}. Bonus with {formatRam(ramUsage)}:{" "}
        {formatShareBonus(previewBonus)}
      </Typography>

      <Typography component="div" style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "6px" }}>
        <TextField
          value={ram}
          onChange={(event) => {
            if (event.target.value === "") {
              setRam(0);
              return;
            }
            const value = Number.parseFloat(event.target.value);
            if (!Number.isFinite(value) || value < 0) {
              return;
            }
            setRam(value);
          }}
        />
        <Button onClick={() => setRam(maxShareableRam)} disabled={maxShareableRam < 4}>
          Max ({formatRam(maxShareableRam)})
        </Button>
        <Tooltip
          title={
            <Typography>
              {canShare ? (
                <>
                  RAM shared via this tool is rounded down to the nearest multiple of 4.
                  <br />
                  For example, a value of 18 GB results in 16 GB.
                </>
              ) : (
                shareDisabledReason
              )}
            </Typography>
          }
        >
          <span style={{ display: "inline-flex", alignItems: "center" }}>
            <Button onClick={onShare} disabled={!canShare}>
              Share
            </Button>
            <InfoIcon sx={{ fontSize: "1.5em", marginLeft: "10px" }} />
          </span>
        </Tooltip>
      </Typography>
    </Paper>
  );
}
