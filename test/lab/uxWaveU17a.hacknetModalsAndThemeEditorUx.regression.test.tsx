import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import Button from "@mui/material/Button";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { HashUpgradeEnum } from "@enums";
import { getHashCapacityStatus, getHashUpgradeDisabledReason } from "../../src/Hacknet/hacknetGuidance";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { HashManager } from "../../src/Hacknet/HashManager";
import { HacknetRoot } from "../../src/Hacknet/ui/HacknetRoot";
import { PlayerInfo } from "../../src/Hacknet/ui/PlayerInfo";
import { PurchaseButton } from "../../src/Hacknet/ui/PurchaseButton";
import { MultiplierButtons } from "../../src/Hacknet/ui/MultiplierButtons";
import { HashUpgradeModal } from "../../src/Hacknet/ui/HashUpgradeModal";
import { PurchaseMultipliers } from "../../src/Hacknet/data/Constants";
import { ServerDropdown } from "../../src/ui/React/ServerDropdown";
import { ServerOwnershipType } from "../../src/Server/ServerHelpers";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { AlertEvents, AlertManager } from "../../src/ui/React/AlertManager";
import { dialogBoxCreate } from "../../src/ui/React/DialogBox";
import { ConfirmationModal } from "../../src/ui/React/ConfirmationModal";
import { PromptEvent, PromptManager } from "../../src/ui/React/PromptManager";
import { Terminal } from "../../src/Terminal";
import { ThemeEditorModal } from "../../src/Themes/ui/ThemeEditorModal";
import { defaultTheme, type ITheme } from "../../src/Themes/Themes";
import { Settings } from "../../src/Settings/Settings";
import { MiscPage } from "../../src/GameOptions/ui/MiscPage";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function getEmotionCssText(): string {
  const chunks: string[] = [];
  for (const styleEl of Array.from(document.head.querySelectorAll("style"))) {
    if (styleEl.textContent) {
      chunks.push(styleEl.textContent);
    }
    if (styleEl.sheet) {
      for (const rule of Array.from(styleEl.sheet.cssRules)) {
        chunks.push(rule.cssText);
      }
    }
  }
  return chunks.join("\n");
}

