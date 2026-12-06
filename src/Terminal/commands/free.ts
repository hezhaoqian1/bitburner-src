import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import { formatPercent, formatRam } from "../../ui/formatNumber";

export function free(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 0) {
    const targetHint = args.length === 1 && typeof args[0] === "string" ? args[0] : "<hostname>";
    Terminal.error(
      `Incorrect usage of free command. Usage: free. 'free' takes no arguments and checks your currently connected server ('${server.hostname}'). First run 'connect ${targetHint}', then run 'free'.`,
    );
    return;
  }

  const safeMaxRam = Number.isFinite(server.maxRam) && server.maxRam > 0 ? server.maxRam : 0;
  const safeRamUsed = Number.isFinite(server.ramUsed) && server.ramUsed > 0 ? server.ramUsed : 0;
  const availableRam = Math.max(0, safeMaxRam - safeRamUsed);

  const ram = formatRam(safeMaxRam);
  const used = formatRam(safeRamUsed);
  const avail = formatRam(availableRam);
  const maxLength = Math.max(ram.length, used.length, avail.length);
  const usedPercentSuffix = safeMaxRam > 0 ? ` (${formatPercent(safeRamUsed / safeMaxRam)})` : "";

  Terminal.print(`Total:     ${" ".repeat(maxLength - ram.length)}${ram}`);
  Terminal.print(`Used:      ${" ".repeat(maxLength - used.length)}${used}${usedPercentSuffix}`);
  Terminal.print(`Available: ${" ".repeat(maxLength - avail.length)}${avail}`);
}
