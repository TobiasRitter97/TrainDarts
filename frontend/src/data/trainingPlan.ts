// "Training des Tages" (Tobias-Entscheidung 03.12.2026: automatisch,
// Dauer waehlbar). Aufbau nach der Recherche "Darts Training und
// Gamification": Aufwaermen -> Scoring -> Doppel -> (Pause) -> Checkout
// -> Druck, in kurzen Bloecken; dazu ein Wochenrhythmus mit Thementagen
// und einem festen Benchmark-Tag.
//
// Der Plan entsteht aus drei Zutaten:
// 1. Dauer (20 / 45 / 75 Minuten) -> welche Bloecke.
// 2. Wochentag -> Thema (Mo Scoring, Di Doppel, Mi Matchtag, Do locker,
//    Fr Druck, Sa Benchmark, So frei).
// 3. Eigene Werte der letzten 30 Tage -> Fokus auf die schwaechste
//    Faehigkeit und angepasste Schwierigkeit (Treppenverfahren: Ziel ist,
//    dass ein Block meistens, aber nicht immer klappt).
//
// Der Plan wird pro Profil und Tag lokal gespeichert (localStorage) -
// was erledigt ist, leitet sich aber aus den echten, gespeicherten
// Matches ab (siehe blockDoneFromMatches).
import { MatchEngine, MatchPlayerRef } from "../engine/matchEngine";
import { STATIC_GAMES } from "../staticGames";
import type { StoredMatch } from "./matches";
import { localDay } from "./progress";

export type Skill = "warmup" | "scoring" | "doubles" | "checkout" | "pressure" | "benchmark" | "match";

export type PlanBlock = {
  id: string;
  skill: Skill;
  title: string;
  why: string;
  minutes: number;
  // gameId === null: Block ausserhalb von TrainDarts (Autodarts-Match),
  // wird von Hand abgehakt.
  gameId: string | null;
  settings: Record<string, unknown>;
  startedAt: string | null;
  doneAt: string | null;
};

export type TrainingPlan = {
  profileId: string;
  date: string;
  duration: Duration;
  theme: string;
  focus: Skill | null;
  focusReason: string | null;
  blocks: PlanBlock[];
};

export type Duration = 20 | 45 | 75;

export const SKILL_LABELS: Record<Skill, string> = {
  warmup: "Warm-up",
  scoring: "Scoring",
  doubles: "Doubles",
  checkout: "Checkout",
  pressure: "Pressure",
  benchmark: "Benchmark",
  match: "Match play",
};

// ---------------------------------------------------------------- Kennzahlen aus der Historie

export type SkillSnapshot = {
  average: number | null; // 3-Dart-Average aus X01/Pressure 501
  doubleRate: number | null; // Trefferquote auf Doppel (0-1)
  checkoutRate: number | null; // erfolgreiche Checkout-Versuche (0-1)
  trebleRate: number | null; // Trefferquote Triple bei "X Darts auf Zahl Y"
  lastBobs27: number | null;
  lastBlockStart: number | null;
  last121Rate: number | null;
  hogRate: number | null;
};

function replay(row: StoredMatch): MatchEngine | null {
  const game = STATIC_GAMES.find((g) => g.id === row.gameId);
  if (!game) return null;
  const players: MatchPlayerRef[] = row.playerIds.map((pid) => ({ id: pid, name: pid }));
  try {
    return new MatchEngine(row.id, game, players, row.settings, row.events);
  } catch {
    return null;
  }
}

