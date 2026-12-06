import type * as acorn from "acorn";
import type { ScriptArg } from "@nsdefs";
import { ToastVariant } from "@enums";
import type { ScriptFilePath } from "../../Paths/ScriptFilePath";
import type { BaseServer } from "../../Server/BaseServer";
import { isPositiveInteger } from "../../types";
import { createRunningScriptInstance, startWorkerScript } from "../../NetscriptWorker";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { trimQuotes } from "../../utils/helpers/string";
import { FileType, getFileType, getFileTypeFeature, parseAST } from "../../utils/ScriptTransformer";

export const DEFAULT_NEW_SCRIPT_TEMPLATE = `/** @param {NS} ns */
export async function main(ns) {
  // Tip: use ns.tprint() to print to Terminal, or ns.print() for --tail logs.
}
`;

export const DEFAULT_NEW_TS_SCRIPT_TEMPLATE = `export async function main(ns: NS) {
  // Tip: use ns.tprint() to print to Terminal, or ns.print() for --tail logs.
}
`;

export type NewScriptTemplateKind = "blank" | "early-hack";

export const EARLY_HACK_STARTER_TEMPLATE = `/** @param {NS} ns */
export async function main(ns) {
  const target = String(ns.args[0] ?? "n00dles");
  const moneyThresh = ns.getServerMaxMoney(target) * 0.75;
  const securityThresh = ns.getServerMinSecurityLevel(target) + 5;

  while (true) {
    if (ns.getServerSecurityLevel(target) > securityThresh) {
      await ns.weaken(target);
    } else if (ns.getServerMoneyAvailable(target) < moneyThresh) {
      await ns.grow(target);
    } else {
      await ns.hack(target);
    }
  }
}
`;

export const EARLY_HACK_STARTER_TS_TEMPLATE = `export async function main(ns: NS) {
  const target = String(ns.args[0] ?? "n00dles");
  const moneyThresh = ns.getServerMaxMoney(target) * 0.75;
  const securityThresh = ns.getServerMinSecurityLevel(target) + 5;

  while (true) {
    if (ns.getServerSecurityLevel(target) > securityThresh) {
      await ns.weaken(target);
    } else if (ns.getServerMoneyAvailable(target) < moneyThresh) {
      await ns.grow(target);
    } else {
      await ns.hack(target);
    }
  }
}
`;

export function getDefaultNewScriptTemplate(path: ScriptFilePath): string {
  const fileTypeFeature = getFileTypeFeature(getFileType(path));
  return fileTypeFeature.isTypeScript ? DEFAULT_NEW_TS_SCRIPT_TEMPLATE : DEFAULT_NEW_SCRIPT_TEMPLATE;
}

export function getNewScriptTemplate(path: ScriptFilePath, kind: NewScriptTemplateKind = "blank"): string {
  if (kind === "early-hack") {
    const fileTypeFeature = getFileTypeFeature(getFileType(path));
    return fileTypeFeature.isTypeScript ? EARLY_HACK_STARTER_TS_TEMPLATE : EARLY_HACK_STARTER_TEMPLATE;
  }
  return getDefaultNewScriptTemplate(path);
}

export type TutorialScriptValidationResult = { ok: true } | { ok: false; message: string };

function isStringLiteralN00dles(node: acorn.Expression | acorn.SpreadElement | undefined): boolean {
  if (!node) return false;
  if (node.type === "Literal" && node.value === "n00dles") {
    return true;
  }
  if (
    node.type === "TemplateLiteral" &&
    node.expressions.length === 0 &&
    node.quasis.length === 1 &&
    node.quasis[0].value.cooked === "n00dles"
  ) {
    return true;
  }
  return false;
}

function isNsHackN00dlesCall(node: acorn.Expression, nsParamName: string): boolean {
  if (node.type !== "CallExpression") return false;
  if (node.callee.type !== "MemberExpression" || node.callee.computed) return false;
  if (node.callee.object.type !== "Identifier" || node.callee.object.name !== nsParamName) return false;
  if (node.callee.property.type !== "Identifier" || node.callee.property.name !== "hack") return false;
  return node.arguments.length >= 1 && isStringLiteralN00dles(node.arguments[0]);
}

function isInfiniteWhileLoop(stmt: acorn.Statement): stmt is acorn.WhileStatement {
  if (stmt.type !== "WhileStatement") return false;
  if (stmt.test.type === "Literal" && stmt.test.value === true) return true;
  if (stmt.test.type === "Literal" && typeof stmt.test.value === "number" && stmt.test.value !== 0) return true;
  return false;
}

