# Cockpit

NOC locale per Cloudroom. Un pannello laterale stile terminale ambra che risponde a una domanda sola: **cosa sta succedendo adesso?**

Tema, boot, effetti e shell restyle vivono in **Ambra Studio** (plugin separato). Crediti, burn ed ETA vivono in **Credit Scope** (plugin separato).

## Cosa mostra

- **Metriche live**: thread attivi / in attesa / in errore / conclusi, host online, storage del computer, versione del nodo.
- **Runtime Pulse**: andamento dei thread in esecuzione e totali dai campioni telemetry, con valore corrente, delta nel periodo e sparkline. Campiona ogni ~20s, conserva fino a 48h di campioni locali (max 600) e mostra l'ultima finestra di 6h. Niente eventi: lo storico live è in Black Box.
- **Allarmi**: thread che aspettano input, errori, host offline, storage basso, piano Cloud in conflitto/offline, limiti provider vicini al tetto, aggiornamenti disponibili.
- **Thread vivi**: lista operativa dei thread con stato a LED; click per aprirli.
- **Limiti provider**: solo barre delle finestre di utilizzo (5h, settimana, ...) con reset. L'inventario completo dei provider (stato, versione, piano, account) è in Arsenal.
- **Report**: copia negli appunti o scarica `.log` per incollarlo in una segnalazione.

Tutto è locale: il plugin legge i dati dall'SDK di Cloudroom e non invia nulla all'esterno. I crediti Cloud, il burn rate e l'ETA di esaurimento sono gestiti da **Credit Scope**; gli eventi dei thread sono registrati da **Black Box**.

## CLI

```bash
room-cli cockpit status          # report NOC a testo
room-cli cockpit status --json   # snapshot completo per scripting
room-cli scope status            # crediti, burn ed ETA (Credit Scope)
room-cli blackbox events         # eventi live/storico (Black Box)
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
