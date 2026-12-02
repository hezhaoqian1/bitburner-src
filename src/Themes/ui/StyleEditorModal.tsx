import React, { useEffect, useState } from "react";
import { Modal } from "../../ui/React/Modal";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ReplyIcon from "@mui/icons-material/Reply";
import SaveIcon from "@mui/icons-material/Save";

import { ThemeEvents } from "./Theme";
import { Settings } from "../../Settings/Settings";
import { defaultStyles } from "../Styles";
import { Tooltip } from "@mui/material";
import { IStyleSettings } from "@nsdefs";

interface IProps {
  open: boolean;
  onClose: () => void;
}

interface StyleFieldProps<T extends keyof React.CSSProperties> {
  name: string;
  type: "string" | "number";
  value: React.CSSProperties[T];
  onChange: (newValue: React.CSSProperties[T], error?: string) => void;
}

function StyleField<T extends keyof React.CSSProperties>({
  value,
  onChange,
  name,
  type,
}: StyleFieldProps<T>): React.ReactElement {
  const [errorText, setErrorText] = useState<string | undefined>();
  const [fieldValue, setFieldValue] = useState<React.CSSProperties[T]>(value);

  const update = (newValue: React.CSSProperties[T]) => {
    const trimmed = typeof newValue === "string" ? newValue.trim() : String(newValue);
    const num = Number(trimmed);
    const nextError = !trimmed
      ? "Must have a value"
      : type === "number" && !Number.isFinite(num)
      ? "Must be a number"
      : "";
    setFieldValue(newValue);
    setErrorText(nextError);
    onChange(newValue, nextError);
  };

  return (
    <TextField
      sx={{ my: 1 }}
      label={name}
      error={!!errorText}
      value={fieldValue}
      helperText={errorText}
      onChange={(event) => update(event.target.value as React.CSSProperties[T])}
      fullWidth
    />
  );
}

export function StyleEditorModal(props: IProps): React.ReactElement {
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [resetVersion, setResetVersion] = useState(0);
  const [customStyle, setCustomStyle] = useState<IStyleSettings>({
    ...Settings.styles,
  });

  useEffect(() => {
    if (props.open) {
      setCustomStyle({ ...Settings.styles });
      setFieldErrors({});
      setResetVersion((v) => v + 1);
    }
  }, [props.open]);

  const error = Object.values(fieldErrors).find((msg) => msg.length > 0);

  function persistToSettings(styles: IStyleSettings): void {
    Object.assign(Settings.styles, styles);
    ThemeEvents.emit();
  }

  function saveStyles(): void {
    persistToSettings(customStyle);
  }

  function setDefaults(): void {
    const styles = { ...defaultStyles };
    setFieldErrors({});
    setCustomStyle(styles);
    setResetVersion((v) => v + 1);
    persistToSettings(styles);
  }

  function update(fieldName: string, styles: IStyleSettings, errorMessage?: string): void {
    setFieldErrors((prev) => {
      const nextMsg = errorMessage ?? "";
      if ((prev[fieldName] ?? "") === nextMsg) {
        return prev;
      }
      return { ...prev, [fieldName]: nextMsg };
    });
    if (!errorMessage) {
      setCustomStyle(styles);
    }
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography variant="h6">Styles Editor</Typography>
      <Typography>
        WARNING: Changing styles <strong>may mess up</strong> the interface. Drastic changes are{" "}
        <strong>NOT recommended</strong>.
      </Typography>
      <Paper sx={{ p: 2, my: 2 }}>
        <StyleField<"fontFamily">
          key={`fontFamily-${resetVersion}`}
          name="Font Family"
          type="string"
          value={customStyle.fontFamily}
          onChange={(value, errorMessage) =>
            update("fontFamily", { ...customStyle, fontFamily: value ?? "" }, errorMessage)
          }
        />
        <br />
        <StyleField<"fontSize">
          key={`fontSize-${resetVersion}`}
          name="Font Size"
          type="number"
          value={customStyle.fontSize * (16 / 14)}
          onChange={(value, errorMessage) => {
            // MUI has an internal font size of 14, which then gets translated to 16px inside the typography.
            // The font size that "overwrites" the tail font size is directly added by the styling. This value is in pixels.
            // The inputs need to match, as two differently scaling inputs are hard to work with.
            // To the user, both inputs are in pixels. The value MUI uses to set the font size needs to have this weird
            // scaling of 16 to 14, so it will correctly scale back to 16px.
            const num = Number(value);
            const safePx = Number.isFinite(num) ? num : 8;
            update("fontSize", { ...customStyle, fontSize: Math.max(5, safePx * (14 / 16)) }, errorMessage);
          }}
        />
        <br />
        <StyleField<"fontSize">
          key={`tailFontSize-${resetVersion}`}
          name="Tail Font Size"
          type="number"
          value={customStyle.tailFontSize}
          onChange={(value, errorMessage) => {
            const num = Number(value);
            update("tailFontSize", { ...customStyle, tailFontSize: Number.isFinite(num) ? num : 0 }, errorMessage);
          }}
        />
        <br />
        <StyleField<"lineHeight">
          key={`lineHeight-${resetVersion}`}
          name="Line Height"
          type="number"
          value={customStyle.lineHeight}
          onChange={(value, errorMessage) => {
            const num = Number(value);
            update("lineHeight", { ...customStyle, lineHeight: Number.isFinite(num) ? num : 0 }, errorMessage);
          }}
        />
        <br />
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, my: 1 }}>
          <Button onClick={setDefaults} startIcon={<ReplyIcon />} color="secondary" variant="outlined">
            Revert to Defaults
          </Button>
          <Tooltip title={error ? error : "Save styles to settings"}>
            <span>
              <Button
                onClick={saveStyles}
                endIcon={<SaveIcon />}
                color={error ? "error" : "primary"}
                disabled={!!error}
              >
                Save Modifications
              </Button>
            </span>
          </Tooltip>
        </Box>
      </Paper>
    </Modal>
  );
}
