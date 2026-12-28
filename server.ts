// Cockpit — NOC per Cloudroom: snapshot live di sistema, crediti, limiti provider, RPC e CLI.
import { defineRpcContract, type RoomPluginApi } from "@cloudroom-dev/plugin-sdk";
import { z } from "zod";
import {
  buildActivityPulse,
  buildCreditRadar,
  formatReport,
  type CockpitCloud,
  type CockpitHost,
  type CockpitSnapshot,
  type CockpitStorage,
  type CockpitUsage,
  type CockpitVersion,
  type TelemetrySample,
} from "./shared/format";

const versionSchema: z.ZodType<CockpitVersion> = z.object({
  current: z.string().nullable(),
  latest: z.string().nullable(),
  updateAvailable: z.boolean(),
  isDevelopment: z.boolean(),
});

const usageSchema: z.ZodType<CockpitUsage> = z.object({
  id: z.string(),
  status: z.string(),
  windows: z.array(
    z.object({
      label: z.string(),
      usedPercent: z.number(),
      resetsAt: z.string().nullable(),
    }),
  ),
  creditsDetail: z.string().nullable(),
});

const hostSchema: z.ZodType<CockpitHost> = z.object({
  id: z.string(),
  name: z.string(),
  platform: z.string().nullable(),
  status: z.string(),
  lifecycle: z.string(),
  type: z.string(),
  lastSeenAt: z.number().nullable(),
});

const storageSchema: z.ZodType<CockpitStorage> = z.object({
  freeBytes: z.number().nullable(),
  usedBytes: z.number().nullable(),
  low: z.boolean(),
  computerName: z.string().nullable(),
});

const cloudSchema: z.ZodType<CockpitCloud> = z.object({
  ready: z.boolean(),
  signedIn: z.boolean(),
  accountEmail: z.string().nullable(),
  plan: z.string().nullable(),
  credits: z.number().nullable(),
  creditsLimit: z.number().nullable(),
  extraCredits: z.number().nullable(),
  syncState: z.string().nullable(),
  syncIssue: z.string().nullable(),
  macAccessLevel: z.string().nullable(),
});

const telemetrySampleSchema: z.ZodType<TelemetrySample> = z.object({
  at: z.number(),
  credits: z.number().nullable(),
  creditsLimit: z.number().nullable(),
  extraCredits: z.number().nullable(),
  running: z.number().nullable(),
  total: z.number().nullable(),
});

const radarSchema = z.object({
  remaining: z.number().nullable(),
  extraRemaining: z.number().nullable(),
  burnPerHour: z.number().nullable(),
  etaHours: z.number().nullable(),
  trend: z.enum(["burning", "steady", "exhausted", "unknown"]),
  windowMinutes: z.number(),
  sampleCount: z.number(),
  samples: z.array(telemetrySampleSchema),
});

const pulseSchema = z.object({
  sampleCount: z.number(),
  spanMinutes: z.number(),
  runningSeries: z.array(z.number()),
  totalSeries: z.array(z.number()),
  currentRunning: z.number().nullable(),
  currentTotal: z.number().nullable(),
  runningDelta: z.number().nullable(),
  totalDelta: z.number().nullable(),
});

export const snapshotSchema: z.ZodType<CockpitSnapshot> = z.object({
  at: z.number(),
  version: versionSchema,
  usage: z.array(usageSchema),
  hosts: z.array(hostSchema),
  storage: storageSchema,
  cloud: cloudSchema,
  threads: z.object({ total: z.number().nullable(), running: z.number().nullable() }),
  radar: radarSchema,
  pulse: pulseSchema,
  warnings: z.array(z.string()),
});

export const rpcContract = defineRpcContract({
  cockpit_get: {
    input: z.object({ force: z.boolean().optional() }),
    output: snapshotSchema,
  },
});

const SAMPLES_KEY = "telemetry_samples";
const MAX_SAMPLES = 600;
const SAMPLE_MIN_INTERVAL_MS = 15_000;
const SAMPLE_RETENTION_MS = 48 * 3600_000;
const SNAPSHOT_TTL_MS = 20_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shortText(value: string | null | undefined, max = 140): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function attempt<T>(
  label: string,
  warnings: string[],
  fallback: T,
  run: () => Promise<T>,
  ms = 3500,
): Promise<T> {
  try {
    return await withTimeout(run(), ms);
  } catch (error) {
    warnings.push(`${label}: ${shortText(errorMessage(error), 80)}`);
    return fallback;
  }
}

