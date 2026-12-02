import React, { useEffect, useState } from "react";
import Typography from "@mui/material/Typography";
import Paper from "@mui/material/Paper";
import { ThemeEvents } from "./Theme";
import { Settings } from "../../Settings/Settings";
import { getPredefinedThemes, IPredefinedTheme } from "../Themes";
import { Box, ButtonGroup, Button, TextField } from "@mui/material";
import { ThemeEditorButton } from "./ThemeEditorButton";
import { StyleEditorButton } from "./StyleEditorButton";
import { ThemeEntry } from "./ThemeEntry";
import { ThemeCollaborate } from "./ThemeCollaborate";
import { Modal } from "../../ui/React/Modal";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { Page, Router } from "../../ui/Router";
import { ToastVariant } from "@enums";

// Everything dies when the theme gets reloaded, so we'll keep the current scroll to not jump around.
let previousScrollY = 0;

export function ThemeBrowser(): React.ReactElement {
  const [modalOpen, setModalOpen] = useState(false);
  const [modalImageSrc, setModalImageSrc] = useState<string | undefined>();
  const [searchQuery, setSearchQuery] = useState("");
  const predefinedThemes = getPredefinedThemes();
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredThemeEntries = predefinedThemes
    ? Object.entries(predefinedThemes).filter(([, templateTheme]) => {
        if (normalizedQuery === "") {
          return true;
        }
        const haystack = `${templateTheme.name} ${templateTheme.credit} ${templateTheme.description}`.toLowerCase();
        return haystack.includes(normalizedQuery);
      })
    : [];

  const themes = filteredThemeEntries.map(([key, templateTheme]) => (
    <ThemeEntry key={key} theme={templateTheme} onActivated={() => setTheme(templateTheme)} onImageClick={handleZoom} />
  ));

  function setTheme(theme: IPredefinedTheme): void {
    previousScrollY = window.scrollY;
    const previousColors = { ...Settings.theme };
    Object.assign(Settings.theme, theme.colors);
    ThemeEvents.emit();
    SnackbarEvents.emit(
      <>
        Updated theme to "<strong>{theme.name}</strong>"
        <Button
          sx={{ ml: 1 }}
          color="secondary"
          size="small"
          onClick={() => {
            Object.assign(Settings.theme, previousColors);
            ThemeEvents.emit();
          }}
        >
          UNDO
        </Button>
      </>,
      ToastVariant.INFO,
      30000,
    );
  }

  function handleZoom(src: string): void {
    previousScrollY = window.scrollY;
    setModalImageSrc(src);
    setModalOpen(true);
  }

  function handleCloseZoom(): void {
    previousScrollY = window.scrollY;
    setModalOpen(false);
  }

  useEffect(() => {
    const rafId = requestAnimationFrame(() => window.scrollTo(0, previousScrollY));
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <Box sx={{ mx: 2, pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
        <Typography variant="h4">Theme Browser</Typography>
        <Button size="small" onClick={() => Router.toPage(Page.Options, {})}>
          Back to Options
        </Button>
      </Box>
      <Paper sx={{ px: 2, py: 1, my: 1 }}>
        <ThemeCollaborate />
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mb: 2 }}>
          <ButtonGroup>
            <ThemeEditorButton />
            <StyleEditorButton />
          </ButtonGroup>
          <TextField
            size="small"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search themes by name, author, or description"
            sx={{ minWidth: "240px", flexGrow: 1 }}
            InputProps={
              searchQuery.length > 0
                ? {
                    endAdornment: (
                      <Button size="small" onClick={() => setSearchQuery("")}>
                        Clear
                      </Button>
                    ),
                  }
                : undefined
            }
          />
        </Box>
        {themes.length === 0 ? (
          <Typography variant="body2" color="secondary" sx={{ my: 2 }}>
            No themes match &quot;{searchQuery.trim()}&quot;.
          </Typography>
        ) : (
          <Box sx={{ display: "flex", flexWrap: "wrap" }}>{themes}</Box>
        )}
        <Modal open={modalOpen} onClose={handleCloseZoom}>
          <img src={modalImageSrc} style={{ width: "100%" }} />
        </Modal>
      </Paper>
    </Box>
  );
}
