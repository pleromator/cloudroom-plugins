// Otto — frontend: floating companion overlay + the Otto studio page.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  definePluginApp,
  experimental_copyToClipboard,
  experimental_saveFile,
  experimental_usePluginId,
  experimental_useSidebarThreads,
  useRealtime,
  useRoomContext,
  useRoomNavigate,
  useRpc,
} from "@cloudroom-dev/plugin-sdk/app";
import type { MascotBubble, MascotConfig, rpcContract } from "./server";
import {
  MOOD_IDS,
  MOOD_LABELS,
  MOOD_OVERRIDE_IDS,
  PALETTES,
  PALETTE_IDS,
  generateOttoSvg,
  normalizeMood,
  normalizeSeed,
  type Mood,
  type PaletteId,
} from "./shared/otto";
import { pickQuip } from "./shared/quips";

const MOOD_TONE: Record<Mood, string> = {
  idle: "#94a3b8",
  working: "#3b82f6",
  waiting: "#f59e0b",
  happy: "#22c55e",
  error: "#ef4444",
};

function useMascotConfig() {
  const rpc = useRpc<typeof rpcContract>();
  const [config, setConfig] = useState<MascotConfig | null>(null);
  const [bubble, setBubble] = useState<MascotBubble | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    rpc
      .call("mascot_get")
      .then((res) => {
        setConfig(res.config);
        setBubble(res.bubble);
        setError(null);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [rpc]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useRealtime("mascot:changed", (payload) => {
    setConfig(payload as MascotConfig);
  });

  useRealtime("mascot:bubble", (payload) => {
    setBubble(payload as MascotBubble);
  });

  const save = useCallback(
    async (patch: Partial<MascotConfig>) => {
      setConfig((prev) => (prev ? { ...prev, ...patch } : prev));
      try {
        const next = await rpc.call("mascot_set", patch);
        setConfig(next);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        refresh();
      }
    },
    [rpc, refresh],
  );

  return { config, bubble, save, error };
}

function useLiveSummary() {
  const state = experimental_useSidebarThreads();
  const { threadId } = useRoomContext();

  return useMemo(() => {
    const threads = state.threads.filter((thread) => !thread.isHidden);
    const waitingThreads = threads.filter((thread) => thread.hasPendingInteraction);
    const workingThreads = threads.filter(
      (thread) =>
        !thread.hasPendingInteraction &&
        (thread.status === "active" ||
          thread.status === "starting" ||
          thread.status === "stopping" ||
          thread.status === "pending"),
    );
    const errorThreads = threads.filter(
      (thread) => thread.status === "error" || thread.indicator === "unread-error",
    );
    const doneThreads = threads.filter((thread) => thread.indicator === "unread-success");

    let mood: Mood = "idle";
    if (waitingThreads.length > 0) mood = "waiting";
    else if (errorThreads.length > 0) mood = "error";
    else if (workingThreads.length > 0) mood = "working";
    else if (doneThreads.length > 0) mood = "happy";

    const current = threadId ? (threads.find((thread) => thread.id === threadId) ?? null) : null;

    return {
      mood,
      working: workingThreads.length,
      waiting: waitingThreads.length,
      errors: errorThreads.length,
      done: doneThreads.length,
      current,
    };
  }, [state.threads, threadId]);
}

function statusSummary(live: ReturnType<typeof useLiveSummary>): string {
  if (live.waiting > 0) return `${live.waiting} thread in attesa di te`;
  if (live.errors > 0) return `${live.errors} thread con errori`;
  if (live.working > 0) return `${live.working} thread al lavoro`;
  if (live.done > 0) return `${live.done} thread conclusi`;
  return "Nessun thread al lavoro";
}

function OttoOverlay() {
  const { config, bubble, save } = useMascotConfig();
  const live = useLiveSummary();
  const navigate = useRoomNavigate();
  const pluginId = experimental_usePluginId();
  const [cardOpen, setCardOpen] = useState(false);
  const [activeBubble, setActiveBubble] = useState<MascotBubble | null>(null);
  const [quip, setQuip] = useState<{ text: string; mood: Mood; at: number } | null>(null);
  const [position, setPosition] = useState<{ right: number; bottom: number } | null>(null);
  const lastMoodRef = useRef<Mood | null>(null);
  const quipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startRight: number;
    startBottom: number;
    moved: boolean;
  } | null>(null);
  const draggedRef = useRef(false);

  const displayMood: Mood = activeBubble
    ? activeBubble.mood
    : config && config.moodOverride !== "auto"
      ? normalizeMood(config.moodOverride)
      : live.mood;

  const svg = useMemo(
    () =>
      generateOttoSvg({
        seed: config?.seed ?? "otto",
        palette: config?.palette ?? "amber",
        mood: displayMood,
        animated: true,
        size: "100%",
        uid: "overlay",
      }),
    [config?.seed, config?.palette, displayMood],
  );

  const clampPosition = useCallback((right: number, bottom: number) => {
    const maxRight = Math.max(4, window.innerWidth - 102);
    const maxBottom = Math.max(4, window.innerHeight - 102);
    return {
      right: Math.min(Math.max(right, 4), maxRight),
      bottom: Math.min(Math.max(bottom, 4), maxBottom),
    };
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(`otto-position-${pluginId}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { right?: unknown; bottom?: unknown };
      if (typeof parsed.right === "number" && typeof parsed.bottom === "number") {
        setPosition(clampPosition(parsed.right, parsed.bottom));
      }
    } catch {
      // Ignore malformed stored positions.
    }
  }, [pluginId, clampPosition]);

  useEffect(() => {
    if (!position) return;
    try {
      window.localStorage.setItem(`otto-position-${pluginId}`, JSON.stringify(position));
    } catch {
      // Storage can be unavailable; dragging still works for this session.
    }
  }, [position, pluginId]);

  useEffect(() => {
    const onResize = () => {
      setPosition((previous) => (previous ? clampPosition(previous.right, previous.bottom) : previous));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampPosition]);

  const showQuip = useCallback((text: string, mood: Mood, duration: number) => {
    setQuip({ text, mood, at: Date.now() });
    if (quipTimer.current) clearTimeout(quipTimer.current);
    quipTimer.current = setTimeout(() => setQuip(null), duration);
  }, []);

  useEffect(
    () => () => {
      if (quipTimer.current) clearTimeout(quipTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!bubble) return;
    const age = Date.now() - bubble.at;
    if (age > 15000) return;
    setActiveBubble(bubble);
    const remaining = Math.max(1500, 10000 - age);
    const timer = setTimeout(() => {
      setActiveBubble((current) => (current?.id === bubble.id ? null : current));
    }, remaining);
    return () => clearTimeout(timer);
  }, [bubble]);

  useEffect(() => {
    const previous = lastMoodRef.current;
    lastMoodRef.current = live.mood;
    if (previous === null || previous === live.mood) return;
    if (!config?.enabled || !config.quips) {
      setQuip(null);
      return;
    }
    if (live.mood === "idle") {
      setQuip(null);
      return;
    }
    showQuip(pickQuip(live.mood, config.seed, Math.floor(Date.now() / 1000) % 7), live.mood, 7000);
  }, [live.mood, config?.enabled, config?.quips, config?.seed, showQuip]);

  useEffect(() => {
    if (!cardOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setCardOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCardOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [cardOpen]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const current = position ?? { right: 16, bottom: 16 };
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startRight: current.right,
      startBottom: current.bottom,
      moved: false,
    };
    draggedRef.current = false;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    draggedRef.current = true;
    setPosition(clampPosition(drag.startRight - dx, drag.startBottom - dy));
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragStateRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  };

  if (!config || !config.enabled) return null;

  const bubbleText = activeBubble?.text ?? (!cardOpen && config.quips ? (quip?.text ?? null) : null);
  const palette = PALETTES[config.palette];
  const cyber = palette.fx === "cyber";
  const pixel = palette.fx === "pixel";
  const digital = cyber || pixel;
  const glow = palette.glow ?? palette.ink;
  const widgetFilter = digital
    ? `drop-shadow(0 0 ${pixel ? 7 : 10}px ${glow}99) drop-shadow(0 8px 16px rgba(0,0,0,.35))`
    : "drop-shadow(0 8px 16px rgba(0,0,0,.18))";

  return (
    <div
      ref={rootRef}
      style={{
        position: "fixed",
        right: position?.right ?? 16,
        bottom: position?.bottom ?? 16,
        zIndex: 60,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 8,
        pointerEvents: "none",
      }}
    >
      {bubbleText ? (
        <div
          role="status"
          className={`flex max-w-[260px] items-start gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-xs leading-snug text-card-foreground shadow-lg ${
            digital ? "font-mono" : ""
          }`}
          style={{
            pointerEvents: "auto",
            background: pixel ? palette.cloudShade : undefined,
            borderRadius: pixel ? 4 : undefined,
            borderColor: digital ? `${glow}${pixel ? "cc" : "88"}` : undefined,
            color: pixel ? palette.ink : undefined,
            boxShadow: digital ? `0 0 22px ${glow}38, 0 12px 30px rgba(0,0,0,.35)` : undefined,
          }}
        >
          <span
            aria-hidden="true"
            className="mt-1.5 size-2 shrink-0 rounded-full"
            style={{ background: MOOD_TONE[displayMood], boxShadow: digital ? `0 0 8px ${glow}` : undefined }}
          />
          <span className="break-words">{bubbleText}</span>
        </div>
      ) : null}

      {cardOpen ? (
        <div
          className="w-[272px] rounded-2xl border border-border bg-card p-4 text-sm text-card-foreground shadow-xl"
          style={{
            pointerEvents: "auto",
            background: pixel ? palette.cloudShade : undefined,
            borderRadius: pixel ? 4 : undefined,
            borderColor: digital ? `${glow}${pixel ? "aa" : "77"}` : undefined,
            color: pixel ? palette.ink : undefined,
            boxShadow: digital ? `0 0 32px ${glow}2e, 0 18px 40px rgba(0,0,0,.4)` : undefined,
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p
                className={
                  digital
                    ? "font-mono text-base font-bold uppercase leading-none tracking-[0.22em] text-foreground"
                    : "text-base font-semibold leading-none text-foreground"
                }
                style={pixel ? { color: palette.ink } : undefined}
              >
                Otto
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ background: MOOD_TONE[displayMood] }}
                />
                {MOOD_LABELS[displayMood]}
              </p>
            </div>
            <button
              type="button"
              aria-label="Chiudi"
              onClick={() => setCardOpen(false)}
              className="-mr-1 -mt-1 grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              ×
            </button>
          </div>
          <p className={`mt-3 text-xs text-muted-foreground ${digital ? "font-mono" : ""}`}>{statusSummary(live)}</p>
          {live.current ? (
            <p className="mt-1 truncate text-xs text-muted-foreground">
              Thread: <span className="text-foreground">{live.current.displayTitle}</span>
            </p>
          ) : null}
          {activeBubble ? (
            <p className="mt-3 border-l-2 pl-2.5 text-xs italic text-foreground" style={{ borderColor: palette.body }}>
              “{activeBubble.text}”
            </p>
          ) : null}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCardOpen(false);
                navigate.toPluginPanel("otto");
              }}
              className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              style={pixel ? { background: palette.body, color: palette.cloudShade } : undefined}
            >
              Apri studio
            </button>
            <button
              type="button"
              onClick={() => {
                setCardOpen(false);
                void save({ enabled: false });
              }}
              className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground"
              style={digital ? { borderColor: `${glow}55` } : undefined}
            >
              Nascondi Otto
            </button>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        aria-label={`Otto, ${MOOD_LABELS[displayMood]}. Apri il compagno.`}
        title="Otto — trascinami"
        onClick={() => {
          if (draggedRef.current) {
            draggedRef.current = false;
            return;
          }
          setCardOpen((open) => !open);
        }}
        onMouseEnter={() => {
          if (config.quips && !activeBubble && !cardOpen && !quip) {
            showQuip(pickQuip(displayMood, config.seed, 97), displayMood, 4500);
          }
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className="grid size-[86px] touch-none select-none place-items-center rounded-full border-0 bg-transparent p-0 transition-transform duration-150 hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing"
        style={{
          pointerEvents: "auto",
          cursor: "grab",
          filter: widgetFilter,
        }}
      >
        <span
          aria-hidden="true"
          className="block size-[86px]"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </button>
    </div>
  );
}

function fileSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug.length > 0 ? slug : "otto";
}

function randomSeed(): string {
  const words = ["polpo", "nuvola", "inchiostro", "braccio", "commit", "terminale", "onda", "conchiglia"];
  const word = words[Math.floor(Math.random() * words.length)] ?? "otto";
  const number = Math.floor(100 + Math.random() * 900);
  return `${word}-${number}`;
}

function renderPng(svg: string, size: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Canvas non disponibile"));
          return;
        }
        context.drawImage(image, 0, 0, size, size);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (blob) resolve(blob);
          else reject(new Error("PNG non creato"));
        }, "image/png");
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("SVG non caricato"));
    };
    image.src = url;
  });
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-background px-3 py-2.5 text-left transition-colors hover:bg-secondary/60"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <span
        aria-hidden="true"
        className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
        style={{ background: checked ? "var(--primary)" : "color-mix(in oklab, var(--muted-foreground) 35%, transparent)" }}
      >
        <span
          className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform"
          style={{ transform: checked ? "translateX(16px)" : "translateX(0)" }}
        />
      </span>
    </button>
  );
}

function StudioPage() {
  const { config, save, error } = useMascotConfig();
  const live = useLiveSummary();
  const [seedDraft, setSeedDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (config) setSeedDraft(config.seed);
  }, [config?.seed]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 3500);
    return () => clearTimeout(timer);
  }, [status]);

  const previewMood: Mood = config
    ? config.moodOverride === "auto"
      ? live.mood
      : normalizeMood(config.moodOverride)
    : "idle";

  const svg = useMemo(
    () =>
      generateOttoSvg({
        seed: config?.seed ?? "otto",
        palette: config?.palette ?? "amber",
        mood: previewMood,
        animated: true,
        size: "100%",
        uid: "studio",
      }),
    [config?.seed, config?.palette, previewMood],
  );

  if (!config) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Sto svegliando Otto…
      </div>
    );
  }

  const palette = PALETTES[config.palette];
  const cyber = palette.fx === "cyber";
  const pixel = palette.fx === "pixel";
  const digital = cyber || pixel;
  const glow = palette.glow ?? palette.ink;
  const previewBackground = cyber
    ? `linear-gradient(${glow}22 1px, transparent 1px), linear-gradient(90deg, ${glow}22 1px, transparent 1px), radial-gradient(circle at 50% 42%, #101a35 0%, #050816 68%, #020617 100%)`
    : pixel
      ? `linear-gradient(${glow}1a 1px, transparent 1px), linear-gradient(90deg, ${glow}1a 1px, transparent 1px), radial-gradient(circle at 50% 44%, #15160c 0%, ${palette.cloudShade} 72%)`
      : `radial-gradient(circle at 50% 42%, ${palette.cloud} 0%, ${palette.cloudShade} 58%, ${palette.body}33 100%)`;
  const exportSvg = (animated: boolean, size: number) =>
    generateOttoSvg({
      seed: config.seed,
      palette: config.palette,
      mood: previewMood,
      animated,
      size,
    });

  const commitSeed = () => {
    const next = normalizeSeed(seedDraft);
    setSeedDraft(next);
    if (next !== config.seed) void save({ seed: next });
  };

  const copySvg = async () => {
    const copiedOk = await experimental_copyToClipboard({ text: exportSvg(false, 512) });
    setStatus(copiedOk ? "SVG copiato negli appunti" : "Copia non riuscita");
  };

  const downloadSvg = async () => {
    const result = await experimental_saveFile({
      fileName: `otto-${fileSlug(config.seed)}-${previewMood}.svg`,
      blob: new Blob([exportSvg(true, 512)], { type: "image/svg+xml;charset=utf-8" }),
    });
    setStatus(result === "started" ? "SVG salvato" : "Download non riuscito");
  };

  const downloadPng = async () => {
    try {
      setStatus("Creo il PNG…");
      const blob = await renderPng(exportSvg(false, 1024), 1024);
      const result = await experimental_saveFile({
        fileName: `otto-${fileSlug(config.seed)}-${previewMood}.png`,
        blob,
      });
      setStatus(result === "started" ? "PNG salvato (1024px)" : "Download non riuscito");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "PNG non riuscito");
    }
  };

  const pillClass = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
      active
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground"
    }`;

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-4 md:px-6">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p
              className="mb-1 font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground"
              style={pixel ? { color: palette.bodyShade } : undefined}
            >
              {pixel ? "// terminal ambra · online" : cyber ? "// cloud-node 08 · online" : "// companion"}
            </p>
            <h1
              className={
                digital
                  ? "font-mono text-2xl font-bold uppercase tracking-[0.24em] text-foreground"
                  : "text-xl font-semibold tracking-tight text-foreground"
              }
              style={pixel ? { color: palette.ink } : undefined}
            >
              Otto
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {pixel
                ? "Polpo-nuvola 3.0 — pixel, otto braccia, un solo obiettivo."
                : cyber
                  ? "Polpo-nuvola 2.0 — otto braccia, un solo obiettivo."
                  : "Il polpo-nuvola che vive nel tuo Cloudroom. Otto braccia, un solo obiettivo."}
            </p>
          </div>
          <span
            className={`flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground ${
              digital ? "font-mono uppercase tracking-wider" : ""
            }`}
            style={
              digital
                ? { borderColor: `${glow}66`, boxShadow: `0 0 16px ${glow}22`, color: pixel ? palette.ink : undefined }
                : undefined
            }
          >
            <span
              aria-hidden="true"
              className="size-2 rounded-full"
              style={{ background: MOOD_TONE[previewMood], boxShadow: digital ? `0 0 8px ${glow}` : undefined }}
            />
            {config.moodOverride === "auto" ? "Live: " : ""}
            {MOOD_LABELS[previewMood]}
          </span>
        </header>

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_340px]">
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 md:p-6">
            <div
              className="relative overflow-hidden rounded-xl border border-border"
              style={{
                background: previewBackground,
                backgroundSize: digital ? "24px 24px, 24px 24px, 100% 100%" : undefined,
                borderColor: digital ? `${glow}${pixel ? "77" : "66"}` : undefined,
                boxShadow: digital ? `inset 0 0 40px ${glow}1f` : undefined,
              }}
            >
              <div
                className="mx-auto aspect-square w-full max-w-[360px] p-6"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
            <div
              className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-muted-foreground"
              style={
                cyber
                  ? { background: "#050816", borderColor: `${glow}55`, color: "#a5f3fc" }
                  : pixel
                    ? { background: palette.cloud, borderColor: `${glow}66`, color: palette.ink, borderRadius: 4 }
                    : undefined
              }
            >
              <span
                aria-hidden="true"
                className="mt-1.5 size-1.5 shrink-0 rounded-full"
                style={{ background: MOOD_TONE[previewMood] }}
              />
              <p className={digital ? "font-mono text-xs" : "italic"}>
                {digital ? `> ${pickQuip(previewMood, config.seed)}` : `“${pickQuip(previewMood, config.seed)}”`}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copySvg()}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                Copia SVG
              </button>
              <button
                type="button"
                onClick={() => void downloadSvg()}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                Scarica SVG
              </button>
              <button
                type="button"
                onClick={() => void downloadPng()}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                Scarica PNG
              </button>
            </div>
            {status ? (
              <p role="status" className="mt-2 text-xs text-muted-foreground">
                {status}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </section>

          <aside className="min-w-0 space-y-4">
            <div className="rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-medium text-foreground">Umore</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Auto segue i thread: lavora, aspetta te, esulta o si lamenta.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {MOOD_OVERRIDE_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={config.moodOverride === id}
                    onClick={() => void save({ moodOverride: id })}
                    className={pillClass(config.moodOverride === id)}
                  >
                    {id === "auto" ? "Auto" : MOOD_LABELS[id]}
                  </button>
                ))}
              </div>
              {config.moodOverride === "auto" ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Ora: {MOOD_LABELS[live.mood]} — {statusSummary(live).toLowerCase()}.
                </p>
              ) : null}
            </div>

            <div className="rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-medium text-foreground">Palette</h2>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {PALETTE_IDS.map((id: PaletteId) => {
                  const item = PALETTES[id];
                  const active = config.palette === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => void save({ palette: id })}
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? "border-primary bg-secondary text-foreground"
                          : "border-border text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                      }`}
                      style={
                        active && (item.fx === "cyber" || item.fx === "pixel")
                          ? { borderColor: item.glow ?? item.ink, boxShadow: `0 0 14px ${item.glow ?? item.ink}33` }
                          : undefined
                      }
                    >
                      <span className="flex shrink-0 gap-0.5">
                        {[item.ink, item.cloud, item.body, item.accent].map((color) => (
                          <span
                            key={color}
                            className="size-3.5 rounded-full border border-black/10"
                            style={{ background: color }}
                          />
                        ))}
                      </span>
                      <span className="truncate font-medium">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-medium text-foreground">Forma</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Il seed cambia nuvolette, braccia, occhi e accessorio. Stesso seed, stesso Otto.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <input
                  value={seedDraft}
                  onChange={(event) => setSeedDraft(event.target.value)}
                  onBlur={commitSeed}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitSeed();
                    }
                  }}
                  maxLength={64}
                  aria-label="Seed della forma"
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={commitSeed}
                  className="shrink-0 rounded-lg border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                >
                  Genera
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = randomSeed();
                    setSeedDraft(next);
                    void save({ seed: next });
                  }}
                  className="shrink-0 rounded-lg border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                >
                  Dado
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-medium text-foreground">Comportamento</h2>
              <Toggle
                checked={config.enabled}
                onChange={(next) => void save({ enabled: next })}
                label="Compagno fluttuante"
                hint="Otto resta in un angolo dell'app."
              />
              <Toggle
                checked={config.quips}
                onChange={(next) => void save({ quips: next })}
                label="Battute automatiche"
                hint="Commenta i cambi di stato dei thread."
              />
            </div>

            <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
              Da terminale: <code className="font-mono">room-cli mascot show</code>,{" "}
              <code className="font-mono">export --out otto.svg</code>,{" "}
              <code className="font-mono">say "Fatto."</code>.
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "otto",
    title: "Otto",
    icon: "Bot",
    path: "otto",
    component: StudioPage,
  });
  app.slots.experimental_appOverlay({
    id: "otto-companion",
    component: OttoOverlay,
  });
});
