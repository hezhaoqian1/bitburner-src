/**
 * React Component for displaying a City's UI.
 * This UI shows all of the available locations in the city, and lets the player
 * visit those locations
 */
import * as React from "react";

import { City } from "../City";
import { Cities } from "../Cities";
import { LocationName, LocationType } from "@enums";
import { Locations } from "../Locations";
import { Location } from "../Location";
import { Settings } from "../../Settings/Settings";

import { Player } from "@player";
import { Page, Router } from "../../ui/Router";
import { formatRam } from "../../ui/formatNumber";
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { Theme } from "@mui/material/styles";
import { makeStyles } from "tss-react/mui";

interface IProps {
  city: City;
}

interface LocationMarkerMeta {
  symbol: string;
  legend: string;
}

const LOCATION_TYPE_MARKERS: Record<LocationType, LocationMarkerMeta> = {
  [LocationType.TechVendor]: { symbol: "V", legend: "Tech Vendor (Servers / RAM / TOR)" },
  [LocationType.TravelAgency]: { symbol: "T", legend: "Travel Agency" },
  [LocationType.Company]: { symbol: "C", legend: "Company (Jobs / Infiltration)" },
  [LocationType.Gym]: { symbol: "G", legend: "Gym" },
  [LocationType.University]: { symbol: "U", legend: "University" },
  [LocationType.Hospital]: { symbol: "H", legend: "Hospital" },
  [LocationType.Slums]: { symbol: "S", legend: "Slums (Crimes)" },
  [LocationType.StockMarket]: { symbol: "$", legend: "Stock Market ($200m+)" },
  [LocationType.Casino]: { symbol: "¢", legend: "Casino" },
  [LocationType.Special]: { symbol: "?", legend: "Special" },
};

/** Precedence order when a location belongs to multiple types (e.g. Company + TechVendor -> V). */
const MARKER_PRECEDENCE: readonly LocationType[] = [
  LocationType.Special,
  LocationType.Casino,
  LocationType.University,
  LocationType.TravelAgency,
  LocationType.TechVendor,
  LocationType.StockMarket,
  LocationType.Slums,
  LocationType.Hospital,
  LocationType.Gym,
  LocationType.Company,
];

/** Display order for the compact Map Legend below the ASCII map. */
const LEGEND_ORDER: readonly LocationType[] = [
  LocationType.TechVendor,
  LocationType.TravelAgency,
  LocationType.Company,
  LocationType.Gym,
  LocationType.University,
  LocationType.Hospital,
  LocationType.Slums,
  LocationType.StockMarket,
  LocationType.Casino,
  LocationType.Special,
];

const useStyles = makeStyles()((theme: Theme) => ({
  location: {
    color: theme.colors.maplocation,
    whiteSpace: "nowrap",
    margin: "0px",
    padding: "0px",
    cursor: "pointer",
  },
  legendSymbol: {
    color: theme.colors.maplocation,
    fontWeight: "bold",
    marginRight: "0.35em",
  },
}));

function toLocation(location: Location): void {
  if (location.name === LocationName.TravelAgency) {
    Router.toPage(Page.Travel);
  } else if (location.name === LocationName.WorldStockExchange) {
    Router.toPage(Page.StockMarket);
  } else {
    Router.toPage(Page.Location, { location });
  }
}

function getPrimaryLocationType(location: Location): LocationType | null {
  for (const type of MARKER_PRECEDENCE) {
    if (location.types.includes(type)) {
      return type;
    }
  }
  return null;
}

function isEmployedAtLocation(location: Location | undefined): boolean {
  return Boolean(location && Object.prototype.hasOwnProperty.call(Player.jobs, location.name));
}

