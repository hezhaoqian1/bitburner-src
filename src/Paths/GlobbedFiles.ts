import { BaseServer } from "../Server/BaseServer";
import { root } from "./Directory";
import { ContentFileMap, allContentFiles } from "./ContentFile";

/** O(N * M) iterative glob matcher supporting '*' (0+ chars) and '?' (any single char) without RegExp backtracking. */
function matchGlob(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let starIndex = -1;
  let matchIndex = 0;

  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === "*") {
      starIndex = p;
      matchIndex = t;
      p++;
    } else if (starIndex !== -1) {
      p = starIndex + 1;
      matchIndex++;
      t = matchIndex;
    } else {
      return false;
    }
  }

  while (p < pattern.length && pattern[p] === "*") {
    p++;
  }
  return p === pattern.length;
}

/** Search for files (Script and TextFile only) that match a given glob pattern
 * @param pattern The glob pattern. Supported glob characters are * and ?
 * @param server The server to search using the pattern
 * @param currentDir The base directory. Optional, defaults to root. Also forced to root if the pattern starts with /
 * @returns A map keyed by paths (ScriptFilePath or TextFilePath) with files as values (Script or TextFile). */
export function getGlobbedFileMap(pattern: string, server: BaseServer, currentDir = root): ContentFileMap {
  const map: ContentFileMap = new Map();
  // A pattern starting with / indicates wanting to match things from root directory instead of current.
  if (pattern.startsWith("/")) {
    currentDir = root;
    pattern = pattern.substring(1);
  }
  // Only search within the current directory
  pattern = currentDir + pattern;

  for (const [path, file] of allContentFiles(server)) {
    if (matchGlob(pattern, path)) map.set(path, file);
  }
  return map;
}
