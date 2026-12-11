// Tests fuer "Offene Spiele": Zusammenfassung eines gespeicherten Spiels
// aus dem Event-Log (Spieler, Fortschritt, Checkouts mit Weg).
import { describe, expect, it } from "vitest";
import { GameDefinition, Profile } from "../../api";
import type { StoredMatch } from "../../data/matches";
import { STATIC_GAMES } from "../../staticGames";
import { MatchEngine } from "../matchEngine";
import { isSaveable, summarizeSavedMatch } from "../savedGames";
import { Segment } from "../scoring";

const GAME = STATIC_GAMES.find((g) => g.id === "all_checkouts") as GameDefinition;

function seg(label: string): Segment {
  const upper = label.toUpperCase();
  const number = parseInt(upper.slice(1), 10);
  return { number, multiplier: ({ S: 1, D: 2, T: 3 } as Record<string, number>)[upper[0]] };
}

function profile(id: string, name: string): Profile {
  return { id, name, initials: name.slice(0, 2).toUpperCase(), color: "#fff" } as unknown as Profile;
}

function savedMatch(settings: Record<string, unknown>): StoredMatch {
  const engine = new MatchEngine("m1", GAME, [{ id: "a", name: "Alice" }, { id: "b", name: "Bob" }], settings);
  const visit = (labels: string[]) => {
    for (const l of labels) engine.handleThrow(l, { segment: seg(l) });
    engine.confirmVisit();
  };
  visit(["S1", "S1", "S1"]); // Alice verfehlt die 2
  visit(["D1"]); // Bob: 2
  visit(["S1", "D1"]); // Alice: 3
  return {
    id: "m1",
    gameId: GAME.id,
    settings,
    configHash: "x",
    playerIds: ["a", "b"],
    events: engine.events,
    status: "saved",
    startedAt: "2026-12-11T10:00:00.000Z",
    finishedAt: null,
    winnerProfileId: null,
    savedAt: "2026-12-11T11:00:00.000Z",
  };
}

describe("savedGames", () => {
  it("die Challenge ist speicherbar, andere Spiele nicht", () => {
    expect(isSaveable(GAME)).toBe(true);
    expect(isSaveable(STATIC_GAMES.find((g) => g.id === "121"))).toBe(false);
  });

  it("fasst ein gespeichertes Spiel zusammen (Spieler, Fortschritt, Wege)", () => {
    const match = savedMatch({ checkoutMode: "double_out" });
    const s = summarizeSavedMatch(GAME, match, [profile("a", "Alice"), profile("b", "Bob")]);
    expect(s.playerNames).toEqual(["Alice", "Bob"]);
    expect(s.modeLabel).toBe("Double Out");
    expect(s.target).toBe("4");
    expect(s.done).toBe(2);
    expect(s.visits).toBe(3);
    expect(s.missingPlayers).toBe(false);
    expect(s.entries).toEqual([
      { value: 2, route: ["D1"], playerName: "Bob" },
      { value: 3, route: ["S1", "D1"], playerName: "Alice" },
    ]);
  });

  it("meldet fehlende Spieler und merkt sich die Startzahl", () => {
    const match = savedMatch({ checkoutMode: "master_out", startValue: 2 });
    const s = summarizeSavedMatch(GAME, match, [profile("a", "Alice"), null]);
    expect(s.missingPlayers).toBe(true);
    expect(s.modeLabel).toBe("Master Out");
    expect(s.playerNames).toEqual(["Alice", "Unknown player"]);
  });
});
