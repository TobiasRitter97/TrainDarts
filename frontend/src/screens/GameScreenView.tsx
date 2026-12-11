import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { GameDefinition, MatchState, Segment } from "../api";
import { BoardStatus } from "../board/autodartsAdapter";
import { PlayerScoreboard } from "../components/PlayerScoreboard";
import { GameProgress } from "../components/GameProgress";
import { GameActions } from "../components/GameActions";
import { GameBoardStatus } from "../components/GameBoardStatus";
import { DartCorrectionModal } from "../components/DartCorrectionModal";
import { PlayerBadge } from "../components/PlayerBadge";
import { ThrowSequenceBar } from "../components/ThrowSequenceBar";
import { BoardPanel } from "../components/BoardPanel";
import { ChalkBoard } from "../components/ChalkBoard";
import { dartLabelValue } from "../dartLabel";
import { ResultScreen } from "./ResultScreen";
import "./GameScreen.css";

type CorrectionTarget = { mode: "add" } | { mode: "correct"; throwSeq: number };

// Familien, bei denen auf eine Restpunktzahl gecheckt wird - dort kommt
// das Ziel pro Dart aus dem Checkout-Weg (matchEngine.checkoutSuggestion),
// bei allen anderen aus dem aktuellen Ziel (match.target).
const CHECKOUT_FAMILIES = new Set(["x01", "random_checkout", "checkout_range", "catch", "checkout_block", "all_checkouts"]);

export type GameSessionActions = {
  onUndo: () => void;
  onAddThrow: (segment: Segment) => void;
  onCorrectThrow: (throwSeq: number, segment: Segment) => void;
  onConfirm: () => void;
  onRematch: () => void;
};

type Props = {
  match: MatchState;
  game: GameDefinition;
  actions: GameSessionActions;
  boardStatus: BoardStatus;
  onOpenSettings: () => void;
  // Ob der Fortschritt bei "Spiel verlassen" erhalten bleibt (Remote-
  // Spiele: ja, per Backend/SQLite. Lokale Spiele vor Phase E: nein -
  // andere Bestaetigungsmeldung noetig, siehe handleExit).
  persistsProgress: boolean;
  // Ob DIESES Geraet gerade Aenderungen vornehmen darf - bei lokalen
  // Partien immer true (ein Geraet, ein Board), bei Online-Partien nur
  // fuer den Teilnehmer, dessen Spieler gerade am Zug ist (Tobias-
  // Feedback 09.09.2026: der jeweils andere Mitspieler soll fremde
  // Aufnahmen nicht korrigieren koennen).
  canAct?: boolean;
  onExit: () => void;
  exitLabel?: string;
  // Nur bei Spielen mit Speichern (All Checkouts Challenge): speichert den
  // Stand unter "Offene Spiele" und verlaesst das Spiel. Der Zurueck-Pfeil
  // speichert dann ebenfalls.
  onSaveExit?: () => void;
};

// Kurzer Status der abgeschlossenen Aufnahme (Bust, Checkout ...).
function pendingStatus(outcome: string | null): string {
  if (outcome === "bust") return "BUST";
  if (outcome === "checkout") return "CHECKOUT!";
  if (outcome === "round_done") return "ROUND DONE";
  if (outcome === "player_done") return "ALL TARGETS DONE";
  return "VISIT DONE";
}

