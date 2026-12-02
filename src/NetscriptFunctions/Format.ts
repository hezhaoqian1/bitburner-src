import { Format } from "@nsdefs";
import { InternalAPI, type NetscriptContext } from "../Netscript/APIWrapper";
import { helpers } from "../Netscript/NetscriptHelpers";
import { formatNumber, formatPercent, formatRam, formatMoney } from "../ui/formatNumber";
import { convertTimeMsToTimeElapsedString } from "../utils/StringHelperFunctions";

function validateFractionalDigits(ctx: NetscriptContext, rawFractionalDigits: unknown): number {
  const fractionalDigits = helpers.number(ctx, "fractionalDigits", rawFractionalDigits);
  if (!Number.isInteger(fractionalDigits) || fractionalDigits < 0 || fractionalDigits > 20) {
    throw helpers.errorMessage(
      ctx,
      `fractionalDigits must be an integer between 0 and 20 (received ${fractionalDigits}).`,
    );
  }
  return fractionalDigits;
}

export function NetscriptFormat(): InternalAPI<Format> {
  return {
    number: (ctx, _n, _fractionalDigits = 3, _suffixStart = 1000, isInteger) => {
      const n = helpers.number(ctx, "n", _n);
      const fractionalDigits = validateFractionalDigits(ctx, _fractionalDigits);
      const suffixStart = helpers.number(ctx, "suffixStart", _suffixStart);
      return formatNumber(n, fractionalDigits, suffixStart, !!isInteger);
    },
    ram: (ctx, _n, _fractionalDigits = 2) => {
      const n = helpers.number(ctx, "n", _n);
      const fractionalDigits = validateFractionalDigits(ctx, _fractionalDigits);
      return formatRam(n, fractionalDigits);
    },
    percent: (ctx, _n, _fractionalDigits = 2, _multStart = 1e6) => {
      const n = helpers.number(ctx, "n", _n);
      const fractionalDigits = validateFractionalDigits(ctx, _fractionalDigits);
      const multStart = helpers.number(ctx, "multStart", _multStart);
      return formatPercent(n, fractionalDigits, multStart);
    },
    time: (ctx, _milliseconds, _milliPrecision) => {
      const milliseconds = helpers.number(ctx, "milliseconds", _milliseconds);
      const milliPrecision = !!_milliPrecision;
      return convertTimeMsToTimeElapsedString(milliseconds, milliPrecision);
    },
    money: (ctx, _n, _exp) => {
      const n = helpers.number(ctx, "n", _n);
      const exp = helpers.boolean(ctx, "exp", _exp ?? false);
      return formatMoney(n, exp);
    },
  };
}
