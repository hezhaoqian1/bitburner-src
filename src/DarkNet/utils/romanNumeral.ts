/**
 * Zero-import leaf utility for Roman numeral encoding.
 */
const ROMAN_NUMERALS: Record<number, string> = {
  1: "I",
  4: "IV",
  5: "V",
  9: "IX",
  10: "X",
  40: "XL",
  50: "L",
  90: "XC",
  100: "C",
  400: "CD",
  500: "D",
  900: "CM",
  1000: "M",
};

const ROMAN_NUMERAL_KEYS = Object.keys(ROMAN_NUMERALS).map((key) => Number(key));

export const romanNumeralEncoder = (input: number): string => {
  let result = "";
  for (let i = ROMAN_NUMERAL_KEYS.length - 1; i >= 0; i--) {
    const key = ROMAN_NUMERAL_KEYS[i];
    while (input >= key) {
      result += ROMAN_NUMERALS[key];
      input -= key;
    }
  }
  return result || "nulla";
};
