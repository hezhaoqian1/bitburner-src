import React from "react";

import {
  AccordionSummary,
  AccordionDetails,
  Select,
  Typography,
  Tooltip,
  TextField,
  MenuItem,
  Button,
  type SelectChangeEvent,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { clearDarknet, populateDarknet } from "../../DarkNet/controllers/NetworkGenerator";
import {
  getShowFullNetwork,
  isDarknetFlagEnabled,
  notifyDarknetStateChanged,
  setDarknetFlag,
  setShowFullNetwork,
} from "../../DarkNet/api/DarknetStateApi";
import { launchWebstorm } from "../../DarkNet/effects/webstorm";
import { OptionSwitch } from "../../ui/React/OptionSwitch";
import { useRerender } from "../../ui/React/hooks";
import { Router } from "../../ui/Router";
import { CompletedProgramName, SimplePage, ToastVariant } from "@enums";
import { getDarkscapeNavigator, handleSuccessfulAuth } from "../../DarkNet/effects/effects";
import { isLabyrinthServer } from "../../DarkNet/effects/labyrinth";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { AutoExpandAccordion } from "../../ui/AutoExpand/AutoExpandAccordion";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../../DarkNet/utils/darknetNetworkUtils";
import { moveDarknetServer, moveRandomDarknetServers } from "../../DarkNet/controllers/NetworkMovement";
import { Modal } from "../../ui/React/Modal";
import { ModelIds } from "../../DarkNet/Enums";
import {
  createDarknetServer,
  getBinaryEncodedConfig,
  getBufferOverflowConfig,
  getCaptchaConfig,
  getConvertToBase10Config,
  getDefaultPasswordConfig,
  getDivisibilityTestConfig,
  getDogNameConfig,
  getEchoVulnConfig,
  getEuCountryDictionaryConfig,
  getGuessNumberConfig,
  getKingOfTheHillConfig,
  getLargeDictionaryConfig,
  getLargestPrimeFactorConfig,
  getMastermindHintConfig,
  getNoPasswordConfig,
  getPacketSnifferConfig,
  getParseArithmeticExpressionConfig,
  getRomanNumeralConfig,
  getSortedEchoVulnConfig,
  getSpiceLevelConfig,
  getTimingAttackConfig,
  getTripleModuloConfig,
  getYesn_tConfig,
  ServerConfig,
  serverFactory,
} from "../../DarkNet/controllers/ServerGenerator";
import { hasDarknetAccess } from "../../DarkNet/utils/darknetAuthUtils";

export function DarknetDev(): React.ReactElement {
  const rerender = useRerender();
  const [open, setOpen] = React.useState(false);
  const [difficulty, setDifficulty] = React.useState(1);
  const [depth, setDepth] = React.useState(1);
  const [count, setCount] = React.useState(1);
  const [selectedServerType, setSelectedServerType] = React.useState<ServerTypeOption>(serverTypeOptions[0]);
  const cancel = (): void => {
    setOpen(false);
  };

  const maxDepth = Math.max(...getAllDarknetServers().map((s) => s.depth));

  const toggleShowFullNetwork = (newValue: boolean): void => {
    setShowFullNetwork(newValue);
  };

  const toggleSignalRelay = (newValue: boolean): void => {
    setDarknetFlag("darknetSignalRelay", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleDiagnostics = (newValue: boolean): void => {
    setDarknetFlag("darknetDiagnostics", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayCacheBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayCacheBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayPhishingBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayPhishingBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayRamReallocBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayRamReallocBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayMigrationBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayMigrationBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayStockPromoBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayStockPromoBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayStasisAccel = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayStasisAccel", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayHeartbleedBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayHeartbleedBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayStormShield = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayStormShield", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayLabyrinthBoost = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayLabyrinthBoost", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayTopologyOverlay = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayTopologyOverlay", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const toggleRelayAuthBonus = (newValue: boolean): void => {
    setDarknetFlag("darknetRelayAuthBonus", newValue);
    notifyDarknetStateChanged();
    rerender();
  };

  const changeSelectedServerType = (event: SelectChangeEvent<string>): void => {
    const option = serverTypeOptions.find((opt) => opt.label === event.target.value);
    if (!option) return;
    setSelectedServerType(option);
  };

  const updateDifficulty = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setDifficulty(Number(event.target.value));
  };
  const updateDepth = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setDepth(Math.max(1, Math.min(maxDepth, Number(event.target.value))));
  };
  const updateCount = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setCount(Number(event.target.value));
  };

  const createServer = (): void => {
    const range = Math.max(3, Math.ceil(count / 4));
    let successCount = 0;
    for (let i = 0; i < count; i++) {
      const newServer =
        selectedServerType.label === "Random"
          ? createDarknetServer(difficulty, depth, -1)
          : serverFactory(selectedServerType.constructor, difficulty, depth, -1);
      successCount += +moveDarknetServer(newServer, range, range, depth);
    }
    if (successCount !== count) {
      SnackbarEvents.emit(
        `Only created ${successCount} ${selectedServerType.label} darknet servers at depth ${depth}. Not enough open positions available`,
        ToastVariant.ERROR,
        4000,
      );
    } else {
      SnackbarEvents.emit(
        `Created ${count} new ${selectedServerType.label} darknet servers at depth ${depth}`,
        ToastVariant.SUCCESS,
        2000,
      );
    }
    setOpen(false);
  };

  return (
    <>
      <Modal open={open} onClose={cancel}>
        <div>
          <Typography variant="h4">Add Darknet Server</Typography>
          <br />
          <Select
            value={selectedServerType.label}
            onChange={changeSelectedServerType}
            sx={{ mr: 1, minWidth: `200px` }}
          >
            {serverTypeOptions.map((option) => (
              <MenuItem key={option.label} value={option.label}>
                {option.label}
              </MenuItem>
            ))}
          </Select>
          <br />
          <TextField
            value={difficulty}
            onChange={updateDifficulty}
            type="number"
            label="Server difficulty"
            inputProps={{ min: 1, step: 1, max: maxDepth }}
            sx={{ minWidth: `200px` }}
            id="darknet-dev-server-depth-input"
          />
          <br />
          <TextField
            value={depth}
            onChange={updateDepth}
            type="number"
            label="Server starting depth"
            inputProps={{ min: 1, step: 1, max: maxDepth }}
            sx={{ minWidth: `200px` }}
            id="darknet-dev-server-depth-input"
          />
          <br />
          <TextField
            value={count}
            onChange={updateCount}
            type="number"
            label="Number of copies"
            inputProps={{ min: 1, step: 1, max: maxDepth * 2 }}
            sx={{ minWidth: `200px` }}
            id="darknet-dev-server-depth-input"
          />
          <br />
          <br />
          <Button onClick={createServer}>Create!</Button>
        </div>
      </Modal>
      <AutoExpandAccordion cacheKey="DEVMENU_DarknetDev" unmountOnExit={true}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography>Darknet</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <OptionSwitch
            disabled={!hasDarknetAccess()}
            checked={getShowFullNetwork()}
            onChange={(newValue) => toggleShowFullNetwork(newValue)}
            text="Show Full Network"
            tooltip={<>If this is set, the full depth of the darknet will be displayed.</>}
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetSignalRelay")}
            onChange={(newValue) => toggleSignalRelay(newValue)}
            text="Experimental: Signal Relay Chain"
            tooltip={
              <>
                Enable authenticated Stasis/Backdoor signal relay chains from darkweb to reduce timeouts and speed up
                adjacent Darknet authentications.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetDiagnostics")}
            onChange={(newValue) => toggleDiagnostics(newValue)}
            text="Experimental: Topology Diagnostics"
            tooltip={
              <>
                Show live Darknet topology health diagnostics (authenticated count, islands, Labyrinth hops) in the
                header.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayCacheBoost")}
            onChange={(newValue) => toggleRelayCacheBoost(newValue)}
            text="Experimental: Relay Cache Resonance"
            tooltip={
              <>
                Boost Darknet money and stock option cache payouts on servers connected to an active Stasis/Backdoor
                relay chain from darkweb (up to +50%).
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayPhishingBoost")}
            onChange={(newValue) => toggleRelayPhishingBoost(newValue)}
            text="Experimental: Relay Phishing Synergy"
            tooltip={
              <>
                Accelerate phishing attacks (up to -20% duration) and boost phishing cache chance and money yields (up
                to +35%) on servers connected to an active Stasis/Backdoor relay chain from darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayRamReallocBoost")}
            onChange={(newValue) => toggleRelayRamReallocBoost(newValue)}
            text="Experimental: Relay RAM Liberation"
            tooltip={
              <>
                Accelerate RAM reallocation (up to -20% duration) and liberate more blocked RAM per cycle (up to +40%)
                on servers connected to an active Stasis/Backdoor relay chain from darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayMigrationBoost")}
            onChange={(newValue) => toggleRelayMigrationBoost(newValue)}
            text="Experimental: Relay Migration Surge"
            tooltip={
              <>
                Accelerate server migration induction (up to -20% duration) and boost migration charge gained per cycle
                (up to +50%) on movable servers connected to an active Stasis/Backdoor relay chain from darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayStockPromoBoost")}
            onChange={(newValue) => toggleRelayStockPromoBoost(newValue)}
            text="Experimental: Relay Stock Propaganda"
            tooltip={
              <>
                Accelerate stock promotion campaigns (up to -20% duration) and amplify stock volatility boost gained per
                cycle (up to +45%) on runnable darknet servers connected to an active Stasis/Backdoor relay chain from
                darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayStasisAccel")}
            onChange={(newValue) => toggleRelayStasisAccel(newValue)}
            text="Experimental: Relay Stasis Sync"
            tooltip={
              <>
                Accelerate stasis link deployment and removal (up to -35% duration) on runnable darknet servers
                connected to an active Stasis/Backdoor relay chain from darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayHeartbleedBoost")}
            onChange={(newValue) => toggleRelayHeartbleedBoost(newValue)}
            text="Experimental: Relay Heartbleed Synergy"
            tooltip={
              <>
                Accelerate Heartbleed extraction (up to -25% duration) and capture extra server logs per cycle (+1 at
                depth 1-2, +2 at depth 3+) on runnable darknet grid servers connected to an active Stasis/Backdoor relay
                chain from darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayStormShield")}
            onChange={(newValue) => toggleRelayStormShield(newValue)}
            text="Experimental: Relay Storm Shield"
            tooltip={
              <>
                Shield authenticated movable darknet servers connected to an active Stasis/Backdoor relay chain from
                darkweb against random darknet mutations and Webstorm disruptions (up to 75% resist chance).
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayLabyrinthBoost")}
            onChange={(newValue) => toggleRelayLabyrinthBoost(newValue)}
            text="Experimental: Relay Labyrinth Resonance"
            tooltip={
              <>
                Accelerate Labyrinth recon (labreport/labradar up to -30% duration) and expand labradar scan radius (+1
                at depth 1-2, +2 at depth 3+) when a Labyrinth server is connected to an active Stasis/Backdoor relay
                chain from darkweb.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayTopologyOverlay")}
            onChange={(newValue) => toggleRelayTopologyOverlay(newValue)}
            text="Experimental: Relay Topology Overlay"
            tooltip={
              <>
                Paint a 3-tier tactical signal relay overlay on the Darknet canvas: gold backbone edges, crimson
                critical-bridge warnings, and dashed cyan active coverage rays.
              </>
            }
          />
          <OptionSwitch
            checked={isDarknetFlagEnabled("darknetRelayAuthBonus")}
            onChange={(newValue) => toggleRelayAuthBonus(newValue)}
            text="Experimental: Relay Breach Synergy"
            tooltip={
              <>
                Boost authentication Charisma XP (up to +35%) and first-breach cache discovery chance (up to +50%) on
                active grid servers connected to an active Stasis/Backdoor relay chain, and relieve network-wide
                backdoor authentication slowdown (up to -50% surplus exponent).
              </>
            }
          />
          <Tooltip title={<Typography>Gain access to the Dark Web network.</Typography>}>
            <Button
              onClick={() => {
                getDarkscapeNavigator();
              }}
            >
              Get {CompletedProgramName.darkscape}
            </Button>
          </Tooltip>
          <br />
          <br />
          <Tooltip title={<Typography>Create a new Dark Web network.</Typography>}>
            <span>
              <Button
                disabled={!hasDarknetAccess()}
                onClick={() => {
                  clearDarknet();
                  populateDarknet();
                  SnackbarEvents.emit("New Dark Web network generated", ToastVariant.SUCCESS, 2000);
                }}
              >
                Generate New Dark Web Network
              </Button>
            </span>
          </Tooltip>
          <br />
          <br />
          <Tooltip title={<Typography>Reposition the majority of servers in the darknet.</Typography>}>
            <span>
              <Button
                disabled={!hasDarknetAccess()}
                onClick={() => {
                  moveRandomDarknetServers(Math.floor(getAllDarknetServers().length / 2));
                  SnackbarEvents.emit("Darknet servers shuffled", ToastVariant.SUCCESS, 2000);
                }}
              >
                Shuffle Server Locations
              </Button>
            </span>
          </Tooltip>
          <br />
          <br />
          <Tooltip title={<Typography>Adds a new server of a specific variety.</Typography>}>
            <span>
              <Button disabled={!hasDarknetAccess()} onClick={() => setOpen(true)}>
                Add Darknet Servers...
              </Button>
            </span>
          </Tooltip>
          <br />
          <br />
          <Tooltip title={<Typography>Root all standard darknet servers.</Typography>}>
            <span>
              <Button
                disabled={!hasDarknetAccess()}
                onClick={() => {
                  getAllMovableDarknetServers().forEach((server) => {
                    if (!isLabyrinthServer(server.hostname)) {
                      handleSuccessfulAuth(server, 1, -1);
                    }
                  });
                  SnackbarEvents.emit("Gained darknet server admin rights", ToastVariant.SUCCESS, 2000);
                }}
              >
                Gain admin access to all darknet servers
              </Button>
            </span>
          </Tooltip>
          <br />
          <br />
          <Tooltip title={<Typography>Root all darknet labyrinth servers.</Typography>}>
            <span>
              <Button
                disabled={!hasDarknetAccess()}
                onClick={() => {
                  getAllDarknetServers().forEach((server) => {
                    if (isLabyrinthServer(server.hostname)) {
                      server.hasAdminRights = true;
                    }
                  });
                  SnackbarEvents.emit("Gained lab admin rights", ToastVariant.SUCCESS, 2000);
                }}
              >
                Gain admin access to labyrinth server
              </Button>
            </span>
          </Tooltip>
          <br />
          <br />
          <Tooltip
            title={
              <Typography>
                Start a violent "webstorm," which will wipe out much of the dark net and replace it.
              </Typography>
            }
          >
            <span>
              <Button
                disabled={!hasDarknetAccess()}
                onClick={() => {
                  void launchWebstorm();
                  Router.toPage(SimplePage.DarkNet);
                }}
              >
                START WEBSTORM
              </Button>
            </span>
          </Tooltip>
        </AccordionDetails>
      </AutoExpandAccordion>
    </>
  );
}

type ServerTypeOption = { label: string; constructor: (d: number) => ServerConfig };

const serverTypeOptions: ServerTypeOption[] = [
  { label: "Random", constructor: getNoPasswordConfig },
  { label: ModelIds.NoPassword, constructor: getNoPasswordConfig },
  { label: ModelIds.DefaultPassword, constructor: getDefaultPasswordConfig },
  { label: ModelIds.EchoVuln, constructor: getEchoVulnConfig },
  { label: ModelIds.SortedEchoVuln, constructor: getSortedEchoVulnConfig },
  { label: ModelIds.Captcha, constructor: getCaptchaConfig },
  { label: ModelIds.DogNames, constructor: getDogNameConfig },
  { label: ModelIds.GuessNumber, constructor: getGuessNumberConfig },
  { label: ModelIds.CommonPasswordDictionary, constructor: getLargeDictionaryConfig },
  { label: ModelIds.EUCountryDictionary, constructor: getEuCountryDictionaryConfig },
  { label: ModelIds.Yesn_t, constructor: getYesn_tConfig },
  { label: ModelIds.RomanNumeral, constructor: getRomanNumeralConfig },
  { label: ModelIds.BufferOverflow, constructor: getBufferOverflowConfig },
  { label: ModelIds.MastermindHint, constructor: getMastermindHintConfig },
  { label: ModelIds.TimingAttack, constructor: getTimingAttackConfig },
  { label: ModelIds.LargestPrimeFactor, constructor: getLargestPrimeFactorConfig },
  { label: ModelIds.BinaryEncodedFeedback, constructor: getBinaryEncodedConfig },
  { label: ModelIds.SpiceLevel, constructor: getSpiceLevelConfig },
  { label: ModelIds.ConvertToBase10, constructor: getConvertToBase10Config },
  { label: ModelIds.parsedExpression, constructor: getParseArithmeticExpressionConfig },
  { label: ModelIds.divisibilityTest, constructor: getDivisibilityTestConfig },
  { label: ModelIds.tripleModulo, constructor: getTripleModuloConfig },
  { label: ModelIds.globalMaxima, constructor: getKingOfTheHillConfig },
  { label: ModelIds.packetSniffer, constructor: getPacketSnifferConfig },
  { label: ModelIds.encryptedPassword, constructor: getBinaryEncodedConfig },
];
