// Shared Cockpit types, formatting, alerts, and text report.
// Used by the server (RPC + CLI), the frontend panel, and tests.

export type CockpitLevel = "info" | "ok" | "warn" | "error";

export interface CockpitVersion {
  current: string | null;
  latest: string | null;
  updateAvailable: boolean;
  isDevelopment: boolean;
}

export interface CockpitUsageWindow {
  label: string;
  usedPercent: number;
  resetsAt: string | null;
}

export interface CockpitUsage {
  id: string;
  status: string;
  windows: CockpitUsageWindow[];
  creditsDetail: string | null;
}

export interface CockpitHost {
  id: string;
  name: string;
  platform: string | null;
  status: string;
  lifecycle: string;
  type: string;
  lastSeenAt: number | null;
}

export interface CockpitStorage {
  freeBytes: number | null;
  usedBytes: number | null;
  low: boolean;
  computerName: string | null;
}

export interface CockpitCloud {
  ready: boolean;
  signedIn: boolean;
  accountEmail: string | null;
  plan: string | null;
  credits: number | null;
  creditsLimit: number | null;
  extraCredits: number | null;
  syncState: string | null;
  syncIssue: string | null;
  macAccessLevel: string | null;
}

export interface CockpitThreadCounts {
  total: number | null;
  running: number | null;
}

export interface TelemetrySample {
  at: number;
  credits: number | null;
  creditsLimit: number | null;
  extraCredits: number | null;
  running: number | null;
  total: number | null;
}

export type CreditTrend = "burning" | "steady" | "exhausted" | "unknown";

export interface CreditRadar {
  remaining: number | null;
  extraRemaining: number | null;
  burnPerHour: number | null;
  etaHours: number | null;
  trend: CreditTrend;
  windowMinutes: number;
  sampleCount: number;
  samples: TelemetrySample[];
}

export interface ActivityPulse {
  sampleCount: number;
  spanMinutes: number;
  runningSeries: number[];
  totalSeries: number[];
  currentRunning: number | null;
  currentTotal: number | null;
  runningDelta: number | null;
  totalDelta: number | null;
}

export interface CockpitSnapshot {
  at: number;
  version: CockpitVersion;
  usage: CockpitUsage[];
  hosts: CockpitHost[];
  storage: CockpitStorage;
  cloud: CockpitCloud;
  threads: CockpitThreadCounts;
  radar: CreditRadar;
  pulse: ActivityPulse;
  warnings: string[];
}

export interface LiveSummary {
  active: number;
  waiting: number;
  errors: number;
  done: number;
  total: number;
  waitingTitles: string[];
  errorTitles: string[];
}

export type CockpitAlertLevel = "info" | "warn" | "error";

