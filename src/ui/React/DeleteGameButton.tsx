import React, { useEffect, useRef, useState } from "react";
import { deleteGame } from "../../db";
import { Modal } from "./Modal";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import DeleteIcon from "@mui/icons-material/Delete";
import { pushDisableRestore } from "../../Electron";

interface IProps {
  color?: "primary" | "warning" | "error";
}

export function DeleteGameButton({ color = "primary" }: IProps): React.ReactElement {
  const [modalOpened, setModalOpened] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const isDeletingRef = useRef(false);
  const isMountedRef = useRef(true);
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (reloadTimerRef.current !== null) {
        clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
    };
  }, []);

  const handleOpen = (): void => {
    setDeleteError(null);
    setModalOpened(true);
  };

  const handleClose = (): void => {
    if (isDeletingRef.current) return;
    setDeleteError(null);
    setModalOpened(false);
  };

  const handleConfirmDelete = (): void => {
    if (isDeletingRef.current) return;
    isDeletingRef.current = true;
    setIsDeleting(true);
    setDeleteError(null);

    deleteGame()
      .then(() => {
        if (!isMountedRef.current) return;
        pushDisableRestore();
        setModalOpened(false);
        reloadTimerRef.current = setTimeout(() => {
          reloadTimerRef.current = null;
          location.reload();
        }, 0);
      })
      .catch((error: unknown) => {
        console.error("Could not delete game: %o", error);
        isDeletingRef.current = false;
        if (!isMountedRef.current) return;
        setIsDeleting(false);
        const detail = error instanceof Error ? error.message : String(error);
        setDeleteError(detail || "Unknown storage error");
      });
  };

  return (
    <>
      <Tooltip title="This will permanently delete your local save game. Did you export it before?">
        <Button startIcon={<DeleteIcon />} color={color} onClick={handleOpen}>
          Delete Save
        </Button>
      </Tooltip>
      {modalOpened && (
        <Modal open={modalOpened} onClose={handleClose} canBeDismissedEasily={!isDeleting}>
          <>
            <Typography component="div">
              Really delete your game?{" "}
              <Typography component="span" sx={{ color: "error.main", fontWeight: 700 }}>
                (It&apos;s permanent!)
              </Typography>
            </Typography>
            {deleteError && (
              <Typography sx={{ color: "error.main", mt: 1 }}>Failed to delete save: {deleteError}</Typography>
            )}
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.5 }}>
              <Tooltip title={isDeleting ? "Deleting save..." : "Permanently delete local save"}>
                <span>
                  <Button color="error" disabled={isDeleting} onClick={handleConfirmDelete}>
                    {isDeleting ? "Deleting..." : "Confirm"}
                  </Button>
                </span>
              </Tooltip>
              <Button disabled={isDeleting} onClick={handleClose}>
                Cancel
              </Button>
            </Box>
          </>
        </Modal>
      )}
    </>
  );
}
