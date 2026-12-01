import { Terminal } from "./Terminal";
import { trimQuotes } from "./utils/helpers/string";
import { Reviver } from "./utils/GenericReviver";
import { isObject } from "./utils/TypeAssertion";

export const Aliases = new Map<string, string>();
export const GlobalAliases = new Map<string, string>();

export function loadAliases(saveString: string): void {
  Aliases.clear();
  const parsedAliases: unknown = JSON.parse(saveString, Reviver);
  if (!isObject(parsedAliases)) return;
  for (const [name, alias] of Object.entries(parsedAliases)) {
    if (typeof name === "string" && typeof alias === "string") Aliases.set(name, alias);
  }
}

export function loadGlobalAliases(saveString: string): void {
  GlobalAliases.clear();
  const parsedAliases: unknown = JSON.parse(saveString, Reviver);
  if (!isObject(parsedAliases)) return;
  for (const [name, alias] of Object.entries(parsedAliases)) {
    if (typeof name === "string" && typeof alias === "string") GlobalAliases.set(name, alias);
  }
}

// Prints all aliases to terminal
export function printAliases(): void {
  for (const [name, alias] of Aliases) Terminal.print("alias " + name + "=" + alias);
  for (const [name, alias] of GlobalAliases) Terminal.print("global alias " + name + "=" + alias);
}

export const aliasRegex = /[\w|!%,@-]+/;
const re = new RegExp("^(" + aliasRegex.source + ")=(.+)$");

// Returns true if successful, false otherwise
export function parseAliasDeclaration(dec: string, global = false): boolean {
  const matches = dec.match(re);
  if (matches == null || matches.length != 3) {
    return false;
  }
  matches[2] = trimQuotes(matches[2]);

  if (global) {
    addGlobalAlias(matches[1], matches[2]);
  } else {
    addAlias(matches[1], matches[2]);
  }
  return true;
}

export function addAlias(name: string, value: string): void {
  GlobalAliases.delete(name);
  Aliases.set(name, value.trim());
}

export function addGlobalAlias(name: string, value: string): void {
  Aliases.delete(name);
  GlobalAliases.set(name, value.trim());
}

export function removeAlias(name: string): boolean {
  const hadAlias = Aliases.has(name) || GlobalAliases.has(name);
  Aliases.delete(name);
  GlobalAliases.delete(name);
  return hadAlias;
}

/**
 * Returns the original string with any aliases substituted in.
 * Aliases are only applied to "whole words", one level deep
 * @param origCommand the original command string
 */
export function substituteAliases(origCommand: string): string {
  return applyAliases(origCommand);
}

const MAX_ALIAS_DEPTH = 20;
const MAX_ALIAS_EXPANSIONS = 256;
const MAX_ALIAS_RESULT_LENGTH = 8192;

interface AliasExpansionBudget {
  expansions: number;
}

/**
 * Recursively evaluates aliases and applies them to the command string,
 * unless there are any reference loops or the reference chain is too deep
 * @param origCommand the original command string
 * @param depth the current recursion depth
 * @param currentlyProcessingAliases any aliases that have been applied in the recursive evaluation leading to this point
 * @param budget shared expansion budget preventing exponential alias DAG blowup
 * @return { string } the provided command with all of its referenced aliases evaluated
 */
function applyAliases(
  origCommand: string,
  depth = 0,
  currentlyProcessingAliases: string[] = [],
  budget: AliasExpansionBudget = { expansions: 0 },
): string {
  if (
    !origCommand ||
    depth >= MAX_ALIAS_DEPTH ||
    budget.expansions >= MAX_ALIAS_EXPANSIONS ||
    origCommand.length > MAX_ALIAS_RESULT_LENGTH
  ) {
    return origCommand;
  }
  const commandArray = origCommand.split(" ");

  // Do not apply aliases when defining a new alias
  if (commandArray[0] === "unalias" || commandArray[0] === "alias") {
    return commandArray.join(" ");
  }

  // First get non-global aliases, and recursively apply them
  // (unless there are any reference loops or the reference chain is too deep)
  const localAlias = Aliases.get(commandArray[0]);
  if (localAlias && !currentlyProcessingAliases.includes(commandArray[0]) && budget.expansions < MAX_ALIAS_EXPANSIONS) {
    budget.expansions++;
    const appliedAlias = applyAliases(localAlias, depth + 1, [commandArray[0], ...currentlyProcessingAliases], budget);
    commandArray.splice(0, 1, ...appliedAlias.split(" "));
  }

  // Once local aliasing is complete (or if none are present) handle any global aliases
  let currentLength = 0;
  const processedCommands: string[] = [];
  for (const command of commandArray) {
    const globalAlias = GlobalAliases.get(command);
    if (
      globalAlias &&
      !currentlyProcessingAliases.includes(command) &&
      budget.expansions < MAX_ALIAS_EXPANSIONS &&
      currentLength < MAX_ALIAS_RESULT_LENGTH
    ) {
      budget.expansions++;
      const appliedAlias = applyAliases(globalAlias, depth + 1, [command, ...currentlyProcessingAliases], budget);
      processedCommands.push(appliedAlias);
      currentLength += appliedAlias.length + 1;
    } else {
      // If there is no alias, or if the alias has a circular reference or hit expansion bounds, leave the command as-is
      processedCommands.push(command);
      currentLength += command.length + 1;
    }
  }

  return processedCommands.join(" ");
}
