import assert from "node:assert/strict";
import test from "node:test";
import {
  buildActivityPulse,
  computeAlerts,
  formatBytes,
  formatClock,
  formatInt,
  formatPercent,
  formatReport,
  formatReset,
  formatSparkline,
  levelTag,
  type CockpitSnapshot,
  type LiveSummary,
  type TelemetrySample,
} from "../shared/format.ts";

function snapshot(overrides: Partial<CockpitSnapshot> = {}): CockpitSnapshot {
  return {
    at: Date.UTC(2026, 11, 28, 18, 30, 0),
    version: { current: "0.6.67", latest: "0.6.67", updateAvailable: false, isDevelopment: false },
    usage: [],
    hosts: [{ id: "h1", name: "DESKTOP", platform: "win32", status: "connected", lifecycle: "active", type: "persistent", lastSeenAt: Date.now() }],
    storage: { freeBytes: 20 * 1024 ** 3, usedBytes: 80 * 1024 ** 3, low: false, computerName: "DESKTOP" },
    cloud: {
      ready: true,
      signedIn: true,
      accountEmail: "user@example.com",
      plan: "pro",
      syncState: "synced",
      syncIssue: null,
      macAccessLevel: "full",
    },
    threads: { total: 7, running: 1 },
    pulse: {
      sampleCount: 0,
      spanMinutes: 0,
      runningSeries: [],
      totalSeries: [],
      currentRunning: null,
      currentTotal: null,
      runningDelta: null,
      totalDelta: null,
    },
    warnings: [],
    ...overrides,
  };
}

const idle: LiveSummary = { active: 0, waiting: 0, errors: 0, done: 0, total: 2, waitingTitles: [], errorTitles: [] };

test("format helpers are stable", () => {
  assert.equal(formatBytes(1536), "1,5 KB");
  assert.equal(formatBytes(20 * 1024 ** 3), "20,0 GB");
  assert.equal(formatBytes(null), "n/d");
  assert.equal(formatInt(12345), "12.345");
  assert.equal(formatInt(null), "n/d");
  assert.equal(formatPercent(42.4), "42%");
  assert.equal(formatClock(Date.UTC(2026, 0, 1, 0, 0, 0)).length, 8);
  assert.equal(formatReset("2026-12-28T20:00:00.000Z", Date.parse("2026-12-28T18:00:00.000Z")).length >= 4, true);
  assert.equal(formatReset("nope"), "");
});

test("no alerts on a nominal system", () => {
  assert.deepEqual(computeAlerts(snapshot(), idle), []);
});

test("alerts cover waiting, errors, storage, hosts, update and leave credits to Scope", () => {
  const live: LiveSummary = {
    active: 1,
    waiting: 2,
    errors: 1,
    done: 0,
    total: 4,
    waitingTitles: ["Thread A", "Thread B"],
    errorTitles: ["Thread C"],
  };
  const alerts = computeAlerts(
    snapshot({
      storage: { freeBytes: 1024, usedBytes: 5000, low: true, computerName: "X" },
      hosts: [{ id: "h2", name: "OFFLINE", platform: null, status: "disconnected", lifecycle: "suspended", type: "persistent", lastSeenAt: null }],
      version: { current: "1.0.0", latest: "1.0.1", updateAvailable: true, isDevelopment: false },
    }),
    live,
  );
  const codes = alerts.map((alert) => alert.code);
  assert.ok(codes.includes("threads.error"));
  assert.ok(codes.includes("threads.waiting"));
  assert.ok(codes.includes("storage.low"));
  assert.ok(codes.includes("hosts.offline"));
  assert.ok(codes.includes("version.update"));
  assert.equal(codes.includes("cloud.credits"), false);
  assert.equal(codes.includes("cloud.burn"), false);
  assert.equal(alerts[0]?.level, "error");
  assert.equal(alerts.at(-1)?.code, "version.update");
});

test("provider rate limits over 90% raise a warning", () => {
  const alerts = computeAlerts(
    snapshot({
      usage: [
        {
          id: "claude-code",
          status: "ok",
          creditsDetail: null,
          windows: [{ label: "5h", usedPercent: 95, resetsAt: "2026-12-28T20:00:00.000Z" }],
        },
      ],
    }),
    idle,
  );
  assert.ok(alerts.some((alert) => alert.code === "usage.claude-code.5h"));
});

test("report contains the live essentials and leaves credits and events to their plugins", () => {
  const report = formatReport(snapshot(), idle);
  assert.match(report, /CLOUDROOM NOC/);
  assert.match(report, /piano pro/);
  assert.match(report, /STORAGE/);
  assert.match(report, /PULSE/);
  assert.doesNotMatch(report, /CREDITI/);
  assert.doesNotMatch(report, /RADAR/);
  assert.doesNotMatch(report, /JOURNAL/);
  assert.doesNotMatch(report, /PROVIDER/);
  assert.equal(levelTag("error"), "ERR ");
  assert.equal(levelTag("ok"), " OK ");
});

test("Runtime Pulse builds running/total series and deltas", () => {
  const now = Date.UTC(2026, 11, 28, 18, 30, 0);
  const samples: TelemetrySample[] = [
    { at: now - 120_000, running: 1, total: 4 },
    { at: now - 60_000, running: 3, total: 5 },
    { at: now, running: 2, total: 5 },
  ];
  const pulse = buildActivityPulse(samples, now);
  assert.deepEqual(pulse.runningSeries, [1, 3, 2]);
  assert.deepEqual(pulse.totalSeries, [4, 5, 5]);
  assert.equal(pulse.sampleCount, 3);
  assert.equal(pulse.spanMinutes, 2);
  assert.equal(pulse.currentRunning, 2);
  assert.equal(pulse.currentTotal, 5);
  assert.equal(pulse.runningDelta, 1);
  assert.equal(pulse.totalDelta, 1);
  assert.equal(formatSparkline([1, 3, 2]).length, 3);
  assert.equal(formatSparkline([]), "");
  assert.equal(formatSparkline([5, 5, 5]), "▄▄▄");
});
