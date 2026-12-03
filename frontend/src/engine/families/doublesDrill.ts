// Engine-Familie "doubles_drill" (Tobias-Anforderung 03.12.2026, aus der
// Recherche "Darts Training und Gamification"): drei Doppel-Druckspiele,
// die alle "rund ums Board ueber die Doppel" laufen und sich nur in der
// Regel unterscheiden, WANN ein Doppel als geschafft gilt. Deshalb EINE
// Familie mit drei Varianten (SPEC §30: aehnliche Spiele teilen sich
// eine Familie), die Variante steht fest an der GameDefinition.
//
// - hog (Paul Nicholson): Doppel 1-20, dann zweimal Bull. Ein Doppel ist
//   erst geschafft, wenn in EINER Aufnahme mindestens "requiredHits"
//   (Standard 2) Darts darin stecken.
// - double_race (Nicholson "One Dart Double Race"): je ein Dart auf die
//   drei aktuell offenen Doppel (D1, D2, D3 ...). Getroffene werden
//   gestrichen, das Fenster rueckt in der naechsten Aufnahme nach.
//   Sind weniger als drei offen, hat die Aufnahme entsprechend weniger
//   Darts. Endet mit dem Bull.
// - frustration (Raymond Smith): Doppel 1-20 der Reihe nach, aber der
//   Wurf aufs Doppel (Dart 3) zaehlt nur, wenn Dart 1 + Dart 2 zusammen
//   mindestens 60 erzielt haben. Je nach Strafstufe kostet eine
//   Aufnahme ohne 60+ zusaetzlich ein Doppel oder den Ruecksprung auf D1.
//
// Bewusst weggelassen (zu kleinteilig fuer die Anzeige): die Extra-
// Aufnahme bei 3/3 im Race und die "Bull rettet"-Regel bei Hog. Die
// Spielerrotation bleibt wie ueberall: eine Aufnahme, dann der Naechste.
//
// Spieldauer: "visitLimit" Aufnahmen pro Spieler (0 = bis alle Doppel
// geschafft sind). Wertung: geschaffte Doppel, bei Gleichstand weniger
// Darts.
import { Segment, segmentValue } from "../scoring";

export type DrillVariant = "hog" | "double_race" | "frustration";

export type DoublesDrillPlayerState = {
  // Hog/Frustration: Index des aktuellen Ziels. Race: unbenutzt.
  targetIndex: number;
  // Race: welche Ziele schon gestrichen sind.
  cleared: boolean[];
  progress: number; // geschaffte Doppel (Anzeige + Wertung)
  bestProgress: number; // Frustration: hoechster erreichter Stand (Strafen koennen zuruecksetzen)
  visits: number;
  totalDarts: number;
  doubleAttempts: number; // Darts, die tatsaechlich aufs Doppel zaehlten
  doubleHits: number;
  setupSuccess: number; // Frustration: Aufnahmen mit 60+ aus Dart 1+2
  done: boolean;
};

export type DoublesDrillThrowResult = {
  outcome: "continue" | "visit_done" | "player_done";
  score: number;
  newTargetIndex: number;
  newCleared: boolean[];
  hitsOnTarget: number;
  doubleAttempts: number;
  setupOk: boolean | null; // Frustration: null = noch nicht entschieden (weniger als 2 Darts)
  dartsThrown: number;
};

export const DRILL_VARIANT_LABELS: Record<DrillVariant, string> = {
  hog: "Hog",
  double_race: "One Dart Double Race",
  frustration: "Frustration",
};

const DOUBLES_1_TO_20 = Array.from({ length: 20 }, (_, i) => i + 1);

// Zielliste als Zahlen (25 = Bull, gemeint ist das Bullseye).
export function drillTargets(variant: DrillVariant): number[] {
  if (variant === "hog") return [...DOUBLES_1_TO_20, 25, 25];
  if (variant === "double_race") return [...DOUBLES_1_TO_20, 25];
  return [...DOUBLES_1_TO_20];
}

export function targetLabel(n: number): string {
  return n === 25 ? "Bull" : `D${n}`;
}

// Doppel-Treffer: Doppelring der Zahl, beim Bull das Bullseye.
export function hitsDouble(segment: Segment, n: number): boolean {
  return segment.number === n && segment.multiplier === 2;
}

export function createPlayerState(variant: DrillVariant): DoublesDrillPlayerState {
  return {
    targetIndex: 0,
    cleared: drillTargets(variant).map(() => false),
    progress: 0,
    bestProgress: 0,
    visits: 0,
    totalDarts: 0,
    doubleAttempts: 0,
    doubleHits: 0,
    setupSuccess: 0,
    done: false,
  };
}

// Race: die (bis zu) drei ersten offenen Ziele - fest fuer die ganze
// Aufnahme, nachgerueckt wird erst nach dem Takeout.
export function raceWindow(state: DoublesDrillPlayerState): number[] {
  const window: number[] = [];
  for (let i = 0; i < state.cleared.length && window.length < 3; i++) {
    if (!state.cleared[i]) window.push(i);
  }
  return window;
}

export type DrillSettings = { requiredHits: number; penalty: "none" | "back_one" | "reset" };

