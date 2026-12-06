import { Terminal } from "../../Terminal";
import { Player } from "@player";

export function history(args: (string | number | boolean)[]): undefined {
  if (args.length === 0) {
    if (Terminal.commandHistory.length === 0) {
      Terminal.print("Terminal command history is empty.");
      return;
    }
    Terminal.commandHistory.forEach((command, index) => {
      Terminal.print(`${index.toString().padStart(2)} ${command}`);
    });
    return;
  }
  if (args.length !== 1 || typeof args[0] === "boolean") {
    Terminal.error("Incorrect usage of history command. Usage: history [-c]");
    return;
  }
  const arg = String(args[0]);
  if (arg === "-c" || arg === "--clear") {
    Player.terminalCommandHistory = [];
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    Terminal.print("Terminal command history cleared.");
  } else {
    Terminal.error("Incorrect usage of history command. Usage: history [-c]");
  }
}
