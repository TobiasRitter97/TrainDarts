// Gespeicherte Spiele ("Offene Spiele"): welche Spiele sich speichern
// lassen und wie ein gespeichertes Spiel fuer die Liste zusammengefasst
// wird. Reine Funktionen ohne Datenbankzugriff (testbar) - der Stand
// wird aus dem Event-Log neu berechnet, nichts Doppeltes gespeichert.
import { GameDefinition, Profile } from "../api";
import type { StoredMatch } from "../data/matches";
import { MatchEngine } from "./matchEngine";

export function isSaveable(game: GameDefinition | undefined | null): boolean {
  return Boolean(game?.supportsSaving);
}

const MODE_LABELS: Record<string, string> = {
  straight_out: "Single Out",
  master_out: "Master Out",
  double_out: "Double Out",
};

export type SavedMatchSummary = {
  matchId: string;
  modeLabel: string;
  startValue: number | null;
  playerNames: string[];
  // true, wenn ein Spieler des gespeicherten Spiels nicht mehr existiert
  // (Profil geloescht) - dann kann das Spiel nicht fortgesetzt werden.
  missingPlayers: boolean;
  target: string | null; // naechster Checkout
  done: number; // gecheckte Runden
  total: number; // Runden dieser Partie
  visits: number;
  entries: { value: number; route: string[]; playerName: string }[];
  savedAt: string | null;
};

export function summarizeSavedMatch(
  game: GameDefinition,
  match: StoredMatch,
  profiles: (Profile | null)[]
): SavedMatchSummary {
  const refs = match.playerIds.map((id, i) => ({
    id,
    name: profiles[i]?.name ?? "Unknown player",
    color: profiles[i]?.color,
    initials: profiles[i]?.initials,
  }));
  const engine = new MatchEngine(match.id, game, refs, match.settings, match.events);
  const state = engine.toDict();
  const total = state.checkoutTotal ?? 0;
  const done = state.checkoutLog?.length ?? 0;
  return {
    matchId: match.id,
    modeLabel: MODE_LABELS[String(match.settings.checkoutMode ?? "double_out")] ?? "Double Out",
    startValue: typeof match.settings.startValue === "number" ? match.settings.startValue : null,
    playerNames: refs.map((r) => r.name),
    missingPlayers: profiles.some((p) => p === null),
    target: state.finished ? null : state.target,
    done,
    total,
    visits: state.players.reduce((sum, p) => sum + (p.attempts ?? 0), 0),
    entries: (state.checkoutLog ?? []).map((e) => ({ value: e.value, route: e.route, playerName: e.playerName })),
    savedAt: match.savedAt ?? null,
  };
}
