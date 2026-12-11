// Port von backend/engine/engine.py (Phase C/D des Client-Rewrites,
// siehe ~/.claude/plans/agile-brewing-wadler.md). Echtes Event-Sourcing:
// der Spielzustand ist IMMER ein Replay des Event-Logs - Korrektur und
// Undo aendern nur das Log, nie den State direkt.
//
// Phase D ergaenzt die letzten 6 Engine-Familien (9 Spiele) neben dem
// in Phase C portierten x01 ("170") - damit sind jetzt alle 10 Spiele
// auf die Client-Engine portiert.
//
// Event-Typen (identisch zum Python-Original):
//   MATCH_STARTED           - einmalig, traegt bei random_checkout/
//                             catch die vorab erzeugte Zufallssequenz
//   THROW                    - {throwSeq, segment, source}
//   VISIT_CONFIRMED          - Takeout-Bestaetigung
//   CORRECT_THROW             - {targetThrowSeq, segment}
//   ROUND_RANDOM_GENERATED   - neues Zufallsziel fuer Endless-Runden
import { throwLabel } from "../board/autodartsAdapter";
import { GameDefinition, MatchPlayer, MatchState, MatchThrow } from "../api";
import { suggestRoute } from "./checkout";
import * as accuracyProgressionFamily from "./families/accuracyProgression";
import * as allCheckoutsFamily from "./families/allCheckouts";
import * as catchFamily from "./families/catch";
import * as checkoutBlockFamily from "./families/checkoutBlock";
import * as doublesDrillFamily from "./families/doublesDrill";
import * as checkoutRangeFamily from "./families/checkoutRange";
import * as groupingFamily from "./families/grouping";
import * as jdcFamily from "./families/jdc";
import * as randomCheckoutFamily from "./families/randomCheckout";
import * as randomSegmentFamily from "./families/randomSegment";
import * as targetProgressionFamily from "./families/targetProgression";
import * as x01Family from "./families/x01";
import { CheckoutMode, Segment, segmentValue } from "./scoring";

export type MatchPlayerRef = { id: string; name: string; color?: string | null; initials?: string | null };

// "coords" nur fuer Grouping Championship genutzt (Tobias-Feedback
// 11.09.2026) - bei allen anderen Familien einfach ungenutzt
// durchgereicht. "at" auf VISIT_CONFIRMED: einmalig beim Bestaetigen
// erzeugter Zeitstempel, damit ein Replay deterministisch bleibt
// (gleiches Prinzip wie ROUND_RANDOM_GENERATED).
type ThrowEvent = {
  type: "THROW";
  payload: { throwSeq: number; segment: Segment; source: string; coords?: { x: number; y: number } };
};
type VisitConfirmedEvent = { type: "VISIT_CONFIRMED"; payload: { at?: number } };
type CorrectThrowEvent = { type: "CORRECT_THROW"; payload: { targetThrowSeq: number; segment: Segment } };
type MatchStartedEvent = {
  type: "MATCH_STARTED";
  payload: { randomTargets?: number[]; catchTargets?: number[]; segmentTargets?: randomSegmentFamily.SegmentTarget[] };
};
type RoundRandomGeneratedEvent = { type: "ROUND_RANDOM_GENERATED"; payload: { value: number } };
export type MatchEvent = ThrowEvent | VisitConfirmedEvent | CorrectThrowEvent | MatchStartedEvent | RoundRandomGeneratedEvent;

const VISIT_DART_CAP = 3;
const HISTORY_LIMIT = 3;

const FORCES_VISIT_END: Record<string, Set<string>> = {
  x01: new Set(["bust", "checkout"]),
  random_checkout: new Set(["bust", "checkout"]),
  checkout_range: new Set(["bust", "checkout"]),
  catch: new Set(["bust", "checkout"]),
  target_progression: new Set(["target_done"]),
  accuracy_progression: new Set(["target_done"]),
  jdc: new Set(["target_done"]),
  grouping: new Set(["round_done"]),
  // Beendet die Aufnahme sofort, sobald die Zielliste eines Spielers
  // durch ist - die restlichen Darts dieser Aufnahme haetten kein Ziel
  // mehr. Ein TREFFER beendet die Aufnahme dagegen NICHT: das naechste
  // Ziel laeuft bewusst mitten in der Aufnahme weiter.
  random_segment: new Set(["player_done"]),
  // Race: weniger als 3 offene Doppel = kuerzere Aufnahme ("visit_done").
  doubles_drill: new Set(["player_done", "visit_done"]),
  checkout_block: new Set(["bust", "checkout"]),
  all_checkouts: new Set(["bust", "checkout"]),
};

const COUNTDOWN_FIELD: Record<string, string> = {
  x01: "score",
  target_progression: "score",
  random_checkout: "attemptRemaining",
  checkout_range: "attemptRemaining",
  catch: "attemptRemaining",
  jdc: "runScore",
  grouping: "totalScore",
  random_segment: "hitTargets",
  doubles_drill: "progress",
  checkout_block: "attemptRemaining",
  all_checkouts: "attemptRemaining",
};

const X01_MATCH_MODE_LEGS: Record<string, number> = { "1_leg": 1, bo3: 2, bo5: 3, bo7: 4 };
const BOBS27_MODE_RUNS: Record<string, number> = { single: 1, bo3: 3, bo5: 5 };

// Spielerwechsel und Versuchs-Fortschritt sind ZWEI GETRENNTE Dinge.
// Nach JEDER Aufnahme (Takeout) wechselt immer der Spieler (siehe
// advanceToNextEligiblePlayer). Die Einstellung "Darts per Checkout"
// bestimmt unabhaengig davon, wie viele eigene Aufnahmen ein Spieler
// insgesamt fuer EINEN Checkout-Versuch bekommt (abwechselnd mit den
// anderen Spielern, nicht am Stueck) - siehe commitTaskVisit/
// maybeAdvanceTaskRound. catch nutzt dieselbe Maschinerie, aber mit
// fest 6 Darts (nicht einstellbar) und OHNE "stay on fail".
const TASK_BASED_FAMILIES = new Set(["checkout_range", "random_checkout", "catch", "checkout_block"]);
const DEFAULT_DARTS_PER_CHECKOUT: Record<string, number> = { checkout_range: 9, random_checkout: 6, catch: 6, checkout_block: 6 };
const TASK_NOMINAL_FIELD: Record<string, string> = {
  checkout_range: "level",
  catch: "level",
  random_checkout: "remaining",
  checkout_block: "level",
};

// player_state ist je Familie unterschiedlich geformt - hier bewusst
// als "irgendein Objekt" typisiert (wie im Python-Original ein plain
// dict).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PlayerState = Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ThrowResult = Record<string, any>;

export class MatchEngine {
  matchId: string;
  game: GameDefinition;
  players: MatchPlayerRef[];
  settings: Record<string, unknown>;
  familyName: string;

  events: MatchEvent[] = [];

  activeIndex = 0;
  currentVisitThrows: Segment[] = [];
  currentVisitSeqs: number[] = [];
  currentVisitCoords: ({ x: number; y: number } | undefined)[] = [];
  roundNumber = 1;
  legNumber = 1;
  setNumber = 1;
  startingPlayerIndex = 0;
  finished = false;
  winnerId: string | null = null;
  pendingConfirmation = false;
  pendingOutcome: string | null = null;
  visitHistory: { playerId: string; throws: MatchThrow[] }[] = [];

  // Vollstaendige Protokolle fuer Profil-Statistiken (Phase E) - jeder
  // tatsaechlich gezaehlte Wurf bzw. jede bestaetigte Aufnahme des
  // GANZEN Matches, unabhaengig von der Spielfamilie.
  throwLog: { playerId: string; segment: Segment }[] = [];
  visitLog: { playerId: string; throws: Segment[]; outcome: string | null; value: number }[] = [];

  randomTargetIndex = 0;
  randomTargets: number[] = [];
  catchTargets: number[] = [];
  // Gemeinsame Zielsequenz fuer Random Segment Training - einmal pro
  // Match erzeugt, im MATCH_STARTED-Event festgehalten (Fairness SPEC §8
  // + identische Sequenz beim Fortsetzen nach Neustart).
  segmentTargets: randomSegmentFamily.SegmentTarget[] = [];

  playerStates: Record<string, PlayerState> = {};

  // All Checkouts Challenge: Liste der bisher gecheckten Werte mit Dart-
  // Weg und Spieler (aelteste zuerst). Entsteht beim Replay wie alles
  // andere - Undo und Korrekturen stimmen damit automatisch.
  allCheckoutsLog: { value: number; playerId: string; route: string[] }[] = [];

  constructor(
    matchId: string,
    game: GameDefinition,
    players: MatchPlayerRef[],
    settings: Record<string, unknown>,
    events?: MatchEvent[]
  ) {
    this.matchId = matchId;
    this.game = game;
    this.players = players;
    this.settings = settings;
    this.familyName = game.engineFamily;

    if (events) {
      this.events = [...events];
    } else {
      const payload: MatchStartedEvent["payload"] = {};
      if (this.familyName === "random_checkout") payload.randomTargets = this.generateRandomTargets();
      if (this.familyName === "catch") payload.catchTargets = this.generateCatchTargets();
      if (this.familyName === "random_segment") payload.segmentTargets = this.generateSegmentTargets();
      this.append("MATCH_STARTED", payload);
    }
    this.replay();
  }

  // ------------------------------------------------------------ Event-Log
  private append(type: MatchEvent["type"], payload: Record<string, unknown>): void {
    this.events.push({ type, payload } as MatchEvent);
  }

  private nextThrowSeq(): number {
    const seqs = this.events
      .filter((e): e is ThrowEvent => e.type === "THROW")
      .map((e) => e.payload.throwSeq);
    return seqs.length > 0 ? Math.max(...seqs) + 1 : 0;
  }