export function skillSnapshot(profileId: string, rows: StoredMatch[], now: Date = new Date()): SkillSnapshot {
  const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString();
  const recent = rows
    .filter((r) => r.status === "finished" && (r.finishedAt ?? "") >= since && r.playerIds.includes(profileId))
    .sort((a, b) => (a.finishedAt ?? "").localeCompare(b.finishedAt ?? ""));

  let points = 0;
  let darts = 0;
  let doubleHits = 0;
  let doubleTries = 0;
  let coSuccess = 0;
  let coTries = 0;
  let trebleHits = 0;
  let trebleTries = 0;
  let lastBobs27: number | null = null;
  let lastBlockStart: number | null = null;
  let last121Rate: number | null = null;
  let hogRate: number | null = null;

  for (const row of recent) {
    const engine = replay(row);
    if (!engine) continue;
    const s = engine.playerStates[profileId] as Record<string, unknown> | undefined;
    if (!s) continue;
    const n = (k: string) => Number(s[k] ?? 0);

    if (engine.familyName === "x01") {
      for (const v of engine.visitLog.filter((v) => v.playerId === profileId)) {
        if (v.outcome === "bust") {
          darts += v.throws.length;
          continue;
        }
        points += v.value;
        darts += v.throws.length;
      }
    }
    if (engine.familyName === "doubles_drill") {
      doubleHits += n("doubleHits");
      doubleTries += n("doubleAttempts");
      if (row.gameId === "hog" && n("doubleAttempts") > 0) hogRate = n("doubleHits") / n("doubleAttempts");
    }
    if (engine.familyName === "random_segment") {
      const results = (s.results as { group: string; hit: boolean }[] | undefined) ?? [];
      for (const r of results) {
        if (r.group === "double") {
          doubleTries += 1;
          if (r.hit) doubleHits += 1;
        }
        if (r.group === "triple") {
          trebleTries += 1;
          if (r.hit) trebleHits += 1;
        }
      }
    }
    if (["checkout_range", "catch", "random_checkout", "checkout_block"].includes(engine.familyName)) {
      coSuccess += n("successfulCheckouts");
      coTries += n("attempts");
      if (row.gameId === "121" && n("attempts") > 0) last121Rate = n("successfulCheckouts") / n("attempts");
      if (row.gameId === "checkout_block") lastBlockStart = n("highestLevel");
    }
    if (row.gameId === "bobs27") lastBobs27 = n("bestRun");
  }

  return {
    average: darts >= 30 ? Math.round((points / darts) * 3 * 10) / 10 : null,
    doubleRate: doubleTries >= 15 ? doubleHits / doubleTries : null,
    checkoutRate: coTries >= 5 ? coSuccess / coTries : null,
    trebleRate: trebleTries >= 15 ? trebleHits / trebleTries : null,
    lastBobs27,
    lastBlockStart,
    last121Rate,
    hogRate,
  };
}

// Schwaechste Faehigkeit relativ zu groben Zielwerten eines ambitionierten
// Amateurs (Recherche: Club-Checkoutquote 10-25 %, Doppelquote ~20-30 %).
export function weakestSkill(snapshot: SkillSnapshot): { skill: Skill; reason: string } | null {
  const candidates: { skill: Skill; score: number; reason: string }[] = [];
  if (snapshot.doubleRate !== null)
    candidates.push({
      skill: "doubles",
      score: snapshot.doubleRate / 0.3,
      reason: `Double hit rate ${Math.round(snapshot.doubleRate * 100)}% (target ~30%)`,
    });
  if (snapshot.checkoutRate !== null)
    candidates.push({
      skill: "checkout",
      score: snapshot.checkoutRate / 0.4,
      reason: `Checkout success ${Math.round(snapshot.checkoutRate * 100)}% (target ~40%)`,
    });
  if (snapshot.trebleRate !== null)
    candidates.push({
      skill: "scoring",
      score: snapshot.trebleRate / 0.2,
      reason: `Treble hit rate ${Math.round(snapshot.trebleRate * 100)}% (target ~20%)`,
    });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0].score < 1 ? candidates[0] : null;
}

// ---------------------------------------------------------------- Wochenthema

type Theme = { name: string; skill: Skill | null };

