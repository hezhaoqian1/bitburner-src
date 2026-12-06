import { AugmentationName } from "@enums";
import { PlayerOwnedAugmentation } from "../Augmentation/PlayerOwnedAugmentation";
import { Player } from "@player";
import { GetAllServers } from "../Server/AllServers";
import { resolveTextFilePath } from "../Paths/TextFilePath";
import { resolveScriptFilePath, type ScriptFilePath } from "../Paths/ScriptFilePath";

const detect: [string, string][] = [
  ["getHackTime", "returns milliseconds"],
  ["getGrowTime", "returns milliseconds"],
  ["getWeakenTime", "returns milliseconds"],
  ["getActionTime", "returns milliseconds"],
  ["hackAnalyzePercent", "renamed 'hackAnalyze' and returns decimal"],
  ["hackChance", "renamed 'hackAnalyzeChance'"],
  ["basic.calculateSkill", "renamed 'skills.calculateSkill'"],
  ["basic.calculateExp", "renamed 'skills.calculateExp'"],
  ["basic.hackChance", "renamed 'hacking.hackChance'"],
  ["basic.hackExp", "renamed 'hacking.hackExp'"],
  ["basic.hackPercent", "renamed 'hacking.hackPercent'"],
  ["basic.growPercent", "renamed 'hacking.growPercent'"],
  ["basic.hackTime", "renamed 'hacking.hackTime'"],
  ["basic.growTime", "renamed 'hacking.growTime'"],
  ["basic.weakenTime", "renamed 'hacking.weakenTime'"],
  ["write", "needs to be awaited"],
  ["scp", "needs to be awaited"],
  ["sleep", "Can no longer be called simultaneously."],
  ["hacking_skill", "renamed 'hacking'"],
  ["tryWrite", "renamed 'tryWritePort'"],
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const compiledDetect: readonly { name: string; reason: string; regex: RegExp }[] = detect.map(([name, reason]) => ({
  name,
  reason,
  regex: new RegExp(`\\b${escapeRegExp(name)}\\b`),
}));

const changes: [RegExp, string][] = [
  [/\bns\.getHackTime\b/g, "((...a)=>ns.getHackTime(...a)/1000)"],
  [/\bns\.getGrowTime\b/g, "((...a)=>ns.getGrowTime(...a)/1000)"],
  [/\bns\.getWeakenTime\b/g, "((...a)=>ns.getWeakenTime(...a)/1000)"],
  [/\bns\.bladeburner\.getActionTime\b/g, "((...a)=>ns.bladeburner.getActionTime(...a)/1000)"],
  [/\bns\.hackAnalyzePercent\b/g, "((...a)=>ns.hackAnalyze(...a)*100)"],
  [/\bns\.hackChance\b/g, "ns.hackAnalyzeChance"],
  [/\bns\.tryWrite\b/g, "ns.tryWritePort"],
  [/\bformulas\.basic\.calculateSkill\b/g, "formulas.skills.calculateSkill"],
  [/\bformulas\.basic\.calculateExp\b/g, "formulas.skills.calculateExp"],
  [/\bformulas\.basic\.hackChance\b/g, "formulas.hacking.hackChance"],
  [/\bformulas\.basic\.hackExp\b/g, "formulas.hacking.hackExp"],
  [/\bformulas\.basic\.hackPercent\b/g, "formulas.hacking.hackPercent"],
  [/\bformulas\.basic\.growPercent\b/g, "formulas.hacking.growPercent"],
  [/\bformulas\.basic\.hackTime\b/g, "formulas.hacking.hackTime"],
  [/\bformulas\.basic\.growTime\b/g, "formulas.hacking.growTime"],
  [/\bformulas\.basic\.weakenTime\b/g, "formulas.hacking.weakenTime"],
];
function hasChanges(code: string): boolean {
  for (const change of changes) {
    if (code.search(change[0]) !== -1) return true;
  }
  return false;
}

function convert(code: string): string {
  const lines = code.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const orig = lines[i];
    let line = lines[i];
    for (const change of changes) {
      line = line.replace(change[0], change[1]);
    }
    if (line != orig) {
      const safeOrig = orig.replaceAll("*/", "* /");
      out.push(`// =============================== original line ===============================`);
      out.push(`/**`);
      out.push(` * ${safeOrig}`);
      out.push(" */");
      out.push(`// =============================================================================`);
    }
    out.push(line);
  }
  code = out.join("\n");
  return code;
}

export function AwardNFG(n = 1): void {
  const nf = Player.augmentations.find((a) => a.name === AugmentationName.NeuroFluxGovernor);
  if (nf) {
    nf.level += n;
  } else {
    const nf = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nf.level = n;
    Player.augmentations.push(nf);
  }
}

export interface IFileLine {
  file: string;
  line: number;
  content: string;
}

export function v1APIBreak(): void {
  let txt = "";
  for (const server of GetAllServers(true)) {
    for (const change of compiledDetect) {
      const s: IFileLine[] = [];

      for (const script of server.scripts.values()) {
        const fileLabel = server.hostname === "home" ? script.filename : `${script.filename}@${server.hostname}`;
        const lines = script.code.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (change.regex.test(lines[i])) {
            s.push({
              file: fileLabel,
              line: i + 1,
              content: "",
            });
          }
        }
      }

      if (s.length === 0) continue;

      txt += `// Detected change ${change.name}, reason: ${change.reason}\n`;
      for (const fl of s) {
        txt += `${fl.file}:${fl.line}\n`;
      }
    }
  }
  if (txt !== "") {
    const home = Player.getHomeComputer();
    const textPath = resolveTextFilePath("v1_DETECTED_CHANGES.txt");
    if (!textPath) return console.error("Filepath unexpectedly failed to parse");
    home.writeToTextFile(textPath, txt);
  }

  const backupFiles = new Map<ScriptFilePath, string>();
  for (const server of GetAllServers(true)) {
    backupFiles.clear();
    for (const script of server.scripts.values()) {
      if (!hasChanges(script.code)) {
        continue;
      }
      // Sanitize first before combining
      const oldFilename = resolveScriptFilePath(script.filename);
      if (!oldFilename) {
        console.error(`Cannot resolve path for ${script.filename}`);
        continue;
      }
      const filename = resolveScriptFilePath("BACKUP_" + oldFilename);
      if (!filename) {
        console.error(`Cannot resolve backup path for ${script.filename}`);
        continue;
      }
      backupFiles.set(filename, script.code);
      script.code = convert(script.code);
    }
    for (const [filename, code] of backupFiles.entries()) {
      server.writeToScriptFile(filename, code);
    }
  }
}