  // Neuer Wurf vom Board (oder manuell via + DART). Waehrend eine
  // Aufnahme auf Bestaetigung wartet, werden keine weiteren Darts
  // gezaehlt - erst confirmVisit() oder correctThrow() aendern wieder
  // etwas.
  handleThrow(
    _label: string,
    raw: { segment?: Segment; coords?: { x: number; y: number } },
    source: "auto" | "manual" = "auto"
  ): boolean {
    if (this.finished || this.pendingConfirmation) return false;
    const segment = raw.segment ?? { number: 0, multiplier: 0 };
    const payload: Record<string, unknown> = { throwSeq: this.nextThrowSeq(), segment, source };
    // "coords" nur setzen, wenn tatsaechlich vorhanden - Firestore lehnt
    // "undefined" als Feldwert ab (setDoc() wirft sonst einen Fehler und
    // das GESAMTE Match wuerde nicht mehr gespeichert werden koennen).
    if (raw.coords) payload.coords = raw.coords;
    this.append("THROW", payload);
    this.replay();
    return true;
  }

  // + DART: manuell erfasster Dart, technisch identisch zu einem
  // automatisch erkannten Wurf - hat naturgemaess keine Board-coords.
  addManualThrow(segment: Segment): boolean {
    return this.handleThrow(throwLabel(segment), { segment }, "manual");
  }

  // Takeout-Bestaetigung oder manueller "Aufnahme bestaetigen"-
  // Fallback. Erst danach greifen Spielerwechsel, Leg-/Run-Wechsel.
  confirmVisit(): boolean {
    if (this.currentVisitThrows.length === 0) return false;
    this.append("VISIT_CONFIRMED", { at: Date.now() });
    this.replay();
    this.ensureEndlessTarget();
    return true;
  }

  // Korrigiert einen beliebigen Wurf (aktuelle ODER vergangene
  // Aufnahme) - der urspruengliche Wurf bleibt im Log stehen, gilt beim
  // Replay aber als ersetzt.
  correctThrow(targetThrowSeq: number, segment: Segment): boolean {
    const exists = this.events.some((e) => e.type === "THROW" && e.payload.throwSeq === targetThrowSeq);
    if (!exists) return false;
    this.append("CORRECT_THROW", { targetThrowSeq, segment });
    this.replay();
    this.ensureEndlessTarget();
    return true;
  }

  // Entfernt das letzte Event (Wurf, Bestaetigung oder Korrektur) und
  // spielt neu ab - macht dadurch automatisch auch bereits vollzogene
  // Spieler-/Leg-Wechsel rueckgaengig.
  undo(): boolean {
    if (this.events.length <= 1) return false; // nur MATCH_STARTED uebrig
    this.events.pop();
    this.replay();
    return true;
  }

  // Erzeugt bei Bedarf das naechste Zufallsziel fuer Endless Random
  // Checkout - als eigenes Event, damit Replay deterministisch bleibt
  // (kein Math.random() waehrend replay()).
  private ensureEndlessTarget(): void {
    if (this.familyName !== "random_checkout" || this.finished) return;
    if (!Boolean(this.settings.endless)) return;
    if (this.randomTargetIndex < this.randomTargets.length) return;
    const lo = Number(this.settings.minCheckout ?? 40);
    const hi = Number(this.settings.maxCheckout ?? 120);
    this.append("ROUND_RANDOM_GENERATED", { value: randomInt(lo, hi) });
    this.replay();
  }

  private generateRandomTargets(): number[] {
    const lo = Number(this.settings.minCheckout ?? 40);
    const hi = Number(this.settings.maxCheckout ?? 120);
    const endless = Boolean(this.settings.endless);
    const count = endless ? 1 : Number(this.settings.numberOfCheckouts ?? 20);
    return Array.from({ length: Math.max(count, 1) }, () => randomInt(lo, hi));
  }

  // Einmal pro Match erzeugte Zahlenfolge (Fairness: alle Spieler
  // durchlaufen dieselbe Folge) - bei Shuffle gemischt, sonst
  // aufsteigend. Wird im MATCH_STARTED-Event festgehalten, damit
  // Replay deterministisch bleibt.
  private generateCatchTargets(): number[] {
    const [lo, hi] = this.game.catchRange ?? [41, 81];
    const values = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    if (Boolean(this.settings.shuffle)) shuffleInPlace(values);
    return values;
  }

  // Zielsequenz fuer Random Segment Training - EINMAL pro Match erzeugt
  // (im MATCH_STARTED-Event festgehalten), damit alle Spieler dieselbe
  // Reihenfolge bekommen und ein Resume nach Neustart identisch ist.
  private generateSegmentTargets(): randomSegmentFamily.SegmentTarget[] {
    if (this.isFixedSegmentMode()) {
      const fixedNumber = Number(this.settings.fixedNumber ?? 20);
      const number = fixedNumber === 25 || (fixedNumber >= 1 && fixedNumber <= 20) ? fixedNumber : 20;
      const ringRaw = String(this.settings.fixedRing ?? "triple");
      const ring = (["single", "double", "triple", "segment"].includes(ringRaw) ? ringRaw : "triple") as randomSegmentFamily.FixedRing;
      const darts = Math.min(99, Math.max(1, Math.round(Number(this.settings.fixedDarts ?? 30)) || 30));
      return randomSegmentFamily.fixedTargets(number, ring, darts);
    }
    const groups = this.segmentPoolGroups();
    const count = Number(this.settings.numberOfTargets ?? 20);
    return randomSegmentFamily.generateTargets(randomSegmentFamily.buildTargetPool(groups), Math.max(1, count));
  }

  // Der Zielpool ist die Vereinigung der aktivierten Gruppen. Faellt die
  // Einstellung weg oder ist sie leer, greift derselbe Default wie im
  // Setup-Screen (staticGames.ts), damit nie eine leere Sequenz entsteht.
  private segmentPoolGroups(): randomSegmentFamily.SegmentTargetGroup[] {
    const raw = this.settings.targetPool;
    const groups = Array.isArray(raw) ? (raw as randomSegmentFamily.SegmentTargetGroup[]) : [];
    return groups.length > 0 ? groups : ["large_single", "double", "triple"];
  }

  // Modus "Fixed" (X Darts auf Zahl Y). Fehlt die Einstellung (aeltere
  // Matches), ist es der bisherige Zufallsmodus.
  private isFixedSegmentMode(): boolean {
    return this.familyName === "random_segment" && this.settings.targetMode === "fixed";
  }

  // 0 = unbegrenzt ("Ziel bleibt offen, bis es getroffen wurde", siehe
  // randomSegment.UNLIMITED_DARTS). Ungueltige/fehlende Werte fallen auf
  // den Default 3 zurueck, damit nie versehentlich "unbegrenzt" entsteht.
  private segmentDartsPerTarget(): number {
    if (this.isFixedSegmentMode()) return 1; // jeder Dart = ein Ziel
    const raw = this.settings.dartsPerTarget;
    if (raw === undefined || raw === null) return 3;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return 3;
    return value;
  }

  // ------------------------------------------------------------ Replay
  private replay(): void {
    this.activeIndex = 0;
    this.currentVisitThrows = [];
    this.currentVisitSeqs = [];
    this.currentVisitCoords = [];
    this.roundNumber = 1;
    this.legNumber = 1;
    this.setNumber = 1;
    this.startingPlayerIndex = 0;
    this.finished = false;
    this.winnerId = null;
    this.pendingConfirmation = false;
    this.pendingOutcome = null;
    this.visitHistory = [];
    this.throwLog = [];
    this.visitLog = [];

    this.randomTargetIndex = 0;
    this.allCheckoutsLog = [];
    const startPayload = this.events[0]?.payload as MatchStartedEvent["payload"];
    this.randomTargets = [...(startPayload?.randomTargets ?? [])];
    this.catchTargets = [...(startPayload?.catchTargets ?? [])];
    this.segmentTargets = [...(startPayload?.segmentTargets ?? [])];

    this.playerStates = {};
    for (const p of this.players) {
      this.playerStates[p.id] = this.createPlayerState();
    }

    const corrections = new Map<number, Segment>();
    for (const e of this.events) {
      if (e.type === "CORRECT_THROW") corrections.set(e.payload.targetThrowSeq, e.payload.segment);
    }

    for (const e of this.events) {
      if (e.type === "THROW") {
        const segment = corrections.get(e.payload.throwSeq) ?? e.payload.segment;
        this.replayThrow(segment, e.payload.throwSeq, e.payload.coords);
      } else if (e.type === "VISIT_CONFIRMED") {
        this.replayConfirm(e.payload.at ?? Date.now());
      } else if (e.type === "ROUND_RANDOM_GENERATED") {
        this.randomTargets.push(e.payload.value);
      }
    }
  }

  private createPlayerState(): PlayerState {
    switch (this.familyName) {
      case "x01":
        return x01Family.createPlayerState(this.startingScore());
      case "random_checkout":
        return randomCheckoutFamily.createPlayerState(this.randomTargets[0] ?? 0);
      case "target_progression":
        return targetProgressionFamily.createPlayerState(this.game.targets ?? targetProgressionFamily.BOBS27_TARGETS);
      case "checkout_range":
        return checkoutRangeFamily.createPlayerState(this.settings);
      case "catch":
        return catchFamily.createPlayerState(this.catchTargets);
      case "accuracy_progression":
        return accuracyProgressionFamily.createPlayerState(accuracyProgressionFamily.buildOpenNumbers(this.settings));
      case "jdc":
        return jdcFamily.createPlayerState();
      case "grouping":
        return groupingFamily.createPlayerState();
      case "random_segment":
        return randomSegmentFamily.createPlayerState();
      case "doubles_drill":
        return doublesDrillFamily.createPlayerState(this.drillVariant());
      case "checkout_block":
        return checkoutBlockFamily.createPlayerState(this.settings);
      case "all_checkouts":
        return allCheckoutsFamily.createPlayerState(this.allCheckoutValues(), this.allCheckoutsStart());
      default:
        throw new Error(`Unknown engine family "${this.familyName}"`);
    }
  }

  // Gueltige Checkout-Werte des gewaehlten Modus (berechnet, siehe
  // families/allCheckouts.ts) - leer fuer alle anderen Familien.
  private allCheckoutValues(): number[] {
    return allCheckoutsFamily.checkoutValues(allCheckoutsFamily.normalizeMode(this.settings.checkoutMode));
  }

  private allCheckoutsStart(): number {
    return allCheckoutsFamily.startIndex(this.allCheckoutValues(), this.settings);
  }

