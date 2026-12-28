// Cockpit — NOC per Cloudroom: pannello laterale in stile terminale ambra.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  definePluginApp,
  experimental_copyToClipboard,
  experimental_saveFile,
  experimental_useSidebarThreads,
  useRoomNavigate,
  useRpc,
} from "@cloudroom-dev/plugin-sdk/app";
import type { PluginSidebarThread } from "@cloudroom-dev/plugin-sdk/app";
import type { rpcContract } from "./server";
import {
  computeAlerts,
  creditsUsedPercent,
  formatBytes,
  formatClock,
  formatDay,
  formatDuration,
  formatInt,
  formatReport,
  formatReset,
  levelTag,
  sampleAvailableCredits,
  type CockpitAlert,
  type CockpitLevel,
  type CockpitSnapshot,
  type LiveSummary,
} from "./shared/format";
import { UI as C, UI_CSS, TermButton, PanelHeader, PluginHeader, Banner, HeroMetric, Sparkline, SegmentedBar, SegmentedMeter, EmptyState, ErrorBox, LoadLine, StatusStrip, ShortcutHelp, useHotkeys, useBootOnce } from "./shared/ui";
import { mountShellTheme } from "./shell-theme";

function levelColor(level: CockpitLevel): string {
  if (level === "error") return C.error;
  if (level === "warn") return C.warn;
  if (level === "ok") return C.ok;
  return C.dim;
}

function useLive() {
  const state = experimental_useSidebarThreads();

  return useMemo(() => {
    const threads = state.threads.filter((thread) => !thread.isHidden);
    const waiting = threads.filter((thread) => thread.hasPendingInteraction);
    const errors = threads.filter(
      (thread) => !thread.hasPendingInteraction && (thread.status === "error" || thread.indicator === "unread-error"),
    );
    const active = threads.filter(
      (thread) =>
        !thread.hasPendingInteraction &&
        (thread.status === "active" ||
          thread.status === "starting" ||
          thread.status === "stopping" ||
          thread.status === "pending"),
    );
    const done = threads.filter((thread) => thread.indicator === "unread-success");
    const summary: LiveSummary = {
      active: active.length,
      waiting: waiting.length,
      errors: errors.length,
      done: done.length,
      total: threads.length,
      waitingTitles: waiting.map((thread) => thread.displayTitle),
      errorTitles: errors.map((thread) => thread.displayTitle),
    };

    const priority = (thread: PluginSidebarThread): number => {
      if (thread.hasPendingInteraction) return 0;
      if (thread.status === "error" || thread.indicator === "unread-error") return 1;
      if (
        thread.status === "active" ||
        thread.status === "starting" ||
        thread.status === "stopping" ||
        thread.status === "pending"
      ) {
        return 2;
      }
      if (thread.indicator === "unread-success") return 3;
      return 4;
    };
    const sorted = [...threads].sort((a, b) => {
      const diff = priority(a) - priority(b);
      if (diff !== 0) return diff;
      return (b.latestAttentionAt ?? b.updatedAt) - (a.latestAttentionAt ?? a.updatedAt);
    });

    return { summary, rows: sorted.slice(0, 8) };
  }, [state.threads]);
}

function threadBadge(thread: PluginSidebarThread): { label: string; color: string; pulse: boolean } {
  if (thread.hasPendingInteraction) return { label: "ATTESA", color: C.warn, pulse: true };
  if (thread.status === "error" || thread.indicator === "unread-error") {
    return { label: "ERRORE", color: C.error, pulse: false };
  }
  if (
    thread.status === "active" ||
    thread.status === "starting" ||
    thread.status === "stopping" ||
    thread.status === "pending"
  ) {
    return { label: "ATTIVO", color: C.ok, pulse: true };
  }
  if (thread.indicator === "unread-success") return { label: "CONCLUSO", color: C.ok, pulse: false };
  return { label: "IDLE", color: C.faint, pulse: false };
}

