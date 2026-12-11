// Gemeinsame Typen fuer Profile/Spiele/Match-State (Phase E des
// Client-Rewrites, ~/.claude/plans/agile-brewing-wadler.md). Der
// fruehere REST-Client fuer das Python-Backend ist komplett entfallen -
// siehe data/ (Firestore) und engine/matchEngine.ts (Client-Engine).

export type Profile = {
  id: string;
  name: string;
  initials: string | null;
  color: string | null;
  is_guest: number;
  merged_into_profile_id: string | null;
  archived_at: string | null;
  created_at: string;
};

export type SettingField = {
  key: string;
  label: string;
  // "multiselect": mehrere Optionen gleichzeitig aktivierbar, Wert ist
  // ein Array von Option-Werten. Mindestens eine Option bleibt immer
  // aktiv (Tobias-Anforderung 16.09.2026, Ziel-Pool bei Random Segment
  // Training) - das Abwaehlen der letzten aktiven Option wird ignoriert.
  type: "toggle" | "select" | "number" | "multiselect";
  default: unknown;
  // "hint" pro Option ueberschreibt fuer diese Option den allgemeinen
  // Feld-Hint - Tobias-Feedback 11.09.2026: bei Optionen mit spuerbar
  // unterschiedlicher Bedeutung (z.B. Safehouse Standard/Easy/Off)
  // soll nur die Erklaerung der GEWAEHLTEN Option angezeigt werden,
  // nicht immer derselbe Text fuer alle Buttons.
  options?: { value: string | number; label: string; hint?: string }[];
  min?: number;
  max?: number;
  // "equals" akzeptiert auch ein Array, um ein Feld bei MEHREREN
  // Werten eines anderen Feldes anzuzeigen (z.B. Around the World:
  // "Zielwechsel" nur bei requiredHits 2 ODER 3 relevant).
  showIf?: { key: string; equals: unknown | unknown[] };
  // Kurzer Erklaerungstext unter der Einstellung (Tobias-Feedback
  // 10.09.2026: bei 121 war z.B. der Unterschied zwischen den
  // Safehouse-Optionen nicht selbsterklaerend).
  hint?: string;
  // Live berechneter Zusatztext unter dem Feld (der Wert aendert sich
  // mit der Eingabe, daher kein statischer "hint"). Aktuell nur
  // "pressureTargetAverage" - siehe GameSettingsForm.
  computedHint?: "pressureTargetAverage";
};

export type GameDefinition = {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  engineFamily: string;
  playerRange: [number, number];
  implemented: boolean;
  durationModes: string[];
  settingsSchema: SettingField[];
  // doubles_drill: welche Variante (hog | double_race | frustration).
  drillVariant?: string;
  // Familienspezifische Zusatzfelder (nur bei manchen Spielen gesetzt) -
  // targets: feste Zielroute (target_progression, z.B. Bob's 27).
  // catchRange: [von, bis] der Zahlenfolge (catch, z.B. Catch 40).
  // dartsPerCheckout: an der GameDefinition fest vorgegeben statt als
  // Einstellung waehlbar (z.B. 60 +/-, siehe engine.py _visitsPerAttempt).
  targets?: string[];
  catchRange?: [number, number];
  dartsPerCheckout?: number;
  // Spielstand kann gespeichert und spaeter unter "Offene Spiele" im
  // Setup fortgesetzt werden (bisher nur All Checkouts Challenge).
  supportsSaving?: boolean;
  // x01-Familie: Startwert des Legs (Default 170 fuer "170",
  // 501 fuer Pressure 501).
  startingScore?: number;
  // Schaltet bei der x01-Familie die Pressure-501-Regeln frei
  // (Dart-Limit, Ghost, Punktwertung, Leg-Ende je Spieler).
  pressureMode?: boolean;
};

export function defaultSettingsValues(schema: SettingField[]): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of schema) values[field.key] = field.default;
  return values;
}

