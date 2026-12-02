import React from "react";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { ToastVariant } from "@enums";
import { DWServerLogStyles } from "./dnetStyles";
import { Settings } from "../../Settings/Settings";

export const formatToMaxDigits = (value: number, maxDigits: number): string => {
  if (!Number.isFinite(value) || value === 0) return "0";
  const safeDigits = Number.isFinite(maxDigits) ? Math.max(0, Math.min(20, Math.floor(maxDigits))) : 0;
  const rounded = parseFloat(value.toFixed(safeDigits));
  return Object.is(rounded, -0) ? "0" : rounded.toString();
};

export const copyToClipboard = (text: string): void => {
  const clipboard = navigator.clipboard;
  if (!clipboard || !("writeText" in clipboard)) {
    SnackbarEvents.emit("Clipboard API is unavailable in this environment.", ToastVariant.ERROR, 2500);
    return;
  }
  try {
    void Promise.resolve(clipboard.writeText(text)).then(
      () => {
        SnackbarEvents.emit(`Copied "${text}" to clipboard`, ToastVariant.SUCCESS, 2000);
      },
      () => {
        SnackbarEvents.emit(`Failed to copy "${text}" to clipboard.`, ToastVariant.ERROR, 2500);
      },
    );
  } catch {
    SnackbarEvents.emit(`Failed to copy "${text}" to clipboard.`, ToastVariant.ERROR, 2500);
  }
};

export const formatObjectWithColoredKeys = (obj: Record<string, unknown>, filteredKeys?: string[]) => {
  const filteredObject: Record<string, unknown> = {};
  if (filteredKeys) {
    for (const key of filteredKeys) {
      if (key in obj) {
        filteredObject[key] = obj[key];
      }
    }
  } else {
    Object.assign(filteredObject, obj);
  }
  return (
    <span style={DWServerLogStyles}>
      {Object.entries(filteredObject).map(([key, value]) => {
        return (
          <React.Fragment key={key}>
            <span style={{ color: Settings.theme.secondary }}>{key}: </span>
            {/* React does not render null, undefined, and boolean values */}
            {typeof value !== "boolean" ? value : String(value)}
            <br />
          </React.Fragment>
        );
      })}
    </span>
  );
};
