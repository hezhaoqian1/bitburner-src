import React, { useEffect, useRef, useState } from "react";
import _ from "lodash";

import { Grid, Box, Button, IconButton, Paper, TextField, Tooltip, Typography } from "@mui/material";
import { History, Reply } from "@mui/icons-material";
import { Color, ColorPicker } from "material-ui-color";

import { Settings } from "../../Settings/Settings";
import { useRerender } from "../../ui/React/hooks";
import { Modal } from "../../ui/React/Modal";
import { OptionSwitch } from "../../ui/React/OptionSwitch";

import { defaultMonacoTheme } from "./themes";
import { assertAndSanitizeEditorTheme } from "../../JsonSchema/JSONSchemaAssertion";

type ColorEditorProps = {
  label: string;
  themePath: string;
  color: string | undefined;
  onColorChange: (name: string, value: string) => void;
  defaultColor: string;
};

// Slightly tweaked version of the same function found in game options
function ColorEditor({ label, themePath, onColorChange, color, defaultColor }: ColorEditorProps): React.ReactElement {
  if (color === undefined) {
    console.error(`color ${themePath} was undefined, reverting to default`);
    color = defaultColor;
  }

  return (
    <Box sx={{ display: "flex", alignItems: "center", width: "100%", my: 1 }}>
      <Tooltip title={label}>
        <TextField
          label={themePath}
          value={"#" + color}
          sx={{ flex: 1 }}
          InputProps={{
            readOnly: true,
            startAdornment: (
              <ColorPicker
                hideTextfield
                deferred
                value={"#" + color}
                onChange={(newColor: Color) => onColorChange(themePath, newColor.hex)}
                disableAlpha
              />
            ),
          }}
        />
      </Tooltip>
      <Tooltip title={`Reset ${themePath} to default (#${defaultColor})`}>
        <IconButton aria-label={`Reset ${themePath} to default`} onClick={() => onColorChange(themePath, defaultColor)}>
          <Reply color="primary" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

type ThemeEditorProps = {
  onClose: () => void;
  onChange: () => void;
  open: boolean;
};

export function ThemeEditorModal(props: ThemeEditorProps): React.ReactElement {
  const rerender = useRerender();
  const [jsonDraft, setJsonDraft] = useState<string>(() => JSON.stringify(Settings.EditorTheme, undefined, 2));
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
    setJsonDraft(JSON.stringify(Settings.EditorTheme, undefined, 2));
    setJsonError(null);
    setCopiedJson(false);
  }, [props.open]);

  function onThemePropChange(prop: string, value: string): void {
    const nextTheme = _.cloneDeep(Settings.EditorTheme);
    _.set(nextTheme, prop, value);
    Settings.EditorTheme = nextTheme;
    setJsonDraft(JSON.stringify(nextTheme, undefined, 2));
    setJsonError(null);
    props.onChange();
    rerender();
  }

  function applyJsonTheme(): void {
    let themeData: unknown;
    try {
      themeData = JSON.parse(jsonDraft);
      assertAndSanitizeEditorTheme(themeData);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      setJsonError(`Invalid theme JSON: ${msg}`);
      return;
    }
    const nextTheme = _.merge(_.cloneDeep(defaultMonacoTheme), themeData);
    Settings.EditorTheme = nextTheme;
    setJsonDraft(JSON.stringify(nextTheme, undefined, 2));
    setJsonError(null);
    props.onChange();
    rerender();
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

  const onResetToDefault = (): void => {
    const resetTheme = _.cloneDeep(defaultMonacoTheme);
    Settings.EditorTheme = resetTheme;
    setJsonDraft(JSON.stringify(resetTheme, undefined, 2));
    setJsonError(null);
    props.onChange();
    rerender();
  };

  const hasPendingJson = jsonDraft !== JSON.stringify(Settings.EditorTheme, undefined, 2);

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography variant="h4">Customize Editor theme</Typography>
      <Typography>Hover over input boxes for more information</Typography>
      <Paper sx={{ p: 1, my: 1 }}>
        <OptionSwitch
          checked={Settings.EditorTheme.base === "vs"}
          onChange={(val) => {
            onThemePropChange("base", val ? "vs" : "vs-dark");
          }}
          text="Use light theme as base"
          tooltip={
            <>
              If enabled, the <code>vs</code> light theme will be used as the theme base, otherwise,{" "}
              <code>vs-dark</code> will be used.
            </>
          }
        />
        <Grid container gap={1} columns={2}>
          <Grid item>
            <Typography variant="h6">UI</Typography>
            <ColorEditor
              label="Background color"
              themePath="common.bg"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.common.bg}
              defaultColor={defaultMonacoTheme.common.bg}
            />
            <ColorEditor
              label="Current line and minimap background color"
              themePath="ui.line"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.ui.line}
              defaultColor={defaultMonacoTheme.ui.line}
            />
            <ColorEditor
              label="Base text color"
              themePath="common.fg"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.common.fg}
              defaultColor={defaultMonacoTheme.common.fg}
            />
            <ColorEditor
              label="Popup background color"
              themePath="ui.panel.bg"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.ui.panel.bg}
              defaultColor={defaultMonacoTheme.ui.panel.bg}
            />
            <ColorEditor
              label="Background color for selected item in popup"
              themePath="ui.panel.selected"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.ui.panel.selected}
              defaultColor={defaultMonacoTheme.ui.panel.selected}
            />
            <ColorEditor
              label="Popup border color"
              themePath="ui.panel.border"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.ui.panel.border}
              defaultColor={defaultMonacoTheme.ui.panel.border}
            />
            <ColorEditor
              label="Background color of highlighted text"
              themePath="ui.selection.bg"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.ui.selection.bg}
              defaultColor={defaultMonacoTheme.ui.selection.bg}
            />
          </Grid>
          <Grid item>
            <Typography variant="h6">Syntax</Typography>
            <ColorEditor
              label="Numbers, function names, and other key vars"
              themePath="common.accent"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.common.accent}
              defaultColor={defaultMonacoTheme.common.accent}
            />
            <ColorEditor
              label="Keywords"
              themePath="syntax.keyword"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.keyword}
              defaultColor={defaultMonacoTheme.syntax.keyword}
            />
            <ColorEditor
              label="Strings"
              themePath="syntax.string"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.string}
              defaultColor={defaultMonacoTheme.syntax.string}
            />
            <ColorEditor
              label="Regexp literals as well as escapes within strings"
              themePath="syntax.regexp"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.regexp}
              defaultColor={defaultMonacoTheme.syntax.regexp}
            />
            <ColorEditor
              label="Constants"
              themePath="syntax.constant"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.constant}
              defaultColor={defaultMonacoTheme.syntax.constant}
            />
            <ColorEditor
              label="Entities"
              themePath="syntax.entity"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.entity}
              defaultColor={defaultMonacoTheme.syntax.entity}
            />
            <ColorEditor
              label="'this', 'ns', types, and tags"
              themePath="syntax.tag"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.tag}
              defaultColor={defaultMonacoTheme.syntax.tag}
            />
            <ColorEditor
              label="Netscript functions and constructors"
              themePath="syntax.markup"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.markup}
              defaultColor={defaultMonacoTheme.syntax.markup}
            />
            <ColorEditor
              label="Errors"
              themePath="syntax.error"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.error}
              defaultColor={defaultMonacoTheme.syntax.error}
            />
            <ColorEditor
              label="Comments"
              themePath="syntax.comment"
              onColorChange={onThemePropChange}
              color={Settings.EditorTheme.syntax.comment}
              defaultColor={defaultMonacoTheme.syntax.comment}
            />
          </Grid>
        </Grid>
      </Paper>
      <Paper sx={{ p: 1 }}>
        <TextField
          multiline
          fullWidth
          maxRows={10}
          label={"import / export theme"}
          value={jsonDraft}
          error={jsonError !== null}
          onChange={(event) => {
            setJsonDraft(event.target.value);
            if (jsonError !== null) {
              setJsonError(null);
            }
          }}
        />
        {jsonError !== null && (
          <Typography variant="body2" sx={{ color: "error.main", mt: 0.75 }}>
            {jsonError}
          </Typography>
        )}
        {hasPendingJson && jsonError === null && (
          <Typography variant="caption" sx={{ display: "block", color: "warning.main", mt: 0.75 }}>
            Unapplied JSON changes — click Apply JSON to apply.
          </Typography>
        )}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
          <Button
            size="small"
            color={hasPendingJson && jsonError === null ? "warning" : "primary"}
            onClick={applyJsonTheme}
          >
            Apply JSON
          </Button>
          <Button size="small" onClick={copyJsonTheme}>
            {copiedJson ? "Copied JSON!" : "Copy JSON"}
          </Button>
          <Button size="small" onClick={onResetToDefault} startIcon={<History />}>
            Reset to default
          </Button>
          <Button size="small" onClick={props.onClose} sx={{ ml: "auto" }}>
            Close
          </Button>
        </Box>
      </Paper>
    </Modal>
  );
}