function CockpitPage() {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useRoomNavigate();
  const { summary, rows } = useLive();
  const [snapshot, setSnapshot] = useState<CockpitSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [flash, setFlash] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const boot = useBootOnce();

  const load = useCallback(
    async (force = false) => {
      try {
        setRefreshing(true);
        const next = await rpc.call("cockpit_get", { force });
        setSnapshot(next);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [rpc],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => void load(false), 20_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 3000);
    return () => clearTimeout(timer);
  }, [flash]);

  const alerts = useMemo(() => computeAlerts(snapshot, summary), [snapshot, summary]);
  const report = useMemo(() => (snapshot ? formatReport(snapshot, summary) : ""), [snapshot, summary]);

  const radar = snapshot?.radar ?? null;
  const pulse = snapshot?.pulse ?? null;
  const radarRemainingSeries = useMemo(
    () =>
      radar
        ? radar.samples
            .map((sample) => sampleAvailableCredits(sample))
            .filter((value): value is number => value !== null)
        : [],
    [radar],
  );
  const radarTrendLabel =
    radar?.trend === "burning"
      ? "in consumo"
      : radar?.trend === "steady"
        ? "stabile"
        : radar?.trend === "exhausted"
          ? "esaurito"
          : "in raccolta";

  const copyReport = async () => {
    if (!report) return;
    const ok = await experimental_copyToClipboard({ text: report });
    setFlash(ok ? "Report copiato negli appunti." : "Copia non riuscita.");
  };

  const copyError = async () => {
    if (!error) return;
    const ok = await experimental_copyToClipboard({ text: error });
    setFlash(ok ? "Errore copiato negli appunti." : "Copia non riuscita.");
  };

  const downloadReport = async () => {
    if (!report) return;
    const result = await experimental_saveFile({
      fileName: `cockpit-${formatDay(now)}-${formatClock(now).replaceAll(":", "")}.log`,
      blob: new Blob([report], { type: "text/plain;charset=utf-8" }),
    });
    setFlash(result === "started" ? "Report salvato." : "Salvataggio non riuscito.");
  };

  const creditsPct = snapshot ? creditsUsedPercent(snapshot.cloud) : null;
  const onlineHosts = snapshot ? snapshot.hosts.filter((h) => h.status === "connected").length : 0;
  const storagePct =
    snapshot &&
    snapshot.storage.usedBytes !== null &&
    snapshot.storage.freeBytes !== null &&
    snapshot.storage.usedBytes + snapshot.storage.freeBytes > 0
      ? Math.round((snapshot.storage.usedBytes / (snapshot.storage.usedBytes + snapshot.storage.freeBytes)) * 100)
      : null;
  const liveTone = summary.errors > 0 ? C.error : summary.waiting > 0 ? C.warn : summary.active > 0 ? C.ok : C.ink;
  const creditsColor =
    creditsPct === null ? C.dim : creditsPct >= 100 ? ((snapshot?.cloud.extraCredits ?? 0) > 0 ? C.warn : C.error) : creditsPct >= 85 ? C.warn : C.ok;
  const statusColor = error ? C.error : loading ? C.warn : C.ok;
  const runningSeries = pulse?.runningSeries ?? [];
  const runningMax = Math.max(1, ...runningSeries);
  const currentRun = pulse?.currentRunning ?? 0;
  const currentPct = 17 + (1 - Math.min(1, currentRun / runningMax)) * 66;

  useHotkeys({
    onRefresh: () => {
      if (!refreshing) void load(true);
    },
    onEscape: () => setShowHelp(false),
    onHelp: () => setShowHelp((value) => !value),
  });

  return (
    <div
      className="hx-root h-full min-h-0 flex-1 overflow-y-auto font-mono"
      style={{ background: C.bg, color: C.ink }}
    >
      <style>{UI_CSS}</style>
      <div className={`${boot ? "hx-boot " : ""}mx-auto w-full max-w-6xl px-4 pb-12 pt-4 md:px-6`}>
        <PluginHeader
          eyebrow="// cloudroom noc · terminal 08"
          title="Cockpit"
          subtitle="Sala controllo live. Crediti, host, storage e limiti. Eventi in Black Box."
          clock={formatClock(now)}
          statusColor={statusColor}
          statusPulse={!(loading || error)}
          statusLabel={error ? "degradato" : loading ? "boot" : "live"}
          statusMeta={`snap ${snapshot ? formatClock(snapshot.at) : "—"}`}
          actions={
            <>
              <TermButton onClick={() => void load(true)} disabled={refreshing}>
                {refreshing ? "Aggiorno…" : "Aggiorna"}
              </TermButton>
              <TermButton onClick={() => void copyReport()} disabled={!snapshot}>
                Copia report
              </TermButton>
              <TermButton onClick={() => void downloadReport()} disabled={!snapshot}>
                Scarica .log
              </TermButton>
            </>
          }
        />

        <StatusStrip
          items={[
            `snap ${snapshot ? formatClock(snapshot.at) : "—"}`,
            "auto 20s",
            "sorgente locale",
            snapshot ? `${snapshot.hosts.length} host · ${snapshot.usage.length} fonti` : "in attesa",
          ]}
          warnings={snapshot?.warnings.length ?? 0}
          warningDetail={snapshot?.warnings.join(" · ")}
          busy={refreshing ? "aggiorno…" : null}
        />
        <ShortcutHelp
          open={showHelp}
          items={["r aggiorna", "esc chiudi", "? help"]}
        />

        {error ? (
          <ErrorBox
            className="mt-4"
            title="Cockpit non raggiungibile"
            detail={error}
            actions={
              <>
                <TermButton onClick={() => void load(true)}>Riprova</TermButton>
                <TermButton onClick={() => void copyError()}>Copia errore</TermButton>
              </>
            }
          />
        ) : null}
        {flash ? (
          <Banner tone="ok" role="status" className="mt-4">
            {flash}
          </Banner>
        ) : null}
        {loading && !snapshot ? (
          <div className="mt-4">
            <LoadLine label="lettura nodo, crediti e host…" />
          </div>
        ) : null}

        <section className="hx-hero-grid" aria-label="Panoramica">
          <HeroMetric
            kicker="crediti disponibili · radar"
            value={formatInt(radar?.remaining ?? null)}
            unit="crediti"
            tone={radar && radar.remaining !== null && radar.remaining <= 0 ? C.error : C.ink}
            tag={`trend ${radarTrendLabel}`}
            tagColor={radar?.trend === "burning" ? C.warn : radar?.trend === "exhausted" ? C.error : C.dim}
            sub={
              <>
                piano {formatInt(snapshot?.cloud.credits ?? null)} / {formatInt(snapshot?.cloud.creditsLimit ?? null)}
                {creditsPct !== null ? ` usati · ${creditsPct}%` : ""}
                {" · "}burn{" "}
                <span style={{ color: radar?.burnPerHour ? C.warn : C.dim }}>
                  {radar?.burnPerHour !== null && radar?.burnPerHour !== undefined ? `${formatInt(radar.burnPerHour)}/h` : "—"}
                </span>
                {" · "}esaurimento{" "}
                <span style={{ color: radar?.etaHours !== null && radar?.etaHours !== undefined ? C.warn : C.dim }}>
                  {radar?.trend === "exhausted"
                    ? "esaurito"
                    : radar?.etaHours !== null && radar?.etaHours !== undefined
                      ? `~${formatDuration(radar.etaHours)}`
                      : radar?.trend === "steady"
                        ? "stabile"
                        : radar?.trend === "burning"
                          ? "calcolo…"
                          : "in raccolta"}
                </span>
                {radar?.extraRemaining !== null &&
                radar?.extraRemaining !== undefined &&
                radar.extraRemaining > 0 &&
                radar.remaining !== null &&
                radar.extraRemaining !== radar.remaining
                  ? ` · extra ${formatInt(radar.extraRemaining)}`
                  : ""}
              </>
            }
          >
            {radarRemainingSeries.length > 0 ? (
              <Sparkline
                values={radarRemainingSeries}
                color={radar?.trend === "burning" ? C.warn : radar?.trend === "exhausted" ? C.error : C.ink}
                height={112}
                ariaLabel="Sparkline crediti disponibili"
                footLeft={
                  radar?.windowMinutes
                    ? `ultimi ${radar.windowMinutes} min · ${radar.sampleCount} campioni`
                    : `${radar?.sampleCount ?? 0} campioni · finestra in raccolta`
                }
              />
            ) : (
              <EmptyState
                title="RADAR IN RACCOLTA"
                message="Servono almeno 2 campioni (min 20s) per disegnare la curva crediti."
                command="room-cli cockpit status --json"
                className="hx-m0 mt-2"
              />
            )}
          </HeroMetric>

          <aside className="hx-aside" aria-label="Stato rapido">
            <div
              className="grid grid-cols-[78px_1fr_auto] items-center gap-2.5 border-b px-0 py-2.5"
              style={{ borderColor: C.lineSoft }}
            >
              <div className="text-[9px] uppercase tracking-[0.16em]" style={{ color: C.dim }}>thread</div>
              <div className="flex items-baseline gap-1.5">
                <span key={summary.active} className="hx-change text-[14px] font-bold tabular-nums" style={{ color: liveTone }}>
                  {summary.active}
                </span>
                <span className="text-[9px] uppercase tracking-[0.12em]" style={{ color: C.faint }}>
                  / {snapshot?.threads.total ?? "—"}
                </span>
              </div>
              <div className="text-right text-[9px] uppercase tracking-[0.08em]" style={{ color: C.faint }}>
                {summary.waiting} attesa
                <br />
                {summary.errors} err
              </div>
            </div>

            <div
              className="grid grid-cols-[78px_1fr_auto] items-center gap-2.5 border-b px-0 py-2.5"
              style={{ borderColor: C.lineSoft }}
              title={
                snapshot && snapshot.hosts.length > 0
                  ? snapshot.hosts
                      .map((host) => `${host.name}${host.platform ? ` (${host.platform})` : ""} · ${host.lifecycle}`)
                      .join("\n")
                  : "nessun host collegato"
              }
            >
              <div className="text-[9px] uppercase tracking-[0.16em]" style={{ color: C.dim }}>host</div>
              <div className="flex items-baseline gap-1.5">
                <span key={onlineHosts} className="hx-change text-[14px] font-bold tabular-nums" style={{ color: C.ink }}>
                  {onlineHosts}
                </span>
                <span className="text-[9px] uppercase tracking-[0.12em]" style={{ color: C.faint }}>
                  / {snapshot?.hosts.length ?? 0}
                </span>
              </div>
              <div
                className="text-right text-[9px] uppercase tracking-[0.08em]"
                style={{ color: snapshot && snapshot.hosts.length > 0 && onlineHosts === snapshot.hosts.length ? C.ok : C.warn }}
              >
                {snapshot && snapshot.hosts.length > 0 && onlineHosts === snapshot.hosts.length ? "online" : "check"}
              </div>
            </div>

            <div
              className="grid grid-cols-[78px_1fr_auto] items-center gap-2.5 border-b px-0 py-2.5"
              style={{ borderColor: C.lineSoft }}
            >
              <div className="text-[9px] uppercase tracking-[0.16em]" style={{ color: C.dim }}>storage</div>
              <div className="min-w-0">
                <div key={formatBytes(snapshot?.storage.freeBytes ?? null)} className="hx-change flex items-baseline gap-1.5">
                  <span className="text-[14px] font-bold tabular-nums" style={{ color: snapshot?.storage.low ? C.error : C.ink }}>
                    {formatBytes(snapshot?.storage.freeBytes ?? null)}
                  </span>
                  <span className="text-[9px] uppercase tracking-[0.12em]" style={{ color: C.faint }}>liberi</span>
                </div>
                {storagePct !== null ? (
                  <SegmentedBar
                    className="mt-1"
                    percent={storagePct}
                    color={snapshot?.storage.low ? C.error : storagePct > 85 ? C.warn : C.ok}
                    threshold={null}
                    height={6}
                    segments={20}
                  />
                ) : null}
              </div>
              <div
                className="text-right text-[9px] uppercase tracking-[0.08em]"
                style={{ color: snapshot?.storage.low ? C.error : C.faint }}
                title={snapshot?.storage.computerName ? `${snapshot.storage.computerName} · ${formatBytes(snapshot.storage.usedBytes ?? null)} usati` : undefined}
              >
                {storagePct !== null ? `${storagePct}%` : "n/d"}
                <br />
                {snapshot?.storage.low ? "basso" : "ok"}
              </div>
            </div>

            <div
              className="grid grid-cols-[78px_1fr_auto] items-center gap-2.5 border-b px-0 py-2.5"
              style={{ borderColor: C.lineSoft }}
              title={snapshot?.cloud.accountEmail ?? "account locale"}
            >
              <div className="text-[9px] uppercase tracking-[0.16em]" style={{ color: C.dim }}>nodo</div>
              <div className="flex items-baseline gap-1.5">
                <span key={snapshot?.version.current ?? "nd"} className="hx-change text-[14px] font-bold tabular-nums" style={{ color: C.ink }}>
                  {snapshot?.version.current ? `v${snapshot.version.current}` : "n/d"}
                </span>
                <span className="text-[9px] uppercase tracking-[0.12em]" style={{ color: C.faint }}>
                  {snapshot?.version.isDevelopment ? "dev" : "stabile"}
                </span>
              </div>
              <div
                className="text-right text-[9px] uppercase tracking-[0.08em]"
                style={{ color: snapshot?.version.updateAvailable ? C.warn : C.ok }}
              >
                {snapshot?.version.updateAvailable ? `→ ${snapshot.version.latest ?? "?"}` : "ok"}
              </div>
            </div>
          </aside>
        </section>

        <section
          aria-label="Allarmi"
          className="hx-section mt-4 py-3"
          style={{ borderColor: alerts.length > 0 ? C.line : C.lineSoft }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-bold uppercase tracking-[0.14em]" style={{ color: C.ink }}>
              // allarmi
            </h2>
            <span className="text-[9px] tabular-nums" style={{ color: alerts.length > 0 ? C.warn : C.ok }}>
              {alerts.length === 0 ? "0" : alerts.length}
            </span>
          </div>
          {alerts.length === 0 ? (
            <div className="mt-2 flex items-center gap-2 text-[11px]" style={{ color: C.ok }}>
              <span className="hx-dot" style={{ background: C.ok, boxShadow: `0 0 8px ${C.ok}` }} aria-hidden="true" />
              <span>[ OK ] Sistema nominale. Nessun allarme aperto.</span>
            </div>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {alerts.slice(0, 6).map((alert: CockpitAlert) => (
                <li key={`${alert.code}-${alert.title}`} className="flex items-start gap-2 text-[11px]">
                  <span className="shrink-0" style={{ color: levelColor(alert.level) }}>
                    [{levelTag(alert.level)}]
                  </span>
                  <span className="min-w-0" style={{ color: C.ink }}>
                    {alert.title}
                    {alert.detail ? <span style={{ color: C.dim }}> — {alert.detail}</span> : null}
                  </span>
                </li>
              ))}
              {alerts.length > 6 ? (
                <li className="text-[11px]" style={{ color: C.faint }}>
                  +{alerts.length - 6} altri allarmi
                </li>
              ) : null}
            </ul>
          )}
        </section>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section aria-label="Runtime Pulse" className="hx-section min-w-0">
            <PanelHeader
              title="runtime pulse"
              count={pulse ? `${pulse.sampleCount} campioni · ${pulse.spanMinutes} min` : undefined}
            />
            <div className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="hx-kicker">thread in esecuzione · adesso</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span
                      key={pulse?.currentRunning ?? "—"}
                      className="hx-change text-[14px] font-bold leading-none tabular-nums"
                      style={{ color: pulse?.currentRunning ? C.ok : C.ink }}
                    >
                      {pulse?.currentRunning ?? "—"}
                    </span>
                    {pulse?.runningDelta !== null && pulse?.runningDelta !== undefined && pulse.runningDelta !== 0 ? (
                      <span
                        className="text-[9px] uppercase tracking-[0.14em]"
                        style={{ color: pulse.runningDelta > 0 ? C.warn : C.dim }}
                      >
                        {pulse.runningDelta > 0 ? "+" : ""}
                        {pulse.runningDelta} nel periodo
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 text-[9px]" style={{ color: C.faint }}>
                    totali {pulse?.currentTotal ?? "—"} thread
                    {pulse?.totalDelta !== null && pulse?.totalDelta !== undefined && pulse.totalDelta !== 0
                      ? ` (${pulse.totalDelta > 0 ? "+" : ""}${pulse.totalDelta})`
                      : ""}
                  </div>
                </div>
                <div className="text-right text-[9px]" style={{ color: C.faint }}>
                  <div>finestra {pulse?.spanMinutes ?? 0} min</div>
                  <div className="mt-0.5">campionamento 20s · max 6h</div>
                </div>
              </div>

              <div
                className="relative mt-3 h-[168px] overflow-hidden border"
                style={{ borderColor: C.lineSoft, background: C.bg }}
              >
                <div className="hx-grid-bg absolute inset-0 opacity-60" aria-hidden="true" />
                <div
                  className="absolute left-3 top-2 z-10 text-[9px] uppercase tracking-[0.14em]"
                  style={{ color: C.faint }}
                >
                  <span style={{ color: pulse?.currentRunning ? C.ok : C.faint }}>●</span> live ·{" "}
                  {pulse?.currentRunning ? "sweep 900ms" : "idle"}
                </div>
                {pulse && pulse.runningSeries.length > 0 ? (
                  <>
                    <div className="relative z-10 h-full pl-8 pr-2">
                      <Sparkline
                        values={pulse.runningSeries}
                        color={C.ok}
                        height={168}
                        step
                        area={false}
                        grid={false}
                        stats={false}
                        ariaLabel="Oscilloscopio thread in esecuzione"
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute bottom-[17%] left-1 top-[17%] z-20 flex w-6 flex-col justify-between text-[9px] tabular-nums"
                      style={{ color: C.faint }}
                      aria-hidden="true"
                    >
                      <span>{runningMax}</span>
                      <span>{Math.round(runningMax / 2)}</span>
                      <span>0</span>
                    </div>
                    <div
                      className="pointer-events-none absolute left-0 right-0 z-20 border-t border-dashed"
                      style={{ top: `${currentPct}%`, borderColor: C.accent, opacity: 0.55 }}
                      aria-hidden="true"
                    >
                      <span
                        className="absolute right-2 -translate-y-full pb-0.5 text-[9px] uppercase tracking-[0.1em]"
                        style={{ color: C.accent, background: C.bg, padding: "0 2px" }}
                      >
                        ora {currentRun}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex h-full items-center justify-center text-[9px] uppercase tracking-[0.16em]" style={{ color: C.faint }}>
                    &gt; in raccolta…
                  </div>
                )}
                <div
                  className="hx-scanline"
                  data-active={pulse?.currentRunning ? "true" : "false"}
                  aria-hidden="true"
                />
                <div
                  className="absolute bottom-2 left-3 z-10 text-[9px] uppercase tracking-[0.12em]"
                  style={{ color: C.faint }}
                >
                  RUN {pulse?.currentRunning ?? "—"} · TOT {pulse?.currentTotal ?? "—"} · Δ{" "}
                  {pulse?.runningDelta !== null && pulse?.runningDelta !== undefined ? pulse.runningDelta : "—"}
                </div>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2 text-[9px]">
                <div className="border-t pt-2" style={{ borderColor: C.lineSoft }}>
                  <div className="flex items-center justify-between gap-2" style={{ color: C.dim }}>
                    <span>in esecuzione</span>
                    <span className="tabular-nums" style={{ color: C.ok }}>
                      {pulse?.runningSeries.length ? pulse.runningSeries[pulse.runningSeries.length - 1] : "—"}
                    </span>
                  </div>
                  <div className="mt-1">
                    {pulse && pulse.runningSeries.length > 0 ? (
                      <Sparkline values={pulse.runningSeries} color={C.ok} height={44} step area={false} grid={false} stats={false} />
                    ) : (
                      <div className="py-1 text-[9px]" style={{ color: C.faint }}>in raccolta…</div>
                    )}
                  </div>
                </div>
                <div className="border-t pt-2" style={{ borderColor: C.lineSoft }}>
                  <div className="flex items-center justify-between gap-2" style={{ color: C.dim }}>
                    <span>thread totali</span>
                    <span className="tabular-nums" style={{ color: C.ink }}>
                      {pulse?.totalSeries.length ? pulse.totalSeries[pulse.totalSeries.length - 1] : "—"}
                    </span>
                  </div>
                  <div className="mt-1">
                    {pulse && pulse.totalSeries.length > 0 ? (
                      <Sparkline values={pulse.totalSeries} color={C.dim} height={44} grid={false} stats={false} />
                    ) : (
                      <div className="py-1 text-[9px]" style={{ color: C.faint }}>in raccolta…</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-2 text-[9px]" style={{ color: C.faint }}>
                storico locale max 48h · gli eventi live sono in Black Box
              </div>
            </div>
          </section>

          <section aria-label="Limiti provider" className="hx-section min-w-0">
            <PanelHeader title="limiti provider" count={snapshot ? `${snapshot.usage.length} fonti` : undefined} />
            {!snapshot ? (
              <EmptyState
                title="NESSUN DATO"
                message="Limiti provider non ancora letti dal nodo."
                command="room-cli cockpit status --json"
              />
            ) : snapshot.usage.length === 0 ? (
              <EmptyState
                title="NESSUN LIMITE"
                message="Nessun limite provider disponibile in questo momento."
                command="room-cli cockpit status --json"
              />
            ) : (
              <div className="py-3">
                {snapshot.usage.flatMap((usage) =>
                  usage.windows.length === 0
                    ? [
                        <div key={`${usage.id}-none`} className="hx-meter text-[11px]" style={{ color: C.faint }}>
                          <div className="flex items-center justify-between gap-2">
                            <span style={{ color: C.dim }}>{usage.id}</span>
                            <span>{usage.status}</span>
                          </div>
                          {usage.creditsDetail ? <div className="mt-1">{usage.creditsDetail}</div> : null}
                        </div>,
                      ]
                    : usage.windows.map((window) => {
                        const color = window.usedPercent >= 90 ? C.error : window.usedPercent >= 70 ? C.warn : C.ok;
                        return (
                          <SegmentedMeter
                            key={`${usage.id}-${window.label}`}
                            name={`${usage.id} · ${window.label}`}
                            percent={window.usedPercent}
                            color={color}
                            threshold={90}
                            thresholdLabel="soglia 90"
                            footLeft={
                              window.resetsAt
                                ? `reset ${formatReset(window.resetsAt, snapshot.at)}`
                                : `stato ${usage.status}`
                            }
                            footRight={color === C.error ? "err · vicino al tetto" : color === C.warn ? "warn · vicino al tetto" : "ok"}
                          />
                        );
                      }),
                )}
              </div>
            )}
          </section>
        </div>

        <section aria-label="Thread vivi" className="hx-section mt-4 min-w-0">
          <PanelHeader
            title="thread vivi"
            count={rows.length === summary.total ? String(summary.total) : `${rows.length}/${summary.total}`}
            action={
              <span className="text-[9px] uppercase tracking-[0.14em]" style={{ color: C.faint }}>
                live · sidebar
              </span>
            }
          />
          {rows.length === 0 ? (
            <EmptyState
              title="NESSUN THREAD VIVO"
              message="Nessun thread vivo adesso. I nuovi turni compaiono qui in tempo reale."
              command="room-cli cockpit status"
              action={<TermButton onClick={() => void load(true)} disabled={refreshing}>Aggiorna</TermButton>}
            />
          ) : (
            <ul>
              {rows.map((thread, index) => {
                const badge = threadBadge(thread);
                return (
                  <li key={thread.id} style={index < rows.length - 1 ? { borderBottom: `1px solid ${C.lineSoft}` } : undefined}>
                    <button
                      type="button"
                      onClick={() => navigate.toThread(thread.id)}
                      title={thread.displayTitle}
                      className="hx-row flex w-full items-center gap-2 px-0 py-2 text-left text-[11px]"
                    >
                      <span
                        aria-hidden="true"
                        className={badge.pulse ? "hx-pulse" : ""}
                        style={{ width: 6, height: 6, flexShrink: 0, background: badge.color }}
                      />
                      <span className="min-w-0 flex-1 truncate" style={{ color: C.ink }}>
                        {thread.displayTitle}
                      </span>
                      <span className="shrink-0 text-[9px] uppercase tracking-[0.12em]" style={{ color: badge.color }}>
                        {badge.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <footer
          className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[9px] uppercase tracking-[0.16em]"
          style={{ borderColor: C.lineSoft, color: C.faint }}
        >
          <span>cli: room-cli cockpit status --json</span>
          <span>tasti: r aggiorna · ? help</span>
        </footer>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "cockpit",
    title: "Cockpit",
    icon: "ChartColumn",
    path: "cockpit",
    component: CockpitPage,
  });
  app.contentScripts.register({
    id: "amber-crt-shell",
    mount: mountShellTheme,
  });
});
