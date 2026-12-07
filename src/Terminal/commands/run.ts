import { Terminal } from "../../Terminal";
import { Player } from "@player";
import type { TerminalAction } from "../TerminalAction";
import { BaseServer } from "../../Server/BaseServer";
import { GetServer } from "../../Server/AllServers";
import { CodingContractResult } from "../../CodingContract/Contract";
import { runScript } from "./runScript";
import { runProgram } from "./runProgram";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";
import { hasContractExtension } from "../../Paths/ContractFilePath";
import { hasProgramExtension } from "../../Paths/ProgramFilePath";
import { hasCacheExtension } from "../../Paths/CacheFilePath";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { getRewardFromCache } from "../../DarkNet/api/DarknetEngineApi";

function formatContractError(error: unknown): string {
  if (typeof error === "symbol") {
    return error.toString();
  }
  try {
    return String(error);
  } catch {
    try {
      return Object.prototype.toString.call(error);
    } catch {
      return "[unprintable error]";
    }
  }
}

function getDarknetContractError(server: BaseServer): string | null {
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return `Cannot run Coding Contract on frozen or offline Darknet server '${server.hostname}'.`;
    }
    if (!server.hasAdminRights) {
      return `You do not have admin rights on Darknet server '${server.hostname}'. Authenticate with it first.`;
    }
  }
  return null;
}

export function run(args: (string | number | boolean)[], server: BaseServer): undefined | TerminalAction {
  // Run a program or a script
  const arg = args.shift();
  if (!arg)
    return Terminal.error(
      "Usage: run [program/script] [-t num_threads] [--tail] [--ram-override ram_in_GBs] [--temporary] [args...]",
    );

  const path = Terminal.getFilepath(String(arg));
  if (!path) return Terminal.error(`${arg} is not a valid filepath.`);
  if (hasScriptExtension(path)) {
    runScript(path, args, server);
    return;
  } else if (hasContractExtension(path)) {
    const targetHostname = server.hostname;
    const preDarknetError = getDarknetContractError(server);
    if (preDarknetError !== null) {
      return Terminal.error(preDarknetError);
    }
    if (GetServer(targetHostname) !== server) {
      return Terminal.error(`Cannot run Coding Contract: server '${targetHostname}' is no longer active.`);
    }
    void (async () => {
      // There's already an opened contract
      if (Terminal.contractOpen) {
        return Terminal.error("There's already a Coding Contract in Progress");
      }

      const contract = server.getContract(path);
      if (!contract) {
        return Terminal.error("No such contract");
      }

      const promptToken = Terminal.openContractPrompt();
      if (promptToken === null) {
        return Terminal.error("There's already a Coding Contract in Progress");
      }

      try {
        const promptResult = await contract.prompt();
        if (!Terminal.isCurrentContractPrompt(promptToken)) {
          return;
        }

        // Get a new copy of the server, in case it changed while the prompt was open
        const postPromptServer = GetServer(targetHostname);

        // Check if the exact contract instance still exists on the live server by the time the promise is fulfilled
        if (
          server.hostname !== targetHostname ||
          postPromptServer !== server ||
          postPromptServer.getContract(path) !== contract
        ) {
          return Terminal.error("Contract no longer exists (Was it solved by a script?)");
        }

        const postDarknetError = getDarknetContractError(postPromptServer);
        if (postDarknetError !== null) {
          return Terminal.error(postDarknetError);
        }

        switch (promptResult.result) {
          case CodingContractResult.Success: {
            const reward = Player.gainCodingContractReward(
              contract.reward,
              contract.getDifficulty(),
              contract.rewardScaling,
            );
            Terminal.print(`Contract SUCCESS - ${reward}`);
            postPromptServer.removeContract(contract);
            break;
          }
          case CodingContractResult.InvalidFormat:
            Terminal.error(
              `Contract FAILED - ${
                promptResult.message ?? `The answer is not in the right format for contract '${contract.type}'`
              }`,
            );
            break;
          case CodingContractResult.Failure:
            ++contract.tries;
            if (contract.tries >= contract.getMaxNumTries()) {
              Terminal.error("Contract FAILED - Contract is now self-destructing");
              postPromptServer.removeContract(contract);
              const solution = contract.getAnswer();
              if (solution !== null) {
                Terminal.error(`Coding Contract solution was: ${solution}`);
              }
            } else {
              Terminal.error(`Contract FAILED - ${contract.getMaxNumTries() - contract.tries} tries remaining`);
            }
            break;
          case CodingContractResult.Cancelled:
            Terminal.print("Contract cancelled");
            break;
          default: {
            const __: never = promptResult.result;
          }
        }
      } catch (error) {
        if (Terminal.isCurrentContractPrompt(promptToken)) {
          console.error(error);
          Terminal.error(`Cannot run contract ${path} on ${targetHostname}. Error: ${formatContractError(error)}.`);
        }
      } finally {
        Terminal.closeContractPrompt(promptToken);
      }
    })();
    return;
  } else if (hasProgramExtension(path)) {
    runProgram(path, args, server);
    return;
  } else if (hasCacheExtension(path)) {
    if (!(server instanceof DarknetServer)) {
      Terminal.error(`Cache file not found: ${path} on server ${server.hostname}`);
      return;
    }
    const targetHostname = server.hostname;
    if (targetHostname !== SpecialServers.DarkWeb) {
      if (!server.hasAdminRights) {
        Terminal.error(
          `You do not have admin rights on Darknet server '${targetHostname}'. Authenticate with it first.`,
        );
        return;
      }
      if (!(server.maxRam > 0)) {
        Terminal.error(`Cannot open cache on frozen or offline Darknet server '${targetHostname}'.`);
        return;
      }
    }
    if (!server.caches.includes(path)) {
      Terminal.error(`Cache file not found: ${path} on server ${targetHostname}`);
      return;
    }
    return Terminal.timedAction(4, "run", () => {
      if (server.hostname !== targetHostname || GetServer(targetHostname) !== server) {
        Terminal.error(`Failed to open cache '${path}': Darknet server '${targetHostname}' is no longer active.`);
        return;
      }
      if (targetHostname !== SpecialServers.DarkWeb) {
        if (!server.hasAdminRights) {
          Terminal.error(`Failed to open cache '${path}': Admin rights on '${targetHostname}' were lost.`);
          return;
        }
        if (!(server.maxRam > 0)) {
          Terminal.error(`Failed to open cache '${path}': Darknet server '${targetHostname}' is frozen or offline.`);
          return;
        }
      }
      // Check again, it may have been used
      if (!server.caches.includes(path)) {
        Terminal.error(`Cache file not found: ${path} on server ${targetHostname}`);
        return;
      }
      server.caches = server.caches.filter((cache) => cache !== path);
      const result = getRewardFromCache(server, path, true);
      Terminal.print(result.message);
    });
  }
  Terminal.error(`Invalid file extension. Only .js, .jsx, .ts, .tsx, .cct, .cache, and .exe files can be run.`);
}