function hasResponsivePaddingRight(el: Element | null, expectedPx: string): boolean {
  if (!el) return false;
  const classes = Array.from(el.classList).filter((c) => c.startsWith("css-"));
  const cssText = getEmotionCssText();
  return classes.some((cls) => {
    const escapedCls = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\.${escapedCls}[^{]*\\{[^}]*padding-right:\\s*${expectedPx}`);
    return pattern.test(cssText);
  });
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  descriptor?.set?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function triggerHoverTooltip(target: Element): string {
  act(() => {
    target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    jest.advanceTimersByTime(1000);
  });
  const tooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]'));
  return tooltips.map((el) => el.textContent ?? "").join(" ");
}

describe("Wave U17-A — Hacknet Clarity & Hash Overflow, Core Global Modals, ThemeEditorModal Fixes & MiscPage Typo", () => {
  let host: HTMLDivElement;
  let savedTheme: ITheme;
  let savedPromptOpen: boolean;
  const createdHacknetServerHostnames: string[] = [];

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    savedTheme = { ...Settings.theme };
    savedPromptOpen = Terminal.nsPromptApiOpen;
    createdHacknetServerHostnames.length = 0;

    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.bitNodeN = 1;
    Player.money = 1000;
    Player.hacknetNodes = [];
    Player.hashManager = new HashManager();
    Player.corporation = null;
    Player.bladeburner = null;
    Player.moneySourceA.hacknet_expenses = 0;
    Player.moneySourceA.hacknet = 0;
    Terminal.nsPromptApiOpen = false;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();

    for (const hostname of createdHacknetServerHostnames) {
      if (GetServer(hostname)) {
        DeleteServer(hostname);
      }
    }
    createdHacknetServerHostnames.length = 0;

    Settings.theme = { ...savedTheme };
    Terminal.nsPromptApiOpen = savedPromptOpen;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.bitNodeN = 1;
    Player.hacknetNodes = [];
    Player.hashManager = new HashManager();
    Player.corporation = null;
    Player.bladeburner = null;

    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U17A-1: hacknetGuidance + HacknetRoot/PlayerInfo/PurchaseButton/MultiplierButtons (BN1 zero-spoiler & BN9 overflow diagnostics)", () => {
    // 1. Pure guidance helpers: capacity & cash-equivalent ($1m per 4 hashes = $250k/hash)
    const partial = getHashCapacityStatus(32, 64, 4);
    expect(partial.fillRatio).toBeCloseTo(0.5, 6);
    expect(partial.isFull).toBe(false);
    expect(partial.secondsToFull).toBeCloseTo(8, 6);
    expect(partial.cashPerSecEquivalent).toBe(1e6);

    const full = getHashCapacityStatus(64, 64, 2);
    expect(full.isFull).toBe(true);
    expect(full.secondsToFull).toBeNull();
    expect(full.cashPerSecEquivalent).toBe(500e3);

    const invalid = getHashCapacityStatus(Number.NaN, -10, Number.POSITIVE_INFINITY);
    expect(invalid.hashes).toBe(0);
    expect(invalid.capacity).toBe(0);
    expect(invalid.productionPerSec).toBe(0);
    expect(invalid.isFull).toBe(false);
    expect(invalid.secondsToFull).toBeNull();
    expect(invalid.cashPerSecEquivalent).toBe(0);

    // 2. Disabled-reason prioritization: invalid -> prereq -> capacity -> insufficient -> enabled
    expect(
      getHashUpgradeDisabledReason({
        cost: Number.NaN,
        hashes: 100,
        capacity: 100,
        hasCorporation: true,
        hasBladeburner: true,
        requiresCorporation: false,
        requiresBladeburner: false,
      }).kind,
    ).toBe("invalid");

    expect(
      getHashUpgradeDisabledReason({
        cost: 100,
        hashes: 0,
        capacity: 64,
        hasCorporation: false,
        hasBladeburner: true,
        requiresCorporation: true,
        requiresBladeburner: false,
      }),
    ).toMatchObject({ disabled: true, kind: "prereq", reason: "Requires an active Corporation." });

    expect(
      getHashUpgradeDisabledReason({
        cost: 250,
        hashes: 0,
        capacity: 64,
        hasCorporation: true,
        hasBladeburner: false,
        requiresCorporation: false,
        requiresBladeburner: true,
      }),
    ).toMatchObject({ disabled: true, kind: "prereq", reason: "Requires Bladeburner division access." });

    // Capacity trap takes precedence over insufficient hashes when cost > capacity
    const capBlocked = getHashUpgradeDisabledReason({
      cost: 200,
      hashes: 10,
      capacity: 64,
      hasCorporation: true,
      hasBladeburner: true,
      requiresCorporation: false,
      requiresBladeburner: false,
    });
    expect(capBlocked.disabled).toBe(true);
    expect(capBlocked.kind).toBe("capacity");
    expect(capBlocked.deficit).toBe(136);

    const insuff = getHashUpgradeDisabledReason({
      cost: 50,
      hashes: 20,
      capacity: 64,
      hasCorporation: true,
      hasBladeburner: true,
      requiresCorporation: false,
      requiresBladeburner: false,
    });
    expect(insuff).toMatchObject({ disabled: true, kind: "insufficient", deficit: 30 });

    // When refunded hashes already exceed capacity (hashes >= cost && cost > capacity), upgrade MUST remain purchasable
    const refundedAboveCap = getHashUpgradeDisabledReason({
      cost: 200,
      hashes: 250,
      capacity: 64,
      hasCorporation: true,
      hasBladeburner: true,
      requiresCorporation: false,
      requiresBladeburner: false,
    });
    expect(refundedAboveCap).toEqual({ disabled: false, kind: null, reason: "", deficit: 0 });

    const ok = getHashUpgradeDisabledReason({
      cost: 4,
      hashes: 10,
      capacity: 64,
      hasCorporation: false,
      hasBladeburner: false,
      requiresCorporation: false,
      requiresBladeburner: false,
    });
    expect(ok).toEqual({ disabled: false, kind: null, reason: "", deficit: 0 });

    // 3. BN1 Node mode: pr: 200px, fleet count, ZERO BN9/SF9 spoilers, MultiplierButtons aria-pressed
    Player.hacknetNodes = [new HacknetNode("hacknet-node-0", 1)];
    render(<HacknetRoot />);
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    const bn1Text = host.textContent ?? "";
    expect(bn1Text).toContain("Nodes:1");
    expect(bn1Text).toContain("Upgrade amount:");
    expect(bn1Text).not.toContain("Hashes");
    expect(bn1Text).not.toContain("Hacknet Server");
    expect(bn1Text).not.toContain("Cache");
    expect(bn1Text).not.toContain("Corporation");
    expect(bn1Text).not.toContain("Bladeburner");

    const x1Btn = findButtonByText(host, "x1");
    const x5Btn = findButtonByText(host, "x5");
    expect(x1Btn?.getAttribute("aria-pressed")).toBe("true");
    expect(x5Btn?.getAttribute("aria-pressed")).toBe("false");

    // 4. PurchaseButton tooltips (unaffordable deficit & affordable base rate/payback) + NaN cost guard
    jest.useFakeTimers();
    Player.money = 100;
    render(<PurchaseButton cost={1000} multiplier={PurchaseMultipliers.x1} onClick={() => {}} />);
    const buySpanUnaffordable = must(host.querySelector("span"), "unaffordable PurchaseButton span");
    const unaffordableTip = triggerHoverTooltip(buySpanUnaffordable);
    expect(unaffordableTip).toContain("Not enough money");
    expect(unaffordableTip).toContain("$900.000 more");

    Player.money = -500;
    render(<PurchaseButton cost={1000} multiplier={PurchaseMultipliers.x1} onClick={() => {}} />);
    const buySpanDebt = must(host.querySelector("span"), "debt PurchaseButton span");
    const debtTip = triggerHoverTooltip(buySpanDebt);
    expect(debtTip).toContain("Not enough money");
    expect(debtTip).toContain("$1.500k more");

    Player.money = 5000;
    render(<PurchaseButton cost={1000} multiplier={PurchaseMultipliers.x1} onClick={() => {}} />);
    const buySpanAffordable = must(host.querySelector("span"), "affordable PurchaseButton span");
    const affordableTip = triggerHoverTooltip(buySpanAffordable);
    expect(affordableTip).toContain("Base production:");
    expect(affordableTip).toContain("Base payback:");

    render(<PurchaseButton cost={Number.NaN} multiplier={PurchaseMultipliers.x1} onClick={() => {}} />);
    expect(host.textContent).toContain("unavailable");
    expect(host.textContent).not.toContain("NaN");
    jest.useRealTimers();

    // 5. MultiplierButtons standalone check
    const onClicks = [jest.fn(), jest.fn(), jest.fn(), jest.fn()];
    render(<MultiplierButtons purchaseMultiplier={PurchaseMultipliers.x10} onClicks={onClicks} />);
    expect(findButtonByText(host, "x10")?.getAttribute("aria-pressed")).toBe("true");
    expect(findButtonByText(host, "x10")?.disabled).toBe(true);
    expect(findButtonByText(host, "x5")?.getAttribute("aria-pressed")).toBe("false");

    // 6. BN9 Server mode: Spend Hashes readout, Servers: N / 20, inline fill %, cash-equivalent, overflow banner
    Player.bitNodeN = 9;
    const srv = new HacknetServer({ hostname: "hacknet-server-0" });
    AddToAllServers(srv);
    createdHacknetServerHostnames.push(srv.hostname);
    Player.hacknetNodes = [srv.hostname];
    Player.hashManager.capacity = 64;
    Player.hashManager.hashes = 64;

    render(<HacknetRoot />);
    const bn9Text = host.textContent ?? "";
    expect(bn9Text).toContain("Spend Hashes on Upgrades (64.00 / 64.00 · Full)");
    expect(bn9Text).toContain("Servers:1 / 20");
    expect(bn9Text).toContain("100%");
    expect(bn9Text).toContain("as Sell for Money");
    expect(bn9Text).toContain("Full — overflow auto-selling for money; upgrade Cache to save for pricier upgrades.");

    // Also test non-full PlayerInfo shows "full in ~..."
    Player.hashManager.hashes = 32;
    render(<PlayerInfo totalProduction={1} />);
    expect(host.textContent).toContain("50%");
    expect(host.textContent).toContain("full in ~32 seconds");
    expect(host.textContent).not.toContain("Full — overflow auto-selling");
  });

  test("U17A-2: HashUpgradeModal batch buying, prereq/capacity diagnostics, target previews & ServerDropdown safe fallback", () => {
    Player.bitNodeN = 9;
    Player.hashManager.capacity = 64;
    Player.hashManager.hashes = 64;
    Player.corporation = null;
    Player.bladeburner = null;

    const onClose = jest.fn();
    render(<HashUpgradeModal open={true} onClose={onClose} />);

    const modalText = document.body.textContent ?? "";
    expect(modalText).toContain("Hashes: 64.000 / 64.000");
    expect(modalText).toContain("Hash storage is full — excess hashes auto-sell for money");
    // Live target previews for server & company upgrades
    expect(modalText).toContain("Current min security on ecorp:");
    expect(modalText).toContain("(floor: 1)");
    expect(modalText).toContain("Current max money on ecorp:");
    expect(modalText).toContain("(softcap: $10t)");
    expect(modalText).toContain("Current favor with Noodle Bar:");
    // Capacity trap inline warning (e.g. cost 200+ > 64 capacity)
    expect(modalText).toContain("Exceeds hash capacity (64.00)");

    // Corp & Bladeburner cards must be disabled when Player.corporation/bladeburner are null,
    // and CompanyFavor (cost 200 > 64 capacity) must show capacity-trap disable + tooltip
    const papers = Array.from(document.body.querySelectorAll(".MuiPaper-root"));
    const corpCard = must(
      papers.find((p) => p.textContent?.includes(HashUpgradeEnum.SellForCorporationFunds)),
      "Corporation funds upgrade card",
    );
    const bbCard = must(
      papers.find((p) => p.textContent?.includes(HashUpgradeEnum.ExchangeForBladeburnerRank)),
      "Bladeburner rank upgrade card",
    );
    const companyFavorCard = must(
      papers.find((p) => p.textContent?.includes(HashUpgradeEnum.CompanyFavor)),
      "Company Favor card",
    );

    const corpBtn = must(findButtonByText(corpCard, "Buy"), "Corp Buy button");
    const bbBtn = must(findButtonByText(bbCard, "Buy"), "Bladeburner Buy button");
    const companyFavorBtn = must(findButtonByText(companyFavorCard, "Buy"), "Company Favor Buy button");
    expect(corpBtn.disabled).toBe(true);
    expect(bbBtn.disabled).toBe(true);
    expect(companyFavorBtn.disabled).toBe(true);

    jest.useFakeTimers();
    const corpTip = triggerHoverTooltip(must(corpBtn.parentElement, "Corp Buy tooltip span"));
    expect(corpTip).toContain("Requires an active Corporation.");
    const bbTip = triggerHoverTooltip(must(bbBtn.parentElement, "Bladeburner Buy tooltip span"));
    expect(bbTip).toContain("Requires Bladeburner division access.");
    const capTip = triggerHoverTooltip(must(companyFavorBtn.parentElement, "Capacity Buy tooltip span"));
    expect(capTip).toContain("Exceeds hash capacity");
    jest.useRealTimers();

    // Batch selector x1 / x5 / x10: clicking x5 updates buttons to "Buy x5" and buys 5 Sell for Money levels at once
    const x5Btn = must(findButtonByText(document.body, "x5"), "x5 batch button");
    act(() => {
      x5Btn.click();
    });
    expect(x5Btn.getAttribute("aria-pressed")).toBe("true");
    const sellCard = must(
      Array.from(document.body.querySelectorAll(".MuiPaper-root")).find((p) =>
        p.textContent?.includes(HashUpgradeEnum.SellForMoney),
      ),
      "Sell for Money card",
    );
    const buyX5Btn = must(findButtonByText(sellCard, "Buy x5"), "Buy x5 button");
    expect(buyX5Btn.disabled).toBe(false);
    expect(sellCard.textContent).toContain("(x5)");

    const levelsBefore = Player.hashManager.upgrades[HashUpgradeEnum.SellForMoney];
    const hashesBefore = Player.hashManager.hashes;
    act(() => {
      buyX5Btn.click();
    });
    expect(Player.hashManager.upgrades[HashUpgradeEnum.SellForMoney]).toBe(levelsBefore + 5);
    expect(Player.hashManager.hashes).toBeCloseTo(hashesBefore - 20, 6);

    // Bottom Close button calls onClose
    const bottomClose = must(findButtonByText(document.body, "Close"), "bottom Close button");
    act(() => {
      bottomClose.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // ServerDropdown with nonexistent value emits 0 MUI out-of-range warnings and wraps disabled button in <span>
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ServerDropdown
        purchase={() => {}}
        canPurchase={false}
        disabledReason="Not enough hashes (need 12.00 more)."
        buttonLabel="Buy x5"
        value="nonexistent-host-xyz"
        serverType={ServerOwnershipType.Foreign}
        onChange={() => {}}
      />,
    );
    const outOfRangeLogs = [...consoleWarnSpy.mock.calls, ...consoleErrorSpy.mock.calls].filter((args) =>
      args.some((a) => typeof a === "string" && a.includes("out-of-range")),
    );
    expect(outOfRangeLogs).toHaveLength(0);
    const dropdownBtn = findButtonByText(host, "Buy x5");
    expect(dropdownBtn?.disabled).toBe(true);
    expect(dropdownBtn?.parentElement?.tagName).toBe("SPAN");
  });

  test("U17A-3: AlertManager (no keydown churn, hidden/empty Escape guard, queue counter & Dismiss All), DialogBox default, ConfirmationModal single Cancel & PromptManager fixes", () => {
    // 1. AlertManager keydown listener registered once on mount with ZERO churn across alert queue updates
    const addListenerSpy = jest.spyOn(document, "addEventListener");
    const removeListenerSpy = jest.spyOn(document, "removeEventListener");
    render(<AlertManager hidden={false} />);
    const initialKeydownAdds = addListenerSpy.mock.calls.filter((call) => call[0] === "keydown").length;
    expect(initialKeydownAdds).toBe(1);

    // Pressing Escape while empty should not throw or churn listeners
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    });
    expect(removeListenerSpy.mock.calls.filter((call) => call[0] === "keydown").length).toBe(0);

    // Emit 1st + 2nd alerts (opens modal & mounts Dismiss All button), then clear spies and emit 3rd + 4th alerts:
    // ZERO keydown listener churn from AlertManager across subsequent queue updates!
    act(() => {
      AlertEvents.emit("First alert message", true);
      AlertEvents.emit("Second alert message", true);
    });
    addListenerSpy.mockClear();
    removeListenerSpy.mockClear();
    act(() => {
      AlertEvents.emit("Third alert message", true);
      AlertEvents.emit("Fourth alert message", true);
    });
    expect(addListenerSpy.mock.calls.filter((call) => call[0] === "keydown").length).toBe(0);
    expect(removeListenerSpy.mock.calls.filter((call) => call[0] === "keydown").length).toBe(0);
    expect(document.body.textContent).toContain("Alert 1 / 4");
    expect(document.body.textContent).toContain("First alert message");
    const dismissAllBtn = findButtonByText(document.body, "Dismiss All");
    expect(dismissAllBtn).toBeDefined();

    // When hidden={true}, pressing Escape MUST NOT wipe hidden queued alerts
    render(<AlertManager hidden={true} />);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    });
    render(<AlertManager hidden={false} />);
    expect(document.body.textContent).toContain("Alert 1 / 4");
    expect(document.body.textContent).toContain("First alert message");

    // Clicking "Dismiss All" clears entire queue and closes modal after Fade transition
    jest.useFakeTimers();
    const dismissAllVisible = must(findButtonByText(document.body, "Dismiss All"), "Dismiss All button");
    act(() => {
      dismissAllVisible.click();
    });
    act(() => {
      jest.advanceTimersByTime(500);
    });
    jest.useRealTimers();
    expect(document.body.textContent).not.toContain("First alert message");
    expect(document.body.textContent).not.toContain("Second alert message");
    expect(document.body.textContent).not.toContain("Third alert message");
    expect(document.body.textContent).not.toContain("Fourth alert message");

    // 2. DialogBox: dialogBoxCreate(..., { html: true }) defaults canBeDismissedEasily to true (NOT undefined!)
    const emitSpy = jest.spyOn(AlertEvents, "emit");
    act(() => {
      dialogBoxCreate("<b>HTML Alert</b>", { html: true });
    });
    expect(emitSpy).toHaveBeenCalledWith(expect.anything(), true);
    emitSpy.mockRestore();

    // Cleanly unmount AlertManager before testing ConfirmationModal/PromptManager
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 3. ConfirmationModal: default Cancel when no additionalButton, strictly 1 Cancel when caller passes additionalButton Cancel
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    render(
      <ConfirmationModal
        open={true}
        onClose={onCancel}
        onConfirm={onConfirm}
        confirmationText="Confirm this action?"
      />,
    );
    const defaultCancels = Array.from(document.body.querySelectorAll("button")).filter(
      (b) => b.textContent?.trim() === "Cancel",
    );
    expect(defaultCancels).toHaveLength(1);
    act(() => {
      defaultCancels[0].click();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);

    render(
      <ConfirmationModal
        open={true}
        onClose={onCancel}
        onConfirm={onConfirm}
        confirmationText="Confirm with custom button?"
        additionalButton={<Button onClick={onCancel}>Cancel</Button>}
      />,
    );
    const customCancels = Array.from(document.body.querySelectorAll("button")).filter(
      (b) => b.textContent?.trim() === "Cancel",
    );
    expect(customCancels).toHaveLength(1);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 4. PromptManager: effect-synced Terminal.nsPromptApiOpen, no <pre><p>, Escape works in text prompt, empty select choices & Cancel
    render(<PromptManager hidden={false} />);
    expect(Terminal.nsPromptApiOpen).toBe(false);

    const textResolve = jest.fn<(val: boolean | string) => void>();
    act(() => {
      PromptEvent.emit({ txt: "Line 1\nLine 2", options: { type: "text" }, resolve: textResolve });
    });
    expect(Terminal.nsPromptApiOpen).toBe(true);
    expect(document.body.querySelector("pre p")).toBeNull();
    expect(document.body.textContent).toContain("Line 1\nLine 2");
    expect(findButtonByText(document.body, "Cancel")).toBeDefined();

    // Pressing Escape on focused text input bubbles to Modal and cancels with ""
    const textInput = must(document.body.querySelector<HTMLInputElement>("input"), "PromptMenuText input");
    act(() => {
      textInput.focus();
      textInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    });
    expect(textResolve).toHaveBeenCalledWith("");
    expect(Terminal.nsPromptApiOpen).toBe(false);

    // Select prompt with choices: Confirm disabled & wrapped in <span> until choice chosen; Cancel button present
    const selectResolve = jest.fn<(val: boolean | string) => void>();
    act(() => {
      PromptEvent.emit({
        txt: "Pick one",
        options: { type: "select", choices: ["Alpha", "Beta"] },
        resolve: selectResolve,
      });
    });
    const confirmBtn = findButtonByText(document.body, "Confirm");
    expect(confirmBtn?.disabled).toBe(true);
    expect(confirmBtn?.parentElement?.tagName).toBe("SPAN");
    const selectCancel = must(findButtonByText(document.body, "Cancel"), "PromptMenuSelect Cancel button");
    act(() => {
      selectCancel.click();
    });
    expect(selectResolve).toHaveBeenCalledWith("");

    // Select prompt with empty choices: graceful message + Cancel button
    const emptyResolve = jest.fn<(val: boolean | string) => void>();
    act(() => {
      PromptEvent.emit({
        txt: "Empty choices",
        options: { type: "select", choices: [] },
        resolve: emptyResolve,
      });
    });
    expect(document.body.textContent).toContain("No options available.");
    expect(findButtonByText(document.body, "Cancel")).toBeDefined();
    expect(Terminal.nsPromptApiOpen).toBe(true);

    // Unmounting PromptManager while open resets Terminal.nsPromptApiOpen to false
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(Terminal.nsPromptApiOpen).toBe(false);
  });

  test("U17A-4: ThemeEditorModal (defaultTheme immutability, no JSON alert spam, tooltip closed when modal closed, Close button) & MiscPage typo fix", () => {
    const origDefaultPrimary = defaultTheme.primary;

    // 1. When modal is closed (open={false}), "Example tooltip" must NOT be rendered
    const onClose = jest.fn();
    render(<ThemeEditorModal open={false} onClose={onClose} />);
    expect(document.body.textContent).not.toContain("Example tooltip");

    // 2. Open modal: "Example tooltip" must NOT be forced visible when unhovered, and primary color edits must NOT mutate defaultTheme
    render(<ThemeEditorModal open={true} onClose={onClose} />);
    expect(document.body.textContent).not.toContain("Example tooltip");
    const primaryLabel = must(
      Array.from(document.body.querySelectorAll("label")).find((lbl) => lbl.textContent?.trim() === "primary"),
      "primary color label",
    );
    const primaryInput = must(
      primaryLabel.parentElement?.querySelector<HTMLInputElement>("input"),
      "primary color input",
    );

    // Typing a partial invalid color "#1" shows inline error and does NOT corrupt Settings.theme.primary
    const beforePartial = Settings.theme.primary;
    act(() => {
      setInputValue(primaryInput, "#1");
    });
    expect(Settings.theme.primary).toBe(beforePartial);
    expect(document.body.textContent).toContain("Use #RGB or #RRGGBB");

    // Typing a valid hex color updates Settings.theme.primary without mutating defaultTheme
    act(() => {
      setInputValue(primaryInput, "#123456");
    });
    expect(Settings.theme.primary).toBe("#123456");
    expect(defaultTheme.primary).toBe(origDefaultPrimary);

    // Clicking "Revert to Default" restores Settings.theme.primary without aliasing defaultTheme
    const revertBtn = must(findButtonByText(document.body, "Revert to Default"), "Revert to Default button");
    act(() => {
      revertBtn.click();
    });
    expect(Settings.theme.primary).toBe(origDefaultPrimary);
    expect(Settings.theme).not.toBe(defaultTheme);

    // Editing again after Revert to Default STILL must not mutate defaultTheme!
    act(() => {
      setInputValue(primaryInput, "#654321");
    });
    expect(Settings.theme.primary).toBe("#654321");
    expect(defaultTheme.primary).toBe(origDefaultPrimary);

    // 3. Typing invalid JSON in textarea emits 0 AlertEvents (no dialogBoxCreate spam!); Apply JSON shows inline error
    const alertSpy = jest.spyOn(AlertEvents, "emit");
    const jsonTextarea = must(document.body.querySelector<HTMLTextAreaElement>("textarea"), "JSON textarea");
    act(() => {
      setTextareaValue(jsonTextarea, "{bad");
    });
    expect(alertSpy).toHaveBeenCalledTimes(0);

    const applyJsonBtn = must(findButtonByText(document.body, "Apply JSON"), "Apply JSON button");
    act(() => {
      applyJsonBtn.click();
    });
    expect(alertSpy).toHaveBeenCalledTimes(0);
    expect(document.body.textContent).toContain("Invalid theme JSON:");

    // Valid JSON + Apply JSON updates Settings.theme cleanly
    act(() => {
      setTextareaValue(jsonTextarea, JSON.stringify({ ...defaultTheme, primary: "#abcdef" }));
    });
    act(() => {
      applyJsonBtn.click();
    });
    expect(Settings.theme.primary).toBe("#abcdef");
    expect(defaultTheme.primary).toBe(origDefaultPrimary);

    // Close button calls onClose, and transitioning open={true} -> open={false} must NOT leave "Example tooltip" stuck open
    const closeBtn = must(findButtonByText(document.body, "Close"), "ThemeEditorModal Close button");
    act(() => {
      closeBtn.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    jest.useFakeTimers();
    render(<ThemeEditorModal open={false} onClose={onClose} />);
    act(() => {
      jest.advanceTimersByTime(500);
    });
    jest.useRealTimers();
    expect(document.body.textContent).not.toContain("Example tooltip");

    // 4. MiscPage duplicate-word typo ("the the value") is fixed
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    render(<MiscPage />);
    expect(host.textContent).not.toContain("the the");
  });
});
