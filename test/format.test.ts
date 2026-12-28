import assert from "node:assert/strict";
import test from "node:test";
import {
  buildActivityPulse,
  buildCreditRadar,
  computeAlerts,
  creditsUsedPercent,
  formatBytes,
  formatClock,
  formatDuration,
  formatInt,
  formatPercent,
  formatReport,
  formatReset,
  formatSparkline,
  levelTag,
  type CockpitCloud,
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
      credits: 100,
      creditsLimit: 1000,
      extraCredits: 500,
      syncState: "synced",
      syncIssue: null,
      macAccessLevel: "full",
    },
    threads: { total: 7, running: 1 },
    radar: {
      remaining: 1400,
      extraRemaining: 500,
      burnPerHour: null,
      etaHours: null,
      trend: "unknown",
      windowMinutes: 0,
      sampleCount: 0,
      samples: [],
    },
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

test("creditsUsedPercent computes usage and handles missing limits", () => {
  assert.equal(creditsUsedPercent(snapshot().cloud), 10);
  assert.equal(creditsUsedPercent({ ...snapshot().cloud, creditsLimit: null }), null);
  assert.equal(creditsUsedPercent({ ...snapshot().cloud, creditsLimit: 0 }), null);
});

test("no alerts on a nominal system", () => {
  assert.deepEqual(computeAlerts(snapshot(), idle), []);
});

test("alerts cover waiting, errors, storage, credits, hosts, update", () => {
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
      cloud: { ...snapshot().cloud, credits: 1000, extraCredits: 0 },
      hosts: [{ id: "h2", name: "OFFLINE", platform: null, status: "disconnected", lifecycle: "suspended", type: "persistent", lastSeenAt: null }],
      version: { current: "1.0.0", latest: "1.0.1", updateAvailable: true, isDevelopment: false },
    }),
    live,
  );
  const codes = alerts.map((alert) => alert.code);
  assert.ok(codes.includes("threads.error"));
  assert.ok(codes.includes("threads.waiting"));
  assert.ok(codes.includes("storage.low"));
  assert.ok(codes.includes("cloud.credits"));
  assert.ok(codes.includes("hosts.offline"));
  assert.ok(codes.includes("version.update"));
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

test("report contains the live essentials and leaves events to Black Box", () => {
  const report = formatReport(snapshot(), idle);
  assert.match(report, /CLOUDROOM NOC/);
  assert.match(report, /STORAGE/);
  assert.match(report, /CREDITI/);
  assert.match(report, /RADAR/);
  assert.match(report, /PULSE/);
  assert.doesNotMatch(report, /JOURNAL/);
  assert.doesNotMatch(report, /PROVIDER/);
  assert.equal(levelTag("error"), "ERR ");
  assert.equal(levelTag("ok"), " OK ");
});


test("Credit Radar computes burn rate, ETA and resets after a billing reset", () => {
  const cloud: CockpitCloud = { ...snapshot().cloud, credits: 1000, creditsLimit: 1000, extraCredits: 100 };
  const now = Date.UTC(2026, 11, 28, 18, 30, 0);
  const samples: TelemetrySample[] = [
    { at: now - 30 * 60_000, credits: 900, creditsLimit: 1000, extraCredits: 100, running: 1, total: 5 },
    { at: now - 15 * 60_000, credits: 950, creditsLimit: 1000, extraCredits: 100, running: 2, total: 5 },
    { at: now, credits: 1000, creditsLimit: 1000, extraCredits: 100, running: 1, total: 6 },
  ];
  const radar = buildCreditRadar(samples, cloud, now);
  assert.equal(radar.remaining, 100);
  assert.equal(radar.burnPerHour, 200);
  assert.equal(radar.etaHours, 0.5);
  assert.equal(radar.trend, "burning");
  assert.equal(radar.windowMinutes, 30);
  assert.equal(radar.sampleCount, 3);
  assert.equal(formatDuration(radar.etaHours), "~30 min");
  assert.equal(formatDuration(72), "~3,0 g");

  const reset = buildCreditRadar(
    [...samples, { at: now + 60_000, credits: 50, creditsLimit: 1000, extraCredits: 100, running: 0, total: 6 }],
    cloud,
    now + 60_000,
  );
  assert.equal(reset.trend, "unknown");
  assert.equal(reset.burnPerHour, null);
});

test("Credit Radar burns extra credits when the plan is fully used", () => {
  const now = Date.UTC(2026, 11, 28, 19, 0, 0);
  const cloud: CockpitCloud = { ...snapshot().cloud, credits: 55000, creditsLimit: 55000, extraCredits: 17480 };
  const radar = buildCreditRadar(
    [
      { at: now - 32_000, credits: 55000, creditsLimit: 55000, extraCredits: 17484, running: 0, total: 5 },
      { at: now, credits: 55000, creditsLimit: 55000, extraCredits: 17480, running: 0, total: 5 },
    ],
    cloud,
    now,
  );
  assert.equal(radar.remaining, 17480);
  assert.ok(radar.burnPerHour !== null && radar.burnPerHour > 100);
  assert.equal(radar.trend, "burning");
  assert.ok(radar.etaHours !== null && radar.etaHours > 0);
});

test("Credit Radar burn alert fires when ETA is under 12 hours", () => {
  const now = Date.UTC(2026, 11, 28, 18, 30, 0);
  const cloud: CockpitCloud = { ...snapshot().cloud, credits: 1000, creditsLimit: 1000, extraCredits: 100 };
  const radar = buildCreditRadar(
    [
      { at: now - 10 * 60_000, credits: 900, creditsLimit: 1000, extraCredits: 100, running: 1, total: 5 },
      { at: now, credits: 990, creditsLimit: 1000, extraCredits: 100, running: 1, total: 5 },
    ],
    cloud,
    now,
  );
  const alerts = computeAlerts(snapshot({ at: now, cloud, radar }), idle);
  assert.equal(alerts.some((alert) => alert.code === "cloud.burn"), true);
});

test("Runtime Pulse builds running/total series and deltas", () => {
  const now = Date.UTC(2026, 11, 28, 18, 30, 0);
  const samples: TelemetrySample[] = [
    { at: now - 120_000, credits: 10, creditsLimit: 100, extraCredits: 0, running: 1, total: 4 },
    { at: now - 60_000, credits: 12, creditsLimit: 100, extraCredits: 0, running: 3, total: 5 },
    { at: now, credits: 15, creditsLimit: 100, extraCredits: 0, running: 2, total: 5 },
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