  // Sieger der All Checkouts Challenge: die meisten gecheckten Runden, bei
  // Gleichstand die wenigsten Versuche.
  private allCheckoutsWinner(): string {
    return this.players.reduce((best, p) => {
      const a = this.playerStates[p.id] as allCheckoutsFamily.AllCheckoutsPlayerState;
      const b = this.playerStates[best.id] as allCheckoutsFamily.AllCheckoutsPlayerState;
      if (a.successfulCheckouts !== b.successfulCheckouts) return a.successfulCheckouts > b.successfulCheckouts ? p : best;
      return a.attempts < b.attempts ? p : best;
    }).id;
  }

  private currentRandomTarget(): number {
    return this.randomTargets[this.randomTargetIndex];
  }

  private replayThrow(segment: Segment, throwSeq: number, coords?: { x: number; y: number }): void {
    if (this.finished || this.pendingConfirmation) {
      // Kann bei einer Korrektur passieren, die eine fruehere Aufnahme
      // rueckwirkend zum Bust/Checkout macht - danach geworfene Darts
      // derselben (jetzt schon abgeschlossenen) Aufnahme werden beim
      // Replay bewusst ignoriert.
      return;
    }
    this.currentVisitThrows.push(segment);
    this.currentVisitSeqs.push(throwSeq);
    this.currentVisitCoords.push(coords);

    const activeId = this.players[this.activeIndex].id;
    this.throwLog.push({ playerId: activeId, segment });
    const state = this.playerStates[activeId];
    const result = this.applyThrow(state, this.currentVisitThrows);

    const forcesEnd = FORCES_VISIT_END[this.familyName]?.has(result.outcome as string) ?? false;
    if (forcesEnd || this.currentVisitThrows.length >= VISIT_DART_CAP) {
      this.pendingConfirmation = true;
      this.pendingOutcome = (result.outcome as string) ?? null;
    }
  }

  private replayConfirm(at: number): void {
    if (this.currentVisitThrows.length === 0) return; // nichts zu bestaetigen
    const activeId = this.players[this.activeIndex].id;
    const state = this.playerStates[activeId];
    const { throws: throwsForEvaluation, coords: coordsForEvaluation } = this.padIncompleteVisitIfNeeded(
      this.currentVisitThrows,
      this.currentVisitCoords,
      state
    );
    const result = this.applyThrow(state, throwsForEvaluation, coordsForEvaluation);
    this.commitVisit(activeId, result, at);
    this.pendingConfirmation = false;
    this.pendingOutcome = null;
  }

  // Ein Board-Takeout kann vor dem 3. Dart kommen (Darts vorzeitig
  // abgeraeumt, oder ein Dart wurde nicht erkannt) - bei Familien, die
  // IMMER exakt 3 Darts zum Werten brauchen (target_progression,
  // accuracy_progression, grouping, JDCs Shanghai-Phasen; die Doubles-
  // Phase sowie alle Countdown-Familien werten dagegen mit jeder Dart-
  // Anzahl schon korrekt), liefert applyThrow() sonst ein leeres
  // "continue"-Ergebnis OHNE endingTarget/hitNumbers/score. commitVisit
  // wuerde das faelschlich als abgeschlossene Aufnahme behandeln und
  // z.B. bei Around the World auf die ALLERERSTE offene Zahl
  // zurueckspringen (Tobias-Feedback 10.09.2026). Fehlende Darts
  // zaehlen deshalb als Fehlwurf (ohne Koordinaten) - NUR fuer die
  // applyThrow()-Auswertung, throwLog/visitLog/visitHistory nutzen
  // weiterhin ausschliesslich die tatsaechlich geworfenen Darts (siehe
  // commitVisit).
  private padIncompleteVisitIfNeeded(
    throws: Segment[],
    coords: ({ x: number; y: number } | undefined)[],
    state: PlayerState
  ): { throws: Segment[]; coords: ({ x: number; y: number } | undefined)[] } {
    if (throws.length >= VISIT_DART_CAP) return { throws, coords };
    const needsFullVisit =
      this.familyName === "target_progression" ||
      this.familyName === "accuracy_progression" ||
      this.familyName === "grouping" ||
      (this.familyName === "jdc" && jdcFamily.currentPhase(state as jdcFamily.JdcPlayerState) !== "doubles");
    if (!needsFullVisit) return { throws, coords };
    const paddedThrows = [...throws];
    const paddedCoords = [...coords];
    while (paddedThrows.length < VISIT_DART_CAP) {
      paddedThrows.push({ number: 0, multiplier: 0 });
      paddedCoords.push(undefined);
    }
    return { throws: paddedThrows, coords: paddedCoords };
  }

  private applyThrow(
    state: PlayerState,
    visitThrows: Segment[],
    visitCoords?: ({ x: number; y: number } | undefined)[]
  ): ThrowResult {
    switch (this.familyName) {
      case "x01":
        return x01Family.applyThrow(state as x01Family.X01PlayerState, visitThrows, this.settings);
      case "random_checkout":
        return randomCheckoutFamily.applyThrow(state as randomCheckoutFamily.RandomCheckoutPlayerState, visitThrows);
      case "checkout_range":
        return checkoutRangeFamily.applyThrow(state as checkoutRangeFamily.CheckoutRangePlayerState, visitThrows, this.settings);
      case "catch":
        return catchFamily.applyThrow(state as catchFamily.CatchPlayerState, visitThrows);
      case "grouping":
        return groupingFamily.applyThrow(state as groupingFamily.GroupingPlayerState, visitThrows, visitCoords ?? []);
      case "random_segment":
        return randomSegmentFamily.applyThrow(
          state as randomSegmentFamily.RandomSegmentPlayerState,
          visitThrows,
          this.segmentTargets,
          this.segmentDartsPerTarget()
        );
      case "target_progression":
        return targetProgressionFamily.applyThrow(state as targetProgressionFamily.TargetProgressionPlayerState, visitThrows);
      case "accuracy_progression":
        return accuracyProgressionFamily.applyThrow(
          state as accuracyProgressionFamily.AccuracyProgressionPlayerState,
          visitThrows,
          this.settings
        );
      case "jdc":
        return jdcFamily.applyThrow(state as jdcFamily.JdcPlayerState, visitThrows);
      case "doubles_drill":
        return doublesDrillFamily.applyThrow(
          this.drillVariant(),
          state as doublesDrillFamily.DoublesDrillPlayerState,
          visitThrows,
          doublesDrillFamily.drillSettings(this.settings)
        );
      case "checkout_block":
        return checkoutBlockFamily.applyThrow(state as checkoutBlockFamily.CheckoutBlockPlayerState, visitThrows);
      case "all_checkouts":
        return allCheckoutsFamily.applyThrow(
          state as allCheckoutsFamily.AllCheckoutsPlayerState,
          visitThrows,
          allCheckoutsFamily.normalizeMode(this.settings.checkoutMode)
        );
      default:
        throw new Error(`Unknown engine family "${this.familyName}"`);
    }
  }

