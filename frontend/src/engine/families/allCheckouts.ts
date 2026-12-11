// Engine-Familie "all_checkouts" ("All Checkouts Challenge"): alle
// moeglichen Checkouts werden der Reihe nach von klein nach gross
// abgearbeitet. Es gibt EINEN gemeinsamen Fortschritt fuer alle Spieler:
// jede Runde ist ein Checkout-Wert, jede Aufnahme (Visit, max. 3 Darts)
// startet bei diesem Wert. Wer die Runde mit dem Finish schliesst, bekommt
// sie gutgeschrieben, danach kommt der naechste Wert. Bei einem Fehlversuch
// bleibt die Runde bestehen und der naechste Spieler ist dran - es wird
// kein Rest uebertragen.
//
// Die Liste der gueltigen Werte wird nicht hart codiert, sondern aus den
// Dart-Feldern und der Checkout-Regel berechnet (Bogey-Zahlen fallen so
// automatisch heraus, siehe checkoutValues).
import { applyCountdownThrow, CheckoutMode, CountdownResult, Segment } from "../scoring";

export const MIN_CHECKOUT = 2;
const MAX_DARTS = 3;

type DartField = { label: string; value: number; isDouble: boolean; isTriple: boolean };

// Alle Felder, die ein Dart treffen kann (ohne Fehlwurf): S1-20, D1-20,
// T1-20, Single Bull (25) und Bullseye (50 = Doppel der 25).
const FIELDS: DartField[] = (() => {
  const fields: DartField[] = [];
  for (let n = 1; n <= 20; n++) {
    fields.push({ label: `S${n}`, value: n, isDouble: false, isTriple: false });
    fields.push({ label: `D${n}`, value: n * 2, isDouble: true, isTriple: false });
    fields.push({ label: `T${n}`, value: n * 3, isDouble: false, isTriple: true });
  }
  fields.push({ label: "S25", value: 25, isDouble: false, isTriple: false });
  fields.push({ label: "BULL", value: 50, isDouble: true, isTriple: false });
  return fields;
})();

function isFinishField(field: DartField, mode: CheckoutMode): boolean {
  if (mode === "straight_out") return true;
  if (mode === "master_out") return field.isDouble || field.isTriple;
  return field.isDouble;
}

// Hoechster moeglicher Checkout mit 3 Darts je Modus - nur Obergrenze der
// Suche, die gueltigen Werte darunter werden berechnet.
export function maxCheckout(mode: CheckoutMode): number {
  return mode === "double_out" ? 170 : 180;
}

const cache = new Map<CheckoutMode, number[]>();

// Alle Werte von 2 bis maxCheckout, die mit hoechstens 3 Darts gecheckt
// werden koennen (letzter Dart muss ein gueltiges Finish-Feld sein).
// Aufsteigend sortiert, ohne Bogey-Zahlen.
export function checkoutValues(mode: CheckoutMode): number[] {
  const cached = cache.get(mode);
  if (cached) return [...cached];

  const max = maxCheckout(mode);
  const reachable = new Array<boolean>(max + 1).fill(false);
  const finishers = FIELDS.filter((f) => isFinishField(f, mode));

  // reach[d][v] = v ist mit genau d beliebigen Darts erreichbar (Vorlauf)
  const prefix: boolean[][] = [new Array<boolean>(max + 1).fill(false)];
  prefix[0][0] = true;
  for (let d = 1; d < MAX_DARTS; d++) {
    const next = new Array<boolean>(max + 1).fill(false);
    for (let v = 0; v <= max; v++) {
      if (!prefix[d - 1][v]) continue;
      for (const f of FIELDS) if (v + f.value <= max) next[v + f.value] = true;
    }
    prefix.push(next);
  }

  for (let d = 0; d < MAX_DARTS; d++) {
    for (let v = 0; v <= max; v++) {
      if (!prefix[d][v]) continue;
      for (const f of finishers) if (v + f.value <= max) reachable[v + f.value] = true;
    }
  }

  const values: number[] = [];
  for (let v = MIN_CHECKOUT; v <= max; v++) if (reachable[v]) values.push(v);
  cache.set(mode, values);
  return [...values];
}

