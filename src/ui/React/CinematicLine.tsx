import React, { useEffect, useRef, useState } from "react";
import Typography from "@mui/material/Typography";

interface IProps {
  text: string;
  onDone?: () => void;
}

export function CinematicLine(props: IProps): React.ReactElement {
  const { text, onDone } = props;
  const [length, setLength] = useState(0);
  const done = length >= text.length;
  const onDoneFiredRef = useRef(false);

  useEffect(() => {
    if (done) {
      if (onDone && !onDoneFiredRef.current) {
        onDoneFiredRef.current = true;
        onDone();
      }
      return;
    }
    const id = setTimeout(() => {
      setLength((prev) => Math.min(text.length, prev + 1));
    }, 10);
    return () => clearTimeout(id);
  }, [length, done, text.length, onDone]);

  return (
    <Typography>
      {text.slice(0, length)}
      {!done && <span>&#9608;</span>}
    </Typography>
  );
}