  // ------------------------------------------------------------ commit (nach Bestaetigung)
  private commitVisit(playerId: string, result: ThrowResult, at: number = Date.now()): void {
    const state = this.playerStates[playerId];
    const outcome = (result.outcome as string) ?? null;
    const checkoutValue = this.currentVisitThrows.reduce((sum, t) => sum + segmentValue(t), 0);

    this.visitLog.push({ playerId, throws: [...this.currentVisitThrows], outcome, value: checkoutValue });

    this.visitHistory.push({
      playerId,
      throws: this.currentVisitSeqs.map((seq, i) => ({ throwSeq: seq, label: throwLabel(this.currentVisitThrows[i]) })),
    });
    this.visitHistory = this.visitHistory.slice(-HISTORY_LIMIT);

    if (this.familyName === "x01" && this.isPressureMode()) {
      this.commitPressureVisit(playerId, result, outcome);
      return;
    }

    if (this.familyName === "x01") {
      state.score = result.score;
      if (outcome === "checkout") {
        state.legsWon += 1;
        if (checkoutValue > state.highestCheckout) state.highestCheckout = checkoutValue;
        this.maybeFinishMatchX01(playerId);
        if (!this.finished) {
          this.startNewLeg();
          this.clearVisit();
          return; // startNewLeg hat den naechsten Spieler schon gesetzt
        }
      }
      this.clearVisit();
      if (!this.finished) this.advancePlayer();
      return;
    }

    if (this.familyName === "all_checkouts") {
      // Geteilter Fortschritt: ein Checkout schliesst die Runde fuer alle
      // (der Werfer bekommt sie gutgeschrieben), sonst bleibt die Runde
      // bestehen. Der Spieler wechselt nach JEDER Aufnahme.
      if (outcome === "checkout") {
        this.allCheckoutsLog.push({
          value: this.allCheckoutValues()[state.roundIndex],
          playerId,
          route: this.currentVisitThrows.map((t) => throwLabel(t)),
        });
      }
      const resolution = allCheckoutsFamily.resolveVisit(
        this.playerStates as Record<string, allCheckoutsFamily.AllCheckoutsPlayerState>,
        playerId,
        this.allCheckoutValues(),
        outcome === "checkout"
      );
      this.clearVisit();
      if (resolution.finished) {
        this.finished = true;
        this.winnerId = this.allCheckoutsWinner();
        return;
      }
      this.advancePlayer();
      return;
    }

    if (TASK_BASED_FAMILIES.has(this.familyName)) {
      // Spielerwechsel (IMMER nach jeder Aufnahme) und Versuchs-
      // Fortschritt ("Darts per Checkout" - mehrere eigene Aufnahmen
      // pro Versuch, abwechselnd mit den anderen Spielern) sind zwei
      // getrennte Berechnungen.
      this.commitTaskVisit(state, result);
      if (this.familyName === "checkout_range") this.maybeFinishCheckoutRange(playerId);
      else if (this.familyName === "catch") this.maybeFinishCatch(playerId);
      else if (this.familyName === "checkout_block") this.maybeFinishCheckoutBlock();
      this.clearVisit();
      if (!this.finished) this.maybeAdvanceTaskRound();
      if (!this.finished) this.advanceToNextEligiblePlayer();
      return;
    }

    if (this.familyName === "target_progression") {
      state.score = result.score;
      state.targetIndex += 1;
      this.clearVisit();
      this.maybeFinishRun(playerId);
      if (!this.finished) this.advancePlayer();
      return;
    }

    if (this.familyName === "jdc") {
      jdcFamily.resolveVisit(state as jdcFamily.JdcPlayerState, result as jdcFamily.JdcThrowResult);
      this.clearVisit();
      this.maybeFinishJdc(playerId);
      if (!this.finished) this.advancePlayer();
      return;
    }

    if (this.familyName === "random_segment") {
      // Der Zielfortschritt steckt komplett im simulierten Ergebnis
      // (das Budget kann ueber Aufnahmegrenzen laufen) - hier wird er
      // nur festgeschrieben. Fertige Spieler werden bei der Rotation
      // uebersprungen, das Match endet, wenn ALLE durch sind.
      randomSegmentFamily.resolveVisit(
        state as randomSegmentFamily.RandomSegmentPlayerState,
        result as randomSegmentFamily.RandomSegmentThrowResult
      );
      this.clearVisit();
      this.maybeFinishRandomSegment();
      if (!this.finished) this.advanceToNextUnfinishedSegmentPlayer();
      return;
    }

    if (this.familyName === "doubles_drill") {
      // Jeder Spieler spielt seine Aufnahmen (bzw. bis alle Doppel
      // geschafft sind), fertige Spieler werden uebersprungen.
      doublesDrillFamily.resolveVisit(
        this.drillVariant(),
        state as doublesDrillFamily.DoublesDrillPlayerState,
        result as doublesDrillFamily.DoublesDrillThrowResult,
        this.drillVisitLimit()
      );
      this.clearVisit();
      this.maybeFinishDoublesDrill();
      if (!this.finished) this.advanceToNextUnfinishedDrillPlayer();
      return;
    }

    if (this.familyName === "grouping") {
      // Alle Spieler bekommen fair dieselbe Rundenzahl (anders als
      // Around the World) - das Match endet erst, wenn JEDER seine 20
      // Runden fertig hat, ein bereits fertiger Spieler wird beim
      // Weiterreichen uebersprungen (siehe advanceToNextUnfinishedGroupingPlayer).
      groupingFamily.resolveVisit(state as groupingFamily.GroupingPlayerState, result as groupingFamily.GroupingThrowResult, at);
      this.clearVisit();
      this.maybeFinishGrouping();
      if (!this.finished) this.advanceToNextUnfinishedGroupingPlayer();
      return;
    }

    if (this.familyName === "accuracy_progression") {
      // Jeder Spieler hat seine eigene Zahlenliste, das Spiel endet
      // SOFORT, wenn ein Spieler seine Liste leert - er gewinnt,
      // andere spielen nicht weiter (kein Ausgleich).
      accuracyProgressionFamily.resolveVisit(
        state as accuracyProgressionFamily.AccuracyProgressionPlayerState,
        result as accuracyProgressionFamily.AccuracyThrowResult
      );
      this.clearVisit();
      if (state.currentTarget === null) {
        this.finished = true;
        this.winnerId = playerId;
      }
      if (!this.finished) this.advancePlayer();
      return;
    }
  }

  private clearVisit(): void {
    this.currentVisitThrows = [];
    this.currentVisitSeqs = [];
    this.currentVisitCoords = [];
  }

  private advancePlayer(): void {
    // Rundengrenze relativ zum Startspieler dieses Legs, nicht zu
    // Index 0 - bei 170 rotiert der Startspieler pro Leg.
    const lastOfRoundIndex = (this.startingPlayerIndex - 1 + this.players.length) % this.players.length;
    const wasLast = this.activeIndex === lastOfRoundIndex;
    this.activeIndex = (this.activeIndex + 1) % this.players.length;
    if (wasLast) this.roundNumber += 1;
  }

  // Spielerwechsel passiert IMMER nach jeder Aufnahme (Takeout) - ohne
  // Ausnahme. Bei TASK_BASED_FAMILIES wird dabei aber ein Spieler
  // uebersprungen, der seinen Teil des laufenden Versuchs schon
  // abgeschlossen hat (Checkout geschafft oder alle eigenen Aufnahmen
  // verbraucht) - er bekommt keine weiteren Aufnahmen mehr, bis fuer
  // alle ein neuer Versuch beginnt (siehe maybeAdvanceTaskRound).
  private advanceToNextEligiblePlayer(): void {
    this.advancePlayer();
    if (!TASK_BASED_FAMILIES.has(this.familyName)) return;
    let guard = 0;
    while (this.playerStates[this.players[this.activeIndex].id].taskDone && guard < this.players.length) {
      this.advancePlayer();
      guard += 1;
    }
  }

  private visitsPerAttempt(): number {
    // Manche Spiele einer TASK_BASED_FAMILY legen "Darts per Checkout"
    // fest an der GameDefinition fest, statt es als Einstellung
    // anzubieten (z.B. 60 +/-: immer genau 3 Darts/1 Aufnahme, keine
    // Auswahl im Setup).
    const familyDefault = DEFAULT_DARTS_PER_CHECKOUT[this.familyName] ?? 9;
    const gameDefault = this.game.dartsPerCheckout ?? familyDefault;
    const darts = Number(this.settings.dartsPerCheckout ?? gameDefault);
    return Math.max(1, Math.floor(darts / VISIT_DART_CAP));
  }

  private taskNominalField(): string {
    return TASK_NOMINAL_FIELD[this.familyName] ?? "remaining";
  }

  // Wertet EINE Aufnahme innerhalb eines mehrteiligen Checkout-
  // Versuchs (TASK_BASED_FAMILIES). Getrennt vom Spielerwechsel.
  private commitTaskVisit(state: PlayerState, result: ThrowResult): void {
    const outcome = result.outcome as string;
    const nominalField = this.taskNominalField();

    if (outcome === "checkout") {
      // Checkout geschafft: dieser Spieler ist fuer den laufenden
      // Versuch fertig, auch wenn er noch Aufnahmen uebrig haette.
      this.resolveAttempt(state, true);
      state.taskDone = true;
      state.attemptRemaining = state[nominalField];
      return;
    }

    state.taskVisitsUsed += 1;
    const exhausted = state.taskVisitsUsed >= this.visitsPerAttempt();

    // Tobias-Bug 15.09.2026: ein Bust MITTEN in einem mehrteiligen
    // Versuch (z.B. "121" mit "Darts per Checkout" > 3, noch nicht
    // "exhausted") ist NICHT das Ende des Versuchs - die busted
    // Aufnahme zaehlt einfach nicht, der Rest bleibt auf dem Stand VOR
    // dieser Aufnahme, exakt wie die echte Darts-Regel. applyCountdownThrow
    // liefert bei einem Bust bereits result.score = der Rest VOR der
    // busted Aufnahme (siehe scoring.ts) - hier reicht es also, IMMER
    // result.score zu uebernehmen, solange der Versuch noch laeuft.
    // Vorher sprang der Rest bei JEDEM Bust sofort auf den vollen
    // Versuchs-Startwert zurueck, auch wenn noch eigene Aufnahmen fuer
    // denselben Versuch uebrig waren (z.B. 121 -> 20 Rest -> Bust ->
    // faelschlich zurueck auf 121 statt weiterhin 20).
    if (exhausted) {
      // Letzte eigene Aufnahme des Versuchs verbraucht (mit oder ohne
      // Bust) - Versuch fuer diesen Spieler jetzt wirklich vorbei,
      // Anzeige zeigt den (neuen) Zielwert des naechsten Versuchs.
      state.attemptRemaining = state[nominalField];
      this.resolveAttempt(state, false);
      state.taskDone = true;
    } else {
      state.attemptRemaining = result.score;
    }
  }

  private resolveAttempt(state: PlayerState, success: boolean): void {
    if (this.familyName === "checkout_range")
      checkoutRangeFamily.resolveAttempt(state as checkoutRangeFamily.CheckoutRangePlayerState, this.settings, success);
    else if (this.familyName === "random_checkout")
      randomCheckoutFamily.resolveAttempt(state as randomCheckoutFamily.RandomCheckoutPlayerState, this.settings, success);
    else if (this.familyName === "catch") catchFamily.resolveAttempt(state as catchFamily.CatchPlayerState, this.settings, success);
    else if (this.familyName === "checkout_block")
      checkoutBlockFamily.resolveAttempt(state as checkoutBlockFamily.CheckoutBlockPlayerState, success);
  }

  // Startet einen neuen Versuch fuer ALLE Spieler gemeinsam, sobald
  // jeder Spieler seinen Teil des laufenden Versuchs abgeschlossen hat.
  private maybeAdvanceTaskRound(): void {
    if (!this.players.every((p) => this.playerStates[p.id].taskDone)) return;
    if (this.familyName === "random_checkout") {
      this.nextRandomRound();
      if (this.finished) return;
    }
    const nominalField = this.taskNominalField();
    for (const p of this.players) {
      const s = this.playerStates[p.id];
      s.taskDone = false;
      s.taskVisitsUsed = 0;
      s.attemptRemaining = s[nominalField];
    }
  }

  // ------------------------------------------------------------ pressure 501
  // Pressure 501 nutzt dieselbe x01-Countdown-Logik (In-/Out-Modus,
  // Bust) und ergaenzt nur Dart-Limit, Ghost und Punktwertung. Alle
  // Zusatzwerte entstehen hier beim Replay - nichts davon wird
  // ausserhalb fortgeschrieben, deshalb stimmen Korrektur und UNDO
  // automatisch.
  private isPressureMode(): boolean {
    return Boolean(this.game.pressureMode);
  }

  private startingScore(): number {
    return Number(this.game.startingScore ?? x01Family.STARTING_SCORE);
  }

  private pressureDartLimit(): number {
    return x01Family.dartLimit(this.settings);
  }