// Mo..So (getDay(): 0 = So)
const THEMES: Record<number, Theme> = {
  1: { name: "Scoring day", skill: "scoring" },
  2: { name: "Doubles & checkout day", skill: "doubles" },
  3: { name: "Match day", skill: "match" },
  4: { name: "Light day", skill: null },
  5: { name: "Pressure day", skill: "pressure" },
  6: { name: "Benchmark day", skill: "benchmark" },
  0: { name: "Free day", skill: null },
};

// ---------------------------------------------------------------- Bloecke

// Pressure-501-Stufe passend zum eigenen Average: die Stufe, deren
// Ziel-Average knapp UEBER dem eigenen liegt (Druck = etwas mehr als
// man sicher kann).
const PRESSURE_LEVELS: [string, number][] = [
  ["beginner_plus", 36],
  ["beginner", 42],
  ["easy", 50],
  ["medium", 56],
  ["hard", 63],
  ["expert", 72],
  ["pro", 84],
  ["elite", 100],
];

function pressureLevel(average: number | null): string {
  if (average === null) return "beginner";
  const fit = PRESSURE_LEVELS.find(([, target]) => target > average + 2);
  return fit ? fit[0] : "elite";
}

// Autodarts-Bot: 11 Stufen von 20+ bis 120+ (≈ Bot-Average). Vorschlag:
// eigener Average + 5, damit das Match echten Druck macht.
export function botLevel(average: number | null): number {
  if (average === null) return 40;
  return Math.min(120, Math.max(20, Math.round((average + 5) / 10) * 10));
}

let idCounter = 0;
function block(skill: Skill, title: string, why: string, minutes: number, gameId: string | null, settings: Record<string, unknown> = {}): PlanBlock {
  idCounter += 1;
  return { id: `${skill}-${idCounter}-${Date.now().toString(36)}`, skill, title, why, minutes, gameId, settings, startedAt: null, doneAt: null };
}

function warmupBlock(day: number): PlanBlock {
  if (day % 2 === 0) {
    return block("warmup", "Around the World", "Find your rhythm: every number once, singles count.", 5, "around_the_world", {
      segmentMode: "single",
      requiredHits: 1,
      includeBull: false,
    });
  }
  return block("warmup", "Warm-up on the 20s", "15 darts at the whole 20 segment - loosen up, focus on the target.", 5, "random_segment", {
    targetMode: "fixed",
    fixedNumber: 20,
    fixedRing: "segment",
    fixedDarts: 15,
  });
}

function scoringBlock(snapshot: SkillSnapshot, day: number, long: boolean): PlanBlock {
  // Abwechselnd T20 und T19 (Ausweichtriple), Laenge nach Plan.
  const number = day % 3 === 2 ? 19 : 20;
  const darts = long ? 45 : 30;
  const rate = snapshot.trebleRate;
  const why =
    rate !== null
      ? `Treble ${number}: ${darts} darts. Your treble rate lately: ${Math.round(rate * 100)}%. Beat it.`
      : `Treble ${number}: ${darts} darts - every treble counts.`;
  return block("scoring", `Treble ${number} block`, why, long ? 15 : 10, "random_segment", {
    targetMode: "fixed",
    fixedNumber: number,
    fixedRing: "triple",
    fixedDarts: darts,
  });
}

function doublesBlock(snapshot: SkillSnapshot, day: number, focus: boolean): PlanBlock {
  const rotation = day % 3;
  if (rotation === 0) {
    // Bob's 27 - bei negativem letzten Ergebnis die Easy-Version.
    const easy = snapshot.lastBobs27 !== null && snapshot.lastBobs27 <= 0;
    return block(
      "doubles",
      easy ? "Bob's 27 Easy" : "Bob's 27",
      easy ? "Last Bob's 27 ended at 0 or below - build up with the shorter version." : "The classic doubles test: D1 to D20 and bull, 3 darts each.",
      10,
      easy ? "bobs27_easy" : "bobs27",
      { mode: "single" }
    );
  }
  if (rotation === 1) {
    const rate = snapshot.hogRate ?? snapshot.doubleRate;
    const requiredHits = rate !== null && rate < 0.15 ? 1 : 2;
    return block(
      "doubles",
      "Hog",
      requiredHits === 1
        ? "Doubles under pressure - easy setting (1 hit per visit) until your hit rate is above 15%."
        : "Doubles under pressure: two hits in the same double in one visit.",
      10,
      "hog",
      { requiredHits, visitLimit: focus ? 20 : 10 }
    );
  }
  return block("doubles", "One Dart Double Race", "One dart per open double - pressure on every dart.", 10, "double_race", {
    visitLimit: focus ? 20 : 10,
  });
}

