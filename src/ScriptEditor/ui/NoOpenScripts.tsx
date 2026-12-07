import React, { useEffect, useState } from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import { Player } from "@player";
import type { ContentFilePath } from "../../Paths/ContentFile";
import { isLegacyScript, resolveScriptFilePath } from "../../Paths/ScriptFilePath";
import { resolveTextFilePath } from "../../Paths/TextFilePath";
import { GetServer } from "../../Server/AllServers";
import type { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { Settings } from "../../Settings/Settings";
import { ITutorial, iTutorialSteps } from "../../InteractiveTutorial";
import { ITutorialEvents } from "../../ui/InteractiveTutorial/ITutorialEvents";
import { useRerender } from "../../ui/React/hooks";
import { formatRam } from "../../ui/formatNumber";
import { Page, Router } from "../../ui/Router";
import { getDefaultNewScriptTemplate, getNewScriptTemplate, type NewScriptTemplateKind } from "./scriptEditorHelpers";

export interface NoOpenScriptsProps {
  onOpenFile: (hostname: string, filename: ContentFilePath, initialCode?: string) => void;
}

interface ServerScriptItem {
  filename: ContentFilePath;
  ramText: string | null;
}

function getSortedServerScripts(server: BaseServer): ServerScriptItem[] {
  const entries = [...server.scripts.values()].sort((a, b) => a.filename.localeCompare(b.filename));
  return entries.map((script) => {
    const ram = script.getRamUsage(server.scripts);
    const ramText = ram !== null && Number.isFinite(ram) && ram > 0 ? formatRam(ram) : null;
    return { filename: script.filename, ramText };
  });
}

export function NoOpenScripts({ onOpenFile }: NoOpenScriptsProps): React.ReactElement {
  const [newFilename, setNewFilename] = useState("");
  const [templateKind, setTemplateKind] = useState<NewScriptTemplateKind>("blank");
  const [errorMsg, setErrorMsg] = useState("");
  const rerender = useRerender();

  useEffect(() => {
    return ITutorialEvents.subscribe(rerender);
  }, [rerender]);

  const rawHome = GetServer(SpecialServers.Home);
  const home = rawHome instanceof Server ? rawHome : null;
  const isTutorialScriptStep = ITutorial.isRunning && ITutorial.currStep === iTutorialSteps.ScriptEditorEditAndSave;

  function handleReopenTutorialScript(): void {
    const tutorialPath = resolveScriptFilePath("n00dles.js");
    if (!tutorialPath) return;
    if (!home) {
      setErrorMsg("Home server is unavailable.");
      return;
    }
    const existing = home.scripts.get(tutorialPath);
    const initialCode = existing ? existing.content : getDefaultNewScriptTemplate(tutorialPath);
    onOpenFile(SpecialServers.Home, tutorialPath, initialCode);
  }
  const currentServer = GetServer(Player.currentServer);
  const homeScripts = home ? getSortedServerScripts(home) : [];
  const isBlockedDarknetServer =
    currentServer instanceof DarknetServer &&
    currentServer.hostname !== SpecialServers.DarkWeb &&
    (!(currentServer.maxRam > 0) || !currentServer.hasAdminRights);
  const remoteScripts =
    currentServer !== null && currentServer.hostname !== SpecialServers.Home && !isBlockedDarknetServer
      ? getSortedServerScripts(currentServer)
      : [];

  function handleCreateAndOpen(): void {
    const trimmed = newFilename.trim();
    if (trimmed === "") {
      setErrorMsg("Enter a filename (e.g. hack-manager.js).");
      return;
    }

    const scriptPath = resolveScriptFilePath(trimmed);
    const textPath = scriptPath ? null : resolveTextFilePath(trimmed);
    const resolvedPath: ContentFilePath | null = scriptPath ?? textPath;
    if (!resolvedPath) {
      setErrorMsg("Invalid filename or extension. Supported: .js, .jsx, .ts, .tsx, .txt, .json, .css");
      return;
    }
    if (scriptPath && isLegacyScript(scriptPath)) {
      setErrorMsg("Legacy .script files are deprecated. Use .js or .ts instead.");
      return;
    }

    if (!home) {
      setErrorMsg("Home server is unavailable.");
      return;
    }

    const existing = home.getContentFile(resolvedPath);
    if (existing) {
      setNewFilename("");
      setErrorMsg("");
      onOpenFile(SpecialServers.Home, resolvedPath, existing.content);
      return;
    }

    if (scriptPath) {
      const template = getNewScriptTemplate(scriptPath, templateKind);
      home.writeToScriptFile(scriptPath, template);
      setNewFilename("");
      setErrorMsg("");
      onOpenFile(SpecialServers.Home, scriptPath, template);
    } else if (textPath) {
      home.writeToTextFile(textPath, "");
      setNewFilename("");
      setErrorMsg("");
      onOpenFile(SpecialServers.Home, textPath, "");
    }
  }

  return (
    <Container
      disableGutters
      maxWidth="md"
      sx={{ mx: 0, p: 2, pr: { md: "180px" }, height: "100%", overflowY: "auto" }}
    >
      <Typography variant="h4" color="primary">
        Script Editor
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 2 }}>
        No files are currently open. Open an existing script, create a new one, or return to the Terminal.
      </Typography>

      {isTutorialScriptStep && (
        <Paper sx={{ p: 1.5, mb: 2, border: "1px solid", borderColor: "warning.main" }}>
          <Typography variant="h6" sx={{ color: "warning.main", mb: 0.75 }}>
            Tutorial in progress
          </Typography>
          <Typography variant="body2" sx={{ mb: 1.25 }}>
            Reopen <code>n00dles.js</code> on <code>home</code> to paste the starter code and save your first script.
          </Typography>
          <Button color="warning" onClick={handleReopenTutorialScript}>
            Reopen tutorial script (n00dles.js)
          </Button>
        </Paper>
      )}

      <Paper sx={{ p: 1.5, mb: 2 }}>
        <Typography variant="h6" color="primary" sx={{ mb: 1 }}>
          Create a new script (on home)
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
          <TextField
            value={newFilename}
            onChange={(e) => {
              setNewFilename(e.target.value);
              if (errorMsg) setErrorMsg("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCreateAndOpen();
              }
            }}
            placeholder="e.g. hack-manager.js"
            size="small"
            sx={{
              flex: 1,
              minWidth: 220,
              "& .MuiInputBase-input": {
                color: Settings.theme.primary,
                "&::placeholder": {
                  color: Settings.theme.secondary,
                  opacity: 0.85,
                },
              },
            }}
            InputProps={{ spellCheck: false }}
          />
          <Button onClick={handleCreateAndOpen}>Create &amp; Open</Button>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mt: 1 }}>
          <Typography variant="body2" color="secondary">
            Template:
          </Typography>
          <Button
            size="small"
            color={templateKind === "blank" ? "primary" : "secondary"}
            aria-pressed={templateKind === "blank"}
            onClick={() => setTemplateKind("blank")}
            sx={{
              textTransform: "none",
              borderColor: templateKind === "blank" ? "primary.main" : undefined,
            }}
          >
            Blank script
          </Button>
          <Button
            size="small"
            color={templateKind === "early-hack" ? "primary" : "secondary"}
            aria-pressed={templateKind === "early-hack"}
            onClick={() => setTemplateKind("early-hack")}
            sx={{
              textTransform: "none",
              borderColor: templateKind === "early-hack" ? "primary.main" : undefined,
            }}
          >
            Starter hack/grow/weaken (2.40GB)
          </Button>
        </Box>
        {templateKind === "early-hack" && (
          <Typography variant="caption" color="secondary" sx={{ display: "block", mt: 0.5 }}>
            Loops <code>weaken</code> &rarr; <code>grow</code> &rarr; <code>hack</code> on <code>ns.args[0]</code>{" "}
            (defaults to <code>&quot;n00dles&quot;</code>). Fits 3 threads on 8GB <code>home</code> or 1 thread on 4GB
            rooted servers. Existing files are never overwritten.
          </Typography>
        )}
        {errorMsg && (
          <Typography variant="body2" color="error" sx={{ mt: 0.75 }}>
            {errorMsg}
          </Typography>
        )}
      </Paper>

      <Paper sx={{ p: 1.5, mb: 2 }}>
        <Typography variant="h6" color="primary" sx={{ mb: 0.5 }}>
          Open an existing script (home)
        </Typography>
        {homeScripts.length > 0 ? (
          <List dense disablePadding sx={{ maxHeight: 280, overflowY: "auto" }}>
            {homeScripts.map(({ filename, ramText }) => (
              <ListItemButton
                key={filename}
                onClick={() => onOpenFile(SpecialServers.Home, filename)}
                sx={{ display: "flex", justifyContent: "space-between", gap: 2, px: 1 }}
              >
                <Typography color="primary">{filename}</Typography>
                {ramText && (
                  <Typography variant="body2" color="secondary">
                    {ramText}
                  </Typography>
                )}
              </ListItemButton>
            ))}
          </List>
        ) : (
          <Typography variant="body2" color="secondary">
            No scripts on home yet. Create one above or use <code>nano FILENAME</code> in the Terminal.
          </Typography>
        )}
      </Paper>

      {currentServer !== null && remoteScripts.length > 0 && (
        <Paper sx={{ p: 1.5, mb: 2 }}>
          <Typography variant="h6" color="primary" sx={{ mb: 0.5 }}>
            Scripts on {currentServer.hostname}
          </Typography>
          <List dense disablePadding sx={{ maxHeight: 220, overflowY: "auto" }}>
            {remoteScripts.map(({ filename, ramText }) => (
              <ListItemButton
                key={`${currentServer.hostname}:${filename}`}
                onClick={() => onOpenFile(currentServer.hostname, filename)}
                sx={{ display: "flex", justifyContent: "space-between", gap: 2, px: 1 }}
              >
                <Typography color="primary">{filename}</Typography>
                {ramText && (
                  <Typography variant="body2" color="secondary">
                    {ramText}
                  </Typography>
                )}
              </ListItemButton>
            ))}
          </List>
        </Paper>
      )}

      <Button onClick={() => Router.toPage(Page.Terminal)}>Go to Terminal</Button>
    </Container>
  );
}
