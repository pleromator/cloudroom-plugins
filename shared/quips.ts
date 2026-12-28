import type { Mood } from "./otto";

// Otto's voice: terse, practical, a little dry. Italian by default.
export const MOOD_QUIPS: Record<Mood, readonly string[]> = {
  idle: [
    "Ordine. Per ora.",
    "Nessuno lavora. Io sorveglio.",
    "Tutto fermo. Sto bene così.",
    "Inchiostro pronto. Dimmi quando.",
    "Aspetto. Con calma.",
    "Silenzio. Mi piace.",
    "Sistema in ascolto.",
    "Nessun segnale. Porto pazienza.",
    "Fosfori ambra accesi.",
  ],
  working: [
    "Otto braccia, un solo obiettivo.",
    "Sto lavorando. Non toccare il diff.",
    "Leggo, eseguo, sistemo.",
    "Braccia in movimento.",
    "Ci penso io. Letteralmente.",
    "Un thread alla volta. Più o meno.",
    "Eseguo. Il resto è rumore.",
    "Segnali verdi. Braccia in movimento.",
    "Pixel allineati. Eseguo.",
  ],
  waiting: [
    "Serve una tua risposta. Non mordo.",
    "Sono fermo qui. Ti aspetto.",
    "Decisione tua. Io porto pazienza.",
    "Domanda in sospeso. Rispondi.",
    "Ho finito le ipotesi. Serve la tua.",
    "Input richiesto. Sono in attesa.",
    "Il buffer è vuoto. Tocca a te.",
  ],
  happy: [
    "Fatto. Inchiostro sul commit.",
    "Test verdi. Polpo contento.",
    "Chiuso. Pulisco le braccia.",
    "Vittoria. Piccola, ma vittoria.",
    "Commit a posto. Avanti.",
    "Commit in rete. Inchiostro digitale.",
    "Exit code 0. Polpo contento.",
    "Tutto a scatti, tutto a posto.",
  ],
  error: [
    "Qualcosa è esploso. Non era colpa mia.",
    "Rosso. Guardo il log.",
    "Errore. Respiro e riparto.",
    "Non è andata. Ma so dove guardare.",
    "Un intoppo. Niente panico.",
    "Kernel del polpo in panico.",
    "Exit code 1. Guardo il log.",
  ],
};

function hash(value: string): number {
  let result = 2166136261 >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export function pickQuip(mood: Mood, seed = "otto", offset = 0): string {
  const pool = MOOD_QUIPS[mood];
  const index = hash(`${seed}|${mood}|${offset}`) % pool.length;
  return pool[index] ?? pool[0];
}
