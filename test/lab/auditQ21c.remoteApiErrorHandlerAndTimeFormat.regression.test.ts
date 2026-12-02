import { ErrorState } from "../../src/ErrorHandling/ErrorState";
import { RFARequestHandler } from "../../src/RemoteFileAPI/MessageHandlers";
import { Remote } from "../../src/RemoteFileAPI/Remote";
import {
  closeRemoteFileApiConnection,
  getRemoteFileApiConnectionStatus,
  newRemoteFileApiConnection,
} from "../../src/RemoteFileAPI/RemoteFileAPI";
import { Settings } from "../../src/Settings/Settings";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { handleUnknownError } from "../../src/utils/ErrorHandler";
import { convertTimeMsToTimeElapsedString } from "../../src/utils/StringHelperFunctions";

type Listener = (event: unknown) => void;

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];
  static shouldThrowOnConstruct = false;

  readonly url: string;
  readyState: number = MockWebSocket.CONNECTING;
  intentionallyClosed?: boolean;
  readonly sent: string[] = [];
  readonly closeCalls = { count: 0 };
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    if (MockWebSocket.shouldThrowOnConstruct) {
      throw new Error("Simulated WebSocket constructor failure");
    }
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  send(data: string): void {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new Error("Cannot send on non-OPEN WebSocket");
    }
    this.sent.push(data);
  }

  close(): void {
    this.closeCalls.count++;
    this.readyState = MockWebSocket.CLOSED;
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener.call(this, event);
    }
  }
}