// Live-Zustand eines Matches, wie ihn MatchEngine.toDict() liefert
// (engine/matchEngine.ts).
export type MatchPlayer = {
  id: string;
  name: string;
  // Fuers PlayerBadge im Redesign 16.09.2026 - kommt 1:1 vom
  // MatchPlayerRef, mit dem der Spieler dem Match hinzugefuegt wurde.
  color: string | null;
  initials: string | null;
  score: number | null;
  legsWon: number | null;
  setsWon: number | null;
  highestCheckout: number | null;
  highestLevel: number | null;
  runsCompleted: number | null;
  totalScore: number | null;
  bestRun: number | null;
  successfulCheckouts: number | null;
  attempts: number | null;
  successfulTargets: number | null;
  totalHits: number | null;
  totalDarts: number | null;
  singles: number | null;
  doubles: number | null;
  triples: number | null;
  perfectTargets: number | null;
  openNumbers: (number | string)[] | null;
  shanghaiCount: number | null;
  phaseScores: Record<string, number> | null;
  // Nur bei Grouping Championship gesetzt (Tobias-Feedback 11.09.2026):
  // eine Zeile pro bereits gespielter Runde (mm=null, wenn zu wenige
  // echte Board-Koordinaten vorlagen) + Index der bisher besten Runde.
  groupingRounds: { mm: number | null; score: number; hits: { triple: number; single: number; miss: number }; timestamp: number }[] | null;
  bestGroupingRoundIndex: number | null;
  // Nur bei Random Segment Training gesetzt (Tobias-Anforderung
  // 16.09.2026): ein Eintrag pro ABGESCHLOSSENEM Ziel, Basis fuer
  // Trefferquote, Gruppen-Aufschluesselung und die Liste der verfehlten
  // Ziele im Ergebnis-Screen.
  segmentResults:
    | {
        label: string;
        group: "large_single" | "small_single" | "double" | "triple" | "bull" | "single" | "segment";
        hit: boolean;
        dartsUsed: number;
      }[]
    | null;
  segmentTotalTargets: number | null;
  // Nur bei Pressure 501: Live-Werte fuer das Scoreboard. "diffToGhost"
  // ist positiv, wenn der Spieler VOR dem Ghost liegt (weniger Rest).
  // "dartsLeft" ist null, sobald das Ziel verfehlt ist - dann zaehlt
  // stattdessen "overtime" die Darts ueber dem Limit.
  pressure: {
    dartsThisLeg: number;
    dartLimit: number;
    ghostRemaining: number;
    diffToGhost: number;
    points: number;
    legDone: boolean;
    gameMode: "training" | "strict";
    targetMissed: boolean;
    dartsLeft: number | null;
    overtime: number;
    lastLeg: { darts: number; points: number; checkout: boolean; remaining: number; overtime: number; failed: boolean } | null;
  } | null;
  // Nur bei Pressure 501, fuer die Endauswertung.
  pressureSummary: {
    points: number;
    maxPoints: number;
    average: number | null;
    legsPlayed: number;
    targetsReached: number;
    avgOvertime: number | null;
    legsWonVsGhostPercent: number | null;
    avgDartsPerLeg: number | null;
    checkoutPercent: number | null;
    avgRemainingOnAbort: number | null;
    averageAhead: number | null;
    averageBehind: number | null;
    dartLimit: number;
  } | null;
  // Neue Trainingsspiele (Hog, Double Race, Frustration, Checkout-Block):
  // generische Endauswertung - Rangwert, Kurztext fuer die Rangliste und
  // Detailzeilen fuer die Ergebniskarte.
  drillSummary?: { rankValue: number; resultText: string; lines: string[] } | null;
};

// "coords" nur gesetzt, wenn das Board echte Koordinaten fuer diesen
// Wurf gemeldet hat (nicht bei manueller Eingabe) - normalisiert,
// 1.0 = 170mm vom Bullseye-Zentrum, siehe CLAUDE.md "Verifizierte
// Koordinaten-Skala" (16.09.2026). Fuer die Live-Anzeige der
// Einschlagpunkte im Spielbildschirm (BoardPanel).
export type MatchThrow = { throwSeq: number; label: string; coords?: { x: number; y: number } };

