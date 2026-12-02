import { Box, Button, TextField, Typography } from "@mui/material";
import React, { useCallback, useEffect, useState } from "react";
import { Settings } from "../../Settings/Settings";
import { getRecordKeys } from "../../Types/Record";
import { ConfirmationModal } from "../../ui/React/ConfirmationModal";
import { Modal } from "../../ui/React/Modal";
import { useRerender } from "../../ui/React/hooks";
import { ComplexPage } from "../../ui/Enums";
import { KEY } from "../../utils/KeyboardEventKey";
import {
  areDifferentKeyCombinations,
  convertKeyboardEventToKeyCombination,
  CurrentKeyBindings,
  DefaultKeyBindings,
  determineKeyBindingTypes,
  getKeyCombination,
  isKeyCombinationPressed,
  isSpoilerKeyBindingType,
  KeyBindingEvents,
  KeyBindingEventType,
  mergePlayerDefinedKeyBindings,
  parseKeyCombinationToString,
  resetCurrentKeyBindings,
  type KeyBindingType,
  type KeyCombination,
} from "../../utils/KeyBindingUtils";
import { GameOptionsPage } from "./GameOptionsPage";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { knowAboutBitverse } from "../../BitNode/BitNodeUtils";

function determineConflictKeys(
  keyBindingType: KeyBindingType,
  isPrimary: boolean,
  newCombination: KeyCombination,
): Set<string> {
  const conflicts: Set<string> = determineKeyBindingTypes(CurrentKeyBindings, newCombination);
  // Check if the new combination is the same as the current key binding.
  if (conflicts.has(keyBindingType)) {
    const currentKeyBinding = getKeyCombination(CurrentKeyBindings, keyBindingType, isPrimary);
    if (
      currentKeyBinding &&
      currentKeyBinding.control === newCombination.control &&
      currentKeyBinding.alt === newCombination.alt &&
      currentKeyBinding.shift === newCombination.shift &&
      currentKeyBinding.meta === newCombination.meta &&
      currentKeyBinding.key === newCombination.key
    ) {
      conflicts.delete(keyBindingType);
    }
  }
  // Common single-key hotkeys.
  if (
    isKeyCombinationPressed(newCombination, { key: KEY.ESC }) ||
    isKeyCombinationPressed(newCombination, { key: KEY.ENTER }) ||
    isKeyCombinationPressed(newCombination, { key: KEY.TAB })
  ) {
    conflicts.add("Common hotkeys");
  }
  // Copy - Paste - Cut
  if (window.navigator.userAgent.includes("Mac")) {
    if (
      isKeyCombinationPressed(newCombination, { meta: true, key: KEY.C }) ||
      isKeyCombinationPressed(newCombination, { meta: true, key: KEY.V }) ||
      isKeyCombinationPressed(newCombination, { meta: true, key: KEY.X })
    ) {
      conflicts.add("Common hotkeys");
    }
  } else {
    if (
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.C }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.V }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.X })
    ) {
      conflicts.add("Common hotkeys");
    }
  }
  // Terminal-ClearScreen
  if (isKeyCombinationPressed(newCombination, { control: true, key: KEY.L })) {
    conflicts.add("Terminal-ClearScreen");
  }
  // Bash hotkeys
  if (
    Settings.EnableBashHotkeys &&
    (isKeyCombinationPressed(newCombination, { control: true, key: KEY.M }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.P }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.C }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.A }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.E }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.B }) ||
      isKeyCombinationPressed(newCombination, { alt: true, key: KEY.B }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.F }) ||
      isKeyCombinationPressed(newCombination, { alt: true, key: KEY.F }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.H }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.D }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.W }) ||
      isKeyCombinationPressed(newCombination, { alt: true, key: KEY.D }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.U }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.K }))
  ) {
    conflicts.add("Bash hotkeys");
  }
  // Remove spoilers in the list
  if (!knowAboutBitverse()) {
    for (const conflict of conflicts) {
      if (!isSpoilerKeyBindingType(conflict)) {
        continue;
      }
      conflicts.delete(conflict);
      conflicts.add("Endgame content");
    }
  }
  return conflicts;
}

export function isCustomKeyCombination(keyBindingType: KeyBindingType, isPrimary: boolean): boolean {
  const slot = isPrimary ? 0 : 1;
  // Check if the player sets a binding.
  if (!Settings.KeyBindings[keyBindingType] || !Settings.KeyBindings[keyBindingType][slot]) {
    return false;
  }
  // If there is not a default binding, this binding is a custom one.
  if (!DefaultKeyBindings[keyBindingType][slot]) {
    return true;
  }
  return areDifferentKeyCombinations(
    DefaultKeyBindings[keyBindingType][slot],
    Settings.KeyBindings[keyBindingType][slot],
  );
}

