// Otto — backend: config, RPC, realtime bubbles, CLI, and the mascot_say tool.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineRpcContract, type RoomPluginApi } from "@cloudroom-dev/plugin-sdk";
import { z } from "zod";
import {
  MOOD_IDS,
  MOOD_LABELS,
  MOOD_OVERRIDE_IDS,
  PALETTE_IDS,
  PALETTES,
  generateOttoSvg,
  normalizeMood,
  normalizeMoodOverride,
  normalizePalette,
  normalizeSeed,
  type Mood,
  type MoodOverride,
  type PaletteId,
} from "./shared/otto";
import { pickQuip } from "./shared/quips";

export const configSchema = z.object({
  enabled: z.boolean(),
  palette: z.enum(PALETTE_IDS),
  seed: z.string(),
  moodOverride: z.enum(MOOD_OVERRIDE_IDS),
  quips: z.boolean(),
});
export type MascotConfig = z.infer<typeof configSchema>;

export const bubbleSchema = z.object({
  id: z.string(),
  text: z.string(),
  mood: z.enum(MOOD_IDS),
  threadId: z.string().nullable(),
  at: z.number(),
});
export type MascotBubble = z.infer<typeof bubbleSchema>;

const configPatchSchema = z.object({
  enabled: z.boolean().optional(),
  palette: z.enum(PALETTE_IDS).optional(),
  seed: z.string().trim().min(1).max(64).optional(),
  moodOverride: z.enum(MOOD_OVERRIDE_IDS).optional(),
  quips: z.boolean().optional(),
});

export const rpcContract = defineRpcContract({
  mascot_get: {
    input: z.null(),
    output: z.object({ config: configSchema, bubble: bubbleSchema.nullable() }),
  },
  mascot_set: {
    input: configPatchSchema,
    output: configSchema,
  },
});

type RawValues = { enabled?: unknown; palette?: unknown; seed?: unknown; moodOverride?: unknown; quips?: unknown };

function configFromValues(values: RawValues): MascotConfig {
  return {
    enabled: values.enabled !== false,
    palette: normalizePalette(values.palette),
    seed: normalizeSeed(values.seed),
    moodOverride: normalizeMoodOverride(values.moodOverride),
    quips: values.quips !== false,
  };
}

const BUBBLE_KEY = "bubble";
const CONFIG_CHANNEL = "mascot:changed";
const BUBBLE_CHANNEL = "mascot:bubble";

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 140);
}

function parsePaletteArg(raw: string): PaletteId {
  if ((PALETTE_IDS as readonly string[]).includes(raw)) return raw as PaletteId;
  throw new Error(`Palette sconosciuta: "${raw}". Valori: ${PALETTE_IDS.join(", ")}`);
}

function parseMoodArg(raw: string): Mood {
  if ((MOOD_IDS as readonly string[]).includes(raw)) return raw as Mood;
  throw new Error(`Umore sconosciuto: "${raw}". Valori: ${MOOD_IDS.join(", ")}`);
}

function parseMoodOverrideArg(raw: string): MoodOverride {
  if ((MOOD_OVERRIDE_IDS as readonly string[]).includes(raw)) return raw as MoodOverride;
  throw new Error(`Umore sconosciuto: "${raw}". Valori: ${MOOD_OVERRIDE_IDS.join(", ")}`);
}

interface ParsedArgs {
  flags: Set<string>;
  values: Map<string, string>;
  positionals: string[];
}

class CliError extends Error {}