export interface CockpitAlert {
  level: CockpitAlertLevel;
  code: string;
  title: string;
  detail?: string;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "n/d";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.abs(bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits).replace(".", ",")} ${units[unit]}`;
}

export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "n/d";
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "n/d";
  return `${Math.round(value)}%`;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function formatClock(at: number): string {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatReset(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const date = new Date(at);
  const nowDate = new Date(now);
  const sameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return sameDay ? clock : `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${clock}`;
}

export function creditsUsedPercent(cloud: CockpitCloud): number | null {
  if (cloud.credits === null || cloud.creditsLimit === null || cloud.creditsLimit <= 0) return null;
  return Math.max(0, Math.round((cloud.credits / cloud.creditsLimit) * 100));
}

export const RADAR_MAX_WINDOW_MS = 6 * 3600_000;
export const RADAR_MIN_SPAN_MS = 20_000;

export function formatDuration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours) || hours < 0) return "n/d";
  if (hours < 1 / 60) return "< 1 min";
  if (hours < 1) return `~${Math.round(hours * 60)} min`;
  if (hours < 48) return `~${Math.round(hours)} h`;
  return `~${(hours / 24).toFixed(1).replace(".", ",")} g`;
}

export function downsample<T>(values: T[], maxPoints: number): T[] {
  if (maxPoints <= 0 || values.length === 0) return [];
  if (values.length <= maxPoints) return [...values];
  if (maxPoints === 1) return [values[values.length - 1]!];
  const out: T[] = [];
  const step = (values.length - 1) / (maxPoints - 1);
  for (let index = 0; index < maxPoints; index += 1) {
    out.push(values[Math.round(index * step)]!);
  }
  return out;
}

export function formatSparkline(values: number[]): string {
  if (values.length === 0) return "";
  const blocks = "▁▂▃▄▅▆▇█";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  if (span === 0) return blocks[min > 0 ? 3 : 0]!.repeat(Math.min(values.length, 80));
  const clipped = values.length > 80 ? values.slice(-80) : values;
  return clipped
    .map((value) => blocks[Math.round(((value - min) / span) * (blocks.length - 1))] ?? "▁")
    .join("");
}

export function sampleAvailableCredits(sample: TelemetrySample): number | null {
  if (sample.credits !== null && sample.creditsLimit !== null) {
    return Math.max(0, sample.creditsLimit - sample.credits) + (sample.extraCredits ?? 0);
  }
  if (sample.extraCredits !== null) return Math.max(0, sample.extraCredits);
  return null;
}

export function buildCreditRadar(
  rawSamples: TelemetrySample[],
  cloud: CockpitCloud,
  now = Date.now(),
): CreditRadar {
  const sorted = rawSamples
    .filter((sample) => Number.isFinite(sample.at))
    .slice()
    .sort((a, b) => a.at - b.at);
  const cutoff = now - RADAR_MAX_WINDOW_MS;
  const recent = sorted.filter((sample) => sample.at >= cutoff && sample.at <= now + 60_000 + 12 * 3600_000);
  let creditSamples = recent.filter((sample) => sampleAvailableCredits(sample) !== null);
  for (let index = creditSamples.length - 1; index > 0; index -= 1) {
    const current = sampleAvailableCredits(creditSamples[index]!) ?? 0;
    const previous = sampleAvailableCredits(creditSamples[index - 1]!) ?? 0;
    if (current > previous) {
      creditSamples = creditSamples.slice(index);
      break;
    }
  }

  let burnPerHour: number | null = null;
  let spanMs = 0;
  if (creditSamples.length >= 2) {
    const first = creditSamples[0]!;
    const last = creditSamples[creditSamples.length - 1]!;
    spanMs = last.at - first.at;
    if (spanMs >= RADAR_MIN_SPAN_MS) {
      const firstAvailable = sampleAvailableCredits(first) ?? 0;
      const lastAvailable = sampleAvailableCredits(last) ?? 0;
      const delta = Math.max(0, firstAvailable - lastAvailable);
      burnPerHour = delta / (spanMs / 3600_000);
    }
  }

  const extraRemaining = cloud.extraCredits ?? null;
  const remaining =
    cloud.creditsLimit !== null && cloud.credits !== null
      ? Math.max(0, cloud.creditsLimit - cloud.credits) + (cloud.extraCredits ?? 0)
      : extraRemaining;

  let trend: CreditTrend = "unknown";
  let etaHours: number | null = null;
  if (remaining !== null && remaining <= 0) {
    trend = "exhausted";
  } else if (burnPerHour !== null) {
    if (burnPerHour > 0.5) {
      trend = "burning";
      etaHours = remaining !== null ? remaining / burnPerHour : null;
    } else {
      trend = "steady";
    }
  }

  return {
    remaining,
    extraRemaining,
    burnPerHour,
    etaHours,
    trend,
    windowMinutes: Math.round(spanMs / 60_000),
    sampleCount: recent.length,
    samples: downsample(recent, 60),
  };
}

export function buildActivityPulse(rawSamples: TelemetrySample[], now = Date.now()): ActivityPulse {
  const sorted = rawSamples
    .filter((sample) => Number.isFinite(sample.at))
    .slice()
    .sort((a, b) => a.at - b.at);
  const cutoff = now - RADAR_MAX_WINDOW_MS;
  const recent = sorted.filter((sample) => sample.at >= cutoff);
  const running = recent.map((sample) => sample.running).filter((value): value is number => value !== null);
  const total = recent.map((sample) => sample.total).filter((value): value is number => value !== null);
  const spanMs = recent.length >= 2 ? recent[recent.length - 1]!.at - recent[0]!.at : 0;
  const currentRunning = running.length > 0 ? running[running.length - 1]! : null;
  const currentTotal = total.length > 0 ? total[total.length - 1]! : null;
  const firstRunning = running.length > 0 ? running[0]! : null;
  const firstTotal = total.length > 0 ? total[0]! : null;
  return {
    sampleCount: recent.length,
    spanMinutes: Math.round(spanMs / 60_000),
    runningSeries: downsample(running, 60),
    totalSeries: downsample(total, 60),
    currentRunning,
    currentTotal,
    runningDelta: currentRunning !== null && firstRunning !== null ? currentRunning - firstRunning : null,
    totalDelta: currentTotal !== null && firstTotal !== null ? currentTotal - firstTotal : null,
  };
}

export function levelTag(level: CockpitLevel): string {
  if (level === "error") return "ERR ";
  if (level === "warn") return "WARN";
  if (level === "ok") return " OK ";
  return "INFO";
}

export function computeAlerts(snapshot: CockpitSnapshot | null, live: LiveSummary): CockpitAlert[] {
  const alerts: CockpitAlert[] = [];
  if (live.errors > 0) {
    alerts.push({
      level: "error",
      code: "threads.error",
      title: `${live.errors} ${live.errors === 1 ? "thread in errore" : "thread in errore"}`,
      detail: live.errorTitles.slice(0, 2).join(" · "),
    });
  }
  if (live.waiting > 0) {
    alerts.push({
      level: "warn",
      code: "threads.waiting",
      title: `${live.waiting} ${live.waiting === 1 ? "thread aspetta te" : "thread aspettano te"}`,
      detail: live.waitingTitles.slice(0, 2).join(" · "),
    });
  }
  if (!snapshot) return alerts;

  if (snapshot.storage.low) {
    alerts.push({
      level: "error",
      code: "storage.low",
      title: "Spazio disco quasi esaurito",
      detail: `${formatBytes(snapshot.storage.freeBytes)} liberi`,
    });
  } else if (snapshot.storage.freeBytes !== null && snapshot.storage.freeBytes < 5 * 1024 ** 3) {
    alerts.push({
      level: "warn",
      code: "storage.tight",
      title: "Spazio disco in calo",
      detail: `${formatBytes(snapshot.storage.freeBytes)} liberi`,
    });
  }

  const offlineHosts = snapshot.hosts.filter((host) => host.status !== "connected");
  if (offlineHosts.length > 0) {
    alerts.push({
      level: "warn",
      code: "hosts.offline",
      title: `${offlineHosts.length} ${offlineHosts.length === 1 ? "host offline" : "host offline"}`,
      detail: offlineHosts.map((host) => host.name).join(" · "),
    });
  }

  if (snapshot.cloud.syncState === "conflict" || snapshot.cloud.syncState === "offline") {
    alerts.push({
      level: snapshot.cloud.syncState === "conflict" ? "error" : "warn",
      code: "cloud.sync",
      title: snapshot.cloud.syncState === "conflict" ? "Conflitto di sincronizzazione" : "Cloud offline",
      detail: snapshot.cloud.syncIssue ?? undefined,
    });
  }

  const used = creditsUsedPercent(snapshot.cloud);
  if (used !== null && used >= 100) {
    const extra = snapshot.cloud.extraCredits ?? 0;
    alerts.push({
      level: extra > 0 ? "warn" : "error",
      code: "cloud.credits",
      title: extra > 0 ? "Crediti Cloud del piano esauriti" : "Crediti Cloud esauriti",
      detail: extra > 0 ? `Restano ${formatInt(extra)} crediti extra` : "Ricarica per continuare i thread Cloud",
    });
  } else if (used !== null && used >= 85) {
    alerts.push({
      level: "warn",
      code: "cloud.credits",
      title: `Crediti Cloud al ${used}%`,
      detail: snapshot.cloud.extraCredits ? `Extra disponibili: ${formatInt(snapshot.cloud.extraCredits)}` : undefined,
    });
  }

  if (
    snapshot.radar &&
    snapshot.radar.trend === "burning" &&
    snapshot.radar.etaHours !== null &&
    snapshot.radar.etaHours <= 12
  ) {
    alerts.push({
      level: "warn",
      code: "cloud.burn",
      title: `Crediti in esaurimento tra ${formatDuration(snapshot.radar.etaHours)}`,
      detail:
        snapshot.radar.burnPerHour !== null
          ? `Burn ${formatInt(snapshot.radar.burnPerHour)}/h · restano ${formatInt(snapshot.radar.remaining)}`
          : undefined,
    });
  }

  for (const usage of snapshot.usage) {
    for (const window of usage.windows) {
      if (window.usedPercent >= 90) {
        alerts.push({
          level: window.usedPercent >= 99 ? "error" : "warn",
          code: `usage.${usage.id}.${window.label}`,
          title: `${usage.id}: ${window.label} al ${Math.round(window.usedPercent)}%`,
          detail: window.resetsAt ? `Reset ${formatReset(window.resetsAt)}` : undefined,
        });
      }
    }
  }

  if (snapshot.version.updateAvailable) {
    alerts.push({
      level: "info",
      code: "version.update",
      title: `Cloudroom ${snapshot.version.latest ?? "?"} disponibile`,
      detail: snapshot.version.current ? `Installata ${snapshot.version.current}` : undefined,
    });
  }

  const rank: Record<CockpitAlertLevel, number> = { error: 0, warn: 1, info: 2 };
  return alerts.sort((a, b) => rank[a.level] - rank[b.level]);
}

export function formatReport(snapshot: CockpitSnapshot, live?: LiveSummary): string {
  const lines: string[] = [];
  lines.push(`CLOUDROOM NOC // ${formatDay(snapshot.at)} ${formatClock(snapshot.at)}`);
  lines.push("");
  const version = snapshot.version.current ?? "n/d";
  const dev = snapshot.version.isDevelopment ? " dev" : "";
  const update = snapshot.version.updateAvailable ? ` -> ${snapshot.version.latest ?? "?"} disponibile` : "";
  lines.push(`NODO       v${version}${dev}${update}`);
  const cloudAccount = snapshot.cloud.accountEmail ?? (snapshot.cloud.ready ? "cloud pronto" : "cloud non pronto");
  const plan = snapshot.cloud.plan ? ` · piano ${snapshot.cloud.plan}` : "";
  lines.push(`ACCOUNT    ${cloudAccount}${plan}`);

  if (live) {
    lines.push(
      `THREAD     ${live.active} attivi · ${live.waiting} in attesa · ${live.errors} errori · ${live.done} conclusi (${live.total} vivi)`,
    );
  } else {
    lines.push(
      `THREAD     ${snapshot.threads.total ?? "n/d"} totali · ${snapshot.threads.running ?? "n/d"} in esecuzione`,
    );
  }

  const onlineHosts = snapshot.hosts.filter((host) => host.status === "connected").length;
  const hostNames = snapshot.hosts.map((host) => `${host.name} (${host.status})`).join(", ");
  lines.push(`HOST       ${onlineHosts}/${snapshot.hosts.length} online${hostNames ? ` · ${hostNames}` : ""}`);

  const storagePct =
    snapshot.storage.usedBytes !== null &&
    snapshot.storage.freeBytes !== null &&
    snapshot.storage.usedBytes + snapshot.storage.freeBytes > 0
      ? Math.round((snapshot.storage.usedBytes / (snapshot.storage.usedBytes + snapshot.storage.freeBytes)) * 100)
      : null;
  lines.push(
    `STORAGE    ${formatBytes(snapshot.storage.freeBytes)} liberi${storagePct !== null ? ` · ${storagePct}% usato` : ""}${
      snapshot.storage.low ? " · BASSO" : ""
    }${snapshot.storage.computerName ? ` · ${snapshot.storage.computerName}` : ""}`,
  );

  const creditsPct = creditsUsedPercent(snapshot.cloud);
  if (creditsPct !== null) {
    lines.push(
      `CREDITI    ${formatInt(snapshot.cloud.credits)} / ${formatInt(snapshot.cloud.creditsLimit)} usati (${creditsPct}%)`,
    );
  } else {
    lines.push("CREDITI    n/d");
  }

  if (snapshot.radar) {
    const radar = snapshot.radar;
    const burn = radar.burnPerHour !== null ? `${formatInt(radar.burnPerHour)}/h` : "in raccolta";
    const eta = radar.etaHours !== null ? ` · esaurimento ${formatDuration(radar.etaHours)}` : "";
    const remainSeries = radar.samples
      .map((sample) => sampleAvailableCredits(sample))
      .filter((value): value is number => value !== null);
    const spark = formatSparkline(remainSeries);
    lines.push(`RADAR      restano ${formatInt(radar.remaining)} · burn ${burn}${eta} · trend ${radar.trend}${spark ? ` · ${spark}` : ""}`);
  }

  if (snapshot.pulse) {
    const pulse = snapshot.pulse;
    const runSpark = formatSparkline(pulse.runningSeries);
    const totalSpark = formatSparkline(pulse.totalSeries);
    const running =
      pulse.currentRunning === null
        ? "n/d"
        : `${pulse.currentRunning}${pulse.runningDelta ? ` (${pulse.runningDelta > 0 ? "+" : ""}${pulse.runningDelta})` : ""}`;
    const total =
      pulse.currentTotal === null
        ? "n/d"
        : `${pulse.currentTotal}${pulse.totalDelta ? ` (${pulse.totalDelta > 0 ? "+" : ""}${pulse.totalDelta})` : ""}`;
    lines.push(
      `PULSE      run ${running} · tot ${total} · campioni ${pulse.sampleCount} · ${pulse.spanMinutes} min${
        runSpark ? ` · ${runSpark}` : ""
      }${totalSpark ? ` · ${totalSpark}` : ""}`,
    );
  }

  for (const usage of snapshot.usage) {
    for (const window of usage.windows) {
      const reset = window.resetsAt ? ` (reset ${formatReset(window.resetsAt, snapshot.at)})` : "";
      lines.push(`LIMITE     ${usage.id} ${window.label}: ${Math.round(window.usedPercent)}%${reset}`);
    }
  }

  if (live) {
    const alerts = computeAlerts(snapshot, live);
    lines.push("");
    lines.push(`ALLARMI    ${alerts.length === 0 ? "nessuno (sistema nominale)" : alerts.length}`);
    for (const alert of alerts) {
      lines.push(`  [${levelTag(alert.level)}] ${alert.title}${alert.detail ? ` — ${alert.detail}` : ""}`);
    }
  }

  if (snapshot.warnings.length > 0) {
    lines.push("");
    lines.push("WARNING");
    for (const warning of snapshot.warnings) lines.push(`  - ${warning}`);
  }
  return lines.join("\n");
}