export type MatchVisit = { playerId: string; throws: MatchThrow[] };

export type MatchState = {
  matchId: string;
  gameId: string;
  gameName: string;
  engineFamily: string;
  settings: Record<string, unknown>;
  players: MatchPlayer[];
  activePlayerId: string;
  currentVisitThrows: MatchThrow[];
  target: string | null;
  phase: string | null;
  checkoutSuggestion: string[] | null;
  // Bei Random Checkout (geteilter Versuchs-Zaehler, "CHECKOUT X von Y",
  // total=null bei Endless) und Grouping Championship ("RUNDE X von 20")
  // gesetzt - "label" steuert die Beschriftung im Game Screen.
  attemptInfo: { current: number; total: number | null; label: string } | null;
  // Nur bei Random Segment Training: verbleibende Darts fuer das
  // AKTUELLE Ziel (das Budget gehoert zum Ziel, nicht zur Aufnahme) und
  // Vorschau auf das naechste Ziel. remainingDarts ist null, wenn das
  // Budget unbegrenzt ist ("Ziel bleibt offen, bis getroffen") - dann
  // ist dartsOnTarget die sinnvolle Anzeige.
  segmentInfo: {
    remainingDarts: number | null;
    dartsOnTarget: number;
    nextTarget: string | null;
    // Modus "Fixed": remainingDarts = verbleibende Darts insgesamt
    fixed?: boolean;
  } | null;
  // Neue Trainingsspiele (Hog, Double Race, Frustration, Checkout-
  // Block): eine Zeile Spielstand-Info, und beim Double Race ein
  // eigenes Ziel je Dart.
  drillInfo?: string | null;
  // Nur bei der All Checkouts Challenge: bisher gecheckte Werte mit
  // Dart-Weg und Spieler (aelteste zuerst), sonst null.
  // Anzahl der Checkouts, die in dieser Partie zu spielen sind (ab der
  // gewaehlten Startzahl), nur All Checkouts Challenge.
  checkoutTotal?: number | null;
  checkoutLog?: { value: number; route: string[]; playerId: string; playerName: string }[] | null;
  aimTargets?: string[] | null;
  // Nur bei Pressure 501: Kopfzeilen-Infos (Dart-Limit, Ziel-Average,
  // Out-Modus, Anzahl Legs).
  pressureInfo: {
    dartLimit: number;
    targetAverage: number;
    outMode: string;
    totalLegs: number;
    gameMode: "training" | "strict";
  } | null;
  round: number;
  legNumber: number | null;
  setNumber: number | null;
  pendingConfirmation: boolean;
  pendingOutcome: "bust" | "checkout" | "target_done" | "round_done" | "player_done" | "continue" | null;
  history: MatchVisit[];
  canUndo: boolean;
  finished: boolean;
  winnerId: string | null;
  winnerName: string | null;
};

export type Segment = { number: number; multiplier: number };

// SPEC §5/§34/§35: dauerhafte Profil-Statistiken, ueber alle
// abgeschlossenen Matches hinweg berechnet (data/stats.ts).
export type ProfileGameStats = {
  gamesPlayed: number;
  wins: number;
  best: number | null;
  metricName: string | null;
  gameName: string;
};

export type ProfileHistoryEntry = {
  matchId: string;
  gameId: string;
  gameName: string;
  finishedAt: string;
  won: boolean;
  metricName: string | null;
  metricValue: number | null;
};

export type ProfileStats = {
  gamesPlayed: number;
  wins: number;
  winPercent: number | null;
  accuracy: number | null;
  singlePercent: number | null;
  doublePercent: number | null;
  triplePercent: number | null;
  bullPercent: number | null;
  checkoutPercent: number | null;
  averageCheckoutDarts: number | null;
  highestCheckout: number;
  scoringAverage: number | null;
  perGame: Record<string, ProfileGameStats>;
  history: ProfileHistoryEntry[];
};

export type LeaderboardEntry = { profileId: string; name: string; color: string | null; value: number };
export type Leaderboard = { configHash: string; configLabel: string; metricName: string; entries: LeaderboardEntry[] };

