import React from "react";
import { Box, Button, Tooltip, Typography } from "@mui/material";
import { CityName } from "@enums";
import { Sleeve } from "../Sleeve";
import { CONSTANTS } from "../../../Constants";
import { formatMoney } from "../../../ui/formatNumber";
import { Money } from "../../../ui/React/Money";
import { WorldMap } from "../../../ui/React/WorldMap";
import { Settings } from "../../../Settings/Settings";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";
import { Modal } from "../../../ui/React/Modal";

interface TravelModalProps {
  open: boolean;
  onClose: () => void;
  sleeve: Sleeve;
  rerender: () => void;
}

export function TravelModal(props: TravelModalProps): React.ReactElement {
  function travel(city: CityName): void {
    if (!props.sleeve.travel(city)) {
      dialogBoxCreate("You cannot afford to have this sleeve travel to another city");
      return;
    }
    props.rerender();
    props.onClose();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <>
        <Typography>
          Have this sleeve travel to a different city. This affects the gyms and universities at which this sleeve can
          study. Traveling to a different city costs <Money money={CONSTANTS.TravelCost} forPurchase={true} />. It will
          also set your current sleeve task to idle.
        </Typography>
        <Typography variant="body2" color="secondary" sx={{ mt: 1, mb: 1.5 }}>
          Travel costs {formatMoney(CONSTANTS.TravelCost)} and sets the sleeve Idle. Gyms &amp; Universities are located
          in {CityName.Sector12}, {CityName.Aevum}, and {CityName.Volhaven}.
        </Typography>
        {Settings.DisableASCIIArt ? (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {Object.values(CityName).map((city) => {
              const isCurrentCity = city === props.sleeve.city;
              if (isCurrentCity) {
                return (
                  <Tooltip key={city} title={<Typography>This sleeve is already in {city}</Typography>}>
                    <span>
                      <Button disabled>{`${city} (Current)`}</Button>
                    </span>
                  </Tooltip>
                );
              }
              return (
                <Button key={city} onClick={() => travel(city)}>
                  {city}
                </Button>
              );
            })}
          </Box>
        ) : (
          <WorldMap currentCity={props.sleeve.city} onTravel={travel} />
        )}
      </>
    </Modal>
  );
}