function parseArgs(argv: string[], valueOptions: readonly string[], flagOptions: readonly string[]): ParsedArgs {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const positionals: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (token === "--") {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (token.startsWith("--")) {
      const equals = token.indexOf("=");
      const name = equals === -1 ? token.slice(2) : token.slice(2, equals);
      if (flagOptions.includes(name)) {
        flags.add(name);
        continue;
      }
      if (valueOptions.includes(name)) {
        const value = equals === -1 ? argv[index + 1] : token.slice(equals + 1);
        if (value === undefined) throw new CliError(`--${name} richiede un valore`);
        values.set(name, value);
        if (equals === -1) index += 1;
        continue;
      }
      throw new CliError(`Opzione sconosciuta: --${name}`);
    }
    if (token.startsWith("-") && token.length > 1) throw new CliError(`Opzione sconosciuta: ${token}`);
    positionals.push(token);
  }
  return { flags, values, positionals };
}

export default async function plugin(room: RoomPluginApi) {
  room.log.info("Otto si è svegliato");

  const settings = room.settings.define({
    enabled: {
      type: "boolean",
      label: "Mostra Otto",
      description: "Il compagno fluttuante appare nell'app.",
      default: true,
    },
    palette: {
      type: "select",
      label: "Palette",
      description: "Colori di Otto.",
      options: [...PALETTE_IDS],
      experimental_optionLabels: Object.fromEntries(PALETTE_IDS.map((id) => [id, PALETTES[id].label])),
      default: "amber",
    },
    seed: {
      type: "string",
      label: "Seed",
      description: "Seme della forma: stesso seed, stesso Otto.",
      default: "otto",
    },
    moodOverride: {
      type: "select",
      label: "Umore",
      description: "Auto segue i thread; altrimenti forza un'espressione.",
      options: [...MOOD_OVERRIDE_IDS],
      experimental_optionLabels: {
        auto: "Auto (live)",
        idle: "A riposo",
        working: "Al lavoro",
        waiting: "In attesa",
        happy: "Contento",
        error: "Stizzito",
      },
      default: "auto",
    },
    quips: {
      type: "boolean",
      label: "Battute automatiche",
      description: "Otto commenta i cambi di stato dei thread.",
      default: true,
    },
  });

  const getConfig = async (): Promise<MascotConfig> => configFromValues(await settings.get());

  const applyConfig = async (patch: Partial<MascotConfig>): Promise<MascotConfig> => {
    const next = await settings.experimental_set(patch);
    return configFromValues(next);
  };

  settings.onChange((next) => {
    room.realtime.publish(CONFIG_CHANNEL, configFromValues(next));
  });

  const readBubble = async (): Promise<MascotBubble | null> => {
    const raw = await room.storage.kv.get<MascotBubble>(BUBBLE_KEY);
    if (raw === undefined) return null;
    const parsed = bubbleSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  };

  const say = async (text: string, mood: Mood, threadId: string | null): Promise<MascotBubble> => {
    const clean = cleanText(text);
    if (clean.length === 0) throw new Error("Otto non ha niente da dire: testo vuoto.");
    const bubble: MascotBubble = {
      id: randomUUID().slice(0, 8),
      text: clean,
      mood,
      threadId,
      at: Date.now(),
    };
    await room.storage.kv.set(BUBBLE_KEY, bubble);
    room.realtime.publish(BUBBLE_CHANNEL, bubble);
    return bubble;
  };

  room.rpc.register(rpcContract, {
    mascot_get: async () => ({ config: await getConfig(), bubble: await readBubble() }),
    mascot_set: (patch) => applyConfig(patch),
  });

  // Let agents hand Otto a line for the companion bubble.
  room.agents.registerTool({
    name: "mascot_say",
    description:
      "Make Otto, the Cloudroom cloud-octopus companion, say one short line in his speech bubble. Use sparingly for a notable win, a blocker, or a light joke.",
    instructions:
      "Use mascot_say sparingly: one short line (max 140 chars) in the user's language when something notable happens. Otto's voice is terse, direct, a little dry. Never narrate routine steps.",
    presentation: {
      label: { pending: "Otto sta scrivendo", completed: "Otto ha parlato" },
    },
    parameters: z.object({
      text: z.string().trim().min(1).max(140),
      mood: z.enum(MOOD_IDS).optional(),
    }),
    async execute({ text, mood }, ctx) {
      const bubble = await say(text, normalizeMood(mood ?? "happy"), ctx.threadId);
      return `Otto dice: "${bubble.text}"`;
    },
  });

  room.agents.configure(() => ({
    tools: ["mascot_say"],
    skills: ["otto"],
    instructions:
      "Otto, the cloud-octopus companion, lives in this Cloudroom. Use mascot_say sparingly for one short, dry line in the user's language when something notable happens (task done, blocker, small joke).",
  }));

  const help = [
    "Otto — il polpo-nuvola di Cloudroom",
    "",
    "Uso:",
    "  room-cli mascot show [--svg] [--json]",
    "  room-cli mascot export [--out PATH] [--seed TEXT] [--palette ID] [--mood MOOD] [--static]",
    "  room-cli mascot say <testo...> [--mood MOOD] [--json]",
    "  room-cli mascot mood [auto|idle|working|waiting|happy|error]",
    "  room-cli mascot palette [amber|cyber|cloud|ink|sunset|matrix|mono]",
    "  room-cli mascot seed [TESTO]",
    "",
    "Palette: amber, cyber, cloud, ink, sunset, matrix, mono",
    "Umore: auto, idle, working, waiting, happy, error",
  ].join("\n");

  const jsonResult = (argv: string[], payload: unknown, text: string) => ({
    exitCode: 0,
    stdout: argv.includes("--json") ? JSON.stringify(payload, null, 2) : text,
  });

  room.cli.register({
    name: "mascot",
    summary: "Otto, il polpo-nuvola di Cloudroom",
    commands: [
      { name: "show", summary: "Mostra stato e configurazione di Otto", usage: "room-cli mascot show [--svg] [--json]" },
      {
        name: "export",
        summary: "Esporta Otto in SVG",
        usage: "room-cli mascot export [--out PATH] [--seed TEXT] [--palette ID] [--mood MOOD] [--static]",
      },
      { name: "say", summary: "Fai dire qualcosa a Otto nel fumetto", usage: "room-cli mascot say <testo...> [--mood MOOD] [--json]" },
      { name: "mood", summary: "Leggi o imposta l'umore", usage: "room-cli mascot mood [auto|idle|working|waiting|happy|error]" },
      { name: "palette", summary: "Leggi o imposta la palette", usage: "room-cli mascot palette [amber|cyber|cloud|ink|sunset|matrix|mono]" },
      { name: "seed", summary: "Leggi o imposta il seed della forma", usage: "room-cli mascot seed [TESTO]" },
    ],
    async run(argv, ctx) {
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

        if (subcommand === "show") {
          const args = parseArgs(rest, [], ["svg", "json"]);
          const config = await getConfig();
          const bubble = await readBubble();
          const mood: Mood = config.moodOverride === "auto" ? "idle" : normalizeMood(config.moodOverride);
          if (args.flags.has("svg")) {
            return {
              exitCode: 0,
              stdout: generateOttoSvg({
                seed: config.seed,
                palette: config.palette,
                mood,
                animated: !args.flags.has("static"),
                size: 512,
              }),
            };
          }
          if (args.flags.has("json")) {
            return jsonResult(
              ["--json"],
              { config, bubble, mood, quip: pickQuip(mood, config.seed) },
              "",
            );
          }
          const moodLine =
            config.moodOverride === "auto" ? "auto (segue i thread)" : `${config.moodOverride} (${MOOD_LABELS[mood]})`;
          const lines = [
            "Otto — polpo-nuvola di Cloudroom",
            `Compagno: ${config.enabled ? "visibile" : "nascosto"}`,
            `Palette: ${config.palette} (${PALETTES[config.palette].label})`,
            `Seed: ${config.seed}`,
            `Umore: ${moodLine}`,
            `Battute: ${config.quips ? "attive" : "spente"}`,
            `Bolla: ${bubble ? `"${bubble.text}"` : "nessuna"}`,
            `Otto: ${pickQuip(mood, config.seed)}`,
          ];
          return { exitCode: 0, stdout: lines.join("\n") };
        }

        if (subcommand === "export") {
          const args = parseArgs(rest, ["out", "seed", "palette", "mood"], ["static", "json"]);
          const config = await getConfig();
          const seed = args.values.has("seed") ? normalizeSeed(args.values.get("seed")) : config.seed;
          const palette = args.values.has("palette")
            ? parsePaletteArg(args.values.get("palette") ?? "")
            : config.palette;
          const mood = args.values.has("mood")
            ? parseMoodArg(args.values.get("mood") ?? "")
            : config.moodOverride === "auto"
              ? "idle"
              : normalizeMood(config.moodOverride);
          const svg = generateOttoSvg({
            seed,
            palette,
            mood,
            animated: !args.flags.has("static"),
            size: 512,
          });
          const out = args.values.get("out") ?? "otto.svg";
          if (out === "-") return { exitCode: 0, stdout: svg };
          const target = resolve(ctx.cwd ?? process.cwd(), out);
          await writeFile(target, svg, "utf8");
          return jsonResult(
            args.flags.has("json") ? ["--json"] : [],
            { path: target, seed, palette, mood, bytes: Buffer.byteLength(svg) },
            `Otto esportato in ${target} (${seed}, ${palette}, ${mood})`,
          );
        }

        if (subcommand === "say") {
          const args = parseArgs(rest, ["mood"], ["json"]);
          const text = args.positionals.join(" ").trim();
          if (!text) throw new CliError("Uso: room-cli mascot say <testo...>");
          const mood = args.values.has("mood") ? parseMoodArg(args.values.get("mood") ?? "") : "happy";
          const bubble = await say(text, mood, ctx.threadId ?? null);
          return jsonResult(args.flags.has("json") ? ["--json"] : [], bubble, `Otto: "${bubble.text}"`);
        }

        if (subcommand === "mood") {
          const args = parseArgs(rest, [], ["json"]);
          if (args.positionals.length === 0) {
            const config = await getConfig();
            return jsonResult(
              args.flags.has("json") ? ["--json"] : [],
              config,
              `Umore: ${config.moodOverride}`,
            );
          }
          const value = parseMoodOverrideArg(args.positionals[0] ?? "");
          const config = await applyConfig({ moodOverride: value });
          return jsonResult(args.flags.has("json") ? ["--json"] : [], config, `Umore impostato: ${value}`);
        }

        if (subcommand === "palette") {
          const args = parseArgs(rest, [], ["json"]);
          if (args.positionals.length === 0) {
            const config = await getConfig();
            return jsonResult(
              args.flags.has("json") ? ["--json"] : [],
              config,
              `Palette: ${config.palette}`,
            );
          }
          const value = parsePaletteArg(args.positionals[0] ?? "");
          const config = await applyConfig({ palette: value });
          return jsonResult(
            args.flags.has("json") ? ["--json"] : [],
            config,
            `Palette impostata: ${value} (${PALETTES[value].label})`,
          );
        }

        if (subcommand === "seed") {
          const args = parseArgs(rest, [], ["json"]);
          if (args.positionals.length === 0) {
            const config = await getConfig();
            return jsonResult(args.flags.has("json") ? ["--json"] : [], config, `Seed: ${config.seed}`);
          }
          const value = normalizeSeed(args.positionals.join(" "));
          const config = await applyConfig({ seed: value });
          return jsonResult(args.flags.has("json") ? ["--json"] : [], config, `Seed impostato: ${value}`);
        }

        throw new CliError(`Comando sconosciuto: ${subcommand}\n\n${help}`);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
    },
  });

  room.onDispose(() => {
    room.log.info("Otto va a dormire");
  });
}
