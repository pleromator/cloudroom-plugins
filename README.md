# Cockpit

NOC locale per Cloudroom. Un pannello laterale stile terminale ambra che risponde a una domanda sola: **cosa sta succedendo adesso?**

Tema, boot, effetti e shell restyle vivono in **Ambra Studio** (plugin separato).

## Cosa mostra

- **Metriche live**: thread attivi / in attesa / in errore / conclusi, host online, storage del computer, versione del nodo. I crediti Cloud sono mostrati una sola volta, nel pannello Credit Radar.
- **Credit Radar**: unico pannello crediti — crediti disponibili, barra piano usato, burn rate orario su finestra 6h, proiezione di esaurimento e sparkline dello storico. Campiona ogni 20s circa e conserva fino a 48h di campioni locali (max 600).
- **Runtime Pulse**: andamento dei thread in esecuzione e totali dai campioni telemetry, con valore corrente, delta nel periodo e sparkline. Niente eventi: lo storico live è in Black Box.
- **Allarmi**: thread che aspettano input, errori, host offline, storage basso, crediti Cloud o limiti provider vicini al tetto, burn rate con esaurimento stimato entro 12h, aggiornamenti disponibili.
- **Thread vivi**: lista operativa dei thread con stato a LED; click per aprirli.
- **Limiti provider**: solo barre delle finestre di utilizzo (5h, settimana, ...) con reset. L'inventario completo dei provider (stato, versione, piano, account) è in Arsenal.
- **Report**: copia negli appunti o scarica `.log` per incollarlo in una segnalazione.

Tutto è locale: il plugin legge i dati dall'SDK di Cloudroom e non invia nulla all'esterno. Gli eventi dei thread (creazione, avvio, fine, errore, coda) sono registrati da **Black Box**, non da Cockpit.

## CLI

```bash
room-cli cockpit status          # report NOC a testo
room-cli cockpit status --json   # snapshot completo per scripting
room-cli blackbox events         # eventi live/storico (plugin Black Box)
```

## Build

```bash
npm install
npm run typecheck
npm test
room-cli plugin build .
room-cli plugin install . --yes
room-cli plugin reload cockpit
```

Richiede Cloudroom con SDK plugin `>= 0.6.67`.
