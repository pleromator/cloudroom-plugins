# Cockpit — panoramica

Cockpit è un plugin Cloudroom che aggiunge un pannello NOC live in stile terminale ambra e il tema **Ambra CRT**.

## Confini con gli altri plugin

- **Cockpit**: metriche live, crediti/radar, limiti provider, allarmi, thread vivi.
- **Black Box**: unico registratore degli eventi dei thread (storico persistente, ricerca, export).
- **Arsenal**: inventario di plugin e provider (stato, versione, piano, account).
- **Recon**: ricognizione read-only di repository e workspace.

## Registrazioni

- **Nav panel** `cockpit` (`path: "cockpit"`, icona `ChartColumn`): pannello principale.
- **Tema** `amber-crt`: `themes/amber-crt.css`, `codeTheme` dark `github-dark` / light `github-light`.
- **RPC** `cockpit_get` (snapshot con cache 20s).
- **CLI** `room-cli cockpit status [--json]`.
- **Storage KV** `telemetry_samples`: campioni telemetria per Credit Radar e Runtime Pulse (max 600, retention 48h, intervallo minimo 15s tra campioni). La chiave legacy `events` viene rimossa all'avvio.

## Flusso dati

Il server raccoglie in parallelo, con timeout brevi e fallback `null`:
`system.version`, `system.usageLimits`, `system.worktreeStorage`,
`hosts.list`, `cloudroom.status`, `cloudroom.usage`, `threads.count`, `threads.listRunning`.
I thread vivi e i badge arrivano dal client con `experimental_useSidebarThreads`.
Nessuna sottoscrizione eventi e nessun canale realtime: gli eventi vivono in Black Box.

## Credit Radar e Runtime Pulse

- **Credit Radar**: `buildCreditRadar(samples, cloud, now)` calcola crediti disponibili, burn rate sulle ultime 6h, ETA di esaurimento (solo con burn > 0.5/h), trend (`burning`, `steady`, `exhausted`, `unknown`) e azzera il trend se i crediti salgono (reset/ricarica). `sampleAvailableCredits` è l'unico helper per i crediti disponibili di un campione (usato da radar, UI e report). `computeAlerts` aggiunge l'allarme `cloud.burn` quando l'ETA è <= 12h.
- **Runtime Pulse**: `buildActivityPulse(samples, now)` calcola serie `runningSeries`/`totalSeries` dai campioni, valore corrente e delta nel periodo; la UI mostra le sparkline senza duplicare i conteggi live dei thread.

Ogni fonte mancante diventa un warning mostrato nel footer, mai un crash del pannello.

## File

- `server.ts` — backend: RPC, raccolta snapshot, CLI.
- `app.tsx` — pannello terminale ambra con Hacker UI Kit condiviso.
- `shared/ui.tsx` — Hacker UI Kit condiviso: palette Ambra CRT, header, bottoni, card, pannelli e banner.
- `shared/format.ts` — tipi, formattazione, allarmi, Credit Radar, Runtime Pulse, report.
- `themes/amber-crt.css` — tema Ambra CRT: palette, tipografia mono, raggio 0, ombre spente e token semantici.
- `shell-theme.ts` — content script shell: strip di stato, sidebar densa, chat a registro, composer terminale, overlay squadrati, command palette, empty state/onboarding e boot CRT → Rail → Bloom (2000 ms, una volta per sessione; il tema nasconde `#root` finché il content script non avvia l'animazione).
- `test/format.test.ts` — test unitari con `node --test`.

## Test

```bash
npm run typecheck
npm test
```