export default async function plugin(room: RoomPluginApi) {
  try {
    await room.storage.kv.delete("events");
  } catch {
    // chiave legacy del vecchio journal: gli eventi ora vivono in Black Box
  }

  let samples: TelemetrySample[] = [];
  try {
    const storedSamples = await room.storage.kv.get<unknown>(SAMPLES_KEY);
    if (Array.isArray(storedSamples)) {
      samples = storedSamples
        .map((item) => telemetrySampleSchema.safeParse(item))
        .filter((result): result is z.ZodSafeParseSuccess<TelemetrySample> => result.success)
        .map((result) => result.data)
        .sort((a, b) => a.at - b.at)
        .slice(-MAX_SAMPLES);
    }
  } catch (error) {
    room.log.warn(`Campioni telemetria non caricati: ${errorMessage(error)}`);
  }

  let samplesPersistChain: Promise<void> = Promise.resolve();
  const persistSamples = () => {
    samplesPersistChain = samplesPersistChain
      .then(() => room.storage.kv.set(SAMPLES_KEY, samples))
      .catch((error: unknown) => {
        room.log.warn(`Campioni telemetria non salvati: ${errorMessage(error)}`);
      });
    return samplesPersistChain;
  };

  let snapshotCache: { at: number; snapshot: CockpitSnapshot } | null = null;

  const collectSnapshot = async (force: boolean): Promise<CockpitSnapshot> => {
    const now = Date.now();
    if (!force && snapshotCache && now - snapshotCache.at < SNAPSHOT_TTL_MS) {
      return snapshotCache.snapshot;
    }

    const warnings: string[] = [];
    const [versionRes, usageRes, storageRes, hostsRes, cloudStatusRes, cloudUsageRes, totalRes, runningRes] =
      await Promise.all([
        attempt("Versione", warnings, null, () => room.sdk.system.version(), 2500),
        attempt("Limiti provider", warnings, null, () => room.sdk.system.usageLimits(), 3500),
        attempt("Spazio disco", warnings, null, () => room.sdk.system.worktreeStorage({ includeUsage: true }), 3500),
        attempt("Host", warnings, null, () => room.sdk.hosts.list(), 2500),
        attempt("Stato Cloud", warnings, null, () => room.sdk.cloudroom.status(), 2500),
        attempt("Crediti Cloud", warnings, null, () => room.sdk.cloudroom.usage(), 3500),
        attempt("Conteggio thread", warnings, null, () => room.sdk.threads.count(), 2000),
        attempt("Thread in esecuzione", warnings, null, () => room.sdk.threads.listRunning(), 2000),
      ]);

    const version: CockpitVersion = versionRes
      ? {
          current: versionRes.currentVersion ?? null,
          latest: versionRes.latestVersion ?? null,
          updateAvailable: Boolean(versionRes.updateAvailable),
          isDevelopment: Boolean(versionRes.isDevelopment),
        }
      : { current: null, latest: null, updateAvailable: false, isDevelopment: false };

    const usage: CockpitUsage[] = [];
    if (usageRes) {
      for (const [id, entry] of Object.entries(usageRes)) {
        if (entry.status === "ok") {
          usage.push({
            id,
            status: entry.status,
            windows: entry.windows.map((window) => ({
              label: window.label,
              usedPercent: window.usedPercent,
              resetsAt: window.resetsAt ?? null,
            })),
            creditsDetail: entry.credits?.detail ?? null,
          });
        } else if (entry.status === "error") {
          usage.push({
            id,
            status: entry.status,
            windows: [],
            creditsDetail: entry.message ?? null,
          });
        } else {
          usage.push({
            id,
            status: entry.status,
            windows: [],
            creditsDetail: null,
          });
        }
      }
      usage.sort((a, b) => a.id.localeCompare(b.id));
    }

    const hosts: CockpitHost[] = (hostsRes ?? []).map((host) => ({
      id: host.id,
      name: host.name,
      platform: host.platform ?? null,
      status: host.status,
      lifecycle: host.lifecycle.phase,
      type: host.type,
      lastSeenAt: host.lastSeenAt ?? null,
    }));

    const storage: CockpitStorage = storageRes
      ? {
          freeBytes: storageRes.freeBytes ?? null,
          usedBytes: storageRes.usedBytes ?? null,
          low: Boolean(storageRes.low),
          computerName: storageRes.computerName ?? null,
        }
      : { freeBytes: null, usedBytes: null, low: false, computerName: null };

    const cloud: CockpitCloud = {
      ready: Boolean(cloudStatusRes?.ready),
      signedIn: Boolean(cloudStatusRes?.account) && !cloudStatusRes?.signedOut,
      accountEmail: cloudStatusRes?.account?.email ?? null,
      plan: cloudUsageRes?.plan ?? null,
      credits: typeof cloudUsageRes?.credits === "number" ? cloudUsageRes.credits : null,
      creditsLimit: typeof cloudUsageRes?.credits_limit === "number" ? cloudUsageRes.credits_limit : null,
      extraCredits: typeof cloudUsageRes?.extra_credits === "number" ? cloudUsageRes.extra_credits : null,
      syncState: cloudStatusRes?.sync?.state ?? null,
      syncIssue: cloudStatusRes?.sync?.issue ?? null,
      macAccessLevel: cloudStatusRes?.macAccessLevel ?? null,
    };

    const collectedAt = Date.now();
    const threads = {
      total: totalRes?.total ?? null,
      running: Array.isArray(runningRes) ? runningRes.length : null,
    };
    const lastSample = samples[samples.length - 1];
    if (!lastSample || collectedAt - lastSample.at >= SAMPLE_MIN_INTERVAL_MS) {
      const cutoff = collectedAt - SAMPLE_RETENTION_MS;
      samples = [
        ...samples,
        {
          at: collectedAt,
          credits: cloud.credits,
          creditsLimit: cloud.creditsLimit,
          extraCredits: cloud.extraCredits,
          running: threads.running,
          total: threads.total,
        },
      ]
        .filter((sample) => sample.at >= cutoff)
        .slice(-MAX_SAMPLES)
        .sort((a, b) => a.at - b.at);
      void persistSamples();
    }
    const radar = buildCreditRadar(samples, cloud, collectedAt);
    const pulse = buildActivityPulse(samples, collectedAt);

    const snapshot: CockpitSnapshot = {
      at: collectedAt,
      version,
      usage,
      hosts,
      storage,
      cloud,
      threads,
      radar,
      pulse,
      warnings,
    };
    snapshotCache = { at: snapshot.at, snapshot };
    return snapshot;
  };

  room.rpc.register(rpcContract, {
    cockpit_get: ({ force }) => collectSnapshot(Boolean(force)),
  });

  const help = [
    "Cockpit — NOC per Cloudroom",
    "",
    "Uso:",
    "  room-cli cockpit status [--json]",
    "",
    "Status: nodo, thread, host, storage, crediti Cloud, Credit Radar, Runtime Pulse, limiti provider e allarmi.",
    "Lo storico eventi è in Black Box: room-cli blackbox status|events|search|export.",
  ].join("\n");

  room.cli.register({
    name: "cockpit",
    summary: "Cockpit NOC: stato live di sistema, host, storage, crediti, radar, limiti provider e allarmi",
    commands: [
      { name: "status", summary: "Stampa il report NOC", usage: "room-cli cockpit status [--json]" },
    ],
    async run(argv) {
      const wantsJson = argv.includes("--json");
      const fail = (message: string) => ({
        exitCode: 1,
        ...(wantsJson
          ? { stdout: JSON.stringify({ ok: false, error: { code: "invalid_value", message } }, null, 2) }
          : {}),
        stderr: `${message}\n`,
      });
      try {
        const [subcommand, ...rest] = argv;
        if (!subcommand || subcommand === "help" || subcommand === "--help" || subcommand === "-h") {
          return { exitCode: 0, stdout: help };
        }
        if (subcommand === "status") {
          for (const token of rest) {
            if (token !== "--json") return fail(`Opzione sconosciuta: ${token}`);
          }
          const snapshot = await collectSnapshot(true);
          return {
            exitCode: 0,
            stdout: wantsJson ? JSON.stringify(snapshot, null, 2) : formatReport(snapshot),
          };
        }
        return fail(`Sottocomando sconosciuto: ${subcommand}. Prova: room-cli cockpit help`);
      } catch (error) {
        return fail(errorMessage(error));
      }
    },
  });

  room.onDispose(() => {
    room.log.info("Cockpit in standby");
  });
}