interface HackLoopInspection {
  hasAwaitedHack: boolean;
  hasUnawaitedHack: boolean;
}

function inspectStatementForN00dlesHack(
  stmt: acorn.Statement,
  nsParamName: string,
  inInfiniteLoop: boolean,
  result: HackLoopInspection,
): void {
  const inspectExpr = (expr: acorn.Expression, awaited: boolean): void => {
    if (expr.type === "AwaitExpression") {
      inspectExpr(expr.argument, true);
      return;
    }
    if (inInfiniteLoop && isNsHackN00dlesCall(expr, nsParamName)) {
      if (awaited) {
        result.hasAwaitedHack = true;
      } else {
        result.hasUnawaitedHack = true;
      }
      return;
    }
    if (expr.type === "SequenceExpression") {
      for (const child of expr.expressions) {
        inspectExpr(child, false);
      }
    } else if (expr.type === "AssignmentExpression") {
      inspectExpr(expr.right, false);
    } else if (expr.type === "LogicalExpression" || expr.type === "BinaryExpression") {
      if (expr.left.type !== "PrivateIdentifier") {
        inspectExpr(expr.left, false);
      }
      inspectExpr(expr.right, false);
    } else if (expr.type === "ConditionalExpression") {
      inspectExpr(expr.consequent, false);
      inspectExpr(expr.alternate, false);
    }
  };

  switch (stmt.type) {
    case "BlockStatement":
      for (const child of stmt.body) {
        inspectStatementForN00dlesHack(child, nsParamName, inInfiniteLoop, result);
      }
      break;
    case "WhileStatement":
      inspectStatementForN00dlesHack(stmt.body, nsParamName, inInfiniteLoop || isInfiniteWhileLoop(stmt), result);
      break;
    case "ForStatement": {
      const isInfiniteFor = stmt.test == null || (stmt.test.type === "Literal" && stmt.test.value === true);
      inspectStatementForN00dlesHack(stmt.body, nsParamName, inInfiniteLoop || isInfiniteFor, result);
      break;
    }
    case "DoWhileStatement": {
      const isInfiniteDoWhile = stmt.test.type === "Literal" && stmt.test.value === true;
      inspectStatementForN00dlesHack(stmt.body, nsParamName, inInfiniteLoop || isInfiniteDoWhile, result);
      break;
    }
    case "IfStatement":
      inspectStatementForN00dlesHack(stmt.consequent, nsParamName, inInfiniteLoop, result);
      if (stmt.alternate) {
        inspectStatementForN00dlesHack(stmt.alternate, nsParamName, inInfiniteLoop, result);
      }
      break;
    case "TryStatement":
      inspectStatementForN00dlesHack(stmt.block, nsParamName, inInfiniteLoop, result);
      if (stmt.handler) {
        inspectStatementForN00dlesHack(stmt.handler.body, nsParamName, inInfiniteLoop, result);
      }
      if (stmt.finalizer) {
        inspectStatementForN00dlesHack(stmt.finalizer, nsParamName, inInfiniteLoop, result);
      }
      break;
    case "ExpressionStatement":
      inspectExpr(stmt.expression, false);
      break;
    case "VariableDeclaration":
      for (const decl of stmt.declarations) {
        if (decl.init) {
          inspectExpr(decl.init, false);
        }
      }
      break;
    default:
      break;
  }
}

/**
 * Validates the tutorial's `n00dles.js` script using the real ESTree AST:
 * - Rejects syntax errors (e.g. pasting inside the default template and leaving stray braces)
 * - Accepts valid equivalents (single quotes, template strings, optional JSDoc comment or semicolons)
 * - Catches missing `await` before `ns.hack("n00dles")` with a targeted hint
 */
