# Cockpit — panoramica

Cockpit è un plugin Cloudroom che aggiunge un pannello NOC live in stile terminale ambra. Tema, boot, effetti e shell restyle sono in **Ambra Studio**. Crediti, burn ed ETA sono in **Credit Scope**.

## Confini con gli altri plugin

- **Cockpit**: metriche live, Runtime Pulse, limiti provider, allarmi, thread vivi.
- **Credit Scope**: unica fonte per crediti Cloud, burn orario, ETA di esaurimento e reset del piano.
- **Black Box**: unico registratore degli eventi dei thread (storico persistente, ricerca, export).
- **Arsenal**: inventario di plugin e provider (stato, versione, piano, account).
- **Recon**: ricognizione read-only di repository e workspace.

## Registrazioni

- **Nav panel** `cockpit` (`path: "cockpit"`, icona `ChartColumn`): pannello principale.
- **RPC** `cockpit_get` (snapshot con cache 20s).
- **CLI** `room-cli cockpit status [--json]`.
- **Storage KV** `telemetry_samples`: campioni `at` / `running` / `total` per Runtime Pulse (max 600, retention 48h, intervallo minimo 15s tra campioni). La chiave legacy `events` viene rimossa all'avvio.

## Flusso dati

Il server raccoglie in parallelo, con timeout brevi e fallback `null`:
`system.version`, `system.usageLimits`, `system.worktreeStorage`,
`hosts.list`, `cloudroom.status`, `threads.count`, `threads.listRunning`.
I thread vivi e i badge arrivano dal client con `experimental_useSidebarThreads`.
Nessuna sottoscrizione eventi, nessun canale realtime e nessuna lettura di `cloudroom.usage()`: gli eventi vivono in Black Box, i crediti in Credit Scope.

## Runtime Pulse

- `buildActivityPulse(samples, now)` calcola serie `runningSeries`/`totalSeries` dai campioni, valore corrente e delta nel periodo sulla finestra di 6h.
- La UI mostra le sparkline senza duplicare i conteggi live dei thread.
- `computeAlerts` copre thread, storage, host, sync Cloud, limiti provider e aggiornamenti; niente allarmi crediti o burn.

Ogni fonte mancante diventa un warning mostrato nel footer, mai un crash del pannello.

## File

- `server.ts` — backend: RPC, raccolta snapshot, campionamento Runtime Pulse, CLI.
- `app.tsx` — pannello terminale ambra con Hacker UI Kit condiviso.
- `shared/ui.tsx` — Hacker UI Kit condiviso: palette Ambra CRT, header, bottoni, card, pannelli e banner.
- `shared/format.ts` — tipi, formattazione, allarmi, Runtime Pulse, report.
- `test/format.test.ts` — test unitari con `node --test`.

## Test

```bash
npm run typecheck
npm test
```