describe("Wave Q21-C: RemoteFileAPI State/Message Safety, Uncaught String Error Handler & Time Formatter", () => {
  let originalWebSocketDescriptor: PropertyDescriptor | undefined;
  let originalRfaAddress = "";
  let originalRfaPort = 0;
  let originalRfaDelay = 0;
  let originalSuppressErrorModals = false;

  beforeEach(() => {
    originalWebSocketDescriptor = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");
    originalRfaAddress = Settings.RemoteFileApiAddress;
    originalRfaPort = Settings.RemoteFileApiPort;
    originalRfaDelay = Settings.RemoteFileApiReconnectionDelay;
    originalSuppressErrorModals = Settings.SuppressErrorModals;

    MockWebSocket.instances = [];
    MockWebSocket.shouldThrowOnConstruct = false;
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      writable: true,
      value: MockWebSocket,
    });

    Settings.RemoteFileApiAddress = "127.0.0.1";
    Settings.RemoteFileApiPort = 12525;
    Settings.RemoteFileApiReconnectionDelay = 5;
    Settings.SuppressErrorModals = true;

    ErrorState.Errors = [];
    ErrorState.ActiveError = null;
    ErrorState.UnreadErrors = 0;

    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
  });

  afterEach(() => {
    closeRemoteFileApiConnection();
    jest.clearAllTimers();
    jest.useRealTimers();
    Settings.RemoteFileApiAddress = originalRfaAddress;
    Settings.RemoteFileApiPort = originalRfaPort;
    Settings.RemoteFileApiReconnectionDelay = originalRfaDelay;
    Settings.SuppressErrorModals = originalSuppressErrorModals;
    ErrorState.Errors = [];
    ErrorState.ActiveError = null;
    ErrorState.UnreadErrors = 0;
    if (originalWebSocketDescriptor) {
      Object.defineProperty(globalThis, "WebSocket", originalWebSocketDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "WebSocket");
    }
    jest.restoreAllMocks();
  });

  test("Q21-C1a: Remote.stopConnection, open, and sync WebSocket constructor failures reset reconnecting so status is never stuck in Reconnecting", () => {
    jest.useFakeTimers();

    // 1. Unexpected close enters Reconnecting -> closeRemoteFileApiConnection() MUST return status to Offline
    newRemoteFileApiConnection();
    expect(MockWebSocket.instances).toHaveLength(1);
    const ws1 = MockWebSocket.instances[0];
    ws1.readyState = MockWebSocket.CLOSED;
    ws1.emit("close", { code: 1006, currentTarget: ws1 });
    expect(getRemoteFileApiConnectionStatus()).toBe("Reconnecting");

    closeRemoteFileApiConnection();
    expect(getRemoteFileApiConnectionStatus()).toBe("Offline");
    expect(jest.getTimerCount()).toBe(0);

    // 2. Direct Remote instance resets reconnecting on open, stopConnection, and sync constructor failure
    const remote = new Remote("127.0.0.1", 12525);
    remote.reconnecting = true;
    remote.startConnection(2);
    const ws2 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    ws2.readyState = MockWebSocket.OPEN;
    ws2.emit("open", {});
    expect(remote.reconnecting).toBe(false);

    remote.reconnecting = true;
    remote.stopConnection();
    expect(remote.reconnecting).toBe(false);

    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      remote.reconnecting = true;
      MockWebSocket.shouldThrowOnConstruct = true;
      remote.startConnection(2);
      expect(remote.reconnecting).toBe(false);
    } finally {
      errSpy.mockRestore();
    }
  });

  test("Q21-C1b: Remote handleMessageEvent guards malformed JSON, non-objects, prototype methods, async rejections, and closed sockets", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const remote = new Remote("127.0.0.1", 12525);
      remote.startConnection();
      const ws = MockWebSocket.instances[0];
      ws.readyState = MockWebSocket.OPEN;

      // 1. Malformed JSON must not throw and must respond with RFAErrorResponse
      expect(() => ws.emit("message", { data: "{not-valid-json" })).not.toThrow();
      expect(ws.sent).toHaveLength(1);
      const malformedResp = JSON.parse(ws.sent[0]) as Record<string, unknown>;
      expect(malformedResp.jsonrpc).toBe("2.0");
      expect(typeof malformedResp.error).toBe("string");

      // 2. Non-object JSON payloads (null, number, array, string) must not throw
      ws.sent.length = 0;
      for (const payload of ["null", "123", "[]", '"hello"']) {
        expect(() => ws.emit("message", { data: payload })).not.toThrow();
      }
      expect(ws.sent).toHaveLength(4);

      // 3. Prototype-chain method names (toString, constructor, __proto__) must be rejected as unknown methods
      ws.sent.length = 0;
      for (const protoMethod of ["toString", "constructor", "valueOf", "__proto__"]) {
        expect(() =>
          ws.emit("message", { data: JSON.stringify({ jsonrpc: "2.0", id: 7, method: protoMethod }) }),
        ).not.toThrow();
      }
      expect(ws.sent).toHaveLength(4);
      for (const rawResp of ws.sent) {
        const parsed = JSON.parse(rawResp) as Record<string, unknown>;
        expect(parsed.error).toBe("Unknown message received");
        expect(parsed.id).toBe(7);
      }

      // 4. Async handler rejection is caught and returns an error response instead of unhandled rejection
      ws.sent.length = 0;
      const saveSpy = jest.spyOn(RFARequestHandler, "getSaveFile").mockRejectedValueOnce(new Error("save boom"));
      ws.emit("message", { data: JSON.stringify({ jsonrpc: "2.0", id: 42, method: "getSaveFile" }) });
      await Promise.resolve();
      await Promise.resolve();
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(ws.sent).toHaveLength(1);
      const rejectedResp = JSON.parse(ws.sent[0]) as Record<string, unknown>;
      expect(rejectedResp.id).toBe(42);
      expect(typeof rejectedResp.error).toBe("string");
      expect(String(rejectedResp.error)).toContain("save boom");

      // 5. Async handler resolving AFTER socket closes does NOT call send() on a closed socket
      ws.sent.length = 0;
      let resolveDelayed: ((value: { jsonrpc: string; id: number; result: string }) => void) | undefined;
      const delayedPromise = new Promise<{ jsonrpc: string; id: number; result: string }>((resolve) => {
        resolveDelayed = resolve;
      });
      jest
        .spyOn(RFARequestHandler, "getSaveFile")
        .mockReturnValueOnce(delayedPromise as unknown as ReturnType<typeof RFARequestHandler.getSaveFile>);
      ws.emit("message", { data: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "getSaveFile" }) });
      ws.close();
      resolveDelayed?.({ jsonrpc: "2.0", id: 99, result: "late" });
      await Promise.resolve();
      await Promise.resolve();
      expect(ws.sent).toHaveLength(0);
    } finally {
      errSpy.mockRestore();
    }
  });

  test("Q21-C2: handleUnknownError reports uncaught string errors when ws is null and safely formats Symbol & Object.create(null)", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      // 1. Uncaught string error with ws === null must be displayed (not silently swallowed)
      handleUnknownError("uncaught string rejection", null, "Global: ");
      expect(ErrorState.Errors).toHaveLength(1);
      expect(ErrorState.Errors[0].errorType).toBe("RUNTIME");
      expect(ErrorState.Errors[0].message).toBe("Global: uncaught string rejection");

      // 2. Symbol and null-prototype objects must not throw TypeError during string formatting
      expect(() => handleUnknownError(Symbol("secret-tag"), null)).not.toThrow();
      expect(ErrorState.Errors).toHaveLength(2);
      expect(ErrorState.Errors[0].errorType).toBe("UNKNOWN");
      expect(ErrorState.Errors[0].message).toContain("Symbol(secret-tag)");

      const nullProto = Object.create(null) as Record<string, unknown>;
      nullProto.code = 500;
      expect(() => handleUnknownError(nullProto, null)).not.toThrow();
      expect(ErrorState.Errors).toHaveLength(3);
      expect(ErrorState.Errors[0].errorType).toBe("UNKNOWN");
      expect(ErrorState.Errors[0].message).toContain("[object Object]");
    } finally {
      errSpy.mockRestore();
    }
  });

  test("Q21-C3: convertTimeMsToTimeElapsedString guards non-finite inputs and truncates negative sub-ms values toward zero", () => {
    // 1. Non-finite inputs return clean finite-safe strings without "NaN.NaN" or "Infinity days"
    expect(convertTimeMsToTimeElapsedString(Number.NaN, false)).toBe("NaN");
    expect(convertTimeMsToTimeElapsedString(Number.NaN, true)).toBe("NaN");
    expect(convertTimeMsToTimeElapsedString(Number.POSITIVE_INFINITY, false)).toBe("Infinity");
    expect(convertTimeMsToTimeElapsedString(Number.POSITIVE_INFINITY, true)).toBe("Infinity");
    expect(convertTimeMsToTimeElapsedString(Number.NEGATIVE_INFINITY, false)).toBe("-Infinity");
    expect(convertTimeMsToTimeElapsedString(Number.NEGATIVE_INFINITY, true)).toBe("-Infinity");

    // 2. Negative fractional ms truncates symmetrically toward zero (matching positive truncation)
    expect(convertTimeMsToTimeElapsedString(-0.5, true)).toBe("-(0.000 seconds)");
    expect(convertTimeMsToTimeElapsedString(-1000.5, true)).toBe("-(1.000 seconds)");
    expect(convertTimeMsToTimeElapsedString(-1500, false)).toBe("-(1 second)");

    // 3. Positive values remain bit-for-bit identical
    expect(convertTimeMsToTimeElapsedString(0, false)).toBe("0 seconds");
    expect(convertTimeMsToTimeElapsedString(0, true)).toBe("0.000 seconds");
    expect(convertTimeMsToTimeElapsedString(1000, false)).toBe("1 second");
    expect(convertTimeMsToTimeElapsedString(1234.9, true)).toBe("1.234 seconds");
  });
});