export function validateTutorialN00dlesScript(code: string): TutorialScriptValidationResult {
  let ast: acorn.Program;
  try {
    ast = parseAST("n00dles.js", "home", code, FileType.JS) as acorn.Program;
  } catch {
    return {
      ok: false,
      message:
        "Your script has a syntax error (did you paste inside the existing template?). Click the editor, select all (Ctrl+A), paste the tutorial code cleanly, then click Save.",
    };
  }

  let mainFn: acorn.FunctionDeclaration | null = null;
  for (const node of ast.body) {
    if (
      node.type === "ExportNamedDeclaration" &&
      node.declaration &&
      node.declaration.type === "FunctionDeclaration" &&
      node.declaration.id?.name === "main"
    ) {
      mainFn = node.declaration;
      break;
    }
  }

  if (!mainFn || !mainFn.async || mainFn.params.length < 1 || mainFn.params[0].type !== "Identifier") {
    return {
      ok: false,
      message:
        "Please copy and paste the code from the tutorial (make sure 'export async function main(ns)' is present), then click Save.",
    };
  }

  const nsParamName = mainFn.params[0].name;
  const inspection: HackLoopInspection = { hasAwaitedHack: false, hasUnawaitedHack: false };
  inspectStatementForN00dlesHack(mainFn.body, nsParamName, false, inspection);

  if (inspection.hasAwaitedHack) {
    return { ok: true };
  }

  if (inspection.hasUnawaitedHack) {
    return {
      ok: false,
      message: `Don't forget 'await' before ${nsParamName}.hack("n00dles")! Without 'await', the loop will crash with a concurrency error.`,
    };
  }

  return {
    ok: false,
    message:
      'Please copy and paste the code from the tutorial (it should contain a while (true) loop with await ns.hack("n00dles")), then click Save.',
  };
}

/**
 * Tokenizes a free-form arguments string from the Script Editor's `Run...` modal into
 * Bitburner `ScriptArg[]` matching Terminal `parseArg` semantics (booleans, numbers, quoted strings).
 */
export function parseEditorRunArgs(raw: string): ScriptArg[] {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return [];
  }
  const tokenPattern = /(?:[^\s"']*"[^"]*"|[^\s"']*'[^']*'|[^\s]+)/g;
  const tokens = trimmed.match(tokenPattern);
  if (!tokens) {
    return [];
  }
  return tokens.map((token): ScriptArg => {
    if (token === "true") return true;
    if (token === "false") return false;
    const asNumber = Number(token);
    if (!Number.isNaN(asNumber)) return asNumber;
    return trimQuotes(token);
  });
}

function formatSinglePreviewArg(arg: ScriptArg): string {
  if (typeof arg !== "string") {
    return String(arg);
  }
  if (arg === "" || arg === "true" || arg === "false" || !Number.isNaN(Number(arg)) || /[\s;"']/.test(arg)) {
    return JSON.stringify(arg);
  }
  return arg;
}

/**
 * Formats a concise terminal command preview for the `Run...` modal.
 */
export function formatEditorRunCommand(scriptPath: string, threads: number, args: readonly ScriptArg[]): string {
  const parts = ["run", scriptPath, "-t", String(threads), ...args.map(formatSinglePreviewArg)];
  return parts.join(" ");
}

/**
 * Starts a script directly from the Script Editor's Run / Run... button and emits
 * clear non-blocking confirmation feedback so players know the script actually launched.
 */
export function launchScriptFromEditor(
  server: BaseServer,
  scriptPath: ScriptFilePath,
  threads = 1,
  args: ScriptArg[] = [],
): number {
  if (!isPositiveInteger(threads)) {
    dialogBoxCreate("Invalid number of threads specified. Number of threads must be an integer greater than 0.");
    return 0;
  }
  const result = createRunningScriptInstance(
    server,
    scriptPath,
    { threads, temporary: false, preventDuplicates: false },
    [...args],
  );
  if (!result.success) {
    dialogBoxCreate(result.message);
    return 0;
  }
  result.runningScript.threads = threads;
  const pid = startWorkerScript(result.runningScript, server);
  if (pid === 0) {
    dialogBoxCreate(`Failed to start ${scriptPath} on ${server.hostname}.`);
    return 0;
  }
  if (threads === 1 && args.length === 0) {
    SnackbarEvents.emit(
      `Started ${scriptPath} on ${server.hostname} (PID ${pid}, 1 thread). Use Run... or Terminal 'run ${scriptPath} -t <N>' for multiple threads.`,
      ToastVariant.SUCCESS,
      4000,
    );
  } else {
    const threadLabel = threads === 1 ? "1 thread" : `${threads} threads`;
    const argsSuffix = args.length > 0 ? `, args: ${JSON.stringify(args)}` : "";
    SnackbarEvents.emit(
      `Started ${scriptPath} on ${server.hostname} (PID ${pid}, ${threadLabel}${argsSuffix}).`,
      ToastVariant.SUCCESS,
      4000,
    );
  }
  return pid;
}
