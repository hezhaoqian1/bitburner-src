import React from "react";
import { Link, type LinkProps } from "@mui/material";
import { Settings } from "../../Settings/Settings";
import { Page, Router } from "../Router";
import { openDocExternally } from "./Documentation";
import { openDocumentationPopUp } from "../../Documentation/root";

export function DocumentationLink({
  page,
  children,
  sx,
  onClick,
  onKeyDown,
  ...linkProps
}: React.PropsWithChildren<
  {
    page: string;
  } & LinkProps
>): React.ReactElement {
  const openDoc = (external: boolean): void => {
    if (external) {
      openDocExternally(page);
      return;
    }
    if (Router.page() === Page.BitVerse) {
      openDocumentationPopUp(page);
      return;
    }
    Router.toPage(Page.Documentation, { docPage: page });
  };

  return (
    <Link
      role="button"
      tabIndex={0}
      color={Settings.theme.info}
      {...linkProps}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) {
          return;
        }
        openDoc(event.ctrlKey);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) {
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openDoc(event.ctrlKey);
        }
      }}
      sx={{ cursor: "pointer", ...sx }}
    >
      {children}
    </Link>
  );
}