  // Frei waehlbar von 1 bis 20 (Tobias-Anforderung 17.09.2026). Hier
  // wird zusaetzlich geklemmt, damit ein aus der DB geladenes Match mit
  // kaputtem Wert nicht die Leg-Zaehlung sprengt.
  private pressureTotalLegs(): number {
    const raw = Math.round(Number(this.settings.numberOfLegs ?? 10));
    if (!Number.isFinite(raw)) return 10;
    return Math.min(20, Math.max(1, raw));
  }

  private commitPressureVisit(playerId: string, result: ThrowResult, outcome: string | null): void {
    const state = this.playerStates[playerId] as x01Family.X01PlayerState;
    const limit = this.pressureDartLimit();
    const start = this.startingScore();
    const dartsThisVisit = this.currentVisitThrows.length;
    const scoreBefore = state.score;

    // Lag der Spieler BEIM START dieser Aufnahme vor oder hinter dem
    // Ghost? Danach wird die Aufnahme fuer die Druck-Kennzahl zugeordnet.
    const ghostBefore = x01Family.ghostRemaining(start, limit, state.dartsThisLeg);
    const wasAhead = scoreBefore < ghostBefore;

    // Bei einem Bust liefert applyCountdownThrow den Startwert zurueck -
    // die Aufnahme bringt dann 0 Punkte, die Darts zaehlen trotzdem.
    const scoredThisVisit = scoreBefore - (result.score as number);

    state.score = result.score as number;
    state.dartsThisLeg += dartsThisVisit;
    state.totalScored += scoredThisVisit;
    state.totalDarts += dartsThisVisit;
    if (wasAhead) {
      state.aheadScored += scoredThisVisit;
      state.aheadDarts += dartsThisVisit;
    } else {
      state.behindScored += scoredThisVisit;
      state.behindDarts += dartsThisVisit;
    }

    if (outcome === "checkout") {
      // Ausgecheckt wurde genau der Rest, der vor der Aufnahme stand.
      if (scoreBefore > state.highestCheckout) state.highestCheckout = scoreBefore;
      state.legsWon += 1;
      this.finishPressureLeg(state, limit, true);
    } else if (state.dartsThisLeg >= limit) {
      // Dart-Limit erreicht, ohne auszuchecken. Ein Bust aendert daran
      // nichts - die Darts sind geworfen und zaehlen mit.
      state.targetMissed = true;
      if (x01Family.gameMode(this.settings) === "strict") {
        // Challenge failed: das Leg endet sofort, keine weiteren Darts.
        this.finishPressureLeg(state, limit, false);
      }
      // Training Mode: das Leg laeuft regulaer weiter bis zum Double Out.
    }

    this.clearVisit();

    if (this.players.every((p) => (this.playerStates[p.id] as x01Family.X01PlayerState).legDone)) {
      this.maybeFinishPressureMatch();
      if (!this.finished) this.startNewPressureLeg();
      return;
    }
    this.advanceToNextUnfinishedPressurePlayer();
  }

  private finishPressureLeg(state: x01Family.X01PlayerState, limit: number, checkout: boolean): void {
    const points = x01Family.legPoints(limit, state.dartsThisLeg, checkout);
    // Ziel gehalten heisst: INNERHALB von Z Darts ausgecheckt. Ein im
    // Strict Mode bei genau Z abgebrochenes Leg ist kein Erfolg.
    const wonVsGhost = checkout && state.dartsThisLeg <= limit;
    state.legResults.push({
      darts: state.dartsThisLeg,
      checkout,
      points,
      remaining: checkout ? 0 : state.score,
      wonVsGhost,
      overtime: Math.max(0, state.dartsThisLeg - limit),
      failed: !wonVsGhost,
    });
    state.pressurePoints += points;
    state.legDone = true;
  }

  private maybeFinishPressureMatch(): void {
    if (this.legNumber < this.pressureTotalLegs()) return;
    this.finished = true;
    this.winnerId = this.players.reduce((best, p) =>
      (this.playerStates[p.id] as x01Family.X01PlayerState).pressurePoints >
      (this.playerStates[best.id] as x01Family.X01PlayerState).pressurePoints
        ? p
        : best
    ).id;
  }

  private startNewPressureLeg(): void {
    this.legNumber += 1;
    this.startingPlayerIndex = (this.startingPlayerIndex + 1) % this.players.length;
    this.activeIndex = this.startingPlayerIndex;
    this.roundNumber = 1;
    for (const p of this.players) {
      const s = this.playerStates[p.id] as x01Family.X01PlayerState;
      s.score = this.startingScore();
      s.dartsThisLeg = 0;
      s.legDone = false;
      s.targetMissed = false;
    }
  }

  // Wer sein Leg beendet hat (Checkout oder Abbruch), wird in der
  // Rotation uebersprungen, bis alle durch sind.
  private advanceToNextUnfinishedPressurePlayer(): void {
    this.advancePlayer();
    let guard = 0;
    while ((this.playerStates[this.players[this.activeIndex].id] as x01Family.X01PlayerState).legDone && guard < this.players.length) {
      this.advancePlayer();
      guard += 1;
    }
  }

  // ------------------------------------------------------------ x01 legs
  private setsEnabled(): boolean {
    return Boolean(this.settings.setsEnabled);
  }

  private matchModeTarget(): number | null {
    const mode = (this.settings.matchMode as string) ?? "bo3";
    if (mode in X01_MATCH_MODE_LEGS) return X01_MATCH_MODE_LEGS[mode];
    if (mode === "custom") return Number(this.settings.customLegsToWin ?? 3);
    return null; // endless
  }

  private maybeFinishMatchX01(winnerId: string): void {
    if (this.setsEnabled()) {
      this.maybeFinishSetX01(winnerId);
      return;
    }
    const target = this.matchModeTarget();
    if (target !== null && this.playerStates[winnerId].legsWon >= target) {
      this.finished = true;
      this.winnerId = winnerId;
    }
  }

  private maybeFinishSetX01(winnerId: string): void {
    const legsPerSet = Number(this.settings.legsPerSet ?? 3);
    const setsToWin = Number(this.settings.setsToWin ?? 2);
    const state = this.playerStates[winnerId];
    if (state.legsWon < legsPerSet) return; // Satz noch nicht entschieden
    state.setsWon += 1;
    for (const p of this.players) this.playerStates[p.id].legsWon = 0;
    this.setNumber += 1;
    this.legNumber = 0; // startNewLeg() zaehlt gleich wieder auf 1 hoch
    if (state.setsWon >= setsToWin) {
      this.finished = true;
      this.winnerId = winnerId;
    }
  }

  private startNewLeg(): void {
    this.legNumber += 1;
    this.startingPlayerIndex = (this.startingPlayerIndex + 1) % this.players.length;
    this.activeIndex = this.startingPlayerIndex;
    this.roundNumber = 1;
    for (const p of this.players) this.playerStates[p.id].score = this.startingScore();
  }

  // ------------------------------------------------------------ random checkout rounds
  private nextRandomRound(): void {
    const endless = Boolean(this.settings.endless);
    this.randomTargetIndex += 1;
    if (this.randomTargetIndex >= this.randomTargets.length) {
      if (!endless) {
        this.finished = true;
        this.winnerId = this.players.reduce((best, p) => {
          const a = this.playerStates[p.id];
          const b = this.playerStates[best.id];
          if (a.successfulCheckouts !== b.successfulCheckouts) return a.successfulCheckouts > b.successfulCheckouts ? p : best;
          return a.attempts < b.attempts ? p : best;
        }).id;
        return;
      }
      // Endless: das naechste Ziel existiert noch nicht als Event -
      // confirmVisit()/correctThrow() rufen danach ensureEndlessTarget()
      // auf und spielen neu ab.
      return;
    }
    const target = this.currentRandomTarget();
    for (const p of this.players) this.playerStates[p.id].remaining = target;
  }

  // ------------------------------------------------------------ checkout_range (121 usw.)
  private maybeFinishCheckoutRange(playerId: string): void {
    const mode = (this.settings.gameLengthMode as string) ?? "targets_20";
    const state = this.playerStates[playerId];
    const maxLevel = Number(this.settings.maxLevel ?? 170);

    if (mode === "until_max") {
      if (state.highestLevel >= maxLevel) {
        this.finished = true;
        this.winnerId = playerId;
      }
      return;
    }
    if (mode === "endless") return;

    const fixedTargets: Record<string, number> = { targets_10: 10, targets_20: 20, targets_30: 30 };
    const targetAttempts = fixedTargets[mode] ?? Number(this.settings.customTargets ?? 20);

    const allDone = this.players.every((p) => this.playerStates[p.id].attempts >= targetAttempts);
    if (!allDone) return;
    this.finished = true;
    this.winnerId = this.players.reduce((best, p) => {
      const a = this.playerStates[p.id];
      const b = this.playerStates[best.id];
      if (a.highestLevel !== b.highestLevel) return a.highestLevel > b.highestLevel ? p : best;
      if (a.successfulCheckouts !== b.successfulCheckouts) return a.successfulCheckouts > b.successfulCheckouts ? p : best;
      return a.attempts < b.attempts ? p : best;
    }).id;
  }

  // ------------------------------------------------------------ catch (Catch 40 usw.)
  private maybeFinishCatch(playerId: string): void {
    // Kein Endless bei Catch 40/Easy - nur "kompletter Durchlauf" (=
    // Laenge der Zahlenfolge) oder eine kuerzere Custom-Anzahl.
    const mode = (this.settings.gameLengthMode as string) ?? "full";
    const targetAttempts = mode === "custom" ? Number(this.settings.customTargets ?? this.catchTargets.length) : this.catchTargets.length;

    const allDone = this.players.every((p) => this.playerStates[p.id].attempts >= targetAttempts);
    if (!allDone) return;
    this.finished = true;
    this.winnerId = this.players.reduce((best, p) => {
      const a = this.playerStates[p.id];
      const b = this.playerStates[best.id];
      if (a.successfulCheckouts !== b.successfulCheckouts) return a.successfulCheckouts > b.successfulCheckouts ? p : best;
      return a.attempts < b.attempts ? p : best;
    }).id;
  }

