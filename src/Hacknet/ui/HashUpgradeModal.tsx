import React, { useEffect, useState } from "react";

import { HashUpgrades } from "../HashUpgrades";
import { getHashCapacityStatus } from "../hacknetGuidance";

import { Hashes } from "../../ui/React/Hashes";
import { HacknetUpgradeElem } from "./HacknetUpgradeElem";
import { Modal } from "../../ui/React/Modal";
import { Player } from "@player";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useRerender } from "../../ui/React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";
import { getRecordKeys } from "../../Types/Record";

interface IProps {
  open: boolean;
  onClose: () => void;
}

const BATCH_COUNTS = [1, 5, 10] as const;

/** Create the pop-up for purchasing upgrades with hashes */
export const HashUpgradeModal = React.memo(function HashUpgradeModal(props: IProps): React.ReactElement {
  const rerender = useRerender();
  const [batchCount, setBatchCount] = useState<number>(1);

  useEffect(() => {
    if (!props.open) return;
    return GameCycleEvents.subscribe(rerender);
  }, [props.open, rerender]);

  if (!props.open) {
    return (
      <Modal open={false} onClose={props.onClose} removeFocus={false}>
        <></>
      </Modal>
    );
  }

  const hashManager = Player.hashManager;
  if (!hashManager) {
    throw new Error(`Player does not have a HashManager)`);
  }

  const hashStatus = getHashCapacityStatus(hashManager.hashes, hashManager.capacity, 0);

  return (
    <Modal open={props.open} onClose={props.onClose} removeFocus={false}>
      <>
        <Typography>Spend your hashes on a variety of different upgrades</Typography>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            mt: 0.75,
          }}
        >
          <Typography>
            Hashes: <Hashes hashes={hashStatus.hashes} /> / <Hashes hashes={hashStatus.capacity} />
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <Typography variant="body2" color="secondary" sx={{ mr: 0.5 }}>
              Buy count:
            </Typography>
            {BATCH_COUNTS.map((count) => (
              <Button
                key={count}
                size="small"
                aria-pressed={batchCount === count}
                onClick={() => setBatchCount(count)}
                sx={
                  batchCount === count
                    ? {
                        borderColor: "primary.main",
                        color: "primary.main",
                        fontWeight: 700,
                      }
                    : undefined
                }
              >
                x{count}
              </Button>
            ))}
          </Box>
        </Box>
        {hashStatus.isFull && (
          <Typography variant="body2" sx={{ color: "warning.main", fontWeight: 600, mt: 0.75 }}>
            Hash storage is full — excess hashes auto-sell for money instead of accumulating. Upgrade Hacknet Server
            Cache to save for pricier upgrades.
          </Typography>
        )}
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, my: 1.5 }}>
          {getRecordKeys(HashUpgrades).map((upgName) => {
            const upg = HashUpgrades[upgName];
            return (
              <HacknetUpgradeElem
                upg={upg}
                hashManager={hashManager}
                count={batchCount}
                key={upg.name}
                rerender={rerender}
              />
            );
          })}
        </Box>
        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1 }}>
          <Button onClick={props.onClose}>Close</Button>
        </Box>
      </>
    </Modal>
  );
});