// Ein konkreter Dart-Weg (hoechstens 3 Darts) fuer einen Wert oder null,
// falls der Wert in diesem Modus nicht checkbar ist. Wird fuer Tests und
// Plausibilitaetspruefungen genutzt.
export function routeFor(value: number, mode: CheckoutMode): string[] | null {
  const finishers = FIELDS.filter((f) => isFinishField(f, mode));
  const search = (remaining: number, darts: number): string[] | null => {
    for (const f of finishers) if (f.value === remaining) return [f.label];
    if (darts <= 1) return null;
    for (const f of FIELDS) {
      if (f.value >= remaining) continue;
      const rest = search(remaining - f.value, darts - 1);
      if (rest) return [f.label, ...rest];
    }
    return null;
  };
  return search(value, MAX_DARTS);
}

export function normalizeMode(raw: unknown): CheckoutMode {
  return raw === "master_out" || raw === "straight_out" ? raw : "double_out";
}

export type AllCheckoutsPlayerState = {
  roundIndex: number; // Index in der Wertliste, fuer alle Spieler identisch
  level: number; // aktueller Checkout-Wert (Anzeige), fuer alle Spieler identisch
  highestLevel: number; // hoechster selbst gecheckter Wert
  successfulCheckouts: number; // eigene gecheckte Runden
  attempts: number; // eigene Aufnahmen (Versuche)
  attemptRemaining: number; // Startwert der naechsten Aufnahme = aktueller Wert
  checkouts: number[]; // eigene gecheckte Werte in der Reihenfolge
  // von matchEngine.ts erwartete Felder (werden hier nicht genutzt)
  taskVisitsUsed: number;
  taskDone: boolean;
};

// Index der ersten Runde: der kleinste moegliche Checkout, der >= der
// gewuenschten Startzahl ist (Einstellung "startValue"). Ohne Angabe
// bzw. bei Unsinn: 2 (Index 0). Ist die Zahl groesser als der groesste
// Checkout, startet das Spiel bei diesem.
export function startIndex(values: number[], settings: Record<string, unknown>): number {
  const wanted = Math.round(Number(settings.startValue ?? MIN_CHECKOUT));
  if (!Number.isFinite(wanted) || wanted <= MIN_CHECKOUT) return 0;
  const idx = values.findIndex((v) => v >= wanted);
  return idx === -1 ? values.length - 1 : idx;
}

export function createPlayerState(values: number[], start = 0): AllCheckoutsPlayerState {
  const first = values[start];
  return {
    roundIndex: start,
    level: first,
    highestLevel: 0,
    successfulCheckouts: 0,
    attempts: 0,
    attemptRemaining: first,
    checkouts: [],
    taskVisitsUsed: 0,
    taskDone: false,
  };
}

// Bewertet die laufende Aufnahme: immer ab dem Wert der aktuellen Runde,
// maximal 3 Darts.
export function applyThrow(state: AllCheckoutsPlayerState, visitThrows: Segment[], mode: CheckoutMode): CountdownResult {
  return applyCountdownThrow(state.attemptRemaining, visitThrows, mode);
}

export type VisitResolution = { roundCompleted: boolean; finished: boolean };

// Schreibt eine abgeschlossene Aufnahme fort. `states` sind ALLE Spieler
// (geteilter Fortschritt), `playerId` der Spieler, der geworfen hat.
// - Checkout: Runde gutschreiben, alle Spieler wechseln auf den naechsten Wert.
// - sonst: Fehlversuch, die Runde bleibt bestehen.
// Das Spiel ist beendet, sobald der letzte Wert gecheckt wurde.
export function resolveVisit(
  states: Record<string, AllCheckoutsPlayerState>,
  playerId: string,
  values: number[],
  checkedOut: boolean
): VisitResolution {
  const player = states[playerId];
  player.attempts += 1;
  if (!checkedOut) return { roundCompleted: false, finished: false };

  const achieved = values[player.roundIndex];
  player.successfulCheckouts += 1;
  player.checkouts.push(achieved);
  player.highestLevel = Math.max(player.highestLevel, achieved);

  const nextIndex = player.roundIndex + 1;
  const finished = nextIndex >= values.length;
  for (const state of Object.values(states)) {
    state.roundIndex = nextIndex;
    if (!finished) {
      state.level = values[nextIndex];
      state.attemptRemaining = values[nextIndex];
    }
  }
  return { roundCompleted: true, finished };
}

export function totalAttempts(states: AllCheckoutsPlayerState[]): number {
  return states.reduce((sum, s) => sum + s.attempts, 0);
}
