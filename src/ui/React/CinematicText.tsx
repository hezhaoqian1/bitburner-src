import React, { useCallback, useEffect, useRef, useState } from "react";

import { CinematicLine } from "./CinematicLine";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

interface IProps {
  lines: string[];
  additionalElement?: React.ReactElement;
  auto?: boolean;
  onDone?: () => void;
}

export function CinematicText(props: IProps): React.ReactElement {
  const { lines, additionalElement, auto, onDone } = props;
  const [i, setI] = useState(0);
  const done = i >= lines.length;
  const autoDoneFiredRef = useRef(false);

  const triggerAutoDoneOnce = useCallback((): void => {
    if (auto && onDone && !autoDoneFiredRef.current) {
      autoDoneFiredRef.current = true;
      onDone();
    }
  }, [auto, onDone]);

  const finishSequence = useCallback((): void => {
    setI(lines.length);
    triggerAutoDoneOnce();
  }, [lines.length, triggerAutoDoneOnce]);

  useEffect(() => {
    if (done) {
      triggerAutoDoneOnce();
    }
  }, [done, triggerAutoDoneOnce]);

  const advance = useCallback((): void => {
    setI((prev) => Math.min(lines.length, prev + 1));
  }, [lines.length]);

  return (
    <>
      {lines.slice(0, i).map((line, idx) => (
        <Typography key={idx}>{line}</Typography>
      ))}
      {!done && lines.length > i && <CinematicLine key={i} text={lines[i]} onDone={advance} />}
      {!done && (
        <Button size="small" onClick={finishSequence} sx={{ mt: 1 }}>
          Skip
        </Button>
      )}
      {done && additionalElement}
      {!auto && onDone && done && <Button onClick={onDone}>Continue...</Button>}
    </>
  );
}
