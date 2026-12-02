import { Box, Button, Container, Paper, TextField, Typography } from "@mui/material";
import React, { useEffect, useState } from "react";
import { Player } from "@player";
import { GameOptionsSidebar } from "./GameOptionsSidebar";
import { GameplayPage } from "./GameplayPage";
import { InterfacePage } from "./InterfacePage";
import { MiscPage } from "./MiscPage";
import { NumericDisplayPage } from "./NumericDisplayOptions";
import { RemoteAPIPage } from "./RemoteAPIPage";
import { SystemPage } from "./SystemPage";
import { KeyBindingPage } from "./KeyBindingPage";
import { searchOptionsCatalog } from "./optionsSearch";
import { EventEmitter } from "../../utils/EventEmitter";

export type OptionsTabName =
  | "System"
  | "Interface"
  | "Numeric Display"
  | "Gameplay"
  | "Misc"
  | "Remote API"
  | "Key Binding";

interface IProps {
  tab?: OptionsTabName;
  save: () => void;
  export: () => void;
  forceKill: () => void;
  softReset: () => void;
  reactivateTutorial: () => void;
}

const tabs: Record<OptionsTabName, React.ReactNode> = {
  System: <SystemPage />,
  Interface: <InterfacePage />,
  "Numeric Display": <NumericDisplayPage />,
  Gameplay: <GameplayPage />,
  Misc: <MiscPage />,
  "Remote API": <RemoteAPIPage />,
  "Key Binding": <KeyBindingPage />,
};

export const GameOptionsPageEvents = new EventEmitter<[OptionsTabName]>();

export function GameOptionsRoot(props: IProps): React.ReactElement {
  const [currentTab, setCurrentTab] = useState<OptionsTabName>(props.tab ?? "System");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (props.tab !== undefined) {
      setCurrentTab(props.tab);
    }
  }, [props.tab]);

  useEffect(
    () =>
      GameOptionsPageEvents.subscribe((tab: OptionsTabName) => {
        setCurrentTab(tab);
      }),
    [],
  );

  const hasSearchQuery = searchQuery.trim().length > 0;
  const searchMatches = hasSearchQuery
    ? searchOptionsCatalog(searchQuery, { hasBladeburner: Boolean(Player.bladeburner) })
    : [];

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Typography variant="h4">Options</Typography>
      <Box sx={{ my: 1 }}>
        <TextField
          fullWidth
          size="small"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search settings (e.g. autosave, ascii, currency, hotkeys)"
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
        {hasSearchQuery && (
          <Paper sx={{ p: 1, mt: 0.75 }}>
            {searchMatches.length === 0 ? (
              <Typography variant="body2" color="secondary">
                No matching settings found.
              </Typography>
            ) : (
              <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                {searchMatches.slice(0, 8).map((entry) => (
                  <Box
                    key={entry.id}
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 1,
                    }}
                  >
                    <Typography variant="body2">
                      {entry.label}{" "}
                      <Box component="span" sx={{ color: "secondary.main" }}>
                        ({entry.tab})
                      </Box>
                    </Typography>
                    <Button
                      size="small"
                      onClick={() => {
                        setCurrentTab(entry.tab);
                        setSearchQuery("");
                      }}
                    >
                      Open {entry.tab}
                    </Button>
                  </Box>
                ))}
              </Box>
            )}
          </Paper>
        )}
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "minmax(240px, 1fr) minmax(0, 3fr)" },
          gap: 1,
        }}
      >
        <GameOptionsSidebar
          tab={currentTab}
          setTab={setCurrentTab}
          save={props.save}
          export={props.export}
          forceKill={props.forceKill}
          softReset={props.softReset}
          reactivateTutorial={props.reactivateTutorial}
        />
        <Box sx={{ minWidth: 0 }}>{tabs[currentTab]}</Box>
      </Box>
    </Container>
  );
}
