import { GameDefinition, Profile } from "../api";
import * as matchesDb from "../data/matches";
import { isSaveable } from "../engine/savedGames";
import { ResumeInfo, useLocalMatch } from "../engine/useLocalMatch";
import { GameScreenView } from "./GameScreenView";

type Props = {
  game: GameDefinition;
  players: Profile[];
  settings: Record<string, unknown>;
  resume?: ResumeInfo;
  onExit: () => void;
  onOpenSettings: () => void;
  // Beschriftung des Ausgangs auf dem Ergebnis-Screen (Trainingstag:
  // "BACK TO TRAINING" statt "GAME HUB").
  exitLabel?: string;
};

// Duenner Wrapper um GameScreenView: Match-State kommt aus einer lokal
// im Browser laufenden MatchEngine, die sich direkt mit dem Autodarts-
// Board verbindet (Phase A/C) und ihren Fortschritt in Firestore
// persistiert (Phase E, ~/.claude/plans/agile-brewing-wadler.md) - kein
// eigenes Backend mehr. Wird fuer alle 10 Spiele verwendet.
export function LocalGameScreen({ game, players, settings, resume, onExit, onOpenSettings, exitLabel }: Props) {
  const local = useLocalMatch(game, players, settings, resume);

  // Speicherbare Spiele (All Checkouts Challenge): "Save & exit" legt den
  // Stand unter "Offene Spiele" ab. Ein Spiel ohne einen einzigen Dart
  // wird stattdessen verworfen - ein leerer Stand waere nur Ballast.
  async function saveAndExit() {
    try {
      await matchesDb.setStatus(local.state.matchId, local.state.canUndo ? "saved" : "abandoned");
    } catch (err) {
      console.error("Spiel konnte nicht gespeichert werden", err);
      if (!confirm("The game could not be saved. Leave anyway?")) return;
    }
    onExit();
  }

  return (
    <GameScreenView
      match={local.state}
      game={game}
      boardStatus={local.boardStatus}
      onOpenSettings={onOpenSettings}
      persistsProgress
      onExit={onExit}
      exitLabel={exitLabel}
      onSaveExit={isSaveable(game) ? saveAndExit : undefined}
      actions={{
        onUndo: local.undo,
        onAddThrow: local.addThrow,
        onCorrectThrow: local.correctThrow,
        onConfirm: local.confirmVisit,
        onRematch: local.rematch,
      }}
    />
  );
}
