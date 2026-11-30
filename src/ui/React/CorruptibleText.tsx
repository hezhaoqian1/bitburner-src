import React, { useEffect, useState } from "react";
import { Settings } from "../../Settings/Settings";

const GLITCH_INTERVAL_MS = 100;
const RESTORE_DELAY_MS = 500;
const MAX_PENDING_RESTORES = 5;

function replace(str: string, i: number, char: string): string {
  if (i < 0 || i >= str.length) return str;
  return str.substring(0, i) + char + str.substring(i + 1);
}

interface CorruptibleTextProps {
  content: string;
  spoiler: boolean;
}

function randomize(char: string, obfuscate: boolean): string {
  const randFrom = (str: string): string => str[Math.floor(Math.random() * str.length)];
  const classes = ["abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "1234567890", " _", "()[]{}<>"];
  const other = `!@#$%^&*()_+|\\';"/.,?\`~`;

  if (obfuscate && Math.random() < 0.75) {
    return randFrom(other);
  }

  for (const c of classes) {
    if (c.includes(char)) return randFrom(c);
  }

  return randFrom(other);
}

export function CorruptibleText(props: CorruptibleTextProps): JSX.Element {
  const [content, setContent] = useState(props.content);

  useEffect(() => {
    setContent(props.content);

    if (Settings.DisableTextEffects || props.content.length === 0) {
      return;
    }

    let mounted = true;
    let counter = 1;
    const activeTimers = new Set<number>();
    const intervalId = window.setInterval(() => {
      if (!mounted) return;
      counter--;
      if (counter > 0) return;
      counter = Math.floor(Math.random() * 2) + 1;
      if (activeTimers.size >= MAX_PENDING_RESTORES) return;

      const index = Math.floor(Math.random() * props.content.length);
      const letter = props.content.charAt(index);
      setContent((current) => replace(current, index, randomize(letter, false)));
      const timerId = window.setTimeout(() => {
        activeTimers.delete(timerId);
        if (!mounted) return;
        setContent((current) => replace(current, index, letter));
      }, RESTORE_DELAY_MS);
      activeTimers.add(timerId);
    }, GLITCH_INTERVAL_MS);

    return () => {
      mounted = false;
      window.clearInterval(intervalId);
      for (const timerId of activeTimers) {
        window.clearTimeout(timerId);
      }
      activeTimers.clear();
    };
  }, [props.content]);

  if (Settings.DisableTextEffects) {
    return <span>{props.spoiler ? props.content.replaceAll(/./g, (c) => randomize(c, true)) : props.content}</span>;
  }

  return <span>{content}</span>;
}
