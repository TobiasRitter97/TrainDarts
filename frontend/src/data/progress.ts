// Gamification fuer den Trainingstag (Tobias-Entscheidung 03.12.2026):
// XP & Level, Wochen-Streak sowie Erfolge & Bestwerte.
//
// Alles wird REIN aus der Match-Historie abgeleitet (Replay der
// gespeicherten Event-Logs) - es gibt keinen eigenen XP-Zaehler in der
// Datenbank. Dadurch stimmt der Stand auf jedem Geraet, Korrekturen und
// Undo wirken automatisch, und nichts kann "aus dem Tritt" geraten.
//
// Leitlinien aus der Recherche ("Darts Training und Gamification"):
// - Belohnt wird LEISTUNG und Fortschritt, nicht blosses Erscheinen
//   (Deci et al. 1999). XP fuers Werfen ist deshalb pro Tag gedeckelt,
//   echte XP-Spruenge gibt es nur fuer Bestwerte, Erfolge und das
//   Wochenziel.
// - Wochen-Streak statt Tages-Streak: Ruhetage kosten nichts, gezaehlt
//   werden Wochen, in denen das selbst gewaehlte Ziel (z.B. 3 Tage)
//   erreicht wurde. Ein Abbruch wird nie als "verloren" angezeigt.
// - Erfolge sind Ueberraschungen fuer echte Meilensteine; noch nicht
//   erreichte bleiben verdeckt.
import { GameDefinition } from "../api";
import { MatchEngine, MatchPlayerRef } from "../engine/matchEngine";
import { Segment } from "../engine/scoring";
import { STATIC_GAMES } from "../staticGames";
import type { StoredMatch } from "./matches";
import { PRIMARY_METRIC } from "./metrics";

export const XP_PER_VISIT = 1;
export const DAILY_EFFORT_XP_CAP = 100;
export const XP_PERSONAL_BEST = 50;
export const XP_ACHIEVEMENT = 100;
export const XP_WEEKLY_GOAL = 100;

export type Achievement = {
  id: string;
  title: string;
  description: string;
  unlockedAt: string | null;
};

export type PersonalBest = { gameId: string; gameName: string; metric: string; value: number; at: string };

export type WeekProgress = { weekStart: string; trainingDays: number; goal: number; reached: boolean };

export type ProgressSummary = {
  xp: number;
  xpToday: number;
  level: number;
  levelStartXp: number;
  nextLevelXp: number;
  week: WeekProgress;
  weekStreak: number;
  bestWeekStreak: number;
  trainingDaysThisWeek: string[]; // ISO-Daten (yyyy-mm-dd)
  achievements: Achievement[];
  personalBests: PersonalBest[];
  totalDarts: number;
  recentEvents: { at: string; text: string; xp: number }[];
};

// ---------------------------------------------------------------- Level-Kurve

// Level n braucht insgesamt 100 * n*(n-1)/2 XP: 0, 100, 300, 600, 1000 ...
export function levelForXp(xp: number): { level: number; start: number; next: number } {
  let level = 1;
  while (100 * ((level + 1) * level) / 2 <= xp) level += 1;
  return { level, start: (100 * level * (level - 1)) / 2, next: (100 * (level + 1) * level) / 2 };
}

// ---------------------------------------------------------------- Datums-Helfer (lokale Zeit)

export function localDay(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Montag der Woche (lokale Zeit) als yyyy-mm-dd.
export function weekStartOf(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : new Date(iso.getTime());
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (date.getDay() + 6) % 7; // Mo = 0
  date.setDate(date.getDate() - offset);
  return localDay(date);
}

function addDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  return localDay(date);
}

// ---------------------------------------------------------------- Erfolge

type AchievementDef = { id: string; title: string; description: string };

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first_game", title: "First Dart", description: "Finish your first training game." },
  { id: "darts_1000", title: "1,000 Darts", description: "Throw 1,000 darts in training." },
  { id: "darts_10000", title: "10,000 Darts", description: "Throw 10,000 darts in training." },
  { id: "ton80", title: "180!", description: "Three treble 20s in one visit." },
  { id: "shanghai", title: "Shanghai", description: "Single, double and treble of the same number in one visit." },
  { id: "three_doubles", title: "Double Trouble", description: "Three doubles in one visit." },
  { id: "ton_plus_finish", title: "Ton-Plus Finish", description: "Check out 100 or more in one visit." },
  { id: "big_fish", title: "Big Fish", description: "Check out 170." },
  { id: "bobs27_100", title: "Bob's 27: 100+", description: "Score 100 or more in Bob's 27." },
  { id: "bobs27_300", title: "Bob's 27: 300+", description: "Score 300 or more in Bob's 27 - excellent level." },
  { id: "jdc_300", title: "JDC Yellow", description: "Score 300+ in the JDC Challenge (local league level)." },
  { id: "jdc_600", title: "JDC Blue", description: "Score 600+ in the JDC Challenge (county level)." },
  { id: "hog_10", title: "Road Hog", description: "Clear 10 doubles in Hog with two hits per visit." },
  { id: "race_done", title: "Race Finisher", description: "Finish the One Dart Double Race - all doubles plus bull." },
  { id: "frustration_10", title: "Unfrustrated", description: "Reach D10 in Frustration." },
  { id: "block_up", title: "Moving Up", description: "Pass a block in Checkout Block (7 of 10)." },
  { id: "block_81", title: "High Finisher", description: "Reach the 81–90 block in Checkout Block." },
  { id: "pb_10", title: "Personal Best x10", description: "Set 10 personal bests." },
  { id: "week_goal_1", title: "Week Done", description: "Reach your weekly training goal." },
  { id: "week_goal_4", title: "Four Weeks Strong", description: "Reach your weekly goal four weeks in a row." },
];