  // ------------------------------------------------------------ checkout block (Zehnerblock)
  private maybeFinishCheckoutBlock(): void {
    const blocks = checkoutBlockFamily.numberOfBlocks(this.settings);
    const allDone = this.players.every(
      (p) => (this.playerStates[p.id] as checkoutBlockFamily.CheckoutBlockPlayerState).blocksCompleted >= blocks
    );
    if (!allDone) return;
    this.finished = true;
    this.winnerId = this.players.reduce((best, p) => {
      const a = this.playerStates[p.id];
      const b = this.playerStates[best.id];
      if (a.highestLevel !== b.highestLevel) return a.highestLevel > b.highestLevel ? p : best;
      return a.successfulCheckouts > b.successfulCheckouts ? p : best;
    }).id;
  }

  // ------------------------------------------------------------ doubles drills (Hog, Race, Frustration)
  private drillVariant(): doublesDrillFamily.DrillVariant {
    const v = this.game.drillVariant;
    return v === "double_race" || v === "frustration" ? v : "hog";
  }

  // 0 = ohne Limit (bis alle Doppel geschafft sind).
  private drillVisitLimit(): number {
    const raw = Math.round(Number(this.settings.visitLimit ?? 20));
    return Number.isFinite(raw) && raw >= 0 ? Math.min(200, raw) : 20;
  }

  private maybeFinishDoublesDrill(): void {
    const states = this.players.map((p) => this.playerStates[p.id] as doublesDrillFamily.DoublesDrillPlayerState);
    if (!states.every((s) => s.done)) return;
    this.finished = true;
    const variant = this.drillVariant();
    this.winnerId = this.players.reduce((best, p) =>
      doublesDrillFamily.rankValue(variant, this.playerStates[p.id] as doublesDrillFamily.DoublesDrillPlayerState) >
      doublesDrillFamily.rankValue(variant, this.playerStates[best.id] as doublesDrillFamily.DoublesDrillPlayerState)
        ? p
        : best
    ).id;
  }

  private advanceToNextUnfinishedDrillPlayer(): void {
    this.advancePlayer();
    let guard = 0;
    while ((this.playerStates[this.players[this.activeIndex].id] as doublesDrillFamily.DoublesDrillPlayerState).done && guard < this.players.length) {
      this.advancePlayer();
      guard += 1;
    }
  }

  // Live-Ergebnis der laufenden Aufnahme (ohne State-Aenderung).
  private drillLive(): doublesDrillFamily.DoublesDrillThrowResult | null {
    if (this.familyName !== "doubles_drill") return null;
    const state = this.playerStates[this.players[this.activeIndex].id];
    return this.applyThrow(state, this.currentVisitThrows) as doublesDrillFamily.DoublesDrillThrowResult;
  }

  // ------------------------------------------------------------ mehrteilige Runs (Bob's 27, JDC)
  // Wie viele Runs fuer den Match-Sieg noetig sind - "custom" liest die
  // Anzahl aus einer eigenen Einstellung, sonst der feste
  // BOBS27_MODE_RUNS-Wert. null = Endless (kein Zielwert).
  private runModeTarget(mode: string, customKey: string): number | null {
    if (mode === "custom") return Number(this.settings[customKey] ?? 3);
    return BOBS27_MODE_RUNS[mode] ?? null;
  }

  // ------------------------------------------------------------ random segment training
  private maybeFinishRandomSegment(): void {
    const allDone = this.players.every((p) =>
      randomSegmentFamily.isFinished(this.playerStates[p.id] as randomSegmentFamily.RandomSegmentPlayerState, this.segmentTargets)
    );
    if (!allDone) return;
    this.finished = true;
    // Sieger: die meisten getroffenen Ziele (alle hatten dieselbe Liste).
    this.winnerId = this.players.reduce((best, p) =>
      (this.playerStates[p.id] as randomSegmentFamily.RandomSegmentPlayerState).hitTargets >
      (this.playerStates[best.id] as randomSegmentFamily.RandomSegmentPlayerState).hitTargets
        ? p
        : best
    ).id;
  }

  private advanceToNextUnfinishedSegmentPlayer(): void {
    this.advancePlayer();
    let guard = 0;
    while (
      randomSegmentFamily.isFinished(
        this.playerStates[this.players[this.activeIndex].id] as randomSegmentFamily.RandomSegmentPlayerState,
        this.segmentTargets
      ) &&
      guard < this.players.length
    ) {
      this.advancePlayer();
      guard += 1;
    }
  }

  // ------------------------------------------------------------ grouping championship
  private maybeFinishGrouping(): void {
    const allDone = this.players.every(
      (p) => (this.playerStates[p.id] as groupingFamily.GroupingPlayerState).roundIndex >= groupingFamily.TOTAL_ROUNDS
    );
    if (!allDone) return;
    this.finished = true;
    this.winnerId = this.players.reduce((best, p) =>
      (this.playerStates[p.id] as groupingFamily.GroupingPlayerState).totalScore >
      (this.playerStates[best.id] as groupingFamily.GroupingPlayerState).totalScore
        ? p
        : best
    ).id;
  }

  // Ueberspringt Spieler, die ihre 20 Runden schon fertig haben, bis
  // alle fertig sind (maybeFinishGrouping beendet dann das Match) -
  // gleiches Prinzip wie advanceToNextEligiblePlayer bei den
  // TASK_BASED_FAMILIES, aber eigenstaendig, da grouping keine davon ist.
  private advanceToNextUnfinishedGroupingPlayer(): void {
    this.advancePlayer();
    let guard = 0;
    while (
      (this.playerStates[this.players[this.activeIndex].id] as groupingFamily.GroupingPlayerState).roundIndex >=
        groupingFamily.TOTAL_ROUNDS &&
      guard < this.players.length
    ) {
      this.advancePlayer();
      guard += 1;
    }
  }

  // ------------------------------------------------------------ bob's 27 runs
  private maybeFinishRun(playerId: string): void {
    const state = this.playerStates[playerId];
    if (state.targetIndex < state.targets.length) return; // diese Aufnahme war noch nicht das letzte Ziel

    state.totalScore += state.score;
    if (state.bestRun === null || state.score > state.bestRun) state.bestRun = state.score;
    state.runsCompleted += 1;

    const allDone = this.players.every((p) => {
      const s = this.playerStates[p.id];
      return s.targetIndex >= s.targets.length;
    });
    if (!allDone) return;

    const mode = (this.settings.mode as string) ?? "single";
    const runsTarget = this.runModeTarget(mode, "customRuns");
    const completed = Math.min(...this.players.map((p) => this.playerStates[p.id].runsCompleted));

    if (runsTarget !== null && completed >= runsTarget) {
      this.finished = true;
      this.winnerId = this.players.reduce((best, p) =>
        this.playerStates[p.id].totalScore > this.playerStates[best.id].totalScore ? p : best
      ).id;
      return;
    }

    for (const p of this.players) {
      const s = this.playerStates[p.id];
      s.targetIndex = 0;
      s.score = targetProgressionFamily.STARTING_SCORE;
    }
  }

  // ------------------------------------------------------------ jdc challenge runs
  private maybeFinishJdc(playerId: string): void {
    const state = this.playerStates[playerId] as jdcFamily.JdcPlayerState;
    if (state.phaseIndex < jdcFamily.PHASES.length) return; // Run noch nicht komplett

    state.totalScore += state.runScore;
    if (state.bestRun === null || state.runScore > state.bestRun) state.bestRun = state.runScore;
    state.runsCompleted += 1;

    const allDone = this.players.every((p) => (this.playerStates[p.id] as jdcFamily.JdcPlayerState).phaseIndex >= jdcFamily.PHASES.length);
    if (!allDone) return;

    const mode = (this.settings.mode as string) ?? "single";
    const runsTarget = this.runModeTarget(mode, "customRuns");
    const completed = Math.min(...this.players.map((p) => (this.playerStates[p.id] as jdcFamily.JdcPlayerState).runsCompleted));

    if (runsTarget !== null && completed >= runsTarget) {
      this.finished = true;
      this.winnerId = this.players.reduce((best, p) =>
        this.playerStates[p.id].totalScore > this.playerStates[best.id].totalScore ? p : best
      ).id;
      return;
    }

    for (const p of this.players) {
      const s = this.playerStates[p.id] as jdcFamily.JdcPlayerState;
      s.phaseIndex = 0;
      s.targetIndex = 0;
      s.phaseScores = { shanghai1: 0, doubles: 0, shanghai2: 0 };
      s.runScore = 0;
      s.totalHits = 0;
      s.shanghaiCount = 0;
    }
  }

  // ------------------------------------------------------------ display
  private liveScore(playerId: string): number | null {
    const field = COUNTDOWN_FIELD[this.familyName];
    if (!field) return null;
    const state = this.playerStates[playerId];
    const committed = state[field] as number;
    const isActive = playerId === this.players[this.activeIndex].id;
    if (!isActive || this.currentVisitThrows.length === 0) return committed;
    const result = this.applyThrow(state, this.currentVisitThrows);
    return (result.score as number) ?? committed;
  }

