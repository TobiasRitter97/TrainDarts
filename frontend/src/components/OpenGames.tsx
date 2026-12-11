import { useEffect, useState } from "react";
import { GameDefinition, Profile } from "../api";
import * as matchesDb from "../data/matches";
import * as profilesDb from "../data/profiles";
import { summarizeSavedMatch, SavedMatchSummary } from "../engine/savedGames";
import type { LocalStartInfo } from "../screens/GameSetupScreen";
import { ChalkBoard } from "./ChalkBoard";
import "./OpenGames.css";

type Props = {
  game: GameDefinition;
  // Setzt das gespeicherte Spiel fort: Spieler, Einstellungen und
  // Spielstand kommen komplett aus dem Speicherstand.
  onContinue: (info: LocalStartInfo) => void;
};

type Entry = { summary: SavedMatchSummary; match: matchesDb.StoredMatch; players: (Profile | null)[] };

function formatSavedAt(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// "Offene Spiele": bewusst gespeicherte Spiele dieses Spiels (Status
// "saved"). Zeigt, wer mitspielt, wie weit das Spiel ist und - aufklappbar
// - alle bisherigen Checkouts mit Weg und Spieler. "Continue" uebernimmt
// die Spieler und Einstellungen aus dem Speicherstand.
export function OpenGames({ game, onContinue }: Props) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState(false);

  async function load() {
    try {
      const matches = await matchesDb.loadSavedMatches(game.id);
      const loaded = await Promise.all(
        matches.map(async (match) => {
          const players = await Promise.all(match.playerIds.map((id) => profilesDb.getProfile(id).catch(() => null)));
          return { summary: summarizeSavedMatch(game, match, players), match, players };
        })
      );
      setEntries(loaded);
      setError(false);
    } catch {
      setEntries([]);
      setError(true);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  async function discard(entry: Entry) {
    if (!confirm("Delete this saved game? This cannot be undone.")) return;
    await matchesDb.setStatus(entry.match.id, "abandoned");
    load();
  }

  if (entries === null || (entries.length === 0 && !error)) return null;

  return (
    <>
      <h2 className="section-title">Open games</h2>
      {error && <p className="screen-error">Saved games could not be loaded.</p>}
      <div className="open-games">
        {entries.map((entry) => {
          const { summary } = entry;
          const players = entry.players.filter((p): p is Profile => p !== null);
          return (
            <div key={summary.matchId} className="panel open-game">
              <div className="open-game-head">
                <div>
                  <div className="open-game-players">{summary.playerNames.join(", ")}</div>
                  <div className="open-game-meta">
                    {summary.modeLabel}
                    {summary.startValue && summary.startValue > 2 ? ` · from ${summary.startValue}` : ""} · next checkout{" "}
                    <strong>{summary.target ?? "—"}</strong> · {summary.done} of {summary.total} done · {summary.visits}{" "}
                    {summary.visits === 1 ? "visit" : "visits"}
                    {summary.savedAt ? ` · saved ${formatSavedAt(summary.savedAt)}` : ""}
                  </div>
                </div>
                <div className="open-game-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={summary.missingPlayers}
                    onClick={() =>
                      onContinue({
                        game,
                        players,
                        settings: entry.match.settings,
                        resume: { matchId: entry.match.id, events: entry.match.events, fromSaved: true },
                      })
                    }
                  >
                    Continue
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => discard(entry)}>
                    Delete
                  </button>
                </div>
              </div>
              {summary.missingPlayers && (
                <p className="screen-error">A player of this game no longer exists, so it cannot be continued.</p>
              )}
              {summary.entries.length > 0 && (
                <details className="open-game-details">
                  <summary>Show checkouts ({summary.entries.length})</summary>
                  <ChalkBoard entries={summary.entries} total={summary.total} showPlayers={summary.playerNames.length > 1} />
                </details>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