function SettingUpKeyBindingModal({
  open,
  onClose,
  keyBindingType,
  isPrimary,
}: {
  open: boolean;
  onClose: () => void;
  keyBindingType: KeyBindingType;
  isPrimary: boolean;
}): React.ReactElement {
  const [combination, setCombination] = useState(getKeyCombination(CurrentKeyBindings, keyBindingType, isPrimary));
  const [conflicts, setConflicts] = useState(
    combination ? determineConflictKeys(keyBindingType, isPrimary, combination) : new Set<string>(),
  );
  const handler = useCallback(
    (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.getModifierState(event.key)) {
        return;
      }

      const newCombination = convertKeyboardEventToKeyCombination(event);
      setCombination(newCombination);
      setConflicts(determineConflictKeys(keyBindingType, isPrimary, newCombination));
    },
    [keyBindingType, isPrimary],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const currentKeyCombination = getKeyCombination(CurrentKeyBindings, keyBindingType, isPrimary);
    setCombination(currentKeyCombination);
    setConflicts(
      currentKeyCombination
        ? determineConflictKeys(keyBindingType, isPrimary, currentKeyCombination)
        : new Set<string>(),
    );
    /**
     * Add/remove handlers and emit an event that notifies subscribers if the player is setting up key bindings. When
     * they are doing that, we need to stop processing key events. For example, if they are setting key bindings and
     * they press Alt+T, we need to save that setting instead of going to the terminal.
     *
     * The action of going to a different page is handled in src\Sidebar\ui\SidebarRoot.tsx. When checking simple cases
     * (focusing on working, being in BitVerse, etc.), we can use the Player object and Router.page(). However, checking
     * if the player is setting key bindings is not easy for code in SidebarRoot, especially if we want to decouple
     * their logic and keep the dependency chain simple. It's best to do that by using the event system.
     */
    document.addEventListener("keydown", handler);
    KeyBindingEvents.emit(KeyBindingEventType.StartSettingUp);
    return () => {
      document.removeEventListener("keydown", handler);
      KeyBindingEvents.emit(KeyBindingEventType.StopSettingUp);
    };
  }, [open, keyBindingType, isPrimary, handler]);

  const onClickClear = () => {
    setCombination(null);
    setConflicts(new Set());
  };
  const onClickDefault = () => {
    const defaultKeyCombination = getKeyCombination(DefaultKeyBindings, keyBindingType, isPrimary);
    setCombination(defaultKeyCombination);
    setConflicts(
      defaultKeyCombination
        ? determineConflictKeys(keyBindingType, isPrimary, defaultKeyCombination)
        : new Set<string>(),
    );
  };
  const onClickOK = () => {
    if (!Settings.KeyBindings[keyBindingType]) {
      Settings.KeyBindings[keyBindingType] = structuredClone(DefaultKeyBindings[keyBindingType]);
    }
    Settings.KeyBindings[keyBindingType][isPrimary ? 0 : 1] = combination;
    // Merge Settings.KeyBindings with DefaultKeyBindings.
    mergePlayerDefinedKeyBindings(Settings.KeyBindings);
    onClose();
  };
  const onClickCancel = () => {
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div style={{ textAlign: "center" }}>
        <Typography style={{ padding: "10px 20px" }}>Press the key you would like to use</Typography>
        <Typography
          minHeight="100px"
          display="flex"
          alignItems="center"
          justifyContent="center"
          margin="10px 0"
          border="1px solid"
        >
          {parseKeyCombinationToString(combination)}
        </Typography>
        <Typography sx={{ my: 2, color: conflicts.size > 0 ? Settings.theme.warning : undefined }}>
          {conflicts.size === 0 ? "No conflicts detected" : `Conflicts: ${[...conflicts].join(", ")}`}
        </Typography>
        <div style={{ margin: "10px 0" }}>
          <Button style={{ minWidth: "100px" }} onClick={onClickClear}>
            Clear
          </Button>
          <Button style={{ marginLeft: "10px", minWidth: "100px" }} onClick={onClickDefault}>
            Default
          </Button>
        </div>
        <div>
          <Button style={{ minWidth: "100px" }} onClick={onClickOK}>
            OK
          </Button>
          <Button style={{ marginLeft: "10px", minWidth: "100px" }} onClick={onClickCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function KeyBindingPage(): React.ReactElement {
  const rerender = useRerender();
  const [popupOpen, setPopupOpen] = useState(false);
  const [confirmResetAllOpen, setConfirmResetAllOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [keyBindingType, setKeyBindingType] = useState<KeyBindingType>(ComplexPage.Options);
  const [isPrimary, setIsPrimary] = useState(true);

  const showModal = (keyBindingType: KeyBindingType, isPrimary: boolean) => {
    setPopupOpen(true);
    setKeyBindingType(keyBindingType);
    setIsPrimary(isPrimary);
  };

  const resetAllBindings = () => {
    for (const key of Object.keys(Settings.KeyBindings)) {
      Reflect.deleteProperty(Settings.KeyBindings, key);
    }
    resetCurrentKeyBindings();
    setConfirmResetAllOpen(false);
    rerender();
  };

  const onClickHowToUse = () => {
    dialogBoxCreate(
      <>
        <Typography>
          You can assign up to 2 key combinations per "action". If a key combination is assigned to many actions,
          pressing that key combination will perform all those actions.
        </Typography>
        <br />
        <Typography>
          Some key combinations cannot be used. Your OS and browsers usually have some built-in key bindings that cannot
          be overridden. For example, on Windows, Windows+R always opens the "Run" dialog.
        </Typography>
        <br />
        <Typography>
          When you set up key bindings, the list of conflicts may contain "Endgame content". It means that the key
          combination is currently used for features that you have not unlocked.
        </Typography>
        <br />
        <Typography>
          On non-Apple keyboards, the "Windows" key (other names: win, start, super, meta, etc.) is shown as ⊞. On Apple
          keyboards, the command key is shown as ⌘.
        </Typography>
      </>,
    );
  };

  const normalizedFilter = filterText.trim().toLowerCase();
  const visibleKeys = getRecordKeys(CurrentKeyBindings).filter((action) => {
    if (!knowAboutBitverse() && isSpoilerKeyBindingType(action)) {
      return false;
    }
    if (normalizedFilter === "") {
      return true;
    }
    const primaryLabel = parseKeyCombinationToString(CurrentKeyBindings[action][0]);
    const secondaryLabel = parseKeyCombinationToString(CurrentKeyBindings[action][1]);
    return (
      action.toLowerCase().includes(normalizedFilter) ||
      primaryLabel.toLowerCase().includes(normalizedFilter) ||
      secondaryLabel.toLowerCase().includes(normalizedFilter)
    );
  });

  const keyBindingRows = visibleKeys.map((action) => {
    return (
      <tr key={action}>
        <td>
          <Typography sx={{ minWidth: "160px", pr: 1 }}>{action}</Typography>
        </td>
        {[0, 1].map((value) => {
          const isPrimarySlot = value === 0;
          return (
            <td key={`${action}-${value}`}>
              <Button
                sx={{
                  minWidth: "160px",
                  width: "100%",
                  color: `${
                    isCustomKeyCombination(action, isPrimarySlot) ? Settings.theme.warning : Settings.theme.primary
                  }`,
                }}
                onClick={() => showModal(action, isPrimarySlot)}
              >
                {CurrentKeyBindings[action][value] ? (
                  parseKeyCombinationToString(CurrentKeyBindings[action][value])
                ) : (
                  // Use a non-breaking space to make the button fit to the parent td element.
                  <>&nbsp;</>
                )}
              </Button>
            </td>
          );
        })}
      </tr>
    );
  });

  return (
    <GameOptionsPage title="Key Binding">
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mb: 1 }}>
        <Button onClick={onClickHowToUse}>How to use</Button>
        <Button color="warning" onClick={() => setConfirmResetAllOpen(true)}>
          Reset All to Default
        </Button>
        <TextField
          size="small"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter key bindings"
          sx={{ minWidth: "200px", flexGrow: 1 }}
          InputProps={
            filterText.length > 0
              ? {
                  endAdornment: (
                    <Button size="small" onClick={() => setFilterText("")}>
                      Clear
                    </Button>
                  ),
                }
              : undefined
          }
        />
      </Box>
      <Box sx={{ overflowX: "auto", width: "100%" }}>
        {keyBindingRows.length === 0 ? (
          <Typography variant="body2" color="secondary" sx={{ my: 1 }}>
            No key bindings match &quot;{filterText.trim()}&quot;.
          </Typography>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>{keyBindingRows}</tbody>
          </table>
        )}
      </Box>
      <SettingUpKeyBindingModal
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        keyBindingType={keyBindingType}
        isPrimary={isPrimary}
      />
      <ConfirmationModal
        open={confirmResetAllOpen}
        onClose={() => setConfirmResetAllOpen(false)}
        onConfirm={resetAllBindings}
        confirmationText="Reset all custom key bindings back to their default shortcuts?"
        additionalButton={<Button onClick={() => setConfirmResetAllOpen(false)}>Cancel</Button>}
      />
    </GameOptionsPage>
  );
}