  private targetDisplay(): string | null {
    const activeId = this.players[this.activeIndex].id;
    const state = this.playerStates[activeId];
    if (this.familyName === "target_progression") {
      return targetProgressionFamily.currentTarget(state as targetProgressionFamily.TargetProgressionPlayerState);
    }
    if (this.familyName === "accuracy_progression") {
      // Required Hits = 1 oder Zielwechsel-Modus "Dart": das Ziel kann
      // sich INNERHALB der laufenden Aufnahme mit jedem Dart aendern -
      // live neu berechnen, ohne den committeten State zu veraendern.
      // Required Hits 2/3 im Modus "Aufnahme" (Standard): Ziel bleibt
      // waehrend der Aufnahme gleich.
      const requiredHits = Number(this.settings.requiredHits ?? 1);
      const targetChangeMode = (this.settings.targetChangeMode as string) ?? "per_visit";
      const livePreview = requiredHits === 1 || targetChangeMode === "per_dart";
      let target: number | string | null;
      if (livePreview && this.currentVisitThrows.length > 0) {
        const result = this.applyThrow(state, this.currentVisitThrows) as accuracyProgressionFamily.AccuracyThrowResult;
        target = result.endingTarget ?? state.currentTarget;
      } else {
        target = state.currentTarget;
      }
      return target !== null && target !== undefined ? String(target) : null;
    }
    if (this.familyName === "random_checkout") {
      const idx = Math.min(this.randomTargetIndex, this.randomTargets.length - 1);
      return this.randomTargets.length > 0 ? String(this.randomTargets[idx]) : null;
    }
    if (
      this.familyName === "checkout_range" ||
      this.familyName === "catch" ||
      this.familyName === "checkout_block" ||
      this.familyName === "all_checkouts"
    ) {
      return String(state.level);
    }
    if (this.familyName === "doubles_drill") {
      const variant = this.drillVariant();
      const drillState = state as doublesDrillFamily.DoublesDrillPlayerState;
      // Race: Fenster bleibt die ganze Aufnahme gleich. Hog/Frustration:
      // Ziel wechselt erst mit dem Commit (Live-Index nur bei Hog, wenn
      // das Doppel schon geschafft ist, wuerde verwirren) - daher immer
      // der committete Stand.
      return doublesDrillFamily.currentTargetLabel(variant, drillState);
    }
    if (this.familyName === "jdc") {
      // Doubles-Phase: das Ziel wechselt bei JEDEM Dart innerhalb der
      // Aufnahme (immer, nicht nur bei Treffer) - live neu berechnen.
      // Shanghai-Phasen: Ziel bleibt waehrend der Aufnahme gleich.
      const jdcState = state as jdcFamily.JdcPlayerState;
      if (jdcFamily.currentPhase(jdcState) === "doubles" && this.currentVisitThrows.length > 0) {
        const result = this.applyThrow(state, this.currentVisitThrows) as jdcFamily.JdcThrowResult;
        const targets = jdcFamily.PHASE_TARGETS.doubles;
        const idx = result.endingIndex ?? jdcState.targetIndex;
        const target = idx < targets.length ? targets[idx] : null;
        return target !== null ? String(target) : null;
      }
      const target = jdcFamily.currentTarget(jdcState);
      return target !== null ? String(target) : null;
    }
    if (this.familyName === "grouping") {
      return `T${groupingFamily.TARGET_SEGMENT_NUMBER}`; // immer dasselbe Ziel, alle 20 Runden
    }
    if (this.familyName === "random_segment") {
      const live = this.segmentLiveState();
      if (!live || live.index >= this.segmentTargets.length) return null;
      return randomSegmentFamily.targetLabel(this.segmentTargets[live.index]);
    }
    return null;
  }

  // Live-Stand des aktiven Spielers fuer Random Segment Training: das
  // Ziel kann sich MITTEN in der Aufnahme aendern (Treffer oder
  // aufgebrauchtes Budget), deshalb wird der committete State plus die
  // bisherigen Darts der laufenden Aufnahme neu durchgerechnet - ohne
  // den State zu veraendern (siehe randomSegment.applyThrow).
  private segmentLiveState(): { index: number; dartsUsed: number } | null {
    if (this.familyName !== "random_segment") return null;
    const activeId = this.players[this.activeIndex].id;
    const state = this.playerStates[activeId] as randomSegmentFamily.RandomSegmentPlayerState;
    if (this.currentVisitThrows.length === 0) {
      return { index: state.targetIndex, dartsUsed: state.dartsUsedOnTarget };
    }
    const result = this.applyThrow(state, this.currentVisitThrows) as randomSegmentFamily.RandomSegmentThrowResult;
    return { index: result.endingIndex, dartsUsed: result.endingDartsUsed };
  }

  private jdcPhaseLabel(): string | null {
    if (this.familyName !== "jdc") return null;
    const activeId = this.players[this.activeIndex].id;
    const phase = jdcFamily.currentPhase(this.playerStates[activeId] as jdcFamily.JdcPlayerState);
    return phase ? jdcFamily.PHASE_LABELS[phase] : null;
  }

  private checkoutSuggestion(): string[] | null {
    const CHECKOUT_SUGGESTION_FAMILIES = new Set(["x01", "random_checkout", "checkout_range", "catch", "checkout_block", "all_checkouts"]);
    if (this.pendingConfirmation || !CHECKOUT_SUGGESTION_FAMILIES.has(this.familyName)) return null;
    const activeId = this.players[this.activeIndex].id;
    const remaining = this.liveScore(activeId);
    if (remaining === null) return null;
    const dartsLeft = VISIT_DART_CAP - this.currentVisitThrows.length;
    // "checkoutMode" ist nur bei x01 (170) und checkout_range (121)
    // ein Setting - andere Familien dieser Gruppe (Random Checkout,
    // Catch 40, 60 +/-) bleiben ueber den Default bei Double Out.
    const checkoutMode: CheckoutMode =
      this.familyName === "x01" || this.familyName === "checkout_range" || this.familyName === "all_checkouts"
        ? ((this.settings.checkoutMode as CheckoutMode) ?? "double_out")
        : "double_out";
    return suggestRoute(remaining, dartsLeft, checkoutMode);
  }

  // "Runde X von Y" fuer Random Checkout (Tobias-Feedback 10.09.2026):
  // anders als checkout_range/catch (jeder Spieler hat sein EIGENES
  // Tempo) hat random_checkout einen einzigen GETEILTEN Versuchs-
  // Zaehler (randomTargetIndex) - hier lohnt sich eine explizite
  // Anzeige. total=null bei Endless (kein Zielwert). Grouping
  // Championship (Tobias-Feedback 11.09.2026) hat zwar eigenes Tempo je
  // Spieler, zeigt aber aus demselben Grund "RUNDE X VON 20" an.
  private attemptInfoDisplay(): { current: number; total: number | null; label: string } | null {
    if (this.familyName === "grouping") {
      const activeId = this.players[this.activeIndex].id;
      const state = this.playerStates[activeId] as groupingFamily.GroupingPlayerState;
      return { current: state.roundIndex + 1, total: groupingFamily.TOTAL_ROUNDS, label: "ROUND" };
    }
    if (this.familyName === "random_segment") {
      const live = this.segmentLiveState();
      if (!live) return null;
      return {
        current: Math.min(live.index + 1, this.segmentTargets.length),
        total: this.segmentTargets.length,
        label: this.isFixedSegmentMode() ? "DART" : "TARGET",
      };
    }
    if (this.familyName === "doubles_drill") {
      const state = this.playerStates[this.players[this.activeIndex].id] as doublesDrillFamily.DoublesDrillPlayerState;
      const limit = this.drillVisitLimit();
      return { current: state.visits + 1, total: limit > 0 ? limit : null, label: "VISIT" };
    }
    if (this.familyName === "all_checkouts") {
      const state = this.playerStates[this.players[this.activeIndex].id] as allCheckoutsFamily.AllCheckoutsPlayerState;
      const values = this.allCheckoutValues();
      return { current: Math.min(state.roundIndex + 1, values.length), total: values.length, label: "CHECKOUT" };
    }
    if (this.familyName === "checkout_block") {
      const state = this.playerStates[this.players[this.activeIndex].id] as checkoutBlockFamily.CheckoutBlockPlayerState;
      return {
        current: Math.min(state.blocksCompleted + 1, checkoutBlockFamily.numberOfBlocks(this.settings)),
        total: checkoutBlockFamily.numberOfBlocks(this.settings),
        label: "BLOCK",
      };
    }
    if (this.familyName !== "random_checkout") return null;
    const endless = Boolean(this.settings.endless);
    return {
      current: this.randomTargetIndex + 1,
      total: endless ? null : this.randomTargets.length,
      label: "CHECKOUT",
    };
  }

  // Zusatzanzeigen fuer Random Segment Training: verbleibende Darts
  // fuer das AKTUELLE Ziel (Budget gehoert zum Ziel, nicht zur
  // Aufnahme) und eine kleine Vorschau auf das naechste Ziel.
  private segmentInfoDisplay(): MatchState["segmentInfo"] {
    if (this.familyName !== "random_segment") return null;
    const live = this.segmentLiveState();
    if (!live || live.index >= this.segmentTargets.length) return null;
    const next = this.segmentTargets[live.index + 1];
    const budget = this.segmentDartsPerTarget();
    if (this.isFixedSegmentMode()) {
      // Immer dasselbe Ziel - statt "1 Dart fuer dieses Ziel" zaehlen
      // hier die insgesamt verbleibenden Darts.
      return {
        remainingDarts: this.segmentTargets.length - live.index,
        dartsOnTarget: 0,
        nextTarget: null,
        fixed: true,
      };
    }
    return {
      // Bei unbegrenztem Budget gibt es kein "verbleibend" - dann zeigt
      // die Oberflaeche stattdessen die bereits verbrauchten Darts.
      remainingDarts: budget === randomSegmentFamily.UNLIMITED_DARTS ? null : Math.max(0, budget - live.dartsUsed),
      dartsOnTarget: live.dartsUsed,
      nextTarget: next ? randomSegmentFamily.targetLabel(next) : null,
    };
  }

  // Einzeilige Zusatzinfo fuer die neuen Trainingsspiele (03.12.2026).
  private drillInfoDisplay(): string | null {
    if (this.familyName === "all_checkouts") {
      const states = this.players.map((p) => this.playerStates[p.id] as allCheckoutsFamily.AllCheckoutsPlayerState);
      const done = states.reduce((sum, s) => sum + s.successfulCheckouts, 0);
      return `${done} of ${this.allCheckoutValues().length - this.allCheckoutsStart()} checkouts done · ${allCheckoutsFamily.totalAttempts(states)} visits in total`;
    }
    if (this.familyName === "checkout_block") {
      const s = this.playerStates[this.players[this.activeIndex].id] as checkoutBlockFamily.CheckoutBlockPlayerState;
      const need = checkoutBlockFamily.passMark(s.blockNumbers);
      return `Block ${checkoutBlockFamily.blockLabel(s.blockStart)} · number ${s.blockIndex + 1} of ${s.blockNumbers.length} · ${s.blockSuccess}/${need} checkouts to move up`;
    }
    const live = this.drillLive();
    if (!live) return null;
    const variant = this.drillVariant();
    const state = this.playerStates[this.players[this.activeIndex].id] as doublesDrillFamily.DoublesDrillPlayerState;
    const total = doublesDrillFamily.drillTargets(variant).length;
    if (variant === "hog") {
      const need = doublesDrillFamily.drillSettings(this.settings).requiredHits;
      return `${live.hitsOnTarget}/${need} hits this visit · ${live.score}/${total} doubles done`;
    }
    if (variant === "double_race") {
      return `One dart per open double · ${total - live.score} doubles left`;
    }
    const setup =
      live.setupOk === null ? "Score 60+ with darts 1 + 2" : live.setupOk ? "60+ done — now the double!" : "No 60+ — dart 3 does not count";
    return `${setup} · ${state.progress}/${total} doubles`;
  }

