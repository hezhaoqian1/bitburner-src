import React, { useEffect, useRef, useState } from "react";
import { Modal } from "../../ui/React/Modal";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import IconButton from "@mui/material/IconButton";
import ReplyIcon from "@mui/icons-material/Reply";
import PaletteSharpIcon from "@mui/icons-material/PaletteSharp";
import HistoryIcon from "@mui/icons-material/History";
import { Color, ColorPicker } from "material-ui-color";
import { ThemeEvents } from "./Theme";
import { Settings } from "../../Settings/Settings";
import { defaultTheme, type ITheme } from "../Themes";
import { UserInterfaceTheme } from "@nsdefs";
import { Page, Router } from "../../ui/Router";
import { ThemeCollaborate } from "./ThemeCollaborate";
import { assertAndSanitizeMainTheme } from "../../JsonSchema/JSONSchemaAssertion";
import { themeHexColorRegex } from "../../JsonSchema/Data/ThemeSchema";

interface IProps {
  open: boolean;
  onClose: () => void;
}

interface IColorEditorProps {
  name: keyof ITheme;
  color: string | undefined;
  onColorChange: (name: keyof ITheme, value: string) => void;
  defaultColor: string;
}

function ColorEditor({ name, onColorChange, color, defaultColor }: IColorEditorProps): React.ReactElement {
  const safeColor = color ?? defaultColor;
  const [draft, setDraft] = useState(safeColor);

  useEffect(() => {
    setDraft(safeColor);
  }, [safeColor]);

  const trimmedDraft = draft.trim();
  const isInvalid = trimmedDraft !== safeColor && !themeHexColorRegex.test(trimmedDraft);

  return (
    <TextField
      sx={{ mx: 1 }}
      label={name}
      value={draft}
      error={isInvalid}
      helperText={isInvalid ? "Use #RGB or #RRGGBB" : undefined}
      onChange={(event) => {
        const nextValue = event.target.value;
        setDraft(nextValue);
        const trimmed = nextValue.trim();
        if (themeHexColorRegex.test(trimmed)) {
          onColorChange(name, trimmed);
        }
      }}
      onBlur={() => {
        if (!themeHexColorRegex.test(draft.trim())) {
          setDraft(safeColor);
        }
      }}
      InputProps={{
        startAdornment: (
          <ColorPicker
            hideTextfield
            deferred
            value={safeColor}
            onChange={(newColor: Color) => onColorChange(name, "#" + newColor.hex)}
            disableAlpha
          />
        ),
        endAdornment: (
          <Tooltip title={`Reset ${name} to default (${defaultColor})`}>
            <IconButton aria-label={`Reset ${name} to default`} onClick={() => onColorChange(name, defaultColor)}>
              <ReplyIcon color="primary" />
            </IconButton>
          </Tooltip>
        ),
      }}
    />
  );
}

