import { useEffect, useRef, useState } from "react";
import { GameDefinition, MatchState, Profile, Segment } from "../api";
import { AutodartsAdapter, BoardStatus } from "../board/autodartsAdapter";
import { getBoardHost } from "../board/boardHost";
import * as matchesDb from "../data/matches";
import { STATIC_GAMES } from "../staticGames";
import { MatchEngine, MatchEvent, MatchPlayerRef } from "./matchEngine";
import { isSaveable } from "./savedGames";

function toPlayerRefs(players: Profile[]): MatchPlayerRef[] {
  return players.map((p) => ({ id: p.id, name: p.name, color: p.color, initials: p.initials }));
}

// fromSaved: das Spiel kommt aus "Offene Spiele" (Status "saved") und wird
// beim Fortsetzen wieder zum aktiven Spiel.
export type ResumeInfo = { matchId: string; events: MatchEvent[]; fromSaved?: boolean };

// Ein neues Spiel gibt ein noch offenes altes auf - ausser es ist ein
// speicherbares Spiel mit Fortschritt: das wandert stattdessen in
// "Offene Spiele", damit nichts verloren geht.
function retireMatch(existing: matchesDb.StoredMatch): Promise<void> {
  const game = STATIC_GAMES.find((g) => g.id === existing.gameId);
  const keep = isSaveable(game) && existing.events.length > 1;
  return matchesDb.setStatus(existing.id, keep ? "saved" : "abandoned");
}

// Verbindet eine lokal (im Browser) laufende MatchEngine direkt mit
// dem Autodarts-Board (Phase A) und persistiert den Fortschritt nach
// jeder Aenderung in Firestore (Phase E, ~/.claude/plans/agile-
// brewing-wadler.md) - kein eigenes Backend mehr im Spiel. Ein neues
// (nicht fortgesetztes) Match gilt als DAS aktive Match: ein evtl.
// noch nicht abgeschlossenes altes wird dabei implizit aufgegeben
// (dieselbe Invariante wie zuvor im Python-Backend).
export function useLocalMatch(
  game: GameDefinition,
  players: Profile[],
  settings: Record<string, unknown>,
  resume?: ResumeInfo
) {
  const engineRef = useRef<MatchEngine | null>(null);
  const [, setTick] = useState(0);
  const [boardStatus, setBoardStatus] = useState<BoardStatus>("disconnected");

  if (!engineRef.current) {
    const matchId = resume?.matchId ?? crypto.randomUUID();
    engineRef.current = new MatchEngine(matchId, game, toPlayerRefs(players), settings, resume?.events);
  }

  function persist(): void {
    const engine = engineRef.current;
    if (!engine) return;
    matchesDb
      .saveMatch(
        engine.matchId,
        engine.game.id,
        engine.settings,
        engine.players.map((p) => p.id),
        engine.events,
        engine.finished ? "finished" : "in_progress",
        engine.winnerId
      )
      .catch((err) => console.error("Match konnte nicht gespeichert werden", err));
  }

  function refresh(): void {
    setTick((t) => t + 1);
    persist();
  }

  useEffect(() => {
    if (resume && !resume.fromSaved) return; // fortgesetztes Match ist bereits DAS aktive Match
    matchesDb
      .findInProgressMatch()
      .then((existing) => {
        if (existing && existing.id !== engineRef.current?.matchId) {
          return retireMatch(existing);
        }
      })
      .finally(persist);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const adapter = new AutodartsAdapter(getBoardHost(), 3180, {
      onStatusChange: setBoardStatus,
      onThrow: (label, raw) => {
        engineRef.current?.handleThrow(label, raw);
        refresh();
      },
      onTakeout: () => {
        engineRef.current?.confirmVisit();
        refresh();
      },
    });
    adapter.run();
    return () => adapter.stopRunning();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const engine = engineRef.current;
  const state: MatchState = engine.toDict();

  return {
    state,
    boardStatus,
    addThrow: (segment: Segment) => {
      engine.addManualThrow(segment);
      refresh();
    },
    correctThrow: (throwSeq: number, segment: Segment) => {
      engine.correctThrow(throwSeq, segment);
      refresh();
    },
    undo: () => {
      engine.undo();
      refresh();
    },
    confirmVisit: () => {
      engine.confirmVisit();
      refresh();
    },
    rematch: () => {
      engineRef.current = new MatchEngine(crypto.randomUUID(), game, toPlayerRefs(players), settings);
      refresh();
    },
  };
}
