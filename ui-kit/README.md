# Hacker UI Kit

Sorgente canonico dell'interfaccia condivisa della suite Cloudroom.

- **Palette:** `UI` — Ambra CRT unica; `faint` alzato a `#8a8145` per contrasto sicuro.
- **Tipografia:** solo 9 / 11 / 14 / 30 px.
- **CSS shell:** `UI_CSS` — scanline, bottoni, input, select, righe, blink/pulse, boot 250ms, value change 180ms, sweep 900ms, hover riga 120ms; sezioni flat `.hx-section`, griglia hero `.hx-hero-grid` con aside `.hx-aside` responsive sotto 1100px; tutto disattivabile con `prefers-reduced-motion`.
- **Componenti:** `PluginHeader`, `TermButton`, `MetricCard`, `PanelHeader`, `Chip`, `Led`, `Banner`, `HeroMetric`, `Sparkline`, `MiniBars`, `SegmentedBar`, `SegmentedMeter`, `EmptyState`, `ErrorBox`, `LoadLine`, `StatusStrip`, `ShortcutHelp`.
- **Interazione:** sparkline con crosshair/tooltip, barre con valore esatto e soglia, scorciatoie `r` / `/` / `Esc` / `?`, boot una volta per sessione (`useBootOnce`).
- **Stati:** vuoto con prompt/comando/azione, errore con causa + Riprova/Copia errore, loading con riga boot + sweep.
- **Motivi:** Cockpit oscilloscopio, Black Box nastro/timecode, Recon reticolo/sweep, Arsenal rack/slot.

## Sincronizzazione

```bash
./ui-kit/sync.sh
```

Copia `ui-kit/hacker-ui.tsx` in `shared/ui.tsx` di ogni plugin. Ogni plugin resta standalone e importa `./shared/ui`.
