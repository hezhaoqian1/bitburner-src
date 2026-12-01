import type { ScriptArg } from "@nsdefs";
import libarg from "arg";
import type { NetscriptContext } from "../Netscript/APIWrapper";

export type Schema = [string, string | number | boolean | string[]][];
type FlagType = StringConstructor | NumberConstructor | BooleanConstructor | StringConstructor[];
type FlagsRet = Record<string, unknown> & { _: ScriptArg[] };
function setOwnFlagProperty(target: FlagsRet, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function Flags(ctx: NetscriptContext | string[], permissive: boolean): (data: unknown) => FlagsRet {
  const vargs = Array.isArray(ctx) ? ctx : ctx.workerScript.scriptRef.args;
  return (schema: unknown): FlagsRet => {
    if (!Array.isArray(schema)) throw new Error("flags schema passed in is invalid.");
    const args: Record<string, FlagType> = {};
    const validatedEntries: [string, unknown][] = [];

    for (let i = 0; i < schema.length; i++) {
      if (!Object.hasOwn(schema, i)) {
        throw new Error("flags schema passed in is invalid.");
      }
      const d: unknown = schema[i];
      if (
        !Array.isArray(d) ||
        d.length < 2 ||
        !Object.hasOwn(d, 0) ||
        !Object.hasOwn(d, 1) ||
        typeof d[0] !== "string" ||
        d[0].length === 0
      ) {
        throw new Error("flags schema passed in is invalid.");
      }
      const flagName = d[0];
      const defaultValue: unknown = d[1];
      let t: FlagType = String;
      if (typeof defaultValue === "number") {
        t = Number;
      } else if (typeof defaultValue === "boolean") {
        t = Boolean;
      } else if (Array.isArray(defaultValue)) {
        t = [String];
      }
      const numDashes = flagName.length > 1 ? 2 : 1;
      args["-".repeat(numDashes) + flagName] = t;
      validatedEntries.push([flagName, defaultValue]);
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
    const ret: FlagsRet = libarg(args, { argv: vargs, permissive });
    for (const key of Object.keys(ret)) {
      if (!key.startsWith("-")) continue;
      const value = ret[key];
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete ret[key];
      const numDashes = key.length === 2 ? 1 : 2;
      setOwnFlagProperty(ret, key.slice(numDashes), value);
    }
    for (const [flagName, defaultValue] of validatedEntries) {
      if (!Object.hasOwn(ret, flagName)) {
        setOwnFlagProperty(ret, flagName, defaultValue);
      }
    }
    return ret;
  };
}