function checkoutBlock(snapshot: SkillSnapshot, day: number, focus: boolean): PlanBlock {
  if (day % 2 === 0) {
    // Zehnerblock: dort weitermachen, wo man zuletzt war.
    const start = Math.min(101, Math.max(41, snapshot.lastBlockStart ?? 51));
    return block(
      "checkout",
      "Checkout Block",
      `Van Gerwen's routine from ${start}: 7 of 10 checkouts move you up a block.`,
      focus ? 15 : 10,
      "checkout_block",
      { startBlock: start, dartsPerCheckout: 6, numberOfBlocks: focus ? 2 : 1 }
    );
  }
  // 121: Darts pro Versuch nach Treppenverfahren.
  const rate = snapshot.last121Rate;
  const darts = rate === null ? 9 : rate > 0.6 ? 6 : 9;
  return block(
    "checkout",
    "121",
    rate !== null
      ? `Last 121: ${Math.round(rate * 100)}% checked out - ${darts} darts per attempt today.`
      : "Classic checkout ladder from 121 with safehouse.",
    focus ? 15 : 10,
    "121",
    { startLevel: 121, maxLevel: 170, safehouseMode: "standard", checkoutMode: "double_out", gameLengthMode: "targets_10", dartsPerCheckout: darts }
  );
}

function pressureBlock(snapshot: SkillSnapshot, day: number): PlanBlock {
  if (day % 2 === 1) {
    return block("pressure", "Frustration", "Score 60+ with darts 1 and 2 to earn the double - like a real leg.", 10, "frustration", {
      penalty: "none",
      visitLimit: 10,
    });
  }
  const level = pressureLevel(snapshot.average);
  return block(
    "pressure",
    "Pressure 501",
    snapshot.average !== null
      ? `One leg against a ghost slightly above your average (${snapshot.average}).`
      : "One leg against the ghost pace - finish within your dart limit.",
    10,
    "pressure501",
    { level, customDarts: 36, gameMode: "training", checkoutMode: "double_out", numberOfLegs: 1 }
  );
}

function benchmarkBlock(day: number): PlanBlock {
  const weekOfYear = Math.floor(day / 7);
  if (weekOfYear % 2 === 0) {
    return block("benchmark", "JDC Challenge", "Weekly benchmark - same test every Saturday, so progress is comparable.", 15, "jdc", {
      mode: "single",
    });
  }
  return block("benchmark", "Bob's 27", "Weekly benchmark - same test every Saturday, so progress is comparable.", 10, "bobs27", {
    mode: "single",
  });
}

function matchBlock(snapshot: SkillSnapshot, online: boolean): PlanBlock {
  const bot = botLevel(snapshot.average);
  return block(
    "match",
    online ? "Autodarts: online Quick Match" : `Autodarts: 501 vs. bot ${bot}`,
    online
      ? "Play a First to 3 Quick Match on Autodarts - real opponents, real pressure. Tick it off here when you are done."
      : `Best of 5 legs against the Autodarts bot level ${bot} (about your average + 5). Tick it off here when you are done.`,
    15,
    null
  );
}

// ---------------------------------------------------------------- Generator

function dayNumber(date: Date): number {
  return Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / (24 * 3600 * 1000));
}

