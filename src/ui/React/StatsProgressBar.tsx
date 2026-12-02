import React, { useEffect, useMemo, useRef, useState } from "react";
import LinearProgress from "@mui/material/LinearProgress";
import { TableRow, TableCell, Tooltip, Typography } from "@mui/material";
import { OverviewEventEmitter, useStyles } from "./CharacterOverview";
import { Player } from "@player";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { calculateSkillProgress } from "../../PersonObjects/formulas/skill";
import { formatExp } from "../formatNumber";

interface IProps {
  name: string;
  color?: React.CSSProperties["color"];
}

interface InnerProps {
  name: keyof typeof skillNameMap;
  color?: React.CSSProperties["color"];
}

const skillMultUpdaters = {
  //Used by skill bars to calculate the mult
  Hack: () => Player.mults.hacking * currentNodeMults.HackingLevelMultiplier,
  Str: () => Player.mults.strength * currentNodeMults.StrengthLevelMultiplier,
  Def: () => Player.mults.defense * currentNodeMults.DefenseLevelMultiplier,
  Dex: () => Player.mults.dexterity * currentNodeMults.DexterityLevelMultiplier,
  Agi: () => Player.mults.agility * currentNodeMults.AgilityLevelMultiplier,
  Cha: () => Player.mults.charisma * currentNodeMults.CharismaLevelMultiplier,
  Int: () => 1,
} as const;

const skillNameMap = {
  Hack: "hacking",
  Str: "strength",
  Def: "defense",
  Dex: "dexterity",
  Agi: "agility",
  Cha: "charisma",
  Int: "intelligence",
} as const;

function isSkill(name: string): name is keyof typeof skillNameMap {
  return name in skillNameMap;
}

function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

// This part is extracted so that the outer table parts don't need to get
// rerendered on every refresh.
function StatsProgressBarInner({ name, color }: InnerProps): React.ReactElement {
  const domRef: React.Ref<HTMLElement> = useRef(null);
  const [progress, setProgress] = useState(() =>
    calculateSkillProgress(Player.exp[skillNameMap[name]], skillMultUpdaters[name]()),
  );
  const prevProgressRef = useRef(progress);

  // Sync visual bar transform on mount/skill change without 600ms 0% flash
  useEffect(() => {
    const initial = calculateSkillProgress(Player.exp[skillNameMap[name]], skillMultUpdaters[name]());
    prevProgressRef.current = initial;
    setProgress(initial);
    const ele = domRef.current?.firstElementChild as HTMLElement | null | undefined;
    if (!ele) return;
    const pct = clampPercent(initial.progress);
    if (typeof ele.animate === "function") {
      ele.animate([{ transform: `translateX(${pct - 100}%)` }], { fill: "forwards", duration: 0 });
    } else {
      ele.style.transform = `translateX(${pct - 100}%)`;
    }
  }, [name]);

  useEffect(() => {
    const clearSubscription = OverviewEventEmitter.subscribe(() => {
      const mult = skillMultUpdaters[name]();
      const newProgress = calculateSkillProgress(Player.exp[skillNameMap[name]], mult);
      const prev = prevProgressRef.current;
      if (prev.progress === newProgress.progress && prev.currentSkill === newProgress.currentSkill) {
        return;
      }
      prevProgressRef.current = newProgress;
      setProgress(newProgress);

      const ele = domRef.current?.firstElementChild as HTMLElement | null | undefined;
      if (!ele) return;

      const prevPct = clampPercent(prev.progress);
      const nextPct = clampPercent(newProgress.progress);
      const isWrapping = newProgress.currentSkill === prev.currentSkill + 1 && nextPct < prevPct;
      const sameLevel = newProgress.currentSkill === prev.currentSkill && nextPct > prevPct;

      if (typeof ele.animate === "function") {
        const keyframes: Keyframe[] = [
          { transform: `translateX(${prevPct - 100}%)`, offset: 0 },
          { transform: `translateX(${nextPct - 100}%)`, offset: 1 },
        ];
        if (isWrapping) {
          const denom = 100 + nextPct - prevPct;
          const offset = denom > 0 ? (100 - prevPct) / denom : Number.NaN;
          if (Number.isFinite(offset) && offset > 0 && offset < 1) {
            keyframes.splice(1, 0, { transform: "translateX(0%)", offset }, { transform: "translateX(-100%)", offset });
          }
        }
        // Use an instant animation for large or backward jumps, which is the
        // same as no animation at all.
        ele.animate(keyframes, { fill: "forwards", duration: isWrapping || sameLevel ? 400 : 0 });
      } else {
        ele.style.transform = `translateX(${nextPct - 100}%)`;
      }
    });

    return clearSubscription;
  }, [name]);

  const safeProgressPct = clampPercent(progress.progress);
  const rawLevelExp = progress.nextExperience - progress.baseExperience;
  const safeLevelExp = Number.isFinite(rawLevelExp) && rawLevelExp > 0 ? rawLevelExp : 0;
  const safeCurrentExp =
    Number.isFinite(progress.currentExperience) && progress.currentExperience >= 0 ? progress.currentExperience : 0;
  const safeRemainingExp =
    Number.isFinite(progress.remainingExperience) && progress.remainingExperience >= 0
      ? progress.remainingExperience
      : 0;

  const tooltip = (
    <Typography sx={{ textAlign: "right" }}>
      <strong>Progress:</strong>&nbsp;
      {formatExp(safeCurrentExp)} ({safeProgressPct.toFixed(2)}%)
      <br />
      <strong>Remaining:</strong>&nbsp;
      {formatExp(safeRemainingExp)} / {formatExp(safeLevelExp)}
    </Typography>
  );
  // We keep this component fixed (never rerender it) and manipulate it
  // strictly through the animate() API (or inline transform fallback).
  const bar = useMemo(
    () => (
      <LinearProgress
        ref={domRef}
        variant="determinate"
        value={0}
        sx={{
          backgroundColor: "#111111",
          "& .MuiLinearProgress-bar1Determinate": {
            backgroundColor: color,
          },
        }}
      />
    ),
    [color],
  );
  return <Tooltip title={tooltip}>{bar}</Tooltip>;
}

export function StatsProgressBar({ name, color }: IProps): React.ReactElement {
  const { classes } = useStyles();

  if (!isSkill(name)) {
    return <></>;
  }

  return (
    <TableRow>
      <TableCell
        component="th"
        scope="row"
        colSpan={3}
        classes={{ root: classes.cellNone }}
        style={{ paddingBottom: "2px", position: "relative", top: "-3px" }}
      >
        <StatsProgressBarInner name={name} color={color} />
      </TableCell>
    </TableRow>
  );
}
