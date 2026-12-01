import { jest } from "@jest/globals";
import { Player } from "@player";
import { Terminal } from "../../src/Terminal";
import { grep } from "../../src/Terminal/commands/grep";
import { rm } from "../../src/Terminal/commands/rm";
import { root, resolveDirectory } from "../../src/Paths/Directory";
import { resolveTextFilePath } from "../../src/Paths/TextFilePath";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getTerminalLines(): string[] {
  return Terminal.outputHistory.map((o) => {
    const t: unknown = o.text;
    return typeof t === "string" ? t : "";
  });
}

describe("Wave Q8-D — Terminal grep Freeze/Validation/-v 0-Match & rm Root Protection Bypass", () => {
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    savedTerminalHistory = Terminal.outputHistory.slice();
    setupBasicTestingEnvironment();
    Terminal.clear();
    Terminal.setcwd(root);
  });

  afterEach(() => {
    Terminal.setcwd(root);
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.restoreAllMocks();
  });

  test("Q8-6a: grep rejects -C Infinity, -A NaN, -B negative, non-integer, and missing values without freezing, and handles huge finite -A 1e12 in O(N)", () => {
    const home = Player.getHomeComputer();
    const path = resolveTextFilePath("sample.txt");
    if (!path) throw new Error("Expected sample.txt path");
    home.writeToTextFile(path, "alpha\nbeta\ngamma\ndelta\nepsilon");

    const invalidCases: Array<(string | number | boolean)[]> = [
      ["-C", "Infinity", "gamma", "sample.txt"],
      ["-A", "Infinity", "gamma", "sample.txt"],
      ["-B", "abc", "gamma", "sample.txt"],
      ["-A", "-2", "gamma", "sample.txt"],
      ["-C", "1.5", "gamma", "sample.txt"],
      ["-m", "Infinity", "gamma", "sample.txt"],
      ["-A"],
    ];

    for (const args of invalidCases) {
      Terminal.clear();
      const start = Date.now();
      grep(args, home);
      expect(Date.now() - start).toBeLessThan(500);
      const output = getTerminalLines().join("\n");
      expect(output).toMatch(/grep argument error/i);
    }

    // Valid huge finite integer -A 1e12 must complete instantaneously (clamped to file length) and print gamma..epsilon
    Terminal.clear();
    const startHuge = Date.now();
    grep(["-A", "1000000000000", "gamma", "sample.txt"], home);
    expect(Date.now() - startHuge).toBeLessThan(500);
    const hugeOut = getTerminalLines().join("\n");
    expect(hugeOut).toContain("gamma");
    expect(hugeOut).toContain("delta");
    expect(hugeOut).toContain("epsilon");
    expect(hugeOut).not.toContain("alpha");
  });

  test("Q8-6b: grep -v prints all non-matching lines even when 0 lines match the pattern", () => {
    const home = Player.getHomeComputer();
    const path = resolveTextFilePath("notes.txt");
    if (!path) throw new Error("Expected notes.txt path");
    home.writeToTextFile(path, "line one\nline two\nline three");

    Terminal.clear();
    grep(["-v", "NOT_PRESENT_ANYWHERE", "notes.txt"], home);
    const out = getTerminalLines().join("\n");
    expect(out).toContain("line one");
    expect(out).toContain("line two");
    expect(out).toContain("line three");

    // When every line matches pattern, grep -v prints no file lines
    Terminal.clear();
    grep(["-v", "line", "notes.txt"], home);
    const allMatchedOut = getTerminalLines().slice(1).join("\n");
    expect(allMatchedOut).toBe("");
  });

  test("Q8-7: rm enforces --no-preserve-root for ., ./, .., ../, and /sub/.. canonical root paths while still allowing --no-preserve-root and subdir removal", () => {
    const home = Player.getHomeComputer();
    const rootFile = resolveTextFilePath("keep-root.txt");
    const subFile = resolveTextFilePath("sub/keep-sub.txt");
    if (!rootFile || !subFile) throw new Error("Expected resolved test file paths");
    home.writeToTextFile(rootFile, "root");
    home.writeToTextFile(subFile, "sub");

    // 1. Standing in root (/): ., ./, /sub/.. MUST all be blocked without --no-preserve-root!
    for (const target of [".", "./", "/", "/sub/.."]) {
      Terminal.clear();
      Terminal.setcwd(root);
      rm(["-rf", target], home);
      expect(getTerminalLines().join("\n")).toContain("--no-preserve-root");
      expect(home.textFiles.has(rootFile)).toBe(true);
      expect(home.textFiles.has(subFile)).toBe(true);
    }

    // 2. Standing inside sub/: .. and ../ resolve to root and MUST be blocked without --no-preserve-root!
    const subDir = resolveDirectory("sub/", root);
    if (!subDir) throw new Error("Expected sub/ directory");
    for (const target of ["..", "../"]) {
      Terminal.clear();
      Terminal.setcwd(subDir);
      rm(["-rf", target], home);
      expect(getTerminalLines().join("\n")).toContain("--no-preserve-root");
      expect(home.textFiles.has(rootFile)).toBe(true);
      expect(home.textFiles.has(subFile)).toBe(true);
    }

    // 3. Normal subdirectory deletion still works cleanly
    Terminal.clear();
    Terminal.setcwd(root);
    rm(["-rf", "sub/"], home);
    expect(home.textFiles.has(subFile)).toBe(false);
    expect(home.textFiles.has(rootFile)).toBe(true);

    // 4. Explicit --no-preserve-root still works when intentionally requested
    Terminal.clear();
    Terminal.setcwd(root);
    rm(["-rf", "--no-preserve-root", "."], home);
    expect(home.textFiles.has(rootFile)).toBe(false);
  });
});