export function generatePlan(profileId: string, duration: Duration, snapshot: SkillSnapshot, now: Date = new Date()): TrainingPlan {
  const weekday = now.getDay();
  const theme = THEMES[weekday];
  const day = dayNumber(now);
  const weak = weakestSkill(snapshot);
  const focus: Skill | null = weak?.skill ?? (theme.skill && theme.skill !== "match" && theme.skill !== "benchmark" ? theme.skill : null);

  const blocks: PlanBlock[] = [];
  blocks.push(warmupBlock(day));

  const focusBlock = (skill: Skill | null, long: boolean): PlanBlock => {
    if (skill === "scoring") return scoringBlock(snapshot, day, long);
    if (skill === "checkout") return checkoutBlock(snapshot, day, long);
    if (skill === "pressure") return pressureBlock(snapshot, day);
    return doublesBlock(snapshot, day, long);
  };

  if (duration === 20) {
    if (theme.skill === "benchmark") blocks.push(benchmarkBlock(day));
    else blocks.push(focusBlock(focus ?? "doubles", true));
    blocks.push(theme.skill === "pressure" ? pressureBlock(snapshot, day) : checkoutBlock(snapshot, day + 1, false));
  } else {
    blocks.push(scoringBlock(snapshot, day, focus === "scoring"));
    blocks.push(doublesBlock(snapshot, day, focus === "doubles"));
    blocks.push(checkoutBlock(snapshot, day, focus === "checkout"));
    if (theme.skill === "benchmark") blocks.push(benchmarkBlock(day));
    if (duration === 75) {
      // Extra-Block fuer den Fokus (anderes Spiel als oben).
      if (focus === "doubles") blocks.push(doublesBlock(snapshot, day + 1, true));
      else if (focus === "checkout") blocks.push(checkoutBlock(snapshot, day + 1, true));
      else if (focus === "scoring") blocks.push(scoringBlock(snapshot, day + 1, true));
      blocks.push(pressureBlock(snapshot, day));
      blocks.push(matchBlock(snapshot, weekday === 0 || weekday === 3));
    } else if (theme.skill === "match") {
      blocks.push(matchBlock(snapshot, true));
    } else {
      blocks.push(pressureBlock(snapshot, day));
    }
  }

  return {
    profileId,
    date: localDay(now),
    duration,
    theme: theme.name,
    focus,
    focusReason: weak?.reason ?? (focus ? `${theme.name}: focus on ${SKILL_LABELS[focus].toLowerCase()}` : null),
    blocks,
  };
}

// ---------------------------------------------------------------- Speicher (geraetelokal)

const KEY_PREFIX = "traindarts-plan";

function planKey(profileId: string, date: string): string {
  return `${KEY_PREFIX}:${profileId}:${date}`;
}

export function loadPlan(profileId: string, date: string): TrainingPlan | null {
  try {
    const raw = localStorage.getItem(planKey(profileId, date));
    return raw ? (JSON.parse(raw) as TrainingPlan) : null;
  } catch {
    return null;
  }
}

export function savePlan(plan: TrainingPlan): void {
  try {
    localStorage.setItem(planKey(plan.profileId, plan.date), JSON.stringify(plan));
  } catch {
    // Speicher voll/gesperrt - der Plan lebt dann nur bis zum Neuladen.
  }
}

// Ein Spiel-Block gilt als erledigt, sobald nach seinem Start ein
// beendetes Match desselben Spiels mit diesem Spieler existiert.
export function syncPlanWithMatches(plan: TrainingPlan, rows: StoredMatch[]): TrainingPlan {
  const blocks = plan.blocks.map((b) => {
    if (b.doneAt || !b.gameId || !b.startedAt) return b;
    const match = rows.find(
      (r) =>
        r.status === "finished" &&
        r.gameId === b.gameId &&
        r.playerIds.includes(plan.profileId) &&
        (r.finishedAt ?? "") >= (b.startedAt as string)
    );
    return match ? { ...b, doneAt: match.finishedAt } : b;
  });
  return { ...plan, blocks };
}
