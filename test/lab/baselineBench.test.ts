import { CONSTANTS } from "../../src/Constants";
import { formatBenchmarkReport, runBaselineBenchmarks, type BenchmarkMode } from "./benchmark";

describe("Lab Performance Baseline Harness", () => {
  beforeAll(() => {
    jest.useRealTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("executes all 6 baseline benchmark metrics and validates invariants", async () => {
    const mode: BenchmarkMode = process.env.RUN_BENCH === "1" ? "full" : "smoke";
    const metrics = await runBaselineBenchmarks(mode);

    expect(metrics).toHaveLength(6);

    for (const metric of metrics) {
      expect(Number.isFinite(metric.totalMs)).toBe(true);
      expect(metric.totalMs).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(metric.avgMs)).toBe(true);
      expect(Number.isFinite(metric.opsPerSec)).toBe(true);
      expect(metric.opsPerSec).toBeGreaterThan(0);
      expect(Number.isFinite(metric.checksum)).toBe(true);
    }

    const byId = new Map(metrics.map((m) => [m.id, m]));

    const formulas = byId.get("formulas_hacking_grow");
    expect(formulas?.checksum).toBeGreaterThan(0);

    const portSteady = byId.get("port_write_read_steady50");
    expect(portSteady?.checksum).toBeGreaterThan(0);

    const portChurn = byId.get("port_write_read_empty_churn");
    const expectedPortIterations = mode === "full" ? 20_000 : 200;
    expect(portChurn?.checksum).toBe((expectedPortIterations * (expectedPortIterations - 1)) / 2);

    const terminal = byId.get("terminal_append_cap500");
    expect(terminal?.checksum).toBe(500);

    const saveLoad = byId.get("save_load_roundtrip");
    expect(saveLoad?.checksum).toBe(mode === "full" ? 5 : 1);

    const engine = byId.get("engine_update_game_1");
    const expectedTicks = mode === "full" ? 500 : 10;
    expect(engine?.checksum).toBe(expectedTicks * CONSTANTS.MilliPerCycle);

    if (mode === "full") {
      process.stdout.write(formatBenchmarkReport(metrics, mode));
    }
  }, 60_000);
});
