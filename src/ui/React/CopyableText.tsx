import React, { useEffect, useRef, useState } from "react";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";

interface IProps {
  value: string;
  color?: string;
  variant?:
    | "button"
    | "caption"
    | "h1"
    | "h2"
    | "h3"
    | "h4"
    | "h5"
    | "h6"
    | "subtitle1"
    | "subtitle2"
    | "body1"
    | "body2"
    | "overline"
    | "inherit"
    | undefined;
}

function legacyExecCommandCopy(text: string): void {
  const copyText = document.createElement("textarea");
  copyText.value = text;
  copyText.setAttribute("readonly", "");
  copyText.style.position = "fixed";
  copyText.style.opacity = "0";
  document.body.appendChild(copyText);
  try {
    copyText.select();
    copyText.setSelectionRange(0, text.length);
    if (typeof document.execCommand === "function") {
      document.execCommand("copy");
    }
  } finally {
    document.body.removeChild(copyText);
  }
}

export function CopyableText(props: IProps): React.ReactElement {
  const [hovered, setHovered] = useState(false);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  function markCopied(): void {
    if (!isMountedRef.current) {
      return;
    }
    setCopied(true);
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      if (!isMountedRef.current) {
        return;
      }
      setCopied(false);
      timerRef.current = null;
    }, 1500);
  }

  function copy(): void {
    const clipboard = navigator.clipboard;
    if (clipboard && "writeText" in clipboard) {
      try {
        void Promise.resolve(clipboard.writeText(props.value)).then(
          () => {
            markCopied();
          },
          () => {
            legacyExecCommandCopy(props.value);
            markCopied();
          },
        );
        return;
      } catch {
        // Fallback below
      }
    }
    legacyExecCommandCopy(props.value);
    markCopied();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      copy();
    }
  }

  return (
    <Tooltip
      open={copied || hovered}
      onOpen={() => setHovered(true)}
      onClose={() => setHovered(false)}
      title={<Typography>{copied ? "Copied!" : "Click to copy"}</Typography>}
    >
      <Typography
        role="button"
        tabIndex={0}
        variant={props.variant}
        color={props.color}
        onClick={copy}
        onKeyDown={handleKeyDown}
        sx={{ cursor: "pointer" }}
      >
        {props.value}
      </Typography>
    </Tooltip>
  );
}