function isTreble20(s: Segment): boolean {
  return s.number === 20 && s.multiplier === 3;
}

// ---------------------------------------------------------------- Replay

function findGame(gameId: string): GameDefinition | null {
  return STATIC_GAMES.find((g) => g.id === gameId) ?? null;
}

function replay(row: StoredMatch): MatchEngine | null {
  const game = findGame(row.gameId);
  if (!game) return null;
  const players: MatchPlayerRef[] = row.playerIds.map((pid) => ({ id: pid, name: pid }));
  try {
    return new MatchEngine(row.id, game, players, row.settings, row.events);
  } catch {
    return null;
  }
}

function settingsKey(settings: Record<string, unknown>): string {
  return JSON.stringify(Object.keys(settings).sort().map((k) => [k, settings[k]]));
}

// ---------------------------------------------------------------- Hauptberechnung

export function computeProgress(
  profileId: string,
  rows: StoredMatch[],
  weeklyGoal: number,
  now: Date = new Date()
): ProgressSummary {
  const sorted = [...rows]
    .filter((r) => r.status === "finished" && r.finishedAt && r.playerIds.includes(profileId))
    .sort((a, b) => (a.finishedAt ?? "").localeCompare(b.finishedAt ?? ""));

  const unlocked = new Map<string, string>();
  const unlock = (id: string, at: string) => {
    if (!unlocked.has(id)) unlocked.set(id, at);
  };

  const effortByDay = new Map<string, number>();
  const trainingDays = new Set<string>();
  const bests = new Map<string, PersonalBest>();
  let pbCount = 0;
  let totalDarts = 0;
  const events: { at: string; text: string; xp: number }[] = [];

  for (const row of sorted) {
    const engine = replay(row);
    if (!engine) continue;
    const at = row.finishedAt as string;
    const day = localDay(at);
    trainingDays.add(day);
    unlock("first_game", at);

    // Aufwand: 1 XP pro Aufnahme, gedeckelt pro Tag.
    const visits = engine.visitLog.filter((v) => v.playerId === profileId);
    effortByDay.set(day, (effortByDay.get(day) ?? 0) + visits.length * XP_PER_VISIT);

    for (const v of visits) {
      totalDarts += v.throws.length;
      if (v.throws.length === 3 && v.throws.every(isTreble20)) unlock("ton80", at);
      if (v.throws.filter((t) => t.multiplier === 2).length === 3) unlock("three_doubles", at);
      const numbers = new Set(v.throws.map((t) => t.number));
      for (const n of numbers) {
        if (n < 1 || n > 20) continue;
        const mults = new Set(v.throws.filter((t) => t.number === n).map((t) => t.multiplier));
        if (mults.has(1) && mults.has(2) && mults.has(3)) unlock("shanghai", at);
      }
      if (v.outcome === "checkout" && v.value >= 100) unlock("ton_plus_finish", at);
      if (v.outcome === "checkout" && v.value === 170) unlock("big_fish", at);
    }
    if (totalDarts >= 1000) unlock("darts_1000", at);
    if (totalDarts >= 10000) unlock("darts_10000", at);

    const state = engine.playerStates[profileId] as Record<string, unknown> | undefined;
    if (!state) continue;
    const num = (key: string) => Number(state[key] ?? 0);

    // Spielbezogene Meilensteine
    if (row.gameId === "bobs27") {
      if (num("bestRun") >= 100) unlock("bobs27_100", at);
      if (num("bestRun") >= 300) unlock("bobs27_300", at);
    }
    if (row.gameId === "jdc") {
      if (num("bestRun") >= 300) unlock("jdc_300", at);
      if (num("bestRun") >= 600) unlock("jdc_600", at);
    }
    if (row.gameId === "hog" && Number(row.settings.requiredHits ?? 2) >= 2 && num("bestProgress") >= 10) unlock("hog_10", at);
    if (row.gameId === "double_race" && num("progress") >= 21) unlock("race_done", at);
    if (row.gameId === "frustration" && num("bestProgress") >= 10) unlock("frustration_10", at);
    if (row.gameId === "checkout_block") {
      const results = (state.blockResults as { passed: boolean }[] | undefined) ?? [];
      if (results.some((b) => b.passed)) unlock("block_up", at);
      if (num("highestLevel") >= 81) unlock("block_81", at);
    }

    // Persoenliche Bestwerte - je Spiel UND Einstellung (eine 121 mit 9
    // Darts ist nicht mit einer 121 mit 3 Darts vergleichbar). Der erste
    // Wert setzt nur die Basis, XP gibt es erst fuers Uebertreffen.
    const metric = PRIMARY_METRIC[engine.familyName];
    const game = findGame(row.gameId);
    if (metric && game && state[metric] !== undefined && state[metric] !== null) {
      const value = Number(state[metric]);
      const key = `${row.gameId}|${settingsKey(row.settings)}`;
      const previous = bests.get(key);
      if (!previous || value > previous.value) {
        if (previous) {
          pbCount += 1;
          events.push({ at, text: `New personal best in ${game.name}: ${value}`, xp: XP_PERSONAL_BEST });
          if (pbCount >= 10) unlock("pb_10", at);
        }
        bests.set(key, { gameId: row.gameId, gameName: game.name, metric, value, at });
      }
    }
  }

  // ---- Wochen-Streak
  const goal = Math.min(7, Math.max(1, Math.round(weeklyGoal)));
  const daysPerWeek = new Map<string, number>();
  for (const day of trainingDays) {
    const week = weekStartOf(new Date(`${day}T12:00:00`));
    daysPerWeek.set(week, (daysPerWeek.get(week) ?? 0) + 1);
  }
  const currentWeek = weekStartOf(now);
  const reachedWeeks = [...daysPerWeek.entries()].filter(([, n]) => n >= goal).map(([w]) => w).sort();

  // Wochenziel-XP und -Erfolge (chronologisch, Streak laufend gezaehlt)
  let run = 0;
  let bestRun = 0;
  let previousWeek: string | null = null;
  for (const week of reachedWeeks) {
    run = previousWeek && addDays(previousWeek, 7) === week ? run + 1 : 1;
    bestRun = Math.max(bestRun, run);
    previousWeek = week;
    const at = `${addDays(week, 6)}T20:00:00`;
    events.push({ at, text: `Weekly goal reached (${goal} days)`, xp: XP_WEEKLY_GOAL });
    unlock("week_goal_1", at);
    if (run >= 4) unlock("week_goal_4", at);
  }

  // Aktueller Streak: zusammenhaengende erreichte Wochen bis zur letzten
  // abgeschlossenen Woche, plus die laufende, falls schon erreicht. Eine
  // noch laufende, unerreichte Woche bricht den Streak NICHT.
  const reachedSet = new Set(reachedWeeks);
  let streak = 0;
  let cursor = reachedSet.has(currentWeek) ? currentWeek : addDays(currentWeek, -7);
  while (reachedSet.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -7);
  }

  // ---- XP zusammenrechnen
  let effortXp = 0;
  for (const value of effortByDay.values()) effortXp += Math.min(DAILY_EFFORT_XP_CAP, value);
  const achievementXp = unlocked.size * XP_ACHIEVEMENT;
  const eventXp = events.reduce((sum, e) => sum + e.xp, 0);
  const xp = effortXp + achievementXp + eventXp;

  const today = localDay(now);
  let xpToday = Math.min(DAILY_EFFORT_XP_CAP, effortByDay.get(today) ?? 0);
  for (const e of events) if (localDay(e.at) === today) xpToday += e.xp;
  for (const at of unlocked.values()) if (localDay(at) === today) xpToday += XP_ACHIEVEMENT;

  for (const [id, at] of unlocked) {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) events.push({ at, text: `Achievement: ${def.title}`, xp: XP_ACHIEVEMENT });
  }

  const { level, start, next } = levelForXp(xp);
  const thisWeekDays = [...trainingDays].filter((d) => weekStartOf(new Date(`${d}T12:00:00`)) === currentWeek).sort();

  return {
    xp,
    xpToday,
    level,
    levelStartXp: start,
    nextLevelXp: next,
    week: {
      weekStart: currentWeek,
      trainingDays: thisWeekDays.length,
      goal,
      reached: thisWeekDays.length >= goal,
    },
    weekStreak: streak,
    bestWeekStreak: bestRun,
    trainingDaysThisWeek: thisWeekDays,
    achievements: ACHIEVEMENTS.map((a) => ({ ...a, unlockedAt: unlocked.get(a.id) ?? null })),
    personalBests: [...bests.values()].sort((a, b) => b.at.localeCompare(a.at)),
    totalDarts,
    recentEvents: events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8),
  };
}