export function drillSettings(settings: Record<string, unknown>): DrillSettings {
  const required = Number(settings.requiredHits ?? 2);
  const penaltyRaw = String(settings.penalty ?? "none");
  return {
    requiredHits: required === 1 || required === 3 ? required : 2,
    penalty: penaltyRaw === "back_one" || penaltyRaw === "reset" ? penaltyRaw : "none",
  };
}

// Reine Berechnung ohne Seiteneffekt - fuer Live-Anzeige UND Commit.
export function applyThrow(
  variant: DrillVariant,
  state: DoublesDrillPlayerState,
  visitThrows: Segment[],
  settings: DrillSettings
): DoublesDrillThrowResult {
  const targets = drillTargets(variant);

  if (variant === "double_race") {
    const window = raceWindow(state);
    const newCleared = [...state.cleared];
    let hits = 0;
    const thrown = Math.min(visitThrows.length, window.length);
    for (let d = 0; d < thrown; d++) {
      const segment = visitThrows[d];
      // Jeder Dart darf eines der Fenster-Doppel streichen (die
      // Reihenfolge ist egal - so zaehlt auch ein "verrutschter" Dart
      // auf das Nachbarziel im Fenster).
      const idx = window.find((i) => !newCleared[i] && hitsDouble(segment, targets[i]));
      if (idx !== undefined) {
        newCleared[idx] = true;
        hits += 1;
      }
    }
    const progress = newCleared.filter(Boolean).length;
    const allDone = progress >= targets.length;
    return {
      outcome: allDone ? "player_done" : visitThrows.length >= window.length ? "visit_done" : "continue",
      score: progress,
      newTargetIndex: state.targetIndex,
      newCleared,
      hitsOnTarget: hits,
      doubleAttempts: thrown,
      setupOk: null,
      dartsThrown: thrown,
    };
  }

  const target = targets[state.targetIndex];
  const dartsThrown = Math.min(visitThrows.length, 3);

  if (variant === "hog") {
    const hits = visitThrows.slice(0, 3).filter((s) => hitsDouble(s, target)).length;
    const success = hits >= settings.requiredHits;
    const newTargetIndex = success ? state.targetIndex + 1 : state.targetIndex;
    return {
      outcome: newTargetIndex >= targets.length ? "player_done" : "continue",
      score: newTargetIndex,
      newTargetIndex,
      newCleared: state.cleared,
      hitsOnTarget: hits,
      doubleAttempts: dartsThrown,
      setupOk: null,
      dartsThrown,
    };
  }

  // frustration
  const setupOk = visitThrows.length >= 2 ? segmentValue(visitThrows[0]) + segmentValue(visitThrows[1]) >= 60 : null;
  const third = visitThrows[2];
  const hit = setupOk === true && third !== undefined && hitsDouble(third, target);
  let newTargetIndex = state.targetIndex;
  if (hit) newTargetIndex += 1;
  else if (setupOk === false && visitThrows.length >= 3) {
    // Strafe erst, wenn die Aufnahme komplett ist (Anzeige springt
    // sonst schon nach Dart 2 zurueck).
    if (settings.penalty === "back_one") newTargetIndex = Math.max(0, newTargetIndex - 1);
    if (settings.penalty === "reset") newTargetIndex = 0;
  }
  return {
    outcome: newTargetIndex >= targets.length ? "player_done" : "continue",
    score: newTargetIndex,
    newTargetIndex,
    newCleared: state.cleared,
    hitsOnTarget: hit ? 1 : 0,
    doubleAttempts: setupOk === true && third !== undefined ? 1 : 0,
    setupOk,
    dartsThrown,
  };
}

// GENAU EINMAL nach jeder bestaetigten Aufnahme.
export function resolveVisit(
  variant: DrillVariant,
  state: DoublesDrillPlayerState,
  result: DoublesDrillThrowResult,
  visitLimit: number
): void {
  state.visits += 1;
  state.totalDarts += result.dartsThrown;
  state.doubleAttempts += result.doubleAttempts;
  state.doubleHits += result.hitsOnTarget;
  if (result.setupOk) state.setupSuccess += 1;
  state.targetIndex = result.newTargetIndex;
  state.cleared = result.newCleared;
  state.progress = result.score;
  state.bestProgress = Math.max(state.bestProgress, state.progress);
  const total = drillTargets(variant).length;
  if (state.progress >= total || (visitLimit > 0 && state.visits >= visitLimit)) state.done = true;
}

// Wertung fuer Sieger/Rangliste: geschaffte Doppel zaehlen, bei
// Gleichstand gewinnt, wer weniger Darts gebraucht hat.
export function rankValue(variant: DrillVariant, state: DoublesDrillPlayerState): number {
  const progress = variant === "frustration" ? state.bestProgress : state.progress;
  return progress * 10000 - state.totalDarts;
}

export function currentTargetLabel(variant: DrillVariant, state: DoublesDrillPlayerState, liveIndex?: number): string | null {
  const targets = drillTargets(variant);
  if (variant === "double_race") {
    const window = raceWindow(state);
    return window.length > 0 ? window.map((i) => targetLabel(targets[i])).join(" · ") : null;
  }
  const idx = liveIndex ?? state.targetIndex;
  return idx < targets.length ? targetLabel(targets[idx]) : null;
}