// Spielbildschirm, Redesign 24.11.2026 (Tobias: "nur die wichtigsten
// Sachen, mehr nicht - klar, intuitiv, ohne Scrollen"; Vorbild sind
// Autodarts/Scolia: grosser Score, drei Darts, sonst wenig):
//   - schmale Spielleiste: zurueck, Spiel + Runde, Board-Status
//   - Scoreboard
//   - die Aufnahme: wer dran ist, worum es geht (Checkout / Ziel) und die
//     drei Dart-Felder, die VOR dem Wurf zeigen, was geworfen werden soll
//   - eine Zeile "letzte Aufnahme" (antippbar zum Korrigieren)
//   - rechts die Scheibe zum Antippen (Tobias-Anforderung 16.09.2026)
//   - unten nur Undo und Next
// Spiellogik/Datenfluss (match-Prop, actions-Prop) unveraendert. Nach
// Erreichen des Dart-Caps (oder Bust/Checkout) friert die Anzeige ein,
// bis Takeout oder "Next" den State committet.
export function GameScreenView({ match, game, actions, boardStatus, onOpenSettings, persistsProgress, canAct = true, onExit, exitLabel, onSaveExit }: Props) {
  const [correction, setCorrection] = useState<CorrectionTarget | null>(null);

  // Zusatzfenster mit Scheibe/Zahlenraster/MISS/BOUNCER - fuer neue Darts
  // ist der schnelle Weg das direkte Antippen der Scheibe rechts.
  const [showPicker, setShowPicker] = useState(false);

  if (match.finished) {
    return <ResultScreen match={match} onRematch={actions.onRematch} onExit={onExit} exitLabel={exitLabel} />;
  }

  function handleExit() {
    if (onSaveExit) {
      if (confirm("Save the game and leave? You can continue it later under “Open games” when you set up this game.")) onSaveExit();
      return;
    }
    const message = persistsProgress
      ? "Leave the game? Progress is saved and can be resumed later."
      : "Leave the game? Progress will be lost.";
    if (confirm(message)) onExit();
  }

  const thrownCount = match.currentVisitThrows.length;
  const hasFreeSlot = !match.pendingConfirmation && thrownCount < 3;

  // Ein Tipp auf die Scheibe (oder eine Auswahl im Zusatzfenster):
  // ist ein Dart zur Korrektur ausgewaehlt, wird dessen Wert gesetzt -
  // sonst wandert der Wurf direkt in das naechste freie Feld.
  function applySegment(segment: Segment) {
    if (!canAct) return;
    if (correction && correction.mode === "correct") {
      actions.onCorrectThrow(correction.throwSeq, segment);
    } else if (hasFreeSlot) {
      actions.onAddThrow(segment);
    } else {
      return; // Aufnahme voll und kein Dart ausgewaehlt - Tipp bleibt folgenlos
    }
    setCorrection(null);
    setShowPicker(false);
  }

  const darts = [match.currentVisitThrows[0] ?? null, match.currentVisitThrows[1] ?? null, match.currentVisitThrows[2] ?? null];
  const activePlayer = match.players.find((p) => p.id === match.activePlayerId);
  const isCheckoutGame = CHECKOUT_FAMILIES.has(match.engineFamily);

  // Ziel pro noch freiem Dart: bei Checkout-Spielen der Checkout-Weg
  // fuer die verbleibenden Darts (z.B. T20 · T19 · D12), sonst das
  // aktuelle Ziel (z.B. D7) - aendert es sich nach einem Treffer, rechnet
  // die Engine es live neu und die Felder ziehen nach.
  const aims = darts.map((dart, i) => {
    if (dart || match.pendingConfirmation) return null;
    if (isCheckoutGame) return match.checkoutSuggestion?.[i - thrownCount] ?? null;
    // Double Race: jeder Dart hat sein eigenes Doppel.
    if (match.aimTargets) return match.aimTargets[i] ?? null;
    return match.target ?? null;
  });

  // Worum es in dieser Aufnahme geht - eine kurze Angabe neben dem
  // Spielernamen.
  const context = match.pendingConfirmation
    ? pendingStatus(match.pendingOutcome)
    : isCheckoutGame && activePlayer?.score !== null && activePlayer?.score !== undefined
      ? match.checkoutSuggestion
        ? `Checkout ${activePlayer.score}`
        : `${activePlayer.score} left`
      : match.target
        ? `Target ${match.target}`
        : null;

  // Zusatzinfos nur dort, wo ein Spiel sie wirklich braucht.
  const infoParts: string[] = [];
  if (!canAct) infoParts.push("Not your turn — spectating only");
  if (match.segmentInfo) {
    const left = match.segmentInfo.remainingDarts;
    infoParts.push(
      left !== null
        ? `${left} ${left === 1 ? "dart" : "darts"} left${match.segmentInfo.fixed ? "" : " for this target"}`
        : `${match.segmentInfo.dartsOnTarget} ${match.segmentInfo.dartsOnTarget === 1 ? "dart" : "darts"} on this target`
    );
    infoParts.push(`hit rate ${segmentHitRate(activePlayer)}`);
  }
  if (match.drillInfo) infoParts.push(match.drillInfo);
  const lastGrouping = activePlayer?.groupingRounds?.[activePlayer.groupingRounds.length - 1];
  if (lastGrouping) {
    infoParts.push(lastGrouping.mm !== null ? `Last round ${lastGrouping.mm.toFixed(1)} mm` : "Last round: no valid coordinates");
  }

  // match.history ist alt -> neu sortiert (Engine: visitHistory.slice(-3)).
  const lastVisit = match.history[match.history.length - 1] ?? null;
  const lastVisitPlayer = lastVisit ? match.players.find((p) => p.id === lastVisit.playerId) : null;

  // Beschriftung des ausgewaehlten Darts, z.B. "DART 2". Nur beim
  // KORRIGIEREN relevant. Stammt der Dart aus der letzten Aufnahme,
  // bleibt die Beschriftung allgemein.
  const armedLabel =
    correction && correction.mode === "correct"
      ? (() => {
          const indexInVisit = darts.findIndex((d) => d?.throwSeq === correction.throwSeq);
          return indexInVisit >= 0 ? `DART ${indexInVisit + 1}` : "this dart";
        })()
      : null;

  const nextLabel = match.players.length > 1 ? "NEXT PLAYER" : "NEXT VISIT";
  const confirmLabel = match.pendingConfirmation ? `${pendingStatus(match.pendingOutcome)} — ${nextLabel}` : nextLabel;

  return (
    <div className="game-screen">
      <div className="game-bar">
        <button type="button" className="game-bar-back" onClick={handleExit} aria-label={exitLabel ? "Back to training" : "Back to Game Hub"}>
          <ArrowLeft size={22} strokeWidth={2.25} />
        </button>
        <div className="game-bar-title">
          <span className="game-bar-name">{game.name}</span>
          <span className="game-bar-meta">
            <GameProgress round={match.round} legNumber={match.legNumber} setNumber={match.setNumber} />
            {match.attemptInfo && (
              <span>
                {match.attemptInfo.label} {match.attemptInfo.current}
                {match.attemptInfo.total !== null ? ` of ${match.attemptInfo.total}` : ""}
              </span>
            )}
            {match.phase && <span>{match.phase}</span>}
            {match.pressureInfo && (
              <span>
                {match.pressureInfo.dartLimit} darts · ⌀ {match.pressureInfo.targetAverage} ·{" "}
                {match.pressureInfo.outMode === "master_out" ? "Master Out" : "Double Out"} ·{" "}
                {match.pressureInfo.gameMode === "strict" ? "Strict" : "Training"}
              </span>
            )}
          </span>
        </div>
        {onSaveExit && (
          <button type="button" className="game-bar-save" onClick={onSaveExit}>
            Save &amp; exit
          </button>
        )}
        <GameBoardStatus boardStatus={boardStatus} onOpenSettings={onOpenSettings} showControls={match.engineFamily === "all_checkouts"} />
      </div>

      <div className={`game-screen-body${match.checkoutLog ? " with-chalk" : ""}`}>
        <div className="game-screen-left">
          <PlayerScoreboard
            players={match.players}
            activePlayerId={match.activePlayerId}
            pendingConfirmation={match.pendingConfirmation}
            pendingOutcome={match.pendingOutcome}
          />

          <section className="panel turn-panel" aria-label="Current visit">
            <div className="turn-header">
              {activePlayer && <PlayerBadge player={activePlayer} />}
              {context && (
                <span className={`turn-context ${match.pendingConfirmation ? "pending" : ""}`}>{context}</span>
              )}
            </div>

            <ThrowSequenceBar
              darts={darts}
              aims={aims}
              pendingConfirmation={match.pendingConfirmation}
              canAct={canAct}
              onSlotClick={(_i, dart) => {
                if (!canAct) return;
                if (dart) {
                  // Vorhandenen Dart antippen = ihn zum Korrigieren auswaehlen.
                  setCorrection({ mode: "correct", throwSeq: dart.throwSeq });
                  setShowPicker(false);
                } else {
                  // Naechstes freies Feld antippen = Dart von Hand eintragen.
                  setCorrection({ mode: "add" });
                  setShowPicker(true);
                }
              }}
            />

            {match.pendingConfirmation && canAct && (
              <p className="turn-hint">Pull out the darts — or tap “{nextLabel}”.</p>
            )}

            {activePlayer?.openNumbers && activePlayer.openNumbers.length > 0 && (
              <div className="turn-open-numbers" aria-label="Open numbers">
                <span className="turn-info-label">Open</span>
                {activePlayer.openNumbers.map((n) => (
                  <span key={n} className={`open-number-chip ${String(n) === match.target ? "active" : ""}`}>
                    {n}
                  </span>
                ))}
              </div>
            )}

            {infoParts.length > 0 && <p className="turn-info">{infoParts.join(" · ")}</p>}
          </section>

          {armedLabel && (
            <div className="correction-armed-bar">
              <span className="correction-armed-text">
                Tap the dartboard to set <b>{armedLabel}</b>
              </span>
              <button type="button" className="correction-armed-btn" onClick={() => setShowPicker(true)}>
                More options
              </button>
              <button
                type="button"
                className="correction-armed-btn"
                onClick={() => {
                  setCorrection(null);
                  setShowPicker(false);
                }}
              >
                Cancel
              </button>
            </div>
          )}

          {lastVisit && (
            <div className="last-visit">
              <span className="last-visit-label">Last visit</span>
              <span className="last-visit-player">{lastVisitPlayer?.name ?? "—"}</span>
              <span className="last-visit-throws">
                {lastVisit.throws.map((t) => (
                  <button
                    key={t.throwSeq}
                    type="button"
                    className="last-visit-chip"
                    disabled={!canAct}
                    aria-label={`Correct ${t.label}`}
                    onClick={() => canAct && setCorrection({ mode: "correct", throwSeq: t.throwSeq })}
                  >
                    {t.label}
                  </button>
                ))}
              </span>
              <span className="last-visit-total">{lastVisit.throws.reduce((sum, t) => sum + dartLabelValue(t.label), 0)}</span>
            </div>
          )}
        </div>

        <div className="game-screen-right">
          <BoardPanel
            boardStatus={boardStatus}
            liveThrows={match.currentVisitThrows.flatMap((t) => (t.coords ? [t.coords] : []))}
            armedLabel={armedLabel}
            interactive={canAct && (Boolean(armedLabel) || hasFreeSlot)}
            onSelectSegment={applySegment}
          />
        </div>

        {match.checkoutLog && (
          <aside className="game-screen-chalk">
            <ChalkBoard
              entries={match.checkoutLog}
              total={match.checkoutTotal ?? match.checkoutLog.length}
              showPlayers={match.players.length > 1}
            />
          </aside>
        )}
      </div>

      <GameActions
        canUndo={match.canUndo}
        canConfirm={thrownCount > 0}
        visitComplete={match.pendingConfirmation}
        canAct={canAct}
        confirmLabel={confirmLabel}
        onUndo={actions.onUndo}
        onConfirm={actions.onConfirm}
      />

      {correction && showPicker && (
        <DartCorrectionModal
          title={correction.mode === "add" ? "Add dart" : "Correct dart"}
          onSelect={applySegment}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
}

// Laufende Trefferquote bei Random Segment Training - aus den bereits
// abgeschlossenen Zielen (segmentResults), nicht aus der Gesamtzahl:
// waehrend des Spiels soll die Quote das bisher Gespielte abbilden.
function segmentHitRate(player: MatchState["players"][number] | undefined): string {
  const results = player?.segmentResults ?? [];
  if (results.length === 0) return "—";
  return `${Math.round((results.filter((r) => r.hit).length / results.length) * 100)}%`;
}
