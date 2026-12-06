import React, { useState, useEffect, useRef } from "react";
import { EventEmitter } from "../../utils/EventEmitter";
import { Modal } from "./Modal";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import MenuItem from "@mui/material/MenuItem";
import { KEY } from "../../utils/KeyboardEventKey";
import { Terminal } from "../../Terminal";
import { TerminalPromptResetEvents } from "../../Terminal/TerminalEvents";

export const PromptEvent = new EventEmitter<[Prompt]>();
export const PromptCancelEvent = new EventEmitter<[number]>();
export const PromptDismissEvent = new EventEmitter<[symbol]>();

interface Prompt {
  txt: string;
  options?: { type?: string; choices?: string[] };
  resolve: (result: boolean | string) => void;
  pid?: number;
  dismissToken?: symbol;
}

function resolvePromptWithDefaultValue(currentPrompt: Prompt): void {
  if (["text", "select"].includes(currentPrompt.options?.type ?? "")) {
    currentPrompt.resolve("");
  } else {
    currentPrompt.resolve(false);
  }
}

export function PromptManager({ hidden }: { hidden: boolean }): React.ReactElement {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const promptRef = useRef<Prompt | null>(null);

  useEffect(() => {
    return PromptEvent.subscribe((newPrompt: Prompt) => {
      const previousPrompt = promptRef.current;
      promptRef.current = newPrompt;
      setPrompt(newPrompt);
      if (previousPrompt) {
        resolvePromptWithDefaultValue(previousPrompt);
      }
    });
  }, []);

  useEffect(() => {
    return PromptCancelEvent.subscribe((pid: number) => {
      if (promptRef.current && promptRef.current.pid === pid) {
        promptRef.current = null;
        setPrompt(null);
      }
    });
  }, []);

  useEffect(() => {
    return PromptDismissEvent.subscribe((token: symbol) => {
      if (promptRef.current && promptRef.current.dismissToken === token) {
        promptRef.current = null;
        setPrompt(null);
        Terminal.nsPromptApiOpen = false;
      }
    });
  }, []);

  useEffect(() => {
    return TerminalPromptResetEvents.subscribe(() => {
      const current = promptRef.current;
      if (current === null) {
        Terminal.nsPromptApiOpen = false;
        return;
      }
      promptRef.current = null;
      setPrompt(null);
      Terminal.nsPromptApiOpen = false;
      resolvePromptWithDefaultValue(current);
    });
  }, []);

  useEffect(() => {
    Terminal.nsPromptApiOpen = !hidden && prompt !== null;
  }, [hidden, prompt]);

  useEffect(() => {
    return () => {
      Terminal.nsPromptApiOpen = false;
    };
  }, []);

  function close(): void {
    const current = promptRef.current;
    if (current === null) {
      return;
    }
    promptRef.current = null;
    setPrompt(null);
    resolvePromptWithDefaultValue(current);
  }

  const types: Record<string, (props: IContentProps) => React.ReactElement> = {
    text: PromptMenuText,
    select: PromptMenuSelect,
  };

  let PromptContent = PromptMenuBoolean;
  if (prompt?.options?.type && ["text", "select"].includes(prompt.options.type)) {
    PromptContent = types[prompt.options.type];
  }
  const resolve = (value: boolean | string): void => {
    const current = promptRef.current;
    promptRef.current = null;
    setPrompt(null);
    current?.resolve(value);
  };

  return (
    <Modal open={!hidden && prompt !== null} onClose={close}>
      {prompt && (
        <>
          <Typography sx={{ whiteSpace: "pre-wrap", overflowWrap: "break-word", mb: 1 }}>{prompt.txt}</Typography>
          <PromptContent prompt={prompt} resolve={resolve} cancel={close} />
        </>
      )}
    </Modal>
  );
}

interface IContentProps {
  prompt: Prompt;
  resolve: (value: boolean | string) => void;
  cancel: () => void;
}

function PromptMenuBoolean({ resolve }: IContentProps): React.ReactElement {
  const yes = (): void => resolve(true);
  const no = (): void => resolve(false);

  return (
    <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", pt: 1.25 }}>
      <Button sx={{ mr: "auto" }} onClick={yes}>
        Yes
      </Button>
      <Button onClick={no}>No</Button>
    </Box>
  );
}

function PromptMenuText({ prompt, resolve, cancel }: IContentProps): React.ReactElement {
  const [value, setValue] = useState("");

  const submit = (): void => {
    resolve(value);
    setValue("");
  };

  useEffect(() => {
    setValue("");
  }, [prompt]);

  const onInput = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setValue(event.target.value);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === KEY.ESC) {
      return;
    }
    event.stopPropagation();

    if (event.key === KEY.ENTER) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, pt: 1.25 }}>
      <TextField
        autoFocus
        value={value}
        onInput={onInput}
        onKeyDown={onKeyDown}
        sx={{ flex: "1 0 auto" }}
        InputProps={{
          endAdornment: <Button onClick={submit}>Confirm</Button>,
        }}
      />
      <Button onClick={cancel}>Cancel</Button>
    </Box>
  );
}

function PromptMenuSelect({ prompt, resolve, cancel }: IContentProps): React.ReactElement {
  const [value, setValue] = useState("");

  const submit = (): void => {
    resolve(value);
    setValue("");
  };

  useEffect(() => {
    setValue("");
  }, [prompt]);

  const onChange = (event: SelectChangeEvent): void => {
    setValue(event.target.value);
  };

  const getItems = (choices: string[]): React.ReactElement[] => {
    const content: React.ReactElement[] = [];
    for (const i of choices) {
      content.push(
        <MenuItem key={i} value={i}>
          {i}
        </MenuItem>,
      );
    }
    return content;
  };

  if (!Array.isArray(prompt.options?.choices)) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1, pt: 1 }}>
        <Typography>Error: Please provide an array of string choices</Typography>
        <Box>
          <Button onClick={cancel}>Cancel</Button>
        </Box>
      </Box>
    );
  }

  const choices = prompt.options.choices;
  if (choices.length === 0) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1, pt: 1 }}>
        <Typography variant="body2" color="secondary">
          No options available.
        </Typography>
        <Box>
          <Button onClick={cancel}>Cancel</Button>
        </Box>
      </Box>
    );
  }

  const hasSelection = choices.includes(value);

  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, pt: 1.25 }}>
      <Select onChange={onChange} value={hasSelection ? value : ""} sx={{ flex: "1 0 auto", minWidth: "160px" }}>
        {getItems(choices)}
      </Select>
      <Tooltip title={!hasSelection ? <Typography>Select an option first</Typography> : ""}>
        <span>
          <Button onClick={submit} disabled={!hasSelection}>
            Confirm
          </Button>
        </span>
      </Tooltip>
      <Button onClick={cancel}>Cancel</Button>
    </Box>
  );
}