function getLocationTooltip(location: Location): string {
  const employedSuffix = isEmployedAtLocation(location) ? " [Employed]" : "";
  if (location.types.includes(LocationType.TechVendor)) {
    const role = location.types.includes(LocationType.Company) ? "Tech Vendor & Company" : "Tech Vendor";
    const hasRamRange = location.techVendorMinRam > 0 && location.techVendorMaxRam >= location.techVendorMinRam;
    const ramRange = hasRamRange
      ? `Cloud Servers ${formatRam(location.techVendorMinRam)}–${formatRam(location.techVendorMaxRam)}`
      : "Cloud Servers";
    return `${location.name} — ${role} (${ramRange}, Home RAM, TOR)${employedSuffix}`;
  }
  if (location.types.includes(LocationType.TravelAgency)) {
    return `${location.name} — Travel to another city`;
  }
  if (location.types.includes(LocationType.Gym)) {
    return `${location.name} — Gym (Train stats)`;
  }
  if (location.types.includes(LocationType.University)) {
    return `${location.name} — University (Study)`;
  }
  if (location.types.includes(LocationType.Hospital)) {
    return `${location.name} — Hospital (Heal)`;
  }
  if (location.types.includes(LocationType.Slums)) {
    return `${location.name} — The Slums (Crimes: early cash & combat EXP)`;
  }
  if (location.types.includes(LocationType.StockMarket)) {
    return Player.hasWseAccount
      ? `${location.name} — Stock Market (WSE Account active)`
      : `${location.name} — Stock Market ($200m WSE Account)`;
  }
  if (location.types.includes(LocationType.Casino)) {
    return `${location.name} — Casino`;
  }
  if (location.types.includes(LocationType.Special)) {
    return location.types.includes(LocationType.Company)
      ? `${location.name} — Company / Special${employedSuffix}`
      : `${location.name} — Special`;
  }
  if (location.types.includes(LocationType.Company)) {
    return `${location.name} — Company (Jobs)${employedSuffix}`;
  }
  return `${location.name}${employedSuffix}`;
}

function LocationLetter(location: Location | undefined, className: string, key: string): React.ReactElement {
  if (!location) return <span key={key}>*</span>;
  const primaryType = getPrimaryLocationType(location);
  const symbol = primaryType ? LOCATION_TYPE_MARKERS[primaryType].symbol : "X";
  return (
    <Tooltip
      key={key}
      title={
        <Typography variant="body2" sx={{ maxWidth: "42ch", whiteSpace: "normal" }}>
          {getLocationTooltip(location)}
        </Typography>
      }
      describeChild
    >
      <span aria-label={location.name} className={className} onClick={() => toLocation(location)}>
        <b>{symbol}</b>
      </span>
    </Tooltip>
  );
}

function ASCIICity(props: IProps): React.ReactElement {
  const locationLettersRegex = /[A-Z]/g;
  const letterMap: Record<string, number> = {
    A: 0,
    B: 1,
    C: 2,
    D: 3,
    E: 4,
    F: 5,
    G: 6,
    H: 7,
    I: 8,
    J: 9,
    K: 10,
    L: 11,
    M: 12,
    N: 13,
    O: 14,
    P: 15,
    Q: 16,
    R: 17,
    S: 18,
    T: 19,
    U: 20,
    V: 21,
    W: 22,
    X: 23,
    Y: 24,
    Z: 25,
  };
  const { classes } = useStyles();
  const visibleTypes = new Set<LocationType>();

  const lineElems = (s: string, lineIndex: number): (string | React.ReactElement)[] => {
    const elems: (string | React.ReactElement)[] = [];
    const matches: RegExpExecArray[] = [];
    let match: RegExpExecArray | null = null;
    locationLettersRegex.lastIndex = 0;
    while ((match = locationLettersRegex.exec(s)) !== null) {
      matches.push(match);
    }
    if (matches.length === 0) {
      elems.push(s);
      return elems;
    }

    for (let i = 0; i < matches.length; i++) {
      const startI = i === 0 ? 0 : matches[i - 1].index + 1;
      const endI = matches[i].index;
      elems.push(s.slice(startI, endI));
      const locationI = letterMap[s[matches[i].index]];
      const location: Location | undefined = Locations[props.city.locations[locationI]];
      if (location) {
        const primaryType = getPrimaryLocationType(location);
        if (primaryType) {
          visibleTypes.add(primaryType);
        }
      }
      elems.push(LocationLetter(location, classes.location, `${lineIndex}-${i}-${location?.name ?? "missing"}`));
    }
    elems.push(s.slice(matches[matches.length - 1].index + 1));
    return elems;
  };

  const elems: JSX.Element[] = [];
  const lines = props.city.asciiArt.split("\n");
  let i = 0;
  for (const line of lines) {
    elems.push(
      <Typography key={i} sx={{ lineHeight: "1em", whiteSpace: "pre" }}>
        {lineElems(line, i)}
      </Typography>,
    );
    i++;
  }

  const legendTypes = LEGEND_ORDER.filter((type) => visibleTypes.has(type));

  return (
    <>
      {elems}
      {legendTypes.length > 0 && (
        <Box
          data-testid="city-map-legend"
          sx={{
            mt: 2,
            maxWidth: "80ch",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.35em 1.25em",
          }}
        >
          <Typography component="span" variant="body2" color="secondary">
            Map Legend:
          </Typography>
          {legendTypes.map((type) => {
            const meta = LOCATION_TYPE_MARKERS[type];
            const legendLabel =
              type === LocationType.StockMarket && Player.hasWseAccount ? "Stock Market (WSE active)" : meta.legend;
            return (
              <Typography key={type} component="span" variant="body2">
                <span className={classes.legendSymbol}>{meta.symbol}</span>
                {legendLabel}
              </Typography>
            );
          })}
        </Box>
      )}
    </>
  );
}

