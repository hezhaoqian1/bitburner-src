import React, { useState, useEffect, useRef } from "react";
import { Theme } from "@mui/material/styles";
import { makeStyles } from "tss-react/mui";
import { Paper, Popper, TextField, Typography } from "@mui/material";

import { KEY } from "../../utils/KeyboardEventKey";
import { Terminal } from "../../Terminal";
import { Player } from "@player";
import { extractCurrentText, getTabCompletionPossibilities } from "../getTabCompletionPossibilities";
import { Settings } from "../../Settings/Settings";
import { longestCommonStart } from "../../utils/StringHelperFunctions";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";

const useStyles = makeStyles()((theme: Theme) => ({
  input: {
    backgroundColor: theme.colors.backgroundprimary,
  },
  nopadding: {
    padding: theme.spacing(0),
  },
  preformatted: {
    margin: theme.spacing(0),
  },
  absolute: {
    margin: theme.spacing(0),
    position: "absolute",
    bottom: "12px",
    opacity: "0.75",
    maxWidth: "100%",
    whiteSpace: "pre",
    overflow: "hidden",
    pointerEvents: "none",
  },
}));

// Save command in case we de-load this screen.
let command = "";

interface TerminalInputProps {
  hostname?: string;
  cwd?: string;
  actionActive?: boolean;
  onCommandSubmit?: () => void;
}

