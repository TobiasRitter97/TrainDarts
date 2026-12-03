import { describe, expect, it } from "vitest";
import { MatchEngine } from "../../engine/matchEngine";
import { STATIC_GAMES } from "../../staticGames";
import type { StoredMatch } from "../matches";
import { computeProgress, levelForXp, weekStartOf } from "../progress";
import { generatePlan, skillSnapshot, syncPlanWithMatches } from "../trainingPlan";

const P = "p1";

function seg(label: string) {
  if (label === "BULL") return { number: 25, multiplier: 2 };
  const m = ({ S: 1, D: 2, T: 3 } as Record<string, number>)[label[0]];
  return { number: parseInt(label.slice(1), 10), multiplier: m };
}

// Spielt ein Match mit den angegebenen Aufnahmen und liefert es als
// gespeichertes, beendetes Match.
function playMatch(gameId: string, settings: Record<string, unknown>, visits: string[][], finishedAt: string): StoredMatch {
  const game = STATIC_GAMES.find((g) => g.id === gameId)!;
  const engine = new MatchEngine(`m-${finishedAt}-${gameId}`, game, [{ id: P, name: "P" }], settings);
  for (const v of visits) {
    for (const label of v) engine.handleThrow(label, { segment: seg(label) });
    engine.confirmVisit();
  }
  return {
    id: engine.matchId,
    gameId,
    settings,
    configHash: "",
    playerIds: [P],
    events: engine.events,
    status: "finished",
    startedAt: finishedAt,
    finishedAt,
    winnerProfileId: P,
  };
}

const T20_SETTINGS = { targetMode: "fixed", fixedNumber: 20, fixedRing: "triple", fixedDarts: 3 };

describe("levelForXp", () => {
  it("uses a growing curve 0 / 100 / 300 / 600", () => {
    expect(levelForXp(0).level).toBe(1);
    expect(levelForXp(99).level).toBe(1);
    expect(levelForXp(100).level).toBe(2);
    expect(levelForXp(300)).toEqual({ level: 3, start: 300, next: 600 });
  });
});

describe("computeProgress", () => {
  it("counts training days per week and the weekly streak", () => {
    // Zwei Wochen mit je 2 Trainingstagen, Ziel 2 -> Streak 2.
    const rows = [
      playMatch("random_segment", T20_SETTINGS, [["T20", "S20", "S1"]], "2026-11-17T18:00:00"),
      playMatch("random_segment", T20_SETTINGS, [["S20", "S20", "S1"]], "2026-11-19T18:00:00"),
      playMatch("random_segment", T20_SETTINGS, [["S20", "S20", "S1"]], "2026-11-24T18:00:00"),
      playMatch("random_segment", T20_SETTINGS, [["S20", "S20", "S1"]], "2026-11-26T18:00:00"),
    ];
    const progress = computeProgress(P, rows, 2, new Date("2026-12-01T10:00:00"));
    expect(progress.weekStreak).toBe(2); // laufende Woche bricht den Streak nicht
    expect(progress.week.trainingDays).toBe(0);
    expect(progress.achievements.find((a) => a.id === "week_goal_1")?.unlockedAt).not.toBeNull();
  });

  it("unlocks 180 and rewards a beaten personal best", () => {
    const rows = [
      playMatch("random_segment", T20_SETTINGS, [["S20", "S20", "S1"]], "2026-11-30T18:00:00"),
      playMatch("random_segment", T20_SETTINGS, [["T20", "T20", "T20"]], "2026-12-01T18:00:00"),
    ];
    const progress = computeProgress(P, rows, 3, new Date("2026-12-01T20:00:00"));
    expect(progress.achievements.find((a) => a.id === "ton80")?.unlockedAt).toBe("2026-12-01T18:00:00");
    expect(progress.recentEvents.some((e) => e.text.startsWith("New personal best"))).toBe(true);
    expect(progress.xp).toBeGreaterThan(0);
  });
});

describe("weekStartOf", () => {
  it("starts weeks on Monday", () => {
    expect(weekStartOf(new Date(2026, 11, 3))).toBe("2026-11-30"); // Do -> Mo
    expect(weekStartOf(new Date(2026, 11, 6))).toBe("2026-11-30"); // So -> Mo davor
  });
});

describe("generatePlan", () => {
  it("builds 5 blocks for 45 minutes starting with a warm-up", () => {
    const plan = generatePlan(P, 45, skillSnapshot(P, []), new Date(2026, 11, 1, 18)); // Dienstag
    expect(plan.blocks).toHaveLength(5);
    expect(plan.blocks[0].skill).toBe("warmup");
    expect(plan.blocks.map((b) => b.skill)).toEqual(["warmup", "scoring", "doubles", "checkout", "pressure"]);
    for (const b of plan.blocks) if (b.gameId) expect(STATIC_GAMES.some((g) => g.id === b.gameId)).toBe(true);
  });

  it("adds an Autodarts match block for 75 minutes", () => {
    const plan = generatePlan(P, 75, skillSnapshot(P, []), new Date(2026, 11, 2, 18)); // Mittwoch
    const match = plan.blocks.find((b) => b.skill === "match");
    expect(match?.gameId).toBeNull();
    expect(match?.title).toContain("Autodarts");
  });

  it("focuses on the weakest skill from recent results", () => {
    // Viele verfehlte Doppel im Random Segment (Fixed D16) -> Fokus Doppel.
    const d16 = { targetMode: "fixed", fixedNumber: 16, fixedRing: "double", fixedDarts: 30 };
    const misses = Array.from({ length: 10 }, () => ["S16", "S8", "S16"]);
    const rows = [playMatch("random_segment", d16, misses, new Date().toISOString())];
    const plan = generatePlan(P, 20, skillSnapshot(P, rows));
    expect(plan.focus).toBe("doubles");
    expect(plan.focusReason).toContain("Double hit rate 0%");
  });

  it("marks a block done once a matching game is finished after its start", () => {
    const plan = generatePlan(P, 20, skillSnapshot(P, []), new Date(2026, 11, 1, 18));
    const first = { ...plan.blocks[0], startedAt: "2026-12-01T18:00:00" };
    const started = { ...plan, blocks: [first, ...plan.blocks.slice(1)] };
    const row = playMatch(first.gameId!, first.settings, [["S20", "S20", "S20"]], "2026-12-01T18:05:00");
    row.status = "finished";
    const synced = syncPlanWithMatches(started, [row]);
    expect(synced.blocks[0].doneAt).toBe("2026-12-01T18:05:00");
    expect(synced.blocks[1].doneAt).toBeNull();
  });
});
