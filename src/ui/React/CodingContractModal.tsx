import React, { useState, useEffect, useCallback, useRef } from "react";
import { KEY } from "../../utils/KeyboardEventKey";

import { CodingContractTypes } from "../../CodingContract/ContractTypes";
import { CopyableText } from "./CopyableText";
import { Modal } from "./Modal";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import { pluralize } from "../../utils/I18nUtils";
import {
  type CodingContractEventData,
  CodingContractEventEmitter,
} from "../../CodingContract/CodingContractEventEmitter";
import {
  checkContractAnswerFormat,
  getContractTryStatus,
  serializeContractDataForCopy,
  type ContractFormatCheckResult,
} from "./codingContractGuidance";

export function CodingContractModal(): React.ReactElement {
  const [eventData, setEventData] = useState<CodingContractEventData | null>(null);
  const [answer, setAnswer] = useState("");
  const [formatFeedback, setFormatFeedback] = useState<ContractFormatCheckResult | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<"data" | "filename" | null>(null);

  const pendingOnCloseRef = useRef<(() => void) | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  const flushPendingOnClose = useCallback(() => {
    const onCloseFn = pendingOnCloseRef.current;
    if (onCloseFn !== null) {
      pendingOnCloseRef.current = null;
      onCloseFn();
    }
  }, []);

  const close = useCallback(() => {
    clearCopyTimer();
    setCopiedTarget(null);
    setAnswer("");
    setFormatFeedback(null);
    setEventData(null);
    flushPendingOnClose();
  }, [clearCopyTimer, flushPendingOnClose]);

  useEffect(
    () =>
      CodingContractEventEmitter.subscribe((event) => {
        switch (event.type) {
          case "run":
            flushPendingOnClose();
            clearCopyTimer();
            setCopiedTarget(null);
            setAnswer("");
            setFormatFeedback(null);
            pendingOnCloseRef.current = event.data.onClose;
            setEventData(event.data);
            break;
          case "close":
            close();
            break;
        }
      }),
    [clearCopyTimer, close, flushPendingOnClose],
  );

  useEffect(() => {
    return () => {
      clearCopyTimer();
      flushPendingOnClose();
    };
  }, [clearCopyTimer, flushPendingOnClose]);

  if (eventData === null) {
    return <></>;
  }

  const contract = eventData.codingContract;
  const maxTries = contract.getMaxNumTries();
  const remainingTries = Math.max(0, maxTries - contract.tries);
  const tryStatus = getContractTryStatus(remainingTries, maxTries);
  const difficulty = contract.getDifficulty();

  function submitAttempt(): void {
    if (eventData === null) {
      return;
    }
    const onAttempt = eventData.onAttempt;
    const submittedAnswer = answer;
    pendingOnCloseRef.current = null;
    clearCopyTimer();
    setCopiedTarget(null);
    setAnswer("");
    setFormatFeedback(null);
    setEventData(null);
    onAttempt(submittedAnswer);
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setAnswer(event.target.value);
    if (formatFeedback !== null) {
      setFormatFeedback(null);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (eventData === null) {
      return;
    }

    if (event.key === KEY.ENTER && answer !== "") {
      event.preventDefault();
      submitAttempt();
    }
  }

  function handleCheckFormat(): void {
    setFormatFeedback(checkContractAnswerFormat(contract, answer));
  }

  function copyToClipboard(text: string, target: "data" | "filename"): void {
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      return;
    }
    try {
      void Promise.resolve(clipboard.writeText(text)).then(
        () => {
          setCopiedTarget(target);
          clearCopyTimer();
          copyTimerRef.current = setTimeout(() => {
            setCopiedTarget(null);
            copyTimerRef.current = null;
          }, 2000);
        },
        () => {
          // Ignore clipboard rejection in restricted environments
        },
      );
    } catch {
      // Ignore missing or restricted clipboard implementations
    }
  }

  const contractType = CodingContractTypes[contract.type];
  const contractData = contract.getData();
  const description = [];
  for (const [i, value] of contractType.desc(contractData).split("\n").entries()) {
    description.push(
      <span key={i} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {value} <br />
      </span>,
    );
  }

  const triesColor =
    tryStatus.severity === "error" ? "error.main" : tryStatus.severity === "warning" ? "warning.main" : "info.main";

  return (
    <Modal open={eventData !== null} onClose={close}>
      <CopyableText variant="h4" value={contract.type} />
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5, mt: 0.75, mb: 0.75 }}>
        <Typography variant="body2" color="secondary">
          File: <b>{contract.fn}</b>
        </Typography>
        <Typography variant="body2" color="secondary">
          Difficulty {difficulty}
        </Typography>
        <Typography variant="body2" sx={{ color: triesColor, fontWeight: 600 }}>
          {tryStatus.label}
        </Typography>
        <Button size="small" onClick={() => copyToClipboard(serializeContractDataForCopy(contractData), "data")}>
          {copiedTarget === "data" ? "Copied Data!" : "Copy Data"}
        </Button>
        <Button size="small" onClick={() => copyToClipboard(String(contract.fn), "filename")}>
          {copiedTarget === "filename" ? "Copied Filename!" : "Copy Filename"}
        </Button>
      </Box>
      <Typography>
        You are attempting to solve a Coding Contract. You have {pluralize(remainingTries, "try", "tries")} remaining,
        after which the contract will self-destruct.
      </Typography>
      {tryStatus.warningText !== null && (
        <Typography variant="body2" sx={{ color: triesColor, fontWeight: 600, mt: 0.5 }}>
          {tryStatus.warningText}
        </Typography>
      )}
      <Typography variant="body2" color="secondary" sx={{ mt: 0.75 }}>
        Solving awards Cash, Faction Reputation, or Company Reputation. Running out of tries only removes this contract
        file (no money or HP penalty), and invalid formatting does not consume a try.
      </Typography>
      <br />
      <Typography>{description}</Typography>
      <br />
      <Typography>
        If your solution is an empty string, leave the text box empty and click Solve. Do not use "", '', or ``.
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mt: 0.5 }}>
        Tip: For array answers use JSON syntax (e.g. [1, 2, 3] or ["a", "b"]). You can also solve contracts via scripts
        with ns.codingcontract.attempt().
      </Typography>
      <br />
      <TextField
        autoFocus
        fullWidth
        placeholder="Enter Solution here"
        value={answer}
        onChange={onChange}
        onKeyDown={onKeyDown}
        InputProps={{
          endAdornment: (
            <Button onClick={submitAttempt} sx={{ whiteSpace: "nowrap" }}>
              Solve
            </Button>
          ),
        }}
      />
      {answer === "" && (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.5 }}>
          Input is empty — clicking Solve submits &quot;&quot; (valid for no-solution contracts).
        </Typography>
      )}
      {formatFeedback !== null && (
        <Typography variant="body2" sx={{ color: formatFeedback.valid ? "success.main" : "warning.main", mt: 0.75 }}>
          {formatFeedback.message}
        </Typography>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.25 }}>
        <Button size="small" onClick={handleCheckFormat}>
          Check Format
        </Button>
        <Button size="small" onClick={close}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