export const TerminalInput = React.memo(function TerminalInput(props: TerminalInputProps): React.ReactElement {
  const terminalInput = useRef<HTMLInputElement>(null);

  const [value, setValue] = useState(command);
  const [postUpdateValue, setPostUpdateValue] = useState<{ postUpdate: () => void } | null>();
  const [possibilities, setPossibilities] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<string[]>([]);
  const [searchResultsIndex, setSearchResultsIndex] = useState(0);
  const [autofilledValue, setAutofilledValue] = useState(false);
  const { classes } = useStyles();

  const currentHostname = props.hostname ?? Player.getCurrentServer().hostname;
  const currentCwd = props.cwd ?? Terminal.cwd();
  const isActionActive = props.actionActive ?? Terminal.action !== null;

  const syncCommandHistoryFromPlayer = (): void => {
    // If we have no data in the current terminal history, initialize it from the player save
    if (Terminal.commandHistory.length === 0 && Player.terminalCommandHistory.length > 0) {
      Terminal.commandHistory = Player.terminalCommandHistory.filter((cmd): cmd is string => typeof cmd === "string");
      Terminal.commandHistoryIndex = Terminal.commandHistory.length;
    }
  };

  useEffect(() => {
    syncCommandHistoryFromPlayer();
  }, []);

  // Need to run after state updates, for example if we need to move cursor
  // *after* we modify input
  useEffect(() => {
    if (postUpdateValue?.postUpdate) {
      postUpdateValue.postUpdate();
      setPostUpdateValue(null);
    }
  }, [postUpdateValue]);

  function saveValue(newValue: string, postUpdate?: () => void): void {
    /**
     * There are reports of a crash caused by "value" (the React state) being undefined. It means that a caller of this
     * function passes undefined to the first parameter. Currently, we don't know which caller does that, so we put this
     * safety check here to mitigate the crash and gather more debug information.
     */
    if (newValue == null) {
      exceptionAlert(
        new Error(
          `saveValue was called with invalid value.\n` +
            `command: ${command}\nterminalInput.current.value: ${terminalInput.current?.value}\nvalue: ${value}\n` +
            `possibilities: ${possibilities}\nsearchResults: ${searchResults}\nsearchResultsIndex: ${searchResultsIndex}\n` +
            `Terminal.commandHistory: ${Terminal.commandHistory}\nTerminal.commandHistoryIndex: ${Terminal.commandHistoryIndex}`,
        ),
        true,
      );
      return;
    }
    command = newValue;
    setValue(newValue);

    if (postUpdate) {
      setPostUpdateValue({ postUpdate });
    }
  }

  function handleValueChange(event: React.ChangeEvent<HTMLInputElement>): void {
    saveValue(event.target.value);
    setPossibilities([]);
    setSearchResults([]);
    setAutofilledValue(false);
  }

  function resetSearch(isAutofilled = false) {
    setSearchResults([]);
    setAutofilledValue(isAutofilled);
    setSearchResultsIndex(0);
  }

  function getSearchSuggestionPrespace() {
    const currentPrefix = `[${currentHostname} /${currentCwd}]> `;
    const prefixLength = `${currentPrefix}${value}`.length;
    return Array<string>(prefixLength).fill(" ");
  }

  function modifyInput(mod: Modification): void {
    const ref = terminalInput.current;
    if (!ref) return;
    const inputLength = value.length;
    const start = ref.selectionStart;
    if (start === null) return;
    const inputText = ref.value;

    switch (mod) {
      case "backspace":
        if (start > 0 && start <= inputLength + 1) {
          saveValue(inputText.slice(0, start - 1) + inputText.slice(start));
        }
        break;
      case "deletewordbefore": // Delete rest of word before the cursor
        for (let delStart = start - 1; delStart > -2; --delStart) {
          if ((inputText.charAt(delStart) === KEY.SPACE || delStart === -1) && delStart !== start - 1) {
            saveValue(inputText.slice(0, delStart + 1) + inputText.slice(start), () => {
              // Move cursor to correct location
              // foo bar |baz bum --> foo |baz bum
              const ref = terminalInput.current;
              ref?.setSelectionRange(delStart + 1, delStart + 1);
            });
            return;
          }
        }
        break;
      case "deletewordafter": // Delete rest of word after the cursor, including trailing space
        for (let delStart = start + 1; delStart <= value.length + 1; ++delStart) {
          if (inputText.charAt(delStart) === KEY.SPACE || delStart === value.length + 1) {
            saveValue(inputText.slice(0, start) + inputText.slice(delStart + 1), () => {
              // Move cursor to correct location
              // foo bar |baz bum --> foo bar |bum
              const ref = terminalInput.current;
              ref?.setSelectionRange(start, start);
            });
            return;
          }
        }
        break;
      case "clearafter": // Deletes everything after cursor
        saveValue(inputText.slice(0, start));
        break;
      case "clearbefore": // Deletes everything before cursor
        saveValue(inputText.slice(start), () => moveTextCursor("home"));
        break;
      case "clearall": // Deletes everything in the input
        saveValue("");
        resetSearch();
        break;
    }
  }

  function moveTextCursor(loc: Location): void {
    const ref = terminalInput.current;
    if (!ref) return;
    const inputLength = ref.value.length;
    const start = ref.selectionStart;
    if (start === null) return;

    switch (loc) {
      case "home":
        ref.setSelectionRange(0, 0);
        break;
      case "end":
        ref.setSelectionRange(inputLength, inputLength);
        break;
      case "prevchar":
        if (start > 0) {
          ref.setSelectionRange(start - 1, start - 1);
        }
        break;
      case "prevword":
        for (let i = start - 2; i >= 0; --i) {
          if (ref.value.charAt(i) === KEY.SPACE) {
            ref.setSelectionRange(i + 1, i + 1);
            return;
          }
        }
        ref.setSelectionRange(0, 0);
        break;
      case "nextchar":
        ref.setSelectionRange(start + 1, start + 1);
        break;
      case "nextword":
        for (let i = start + 1; i <= inputLength; ++i) {
          if (ref.value.charAt(i) === KEY.SPACE) {
            ref.setSelectionRange(i, i);
            return;
          }
        }
        ref.setSelectionRange(inputLength, inputLength);
        break;
      default:
        console.warn("Invalid loc argument in Terminal.moveTextCursor()");
        break;
    }
  }

  // Catch all key inputs and redirect them to the terminal.
  useEffect(() => {
    function keyDown(this: Document, event: KeyboardEvent): void {
      if (Terminal.contractOpen || Terminal.nsPromptApiOpen) {
        return;
      }
      const ref = terminalInput.current;
      const target = event.target;
      const hasOpenModal = document.querySelector(".MuiModal-root:not(.MuiModal-hidden), [role='dialog']") !== null;
      const isOtherEditableTarget =
        (target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLElement && target.isContentEditable)) &&
        target !== ref;

      if (Terminal.action !== null && event.key.toLowerCase() === KEY.C && event.ctrlKey) {
        const selectedText = window.getSelection()?.toString() ?? "";
        const hasInputSelection =
          target === ref &&
          ref !== null &&
          ref.selectionStart !== null &&
          ref.selectionEnd !== null &&
          ref.selectionStart !== ref.selectionEnd;
        if (selectedText.length > 0 || hasOpenModal || isOtherEditableTarget || hasInputSelection) {
          return;
        }
        Terminal.action.cancel();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Don't steal focus when a modal or dialog is open
      if (hasOpenModal) {
        return;
      }
      // Don't steal focus from other input elements
      if (isOtherEditableTarget) {
        return;
      }
      if (ref) ref.focus();
    }
    document.addEventListener("keydown", keyDown);
    return () => document.removeEventListener("keydown", keyDown);
  }, []);

  async function handleTerminalInputKeyDown(
    event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): Promise<void> {
    const ref = terminalInput.current;

    // Run command or insert newline
    if (event.key === KEY.ENTER) {
      event.preventDefault();
      const command = searchResults.length ? searchResults[searchResultsIndex] ?? value : value;
      props.onCommandSubmit?.();
      Terminal.print(`[${Player.getCurrentServer().hostname} /${Terminal.cwd()}]> ${command}`);
      if (command) {
        void Terminal.executeCommands(command); // Async function, errors will hit the uncaught handler
        saveValue("");
        resetSearch();
      }
      return;
    }

    // Autocomplete
    if (event.key === KEY.TAB) {
      if (event.altKey || event.ctrlKey) {
        return;
      }
      event.preventDefault();
      if (searchResults.length) {
        const selected = searchResults[searchResultsIndex];
        if (selected !== undefined) {
          saveValue(selected);
        }
        resetSearch(true);
        return;
      }
      const possibilities = await getTabCompletionPossibilities(value, Terminal.cwd());
      if (possibilities.length === 0) return;

      setSearchResults([]);
      // Use quote-aware replacement: if mid-quote, replace from the opening quote
      const currentText = extractCurrentText(value);
      const replacePattern = currentText.startsWith('"') ? /"[^"]*$/ : /[^ ]*$/;
      if (possibilities.length === 1) {
        saveValue(value.replace(replacePattern, possibilities[0]) + " ");
        return;
      }
      // More than one possibility, check to see if there is a longer common string than currentText.
      const longestMatch = longestCommonStart(possibilities);
      saveValue(value.replace(replacePattern, longestMatch));
      setPossibilities(possibilities);
    }

    // Clear screen.
    if (event.key === KEY.L && event.ctrlKey) {
      event.preventDefault();
      Terminal.clear();
    }

    // Select previous command.
    if (event.key === KEY.UP_ARROW || (Settings.EnableBashHotkeys && event.key === KEY.P && event.ctrlKey)) {
      if (Settings.EnableBashHotkeys || (Settings.EnableHistorySearch && value)) {
        event.preventDefault();
      }
      syncCommandHistoryFromPlayer();
      let i = Terminal.commandHistoryIndex;
      const len = Terminal.commandHistory.length;

      if (len == 0) {
        return;
      }

      // If there is a partial command in the terminal, hitting "up" will filter the history
      if (value && !autofilledValue && Settings.EnableHistorySearch) {
        if (searchResults.length > 0) {
          setSearchResultsIndex((searchResultsIndex + 1) % searchResults.length);
          return;
        }
        const newResults = [...new Set(Terminal.commandHistory.filter((item) => item?.startsWith(value)).reverse())];

        if (newResults.length) {
          setSearchResults(newResults);
        }
        // Prevent moving through the history when the user has a search term even if there are
        // no search results, to be consistent with zsh-type terminal behavior
        return;
      }

      if (i < 0 || i > len) {
        i = Terminal.commandHistoryIndex = len;
      }

      if (i != 0) {
        i = --Terminal.commandHistoryIndex;
      }
      const prevCommand = Terminal.commandHistory[i];
      if (prevCommand !== undefined) {
        saveValue(prevCommand, () => moveTextCursor("end"));
      }
      resetSearch(true);
    }

    // Select next command
    if (
      event.key === KEY.DOWN_ARROW ||
      (Settings.EnableBashHotkeys && (event.key === KEY.N || event.key === KEY.M) && event.ctrlKey)
    ) {
      if (Settings.EnableBashHotkeys) {
        event.preventDefault();
      }
      if (searchResults.length > 0) {
        setSearchResultsIndex(searchResultsIndex === 0 ? searchResults.length - 1 : searchResultsIndex - 1);
        return;
      }

      syncCommandHistoryFromPlayer();
      let i = Terminal.commandHistoryIndex;
      const len = Terminal.commandHistory.length;

      if (len == 0) {
        return;
      }
      if (i < 0 || i > len) {
        i = Terminal.commandHistoryIndex = len;
      }

      // Latest command, put nothing
      if (i == len || i == len - 1) {
        Terminal.commandHistoryIndex = len;
        saveValue("");
        resetSearch();
      } else {
        i = ++Terminal.commandHistoryIndex;
        const prevCommand = Terminal.commandHistory[i];

        if (prevCommand !== undefined) {
          saveValue(prevCommand, () => moveTextCursor("end"));
        } else {
          saveValue("");
        }
        resetSearch(true);
      }
    }

    if (event.key === KEY.ESC && (searchResults.length > 0 || possibilities.length > 0)) {
      resetSearch();
      setPossibilities([]);
    }

    // Extra Bash Emulation Hotkeys, must be enabled through options
    if (Settings.EnableBashHotkeys) {
      if (event.key === KEY.C && event.ctrlKey && ref && ref.selectionStart === ref.selectionEnd) {
        event.preventDefault();
        Terminal.print(`[${Player.getCurrentServer().hostname} /${Terminal.cwd()}]> ${value}`);
        modifyInput("clearall");
      }

      if (event.key === KEY.A && event.ctrlKey) {
        event.preventDefault();
        moveTextCursor("home");
      }

      if (event.key === KEY.E && event.ctrlKey) {
        event.preventDefault();
        moveTextCursor("end");
      }

      if (event.key === KEY.B && event.ctrlKey) {
        event.preventDefault();
        moveTextCursor("prevchar");
      }

      if (event.key === KEY.B && event.altKey) {
        event.preventDefault();
        moveTextCursor("prevword");
      }

      if (event.key === KEY.F && event.ctrlKey) {
        event.preventDefault();
        moveTextCursor("nextchar");
      }

      if (event.key === KEY.F && event.altKey) {
        event.preventDefault();
        moveTextCursor("nextword");
      }

      if ((event.key === KEY.H || event.key === KEY.D) && event.ctrlKey) {
        modifyInput("backspace");
        event.preventDefault();
      }

      if (event.key === KEY.W && event.ctrlKey) {
        event.preventDefault();
        modifyInput("deletewordbefore");
      }

      if (event.key === KEY.D && event.altKey) {
        event.preventDefault();
        modifyInput("deletewordafter");
      }

      if (event.key === KEY.U && event.ctrlKey) {
        event.preventDefault();
        modifyInput("clearbefore");
      }

      if (event.key === KEY.K && event.ctrlKey) {
        event.preventDefault();
        modifyInput("clearafter");
      }
    }
  }

  return (
    <>
      <TextField
        fullWidth
        color={!isActionActive ? "primary" : "secondary"}
        autoFocus
        disabled={isActionActive}
        autoComplete="off"
        value={value}
        classes={{ root: classes.preformatted }}
        onChange={handleValueChange}
        inputRef={terminalInput}
        InputProps={{
          // for players to hook in
          id: "terminal-input",
          className: classes.input,
          startAdornment: (
            <Typography color={!isActionActive ? "primary" : "secondary"} flexShrink={0}>
              [{currentHostname}&nbsp;/{currentCwd}]&gt;&nbsp;
            </Typography>
          ),
          spellCheck: false,
          onBlur: () => {
            setPossibilities([]);
            resetSearch();
          },
          onKeyDown: (event) => {
            // Intentionally unawaited and without a catch handler. Errors and promise rejections are handled by the
            // global unhandledrejection handler.
            void handleTerminalInputKeyDown(event);
          },
        }}
      ></TextField>
      <Popper
        open={possibilities.length > 0}
        anchorEl={terminalInput.current}
        placement={"top"}
        sx={{ maxWidth: "75%", zIndex: 1300 }}
      >
        <Paper sx={{ m: 1, p: 2, maxHeight: "35vh", overflowY: "auto" }}>
          <Typography classes={{ root: classes.preformatted }} color={"primary"} paragraph={false}>
            Possible autocomplete candidates ({possibilities.length}):
          </Typography>
          <Typography classes={{ root: classes.preformatted }} color={"primary"} paragraph={false}>
            {possibilities.join(" ")}
          </Typography>
        </Paper>
      </Popper>
      <Typography classes={{ root: classes.absolute }} color={"primary"} paragraph={false}>
        {getSearchSuggestionPrespace()}
        {(searchResults[searchResultsIndex] ?? "").substring(value.length)}
      </Typography>
    </>
  );
});

type Modification =
  | "clearall"
  | "home"
  | "end"
  | "prevchar"
  | "prevword"
  | "nextword"
  | "backspace"
  | "deletewordbefore"
  | "deletewordafter"
  | "clearbefore"
  | "clearafter";

type Location = "home" | "end" | "prevchar" | "nextchar" | "prevword" | "nextword";