  // Ziel je Dart: nur beim Double Race unterschiedlich (drei Doppel).
  private aimTargetsDisplay(): string[] | null {
    if (this.familyName !== "doubles_drill" || this.drillVariant() !== "double_race") return null;
    const state = this.playerStates[this.players[this.activeIndex].id] as doublesDrillFamily.DoublesDrillPlayerState;
    const targets = doublesDrillFamily.drillTargets("double_race");
    return doublesDrillFamily.raceWindow(state).map((i) => doublesDrillFamily.targetLabel(targets[i]));
  }

  toDict(): MatchState {
    const activePlayer = this.players[this.activeIndex];
    return {
      matchId: this.matchId,
      gameId: this.game.id,
      gameName: this.game.name,
      engineFamily: this.familyName,
      settings: this.settings,
      players: this.players.map((p) => this.playerDisplay(p)),
      activePlayerId: activePlayer.id,
      currentVisitThrows: this.currentVisitSeqs.map((seq, i) => ({
        throwSeq: seq,
        label: throwLabel(this.currentVisitThrows[i]),
        coords: this.currentVisitCoords[i],
      })),
      target: this.targetDisplay(),
      phase: this.jdcPhaseLabel(),
      checkoutSuggestion: this.checkoutSuggestion(),
      attemptInfo: this.attemptInfoDisplay(),
      segmentInfo: this.segmentInfoDisplay(),
      drillInfo: this.drillInfoDisplay(),
      checkoutLog:
        this.familyName === "all_checkouts"
          ? this.allCheckoutsLog.map((e) => ({
              value: e.value,
              route: e.route,
              playerId: e.playerId,
              playerName: this.players.find((p) => p.id === e.playerId)?.name ?? "",
            }))
          : null,
      checkoutTotal: this.familyName === "all_checkouts" ? this.allCheckoutValues().length - this.allCheckoutsStart() : null,
      aimTargets: this.aimTargetsDisplay(),
      pressureInfo: this.isPressureMode()
        ? {
            dartLimit: this.pressureDartLimit(),
            targetAverage: x01Family.targetAverage(this.startingScore(), this.pressureDartLimit()),
            outMode: (this.settings.checkoutMode as string) ?? "double_out",
            totalLegs: this.pressureTotalLegs(),
            gameMode: x01Family.gameMode(this.settings),
          }
        : null,
      round: this.roundNumber,
      legNumber: this.familyName === "x01" ? this.legNumber : null,
      setNumber: this.familyName === "x01" && this.setsEnabled() ? this.setNumber : null,
      pendingConfirmation: this.pendingConfirmation,
      pendingOutcome: this.pendingOutcome as MatchState["pendingOutcome"],
      history: this.visitHistory.map((v) => ({ playerId: v.playerId, throws: v.throws })),
      canUndo: this.events.length > 1,
      finished: this.finished,
      winnerId: this.winnerId,
      winnerName: this.players.find((p) => p.id === this.winnerId)?.name ?? null,
    };
  }

  // Live-Werte fuers Scoreboard bei Pressure 501. Der Ghost haengt am
  // EIGENEN Dart-Zaehler des Spielers, nicht an einer gemeinsamen Uhr.
  private pressurePlayerDisplay(state: x01Family.X01PlayerState): MatchPlayer["pressure"] {
    if (!this.isPressureMode()) return null;
    const limit = this.pressureDartLimit();
    const ghost = x01Family.ghostRemaining(this.startingScore(), limit, state.dartsThisLeg);
    const last = state.legResults[state.legResults.length - 1] ?? null;
    const overtime = Math.max(0, state.dartsThisLeg - limit);
    return {
      dartsThisLeg: state.dartsThisLeg,
      dartLimit: limit,
      ghostRemaining: ghost,
      // Positiv = der Spieler liegt VOR dem Ghost (weniger Rest).
      diffToGhost: ghost - state.score,
      points: state.pressurePoints,
      legDone: state.legDone,
      gameMode: x01Family.gameMode(this.settings),
      targetMissed: state.targetMissed,
      // Solange das Ziel haelt: verbleibende Darts. Danach null, weil
      // stattdessen der Overtime-Zaehler angezeigt wird.
      dartsLeft: state.targetMissed ? null : Math.max(0, limit - state.dartsThisLeg),
      overtime,
      lastLeg: last
        ? {
            darts: last.darts,
            points: last.points,
            checkout: last.checkout,
            remaining: last.remaining,
            overtime: last.overtime,
            failed: last.failed,
          }
        : null,
    };
  }

  // Ergebnis-Zusammenfassung der neuen Trainingsspiele - generisch
  // (Rangwert, Kurztext, Detailzeilen), damit der Ergebnis-Screen keine
  // eigene Logik je Spiel braucht.
  private drillSummary(state: PlayerState): MatchPlayer["drillSummary"] {
    if (this.familyName === "doubles_drill") {
      const variant = this.drillVariant();
      const s = state as doublesDrillFamily.DoublesDrillPlayerState;
      const total = doublesDrillFamily.drillTargets(variant).length;
      const progress = variant === "frustration" ? s.bestProgress : s.progress;
      const rate = s.doubleAttempts > 0 ? Math.round((s.doubleHits / s.doubleAttempts) * 100) : 0;
      const lines = [
        `Doubles done: ${progress}/${total}`,
        `Darts: ${s.totalDarts} in ${s.visits} visits`,
        `Double hit rate: ${rate}% (${s.doubleHits}/${s.doubleAttempts})`,
      ];
      if (variant === "frustration") {
        lines.push(`Visits with 60+: ${s.visits > 0 ? Math.round((s.setupSuccess / s.visits) * 100) : 0}% (${s.setupSuccess}/${s.visits})`);
      }
      return {
        rankValue: doublesDrillFamily.rankValue(variant, s),
        resultText: `${progress}/${total} doubles · ${s.totalDarts} darts`,
        lines,
      };
    }
    if (this.familyName === "all_checkouts") {
      const s = state as allCheckoutsFamily.AllCheckoutsPlayerState;
      return {
        rankValue: s.successfulCheckouts * 1000 - s.attempts,
        resultText: `${s.successfulCheckouts} checkouts · ${s.attempts} visits`,
        lines: [
          `Checkouts: ${s.successfulCheckouts}/${s.attempts} visits (${s.attempts > 0 ? Math.round((s.successfulCheckouts / s.attempts) * 100) : 0}%)`,
          `Rounds completed: ${s.successfulCheckouts}`,
          `Checked: ${s.checkouts.length > 0 ? s.checkouts.join(", ") : "—"}`,
        ],
      };
    }
    if (this.familyName === "checkout_block") {
      const s = state as checkoutBlockFamily.CheckoutBlockPlayerState;
      const passed = s.blockResults.filter((b) => b.passed).length;
      return {
        rankValue: s.highestLevel * 1000 + s.successfulCheckouts,
        resultText: `Block ${checkoutBlockFamily.blockLabel(s.highestLevel)} reached`,
        lines: [
          `Checkouts: ${s.successfulCheckouts}/${s.attempts} (${s.attempts > 0 ? Math.round((s.successfulCheckouts / s.attempts) * 100) : 0}%)`,
          `Blocks passed: ${passed}/${s.blockResults.length}`,
          ...s.blockResults.map((b) => `${checkoutBlockFamily.blockLabel(b.start)}: ${b.success}/${b.total}${b.passed ? " ✓" : ""}`),
        ],
      };
    }
    return null;
  }

  private playerDisplay(player: MatchPlayerRef): MatchPlayer {
    const state = this.playerStates[player.id];
    return {
      id: player.id,
      name: player.name,
      color: player.color ?? null,
      initials: player.initials ?? null,
      score: this.liveScore(player.id),
      legsWon: state.legsWon ?? null,
      setsWon: state.setsWon ?? null,
      highestCheckout: state.highestCheckout ?? null,
      highestLevel: state.highestLevel ?? null,
      runsCompleted: state.runsCompleted ?? null,
      totalScore: state.totalScore ?? null,
      bestRun: state.bestRun ?? null,
      successfulCheckouts: state.successfulCheckouts ?? null,
      attempts: state.attempts ?? null,
      successfulTargets: state.successfulTargets ?? null,
      totalHits: state.totalHits ?? null,
      totalDarts: state.totalDarts ?? null,
      singles: state.singles ?? null,
      doubles: state.doubles ?? null,
      triples: state.triples ?? null,
      perfectTargets: state.perfectTargets ?? null,
      openNumbers: state.openNumbers ?? null,
      shanghaiCount: state.shanghaiCount ?? null,
      phaseScores: state.phaseScores ?? null,
      groupingRounds: state.rounds ?? null,
      bestGroupingRoundIndex: state.bestRoundIndex ?? null,
      // Random Segment Training: ein Eintrag pro abgeschlossenem Ziel
      // (fuer Trefferquote, Gruppen-Aufschluesselung und die Liste der
      // verfehlten Ziele im Ergebnis-Screen).
      segmentResults: this.familyName === "random_segment" ? (state.results ?? null) : null,
      segmentTotalTargets: this.familyName === "random_segment" ? this.segmentTargets.length : null,
      drillSummary: this.drillSummary(state),
      pressure: this.pressurePlayerDisplay(state as x01Family.X01PlayerState),
      pressureSummary: this.isPressureMode()
        ? x01Family.pressureSummary(state as x01Family.X01PlayerState, this.pressureDartLimit(), this.pressureTotalLegs())
        : null,
    };
  }
}

function randomInt(lo: number, hi: number): number {
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function shuffleInPlace<T>(values: T[]): void {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
}