export function ThemeEditorModal(props: IProps): React.ReactElement {
  const [customTheme, setCustomTheme] = useState<ITheme>(() => ({
    ...defaultTheme,
    ...Settings.theme,
  }));
  const [jsonDraft, setJsonDraft] = useState<string>(() =>
    JSON.stringify({ ...defaultTheme, ...Settings.theme }, undefined, 2),
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const snapshot: ITheme = { ...defaultTheme, ...Settings.theme };
    setCustomTheme(snapshot);
    setJsonDraft(JSON.stringify(snapshot, undefined, 2));
    setJsonError(null);
    setCopiedJson(false);
  }, [props.open]);

  function setTheme(theme: UserInterfaceTheme): void {
    const cloned: ITheme = { ...defaultTheme, ...Settings.theme, ...theme };
    Settings.theme = cloned;
    setCustomTheme({ ...cloned });
    setJsonDraft(JSON.stringify(cloned, undefined, 2));
    setJsonError(null);
    ThemeEvents.emit();
  }

  function applyJsonTheme(): void {
    let themeData: unknown;
    try {
      themeData = JSON.parse(jsonDraft);
      assertAndSanitizeMainTheme(themeData);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      setJsonError(`Invalid theme JSON: ${msg}`);
      return;
    }
    const nextTheme: ITheme = { ...defaultTheme, ...Settings.theme, ...themeData };
    Settings.theme = nextTheme;
    setCustomTheme({ ...nextTheme });
    setJsonDraft(JSON.stringify(nextTheme, undefined, 2));
    setJsonError(null);
    ThemeEvents.emit();
  }

  function copyJsonTheme(): void {
    const clipboard = navigator.clipboard;
    if (!clipboard || !("writeText" in clipboard)) {
      setJsonError("Clipboard API is unavailable in this environment.");
      return;
    }
    try {
      void Promise.resolve(clipboard.writeText(jsonDraft)).then(
        () => {
          if (!isMountedRef.current) {
            return;
          }
          setCopiedJson(true);
          if (copyTimerRef.current !== null) {
            clearTimeout(copyTimerRef.current);
          }
          copyTimerRef.current = setTimeout(() => {
            if (!isMountedRef.current) {
              return;
            }
            setCopiedJson(false);
            copyTimerRef.current = null;
          }, 2000);
        },
        () => {
          if (isMountedRef.current) {
            setJsonError("Failed to copy theme JSON to clipboard.");
          }
        },
      );
    } catch {
      setJsonError("Failed to copy theme JSON to clipboard.");
    }
  }

  function onColorChange(name: keyof ITheme, value: string): void {
    const nextTheme: ITheme = { ...defaultTheme, ...Settings.theme, ...customTheme, [name]: value };
    Settings.theme = nextTheme;
    setCustomTheme({ ...nextTheme });
    setJsonDraft(JSON.stringify(nextTheme, undefined, 2));
    setJsonError(null);
    ThemeEvents.emit();
  }

  function setTemplateTheme(theme: UserInterfaceTheme): void {
    setTheme({ ...theme });
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Paper sx={{ px: 1, py: 1, my: 1 }}>
        <Tooltip placement={"top"} title={<Typography>Example tooltip</Typography>}>
          <Button color="primary" size="small">
            primary button
          </Button>
        </Tooltip>
        <Button color="secondary" size="small">
          secondary button
        </Button>
        <Button color="warning" size="small">
          warning button
        </Button>
        <Button color="info" size="small">
          info button
        </Button>
        <Button color="error" size="small">
          error button
        </Button>
        <Button disabled size="small">
          disabled button
        </Button>
        <br />
        <Typography color="primary" variant="caption">
          text with primary color
        </Typography>
        &nbsp;
        <Typography color="secondary" variant="caption">
          text with secondary color
        </Typography>
        &nbsp;
        <Typography color="error" variant="caption">
          text with error color
        </Typography>
        <br />
        <TextField value={"Text field"} size="small" InputProps={{ readOnly: true }} />
      </Paper>

      <Paper sx={{ py: 1, my: 1 }}>
        <ColorEditor
          name="primarylight"
          onColorChange={onColorChange}
          color={customTheme.primarylight}
          defaultColor={defaultTheme.primarylight}
        />
        <ColorEditor
          name="primary"
          onColorChange={onColorChange}
          color={customTheme.primary}
          defaultColor={defaultTheme.primary}
        />
        <ColorEditor
          name="primarydark"
          onColorChange={onColorChange}
          color={customTheme.primarydark}
          defaultColor={defaultTheme.primarydark}
        />

        <br />
        <ColorEditor
          name="successlight"
          onColorChange={onColorChange}
          color={customTheme.successlight}
          defaultColor={defaultTheme.successlight}
        />
        <ColorEditor
          name="success"
          onColorChange={onColorChange}
          color={customTheme.success}
          defaultColor={defaultTheme.success}
        />
        <ColorEditor
          name="successdark"
          onColorChange={onColorChange}
          color={customTheme.successdark}
          defaultColor={defaultTheme.successdark}
        />

        <br />
        <ColorEditor
          name="errorlight"
          onColorChange={onColorChange}
          color={customTheme.errorlight}
          defaultColor={defaultTheme.errorlight}
        />
        <ColorEditor
          name="error"
          onColorChange={onColorChange}
          color={customTheme.error}
          defaultColor={defaultTheme.error}
        />
        <ColorEditor
          name="errordark"
          onColorChange={onColorChange}
          color={customTheme.errordark}
          defaultColor={defaultTheme.errordark}
        />

        <br />
        <ColorEditor
          name="secondarylight"
          onColorChange={onColorChange}
          color={customTheme.secondarylight}
          defaultColor={defaultTheme.secondarylight}
        />
        <ColorEditor
          name="secondary"
          onColorChange={onColorChange}
          color={customTheme.secondary}
          defaultColor={defaultTheme.secondary}
        />
        <ColorEditor
          name="secondarydark"
          onColorChange={onColorChange}
          color={customTheme.secondarydark}
          defaultColor={defaultTheme.secondarydark}
        />

        <br />
        <ColorEditor
          name="warninglight"
          onColorChange={onColorChange}
          color={customTheme.warninglight}
          defaultColor={defaultTheme.warninglight}
        />
        <ColorEditor
          name="warning"
          onColorChange={onColorChange}
          color={customTheme.warning}
          defaultColor={defaultTheme.warning}
        />
        <ColorEditor
          name="warningdark"
          onColorChange={onColorChange}
          color={customTheme.warningdark}
          defaultColor={defaultTheme.warningdark}
        />

        <br />
        <ColorEditor
          name="infolight"
          onColorChange={onColorChange}
          color={customTheme.infolight}
          defaultColor={defaultTheme.infolight}
        />
        <ColorEditor
          name="info"
          onColorChange={onColorChange}
          color={customTheme.info}
          defaultColor={defaultTheme.info}
        />
        <ColorEditor
          name="infodark"
          onColorChange={onColorChange}
          color={customTheme.infodark}
          defaultColor={defaultTheme.infodark}
        />

        <br />
        <ColorEditor
          name="welllight"
          onColorChange={onColorChange}
          color={customTheme.welllight}
          defaultColor={defaultTheme.welllight}
        />
        <ColorEditor
          name="well"
          onColorChange={onColorChange}
          color={customTheme.well}
          defaultColor={defaultTheme.well}
        />
        <ColorEditor
          name="white"
          onColorChange={onColorChange}
          color={customTheme.white}
          defaultColor={defaultTheme.white}
        />
        <ColorEditor
          name="black"
          onColorChange={onColorChange}
          color={customTheme.black}
          defaultColor={defaultTheme.black}
        />
        <ColorEditor
          name="backgroundprimary"
          onColorChange={onColorChange}
          color={customTheme.backgroundprimary}
          defaultColor={defaultTheme.backgroundprimary}
        />
        <ColorEditor
          name="backgroundsecondary"
          onColorChange={onColorChange}
          color={customTheme.backgroundsecondary}
          defaultColor={defaultTheme.backgroundsecondary}
        />
        <ColorEditor
          name="button"
          onColorChange={onColorChange}
          color={customTheme.button}
          defaultColor={defaultTheme.button}
        />

        <br />
        <ColorEditor name="hp" onColorChange={onColorChange} color={customTheme.hp} defaultColor={defaultTheme.hp} />
        <ColorEditor
          name="money"
          onColorChange={onColorChange}
          color={customTheme.money}
          defaultColor={defaultTheme.money}
        />
        <ColorEditor
          name="hack"
          onColorChange={onColorChange}
          color={customTheme.hack}
          defaultColor={defaultTheme.hack}
        />
        <ColorEditor
          name="combat"
          onColorChange={onColorChange}
          color={customTheme.combat}
          defaultColor={defaultTheme.combat}
        />
        <ColorEditor name="cha" onColorChange={onColorChange} color={customTheme.cha} defaultColor={defaultTheme.cha} />
        <ColorEditor name="int" onColorChange={onColorChange} color={customTheme.int} defaultColor={defaultTheme.int} />
        <ColorEditor name="rep" onColorChange={onColorChange} color={customTheme.rep} defaultColor={defaultTheme.rep} />
        <ColorEditor
          name="disabled"
          onColorChange={onColorChange}
          color={customTheme.disabled}
          defaultColor={defaultTheme.disabled}
        />

        <br />
        <ColorEditor
          name="maplocation"
          onColorChange={onColorChange}
          color={customTheme.maplocation}
          defaultColor={defaultTheme.maplocation}
        />

        <br />
        <ColorEditor
          name="bnlvl0"
          onColorChange={onColorChange}
          color={customTheme.bnlvl0}
          defaultColor={defaultTheme.bnlvl0}
        />
        <ColorEditor
          name="bnlvl1"
          onColorChange={onColorChange}
          color={customTheme.bnlvl1}
          defaultColor={defaultTheme.bnlvl1}
        />
        <ColorEditor
          name="bnlvl2"
          onColorChange={onColorChange}
          color={customTheme.bnlvl2}
          defaultColor={defaultTheme.bnlvl2}
        />
        <ColorEditor
          name="bnlvl3"
          onColorChange={onColorChange}
          color={customTheme.bnlvl3}
          defaultColor={defaultTheme.bnlvl3}
        />
      </Paper>

      <Paper sx={{ px: 1, py: 1, my: 1 }}>
        <TextField
          sx={{ mb: 1 }}
          multiline
          fullWidth
          maxRows={10}
          label={"import / export theme"}
          value={jsonDraft}
          error={jsonError !== null}
          helperText={jsonError ?? undefined}
          onChange={(event) => {
            setJsonDraft(event.target.value);
            if (jsonError !== null) {
              setJsonError(null);
            }
          }}
        />
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 1 }}>
          <Button size="small" onClick={applyJsonTheme}>
            Apply JSON
          </Button>
          <Button size="small" onClick={copyJsonTheme}>
            {copiedJson ? "Copied JSON!" : "Copy JSON"}
          </Button>
        </Box>
        <Typography sx={{ my: 1 }}>Backup your theme or share it with others by copying the string above.</Typography>
        <ThemeCollaborate />
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
          <Tooltip title="Reverts all modifications back to the default theme. This is permanent.">
            <Button onClick={() => setTemplateTheme(defaultTheme)} startIcon={<HistoryIcon />}>
              Revert to Default
            </Button>
          </Tooltip>
          <Tooltip title="Move over to the theme browser's page to use one of our predefined themes.">
            <Button
              startIcon={<PaletteSharpIcon />}
              onClick={() => {
                props.onClose();
                Router.toPage(Page.ThemeBrowser);
              }}
            >
              See more themes
            </Button>
          </Tooltip>
          <Button onClick={props.onClose} sx={{ ml: "auto" }}>
            Close
          </Button>
        </Box>
      </Paper>
    </Modal>
  );
}
