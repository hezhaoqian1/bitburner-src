// React Components for the Corporation UI's City navigation tabs
// These allow player to navigate between different cities for each industry
import React, { useState } from "react";
import { Tab, Tabs } from "@mui/material";
import { CityName } from "@enums";
import { Division } from "./Division";
import { ExpandNewCity } from "./ExpandNewCity";
import { useDivision } from "./Context";
import { getRecordKeys } from "../../Types/Record";

interface IProps {
  city: CityName | "Expand";
  rerender: () => void;
}

export function CityTabs(props: IProps): React.ReactElement {
  const division = useDivision();
  const [city, setCity] = useState(props.city);

  const officeCities = getRecordKeys(division.offices).filter((c) => Boolean(division.offices[c]));
  const canExpand = Object.values(CityName).length > officeCities.length;

  let effectiveCity: CityName | "Expand" | null = city;
  if (effectiveCity === "Expand" ? !canExpand : !division.offices[effectiveCity]) {
    effectiveCity = division.offices[CityName.Sector12]
      ? CityName.Sector12
      : officeCities[0] ?? (canExpand ? "Expand" : null);
  }

  if (effectiveCity === null) {
    return <></>;
  }

  let mainContent: JSX.Element;
  if (effectiveCity === "Expand") {
    mainContent = <ExpandNewCity cityStateSetter={setCity} />;
  } else {
    const office = division.offices[effectiveCity];
    if (!office) {
      return <></>;
    }
    mainContent = (
      <Division
        rerender={props.rerender}
        city={effectiveCity}
        warehouse={division.warehouses[effectiveCity]}
        office={office}
      />
    );
  }

  function handleChange(event: React.SyntheticEvent, tab: CityName | "Expand"): void {
    setCity(tab);
  }

  return (
    <>
      <Tabs variant="fullWidth" value={effectiveCity} onChange={handleChange} sx={{ maxWidth: "65vw" }}>
        {officeCities.map((officeCity) => (
          <Tab key={officeCity} label={officeCity} value={officeCity} />
        ))}
        {canExpand && <Tab label={"Expand"} value={"Expand"} />}
      </Tabs>
      {mainContent}
    </>
  );
}
