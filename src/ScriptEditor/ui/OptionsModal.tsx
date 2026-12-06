import React, { ReactElement, useEffect, useState } from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Select from "@mui/material/Select";
import Switch from "@mui/material/Switch";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import EditIcon from "@mui/icons-material/Edit";

import { useBoolean } from "../../ui/React/hooks";
import { Modal } from "../../ui/React/Modal";
import { ThemeEditorModal } from "./ThemeEditorModal";
import { CursorBlinking, CursorStyle, Options } from "./Options";

const CURSOR_STYLES: CursorStyle[] = ["line", "block", "underline", "line-thin", "block-outline", "underline-thin"];
const CURSOR_BLINKING_MODES: CursorBlinking[] = ["blink", "smooth", "phase", "expand", "solid"];
const MIN_FONT_SIZE = 6;
const MAX_FONT_SIZE = 48;
const MIN_TAB_SIZE = 1;
const MAX_TAB_SIZE = 16;

export type OptionsModalProps = {
  open: boolean;
  options: Options;
  onClose: () => void;
  onOptionChange: (option: keyof Options, value: Options[keyof Options]) => void;
  onThemeChange: () => void;
};

export function OptionsModal(props: OptionsModalProps): ReactElement {
  const [themeEditorOpen, { on: openThemeEditor, off: closeThemeEditor }] = useBoolean(false);
  const [fontSizeDraft, setFontSizeDraft] = useState<string>(() => String(props.options.fontSize));
  const [tabSizeDraft, setTabSizeDraft] = useState<string>(() => String(props.options.tabSize));

  useEffect(() => {
    setFontSizeDraft(String(props.options.fontSize));
    setTabSizeDraft(String(props.options.tabSize));
  }, [props.open, props.options.fontSize, props.options.tabSize]);

  const onFontSizeChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const raw = event.target.value;
    setFontSizeDraft(raw);
    if (/^\d+$/.test(raw)) {
      const parsed = Number(raw);
      if (parsed >= MIN_FONT_SIZE && parsed <= MAX_FONT_SIZE) {
        props.onOptionChange("fontSize", parsed);
      }
    }
  };

  const onFontSizeBlur = (): void => {
    const currentValue = String(props.options.fontSize);
    const trimmed = fontSizeDraft.trim();
    if (trimmed === currentValue) {
      if (fontSizeDraft !== currentValue) {
        setFontSizeDraft(currentValue);
      }
      return;
    }
    if (/^\d+$/.test(trimmed)) {
      const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Number(trimmed)));
      if (clamped !== props.options.fontSize) {
        props.onOptionChange("fontSize", clamped);
      }
      setFontSizeDraft(String(clamped));
    } else {
      setFontSizeDraft(currentValue);
    }
  };

  const onTabSizeChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const raw = event.target.value;
    setTabSizeDraft(raw);
    if (/^\d+$/.test(raw)) {
      const parsed = Number(raw);
      if (parsed >= MIN_TAB_SIZE && parsed <= MAX_TAB_SIZE) {
        props.onOptionChange("tabSize", parsed);
      }
    }
  };

  const onTabSizeBlur = (): void => {
    const currentValue = String(props.options.tabSize);
    const trimmed = tabSizeDraft.trim();
    if (trimmed === currentValue) {
      if (tabSizeDraft !== currentValue) {
        setTabSizeDraft(currentValue);
      }
      return;
    }
    if (/^\d+$/.test(trimmed)) {
      const clamped = Math.min(MAX_TAB_SIZE, Math.max(MIN_TAB_SIZE, Number(trimmed)));
      if (clamped !== props.options.tabSize) {
        props.onOptionChange("tabSize", clamped);
      }
      setTabSizeDraft(String(clamped));
    } else {
      setTabSizeDraft(currentValue);
    }
  };

  return (
    <Modal open={props.open} onClose={props.onClose}>
      {themeEditorOpen && (
        <ThemeEditorModal open={themeEditorOpen} onChange={props.onThemeChange} onClose={closeThemeEditor} />
      )}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Typography>Theme: </Typography>
          <Select onChange={(event) => props.onOptionChange("theme", event.target.value)} value={props.options.theme}>
            <MenuItem value="monokai">monokai</MenuItem>
            <MenuItem value="solarized-dark">solarized-dark</MenuItem>
            <MenuItem value="solarized-light">solarized-light</MenuItem>
            <MenuItem value="vs-dark">dark</MenuItem>
            <MenuItem value="light">light</MenuItem>
            <MenuItem value="dracula">dracula</MenuItem>
            <MenuItem value="one-dark">one-dark</MenuItem>
            <MenuItem value="customTheme">Custom theme</MenuItem>
          </Select>
          <Button onClick={openThemeEditor} startIcon={<EditIcon />}>
            Edit custom theme
          </Button>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Indent using spaces: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("insertSpaces", e.target.checked)}
            checked={props.options.insertSpaces}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Tab size: </Typography>
          <TextField
            type="number"
            inputProps={{ min: MIN_TAB_SIZE, max: MAX_TAB_SIZE }}
            value={tabSizeDraft}
            onChange={onTabSizeChange}
            onBlur={onTabSizeBlur}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onTabSizeBlur();
              }
            }}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Auto-detect indentation: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("detectIndentation", e.target.checked)}
            checked={props.options.detectIndentation}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Word wrap: </Typography>
          <Select
            onChange={(event) => props.onOptionChange("wordWrap", event.target.value)}
            value={props.options.wordWrap}
          >
            <MenuItem value={"off"}>Off</MenuItem>
            <MenuItem value={"on"}>On</MenuItem>
            <MenuItem value={"bounded"}>Bounded</MenuItem>
            <MenuItem value={"wordWrapColumn"}>Word Wrap Column</MenuItem>
          </Select>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Font family: </Typography>
          <TextField
            type="text"
            value={props.options.fontFamily}
            onChange={(e) => props.onOptionChange("fontFamily", e.target.value)}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Font size: </Typography>
          <TextField
            type="number"
            inputProps={{ min: MIN_FONT_SIZE, max: MAX_FONT_SIZE }}
            value={fontSizeDraft}
            onChange={onFontSizeChange}
            onBlur={onFontSizeBlur}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onFontSizeBlur();
              }
            }}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Enable font ligatures: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("fontLigatures", e.target.checked)}
            checked={props.options.fontLigatures}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Cursor style: </Typography>
          <Select
            onChange={(event) => props.onOptionChange("cursorStyle", event.target.value)}
            value={props.options.cursorStyle}
          >
            {CURSOR_STYLES.map((cursorStyle) => (
              <MenuItem key={cursorStyle} value={cursorStyle}>
                {cursorStyle}
              </MenuItem>
            ))}
          </Select>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Cursor blinking: </Typography>
          <Select
            onChange={(event) => props.onOptionChange("cursorBlinking", event.target.value)}
            value={props.options.cursorBlinking}
          >
            {CURSOR_BLINKING_MODES.map((cursorBlinking) => (
              <MenuItem key={cursorBlinking} value={cursorBlinking}>
                {cursorBlinking}
              </MenuItem>
            ))}
          </Select>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Run Beautify on Save: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("beautifyOnSave", e.target.checked)}
            checked={props.options.beautifyOnSave}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Enable Sticky Scroll: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("stickyScroll", { enabled: e.target.checked })}
            checked={Boolean(props.options.stickyScroll?.enabled)}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Enable Minimap: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("minimap", { enabled: e.target.checked })}
            checked={Boolean(props.options.minimap?.enabled)}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography marginRight={"auto"}>Autosave on focus change: </Typography>
          <Switch
            onChange={(e) => props.onOptionChange("autoSaveOnFocusChange", e.target.checked)}
            checked={props.options.autoSaveOnFocusChange}
          />
        </Box>

        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1 }}>
          <Button onClick={props.onClose}>Close</Button>
        </Box>
      </Box>
    </Modal>
  );
}
