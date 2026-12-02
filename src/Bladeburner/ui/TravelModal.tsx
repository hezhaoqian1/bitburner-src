import type { Bladeburner } from "../Bladeburner";

import React from "react";
import { Box, Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { CityName } from "@enums";
import { WorldMap } from "../../ui/React/WorldMap";
import { Modal } from "../../ui/React/Modal";
import { Settings } from "../../Settings/Settings";
import { formatBigNumber, formatNumberNoSuffix, formatPopulation } from "../../ui/formatNumber";
import { BladeburnerConstants } from "../data/Constants";
import { BLADEBURNER_LOW_POP_THRESHOLD, getBladeburnerCityIntel } from "../bladeburnerGuidance";

interface TravelModalProps {
  bladeburner: Bladeburner;
  open: boolean;
  onClose: () => void;
}

export function TravelModal({ bladeburner, open, onClose }: TravelModalProps): React.ReactElement {
  function travel(city: CityName): void {
    bladeburner.city = city;
    onClose();
  }

  const cityIntel = getBladeburnerCityIntel(bladeburner, {
    chaosThreshold: BladeburnerConstants.ChaosThreshold,
    lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
  });

  return (
    <Modal open={open} onClose={onClose}>
      <>
        <Typography sx={{ mb: 1.5 }}>
          Bladeburner city travel is free ($0) and independent of your character&apos;s regular City location.
        </Typography>
        <Box sx={{ overflowX: "auto", mb: Settings.DisableASCIIArt ? 0 : 2 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>
                  <Typography variant="body2" color="secondary">
                    City
                  </Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="body2" color="secondary">
                    Est. Pop
                  </Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="body2" color="secondary">
                    Comms
                  </Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="body2" color="secondary">
                    Chaos
                  </Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="body2" color="secondary">
                    Action
                  </Typography>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {cityIntel.map((entry) => {
                const popColor = entry.isExtremelyLowPop ? "error.main" : entry.isLowPop ? "warning.main" : undefined;
                const chaosColor = entry.isExtremelyHighChaos
                  ? "error.main"
                  : entry.isHighChaos
                  ? "warning.main"
                  : undefined;
                return (
                  <TableRow key={entry.cityName}>
                    <TableCell>
                      <Typography variant="body2" sx={entry.isCurrent ? { color: "success.main" } : undefined}>
                        {entry.cityName}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="body2" sx={popColor ? { color: popColor } : undefined}>
                        {formatPopulation(entry.popEst)}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="body2">{formatNumberNoSuffix(entry.comms, 0)}</Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="body2" sx={chaosColor ? { color: chaosColor } : undefined}>
                        {formatBigNumber(entry.chaos)}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      {entry.isCurrent ? (
                        <Button size="small" disabled>
                          Current
                        </Button>
                      ) : (
                        <Button size="small" onClick={() => travel(entry.cityName)}>
                          Travel
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        {!Settings.DisableASCIIArt && <WorldMap currentCity={bladeburner.city} onTravel={travel} />}
      </>
    </Modal>
  );
}
