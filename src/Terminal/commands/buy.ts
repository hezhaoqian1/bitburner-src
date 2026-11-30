import { Terminal } from "../../Terminal";
import { Player } from "@player";
import { listAllDarkwebItems, buyAllDarkwebItems, buyDarkwebItem } from "../../DarkWeb/DarkWeb";

export function buy(args: (string | number | boolean)[]): undefined {
  if (!Player.hasTorRouter()) {
    Terminal.error(
      `You need a TOR router to use the "buy" command. Visit a Tech Vendor (marked 'V' on the City map, e.g. Alpha Enterprises in Sector-12) to purchase a TOR router ($200k), then run "buy -l" from any server.`,
    );
    return;
  }
  if (args.length != 1) {
    Terminal.print("Incorrect number of arguments. Usage: ");
    Terminal.print("buy -l");
    Terminal.print("buy -a");
    Terminal.print("buy [item name]");
    return;
  }
  const arg = args[0] + "";
  if (arg == "-l" || arg == "-1" || arg == "--list") listAllDarkwebItems();
  else if (arg == "-a" || arg == "--all") buyAllDarkwebItems();
  else buyDarkwebItem(arg);
}