function getListCityAnnotation(loc: Location | undefined): string {
  if (!loc) return "";
  const employedSuffix = isEmployedAtLocation(loc) ? " [Employed]" : "";
  if (loc.types.includes(LocationType.TechVendor)) {
    return ` — Tech Vendor (Servers / RAM / TOR)${employedSuffix}`;
  }
  if (loc.types.includes(LocationType.TravelAgency)) {
    return " — Travel Agency";
  }
  if (loc.types.includes(LocationType.StockMarket)) {
    return Player.hasWseAccount ? " — Stock Market (WSE Account active)" : " — Stock Market ($200m+)";
  }
  if (loc.types.includes(LocationType.Slums)) {
    return " — Slums (Crimes)";
  }
  if (loc.types.includes(LocationType.Gym)) {
    return " — Gym (Train stats)";
  }
  if (loc.types.includes(LocationType.University)) {
    return " — University (Study)";
  }
  if (loc.types.includes(LocationType.Hospital)) {
    return " — Hospital (Heal)";
  }
  if (loc.types.includes(LocationType.Casino)) {
    return " — Casino";
  }
  if (loc.types.includes(LocationType.Special)) {
    return loc.types.includes(LocationType.Company) ? ` — Company / Special${employedSuffix}` : " — Special";
  }
  if (loc.types.includes(LocationType.Company)) {
    return ` — Company (Jobs)${employedSuffix}`;
  }
  return employedSuffix;
}

function ListCity(props: IProps): React.ReactElement {
  const locationButtons = props.city.locations.map((locName) => {
    const loc: Location | undefined = Locations[locName];
    const hasVendorRamRange =
      loc !== undefined &&
      loc.types.includes(LocationType.TechVendor) &&
      loc.techVendorMinRam > 0 &&
      loc.techVendorMaxRam >= loc.techVendorMinRam;
    const button = (
      <Button onClick={() => loc && toLocation(loc)} sx={{ justifyContent: "flex-start", textAlign: "left" }}>
        {locName}
        {getListCityAnnotation(loc)}
      </Button>
    );
    if (hasVendorRamRange) {
      return (
        <Box key={locName} sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          {button}
          <Typography variant="body2" color="secondary">
            ({formatRam(loc.techVendorMinRam)}–{formatRam(loc.techVendorMaxRam)})
          </Typography>
        </Box>
      );
    }
    return <React.Fragment key={locName}>{button}</React.Fragment>;
  });

  return (
    <Box sx={{ display: "grid", width: "fit-content", maxWidth: "100%", gap: 0.75, mt: 1 }}>{locationButtons}</Box>
  );
}

export function LocationCity(): React.ReactElement {
  const city = Cities[Player.city];
  return (
    <Box sx={{ pr: { md: "200px" } }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap", mb: 1 }}>
        <Typography variant="h4">{city.name}</Typography>
        <Button size="small" onClick={() => Router.toPage(Page.Travel)}>
          Travel Agency
        </Button>
      </Box>
      {Settings.DisableASCIIArt ? <ListCity city={city} /> : <ASCIICity city={city} />}
    </Box>
  );
}
