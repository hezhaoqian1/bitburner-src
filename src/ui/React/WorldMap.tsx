import React from "react";
import { makeStyles } from "tss-react/mui";
import { Tooltip, Typography } from "@mui/material";
import { Theme } from "@mui/material/styles";

import { CityName } from "@enums";

interface ICityProps {
  currentCity: CityName;
  city: CityName;
  onTravel: (city: CityName) => void;
  canAfford?: boolean;
  ticketCostLabel?: string;
}

const useStyles = makeStyles()((theme: Theme) => ({
  travel: {
    color: theme.colors.maplocation,
    lineHeight: "1em",
    whiteSpace: "pre",
    cursor: "pointer",
  },
  currentCity: {
    color: theme.colors.disabled,
    lineHeight: "1em",
    whiteSpace: "pre",
  },
}));

function City(props: ICityProps): React.ReactElement {
  const { classes } = useStyles();
  if (props.city !== props.currentCity) {
    const travelNote =
      props.canAfford === false
        ? `${props.city} — Not enough money${props.ticketCostLabel ? ` (${props.ticketCostLabel})` : ""}`
        : `${props.city} — Click to travel`;
    return (
      <Tooltip title={<Typography>{travelNote}</Typography>}>
        <span
          role="button"
          tabIndex={0}
          aria-label={travelNote}
          onClick={() => props.onTravel(props.city)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              props.onTravel(props.city);
            }
          }}
          className={classes.travel}
          style={{ cursor: props.canAfford === false ? "not-allowed" : "pointer" }}
        >
          {props.city[0]}
        </span>
      </Tooltip>
    );
  }
  return (
    <Tooltip title={<Typography>{props.city} (You are here)</Typography>}>
      <span className={classes.currentCity}>{props.city[0]}</span>
    </Tooltip>
  );
}

interface IProps {
  currentCity: CityName;
  onTravel: (city: CityName) => void;
  canAfford?: boolean;
  ticketCostLabel?: string;
}

export function WorldMap(props: IProps): React.ReactElement {
  // prettier-ignore
  return (
    <>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>               ,_   .  ._. _.  .</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>           , _-\','|~\~      ~/      ;-'_   _-'     ,;_;_,    ~~-</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>  /~~-\_/-'~'--' \~~| ',    ,'      /  / ~|-_\_/~/~      ~~--~~~~'--_</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>  /              ,/'-/~ '\ ,' _  , '<City onTravel={props.onTravel} currentCity={props.currentCity} city={CityName.Volhaven} canAfford={props.canAfford} ticketCostLabel={props.ticketCostLabel} />,'|~                   ._/-, /~</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>  ~/-'~\_,       '-,| '|. '   ~  ,\ /'~                /    /_  /~</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>.-~      '|        '',\~|\       _\~     ,_  ,     <City onTravel={props.onTravel} currentCity={props.currentCity} city={CityName.Chongqing} canAfford={props.canAfford} ticketCostLabel={props.ticketCostLabel} />         /,</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>          '\     <City onTravel={props.onTravel} currentCity={props.currentCity} city={CityName.Sector12} canAfford={props.canAfford} ticketCostLabel={props.ticketCostLabel} />  /'~          |_/~\\,-,~  \ "         ,_,/ |</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>           |       /            ._-~'\_ _~|              \ ) <City onTravel={props.onTravel} currentCity={props.currentCity} city={CityName.NewTokyo} canAfford={props.canAfford} ticketCostLabel={props.ticketCostLabel} /></Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>            \   __-\           '/      ~ |\  \_          /  ~</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>  .,         '\ |,  ~-_      - |          \\_' ~|  /\  \~ ,</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>               ~-_'  _;       '\           '-,   \,' /\/  |</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                 '\_,~'\_       \_ _,       /'    '  |, /|'</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                   /     \_       ~ |      /         \  ~'; -,_.</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                   |       ~\        |    |  ,        '-_, ,; ~ ~\</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                    \,   <City onTravel={props.onTravel} currentCity={props.currentCity} city={CityName.Aevum} canAfford={props.canAfford} ticketCostLabel={props.ticketCostLabel} />  /        \    / /|            ,-, ,   -,</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                     |    ,/          |  |' |/          ,-   ~ \   '.</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                    ,|   ,/           \ ,/              \   <City onTravel={props.onTravel} currentCity={props.currentCity} city={CityName.Ishima} canAfford={props.canAfford} ticketCostLabel={props.ticketCostLabel} />   |</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                    /    |             ~                 -~~-, /   _</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                    | ,-'                                    ~    /</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                    / ,'                                      ~</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                    ',|  ~</Typography>
        <Typography sx={{lineHeight: '1em',whiteSpace: 'pre'}}>                      ~'</Typography>
    </>
  );
}
