import React, { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { Modal } from "../../ui/React/Modal";
import { convertNavigatorHref, Navigator, openDocExternally } from "../../ui/React/Documentation";
import { MD } from "../../ui/MD/MD";
import { asFilePath, type FilePath } from "../../Paths/FilePath";
import { DocumentationPopUpEvents } from "../root";

export function DocumentationPopUp({ hidden }: { hidden: boolean }) {
  const [path, setPath] = useState<FilePath | undefined>(undefined);
  const [historyStack, setHistoryStack] = useState<FilePath[]>([]);
  const modalWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      DocumentationPopUpEvents.subscribe((nextPath: string) => {
        setHistoryStack([]);
        setPath(asFilePath(nextPath));
      }),
    [],
  );

  useEffect(() => {
    if (!modalWrapperRef || !modalWrapperRef.current) {
      return;
    }
    modalWrapperRef.current.scrollTo({ top: 0, behavior: "instant" });
  }, [path]);

  if (!path) {
    return <></>;
  }

  const handleClose = (): void => {
    setHistoryStack([]);
    setPath(undefined);
  };

  const handleBack = (): void => {
    if (historyStack.length === 0) {
      return;
    }
    const previousPage = historyStack[historyStack.length - 1];
    setHistoryStack((prev) => prev.slice(0, -1));
    setPath(previousPage);
  };

  const navigator = {
    /**
     * This function is used for navigating inside the documentation popup.
     */
    navigate(href: string, openExternally: boolean) {
      if (!path) {
        return;
      }
      const { path: newPath, forceOpenExternally } = convertNavigatorHref(href, path);
      if (!newPath) {
        console.error(`Bad path ${href} while navigating docs.`);
        return;
      }
      if (openExternally || forceOpenExternally) {
        openDocExternally(newPath);
        return;
      }
      if (newPath === path) {
        return;
      }
      setHistoryStack((prev) => [...prev, path]);
      setPath(newPath);
    },
  };
  return (
    <Modal
      open={!hidden}
      onClose={handleClose}
      wrapperRef={modalWrapperRef}
      wrapperStyles={{ minWidth: "90%", minHeight: "90%", scrollbarWidth: "thin" }}
      removeFocus={false}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, pr: 4 }}>
        {historyStack.length > 0 && (
          <Button size="small" onClick={handleBack}>
            Back
          </Button>
        )}
        <Button size="small" onClick={handleClose} sx={{ ml: "auto" }}>
          Close
        </Button>
      </Box>
      <Navigator.Provider value={navigator}>
        <MD pageFilePath={path} />
      </Navigator.Provider>
    </Modal>
  );
}
