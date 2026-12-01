import React, { useState } from "react";

import { Modal } from "../../../ui/React/Modal";
import { Money } from "../../../ui/React/Money";
import { MoneyRate } from "../../../ui/React/MoneyRate";
import { StatsTable } from "../../../ui/React/StatsTable";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import { useCorporation } from "../../ui/Context";
import { removeDivision } from "../../Actions";
import type { Division } from "../../Division";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";
import { getRecordKeys } from "../../../Types/Record";

interface IProps {
  open: boolean;
  onClose: () => void;
}

export function SellDivisionModal(props: IProps): React.ReactElement {
  const corp = useCorporation();
  const allDivisions = [...corp.divisions.values()];
  const [divisionToSell, setDivisionToSell] = useState<Division | undefined>(allDivisions[0]);
  if (allDivisions.length === 0) return <></>;
  const activeDivision =
    divisionToSell && corp.divisions.get(divisionToSell.name) === divisionToSell ? divisionToSell : allDivisions[0];
  const price = activeDivision.calculateRecoupableValue();

  function onDivisionChange(event: SelectChangeEvent): void {
    const div = corp.divisions.get(event.target.value);
    if (!div) return;
    setDivisionToSell(div);
  }

  function sellDivision() {
    try {
      const soldPrice = removeDivision(corp, activeDivision.name);
      props.onClose();
      dialogBoxCreate(
        <Typography>
          Sold <b>{activeDivision.name}</b> for <Money money={soldPrice} />, you now have space for{" "}
          {corp.maxDivisions - corp.divisions.size} more divisions.
        </Typography>,
      );
    } catch (error) {
      dialogBoxCreate(String(error));
    }
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <>
        <Typography>
          Would you like to sell a division?
          <br></br>
          You'll get back half the money you've spent on starting the division and expanding to offices and warehouses.
        </Typography>
        <Select value={activeDivision.name} onChange={onDivisionChange}>
          {allDivisions.map((div) => (
            <MenuItem key={div.name} value={div.name}>
              {div.name}
            </MenuItem>
          ))}
        </Select>
        <Typography>Division {activeDivision.name} has:</Typography>
        <StatsTable
          rows={[
            [
              "Profit:",
              <MoneyRate key="profit" money={activeDivision.lastCycleRevenue - activeDivision.lastCycleExpenses} />,
            ],
            ["Cities:", getRecordKeys(activeDivision.offices).length],
            ["Warehouses:", getRecordKeys(activeDivision.warehouses).length],
            activeDivision.makesProducts ? ["Products:", activeDivision.products.size] : [],
          ]}
        />
        <br />
        <Typography>
          Sell price: <Money money={price} />
        </Typography>
        <Button onClick={sellDivision}>Sell division</Button>
      </>
    </Modal>
  );
}
