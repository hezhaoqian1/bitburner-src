import React, { useEffect, useState } from "react";
import { Modal } from "../../ui/React/Modal";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { useGang } from "./Context";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import { KEY } from "../../utils/KeyboardEventKey";
import { RecruitmentResult } from "../Gang";

interface IRecruitPopupProps {
  open: boolean;
  onClose: () => void;
  onRecruit: () => void;
}

function findSuggestedMemberName(existingNames: Set<string>): string | null {
  for (let i = 0; i < 200; ++i) {
    const candidate = `member-${i}`;
    if (!existingNames.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** React Component for the popup used to recruit new gang members. */
export function RecruitModal(props: IRecruitPopupProps): React.ReactElement {
  const gang = useGang();
  const [name, setName] = useState("");

  useEffect(() => {
    if (!props.open) {
      setName("");
    }
  }, [props.open]);

  const trimmedName = name.trim();
  const existingNames = new Set(gang.members.map((m) => m.name));
  const isDuplicate = trimmedName !== "" && existingNames.has(trimmedName);
  const canRecruitStatus = gang.canRecruitMember();
  const disabled = trimmedName === "" || isDuplicate || canRecruitStatus !== RecruitmentResult.Success;
  const suggestedName =
    name === "" && canRecruitStatus === RecruitmentResult.Success ? findSuggestedMemberName(existingNames) : null;

  function handleClose(): void {
    setName("");
    props.onClose();
  }

  function recruit(): void {
    if (disabled) {
      return;
    }
    const result = gang.recruitMember(trimmedName);
    if (result !== RecruitmentResult.Success) {
      dialogBoxCreate(result);
      return;
    }

    props.onRecruit();
    setName("");
    props.onClose();
  }

  function onKeyUp(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === KEY.ENTER) recruit();
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setName(event.target.value);
  }

  return (
    <Modal open={props.open} onClose={handleClose}>
      <Typography>Enter a name for your new Gang Member:</Typography>
      <br />
      <TextField
        autoFocus
        value={name}
        onKeyUp={onKeyUp}
        onChange={onChange}
        type="text"
        placeholder="unique name"
        spellCheck="false"
        InputProps={{
          endAdornment: (
            <Button disabled={disabled} onClick={recruit}>
              Recruit
            </Button>
          ),
        }}
      />
      {isDuplicate && (
        <Typography variant="body2" sx={{ color: "error.main", mt: 1 }}>
          A gang member named &apos;{trimmedName}&apos; already exists.
        </Typography>
      )}
      {!isDuplicate && canRecruitStatus !== RecruitmentResult.Success && (
        <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
          {canRecruitStatus}
        </Typography>
      )}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1.5, flexWrap: "wrap" }}>
        {suggestedName !== null && (
          <Button size="small" onClick={() => setName(suggestedName)}>
            Use {suggestedName}
          </Button>
        )}
        <Button size="small" onClick={handleClose}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
