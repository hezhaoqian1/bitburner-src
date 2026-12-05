import React, { useEffect, useRef, useState } from "react";
import { default as HljsHighlighter } from "react-syntax-highlighter";
import { monokaiSublime } from "react-syntax-highlighter/dist/esm/styles/hljs";
import { Theme } from "@mui/material/styles";
import { CodeProps } from "react-markdown/lib/ast-to-react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { makeStyles } from "tss-react/mui";

const useStyles = makeStyles()((theme: Theme) => ({
  pre: {
    borderRadius: "6px",
  },
  code: {
    paddingBottom: "2.72px",
    paddingLeft: "5.44px",
    paddingRight: "5.44px",
    paddingTop: "2.72px",
    borderRadius: "6px",
    display: "inline",
    backgroundColor: theme.palette.background.paper,
  },
}));

export const Pre = (props: React.PropsWithChildren<object>): React.ReactElement => {
  const { classes } = useStyles();
  return (
    <Typography component="div" classes={{ root: classes.pre }}>
      {props.children}
    </Typography>
  );
};

const InlineCode = (props: React.PropsWithChildren<CodeProps>): React.ReactElement => (
  <Typography component="span" classes={{ root: useStyles().classes.code }}>
    {props.children}
  </Typography>
);

const BigCode = (props: React.PropsWithChildren<CodeProps>): React.ReactElement => {
  const [copied, setCopied] = useState(false);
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

  let language = props.className?.startsWith("language-") ? props.className.slice("language-".length) : "text";
  // In documentation, we usually use "js" after triple backticks, so the class name is usually "language-js".
  // The highlighter does not recognize "js" as an alias for "javascript", so we need to normalize the language name
  // here.
  switch (language) {
    case "js":
      language = "javascript";
      break;
    case "ts":
      language = "typescript";
      break;
  }

  const codeText = String(props.children);

  const handleCopy = (): void => {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      return;
    }
    navigator.clipboard
      .writeText(codeText)
      .then(() => {
        if (!isMountedRef.current) return;
        setCopied(true);
        if (copyTimerRef.current !== null) {
          clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = setTimeout(() => {
          copyTimerRef.current = null;
          if (isMountedRef.current) {
            setCopied(false);
          }
        }, 1500);
      })
      .catch(() => {
        // Clipboard write denied or unavailable; safely ignore
      });
  };

  return (
    <Box sx={{ position: "relative" }}>
      <Button
        size="small"
        aria-label="Copy code block"
        onClick={handleCopy}
        sx={{
          position: "absolute",
          top: 8,
          right: 8,
          minWidth: "auto",
          px: 1,
          py: 0.25,
          fontSize: "0.75rem",
          zIndex: 1,
          color: copied ? "success.main" : "secondary.main",
        }}
      >
        {copied ? "Copied!" : "Copy"}
      </Button>
      <HljsHighlighter
        language={language}
        style={monokaiSublime}
        customStyle={{
          padding: "16px",
          paddingRight: "76px",
          borderRadius: "6px",
        }}
      >
        {codeText}
      </HljsHighlighter>
    </Box>
  );
};

export const code = (props: React.PropsWithChildren<CodeProps>): React.ReactElement =>
  props.inline ? <InlineCode {...props} /> : <BigCode {...props} />;
