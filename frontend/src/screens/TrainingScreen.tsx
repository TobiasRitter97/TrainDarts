// Trainingstag (Tobias-Anforderung 03.12.2026): ein automatisch
// erstellter Plan fuer heute plus Fortschritt (Level/XP, Wochen-Streak,
// Erfolge, Bestwerte). Grundlage ist die Recherche "Darts Training und
// Gamification" - siehe data/trainingPlan.ts und data/progress.ts.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Award, Check, Flame, Lock, Play, RefreshCw, Sparkles, Trophy } from "lucide-react";
import { GameDefinition, Profile } from "../api";
import { SegmentedControl } from "../components/SegmentedControl";
import { StepperRow } from "../components/StepperRow";
import { getLastUsedProfileId, recordProfileUsed } from "../data/localPrefs";
import { loadFinishedMatchesForProfile, StoredMatch } from "../data/matches";
import * as profilesDb from "../data/profiles";
import { computeProgress, localDay, ProgressSummary, weekStartOf } from "../data/progress";
import {
  Duration,
  generatePlan,
  loadPlan,
  PlanBlock,
  savePlan,
  SKILL_LABELS,
  skillSnapshot,
  syncPlanWithMatches,
  TrainingPlan,
} from "../data/trainingPlan";
import { DEFAULT_WEEKLY_GOAL, getWeeklyGoal, setWeeklyGoal } from "../data/trainingPrefs";
import { STATIC_GAMES } from "../staticGames";
import "./TrainingScreen.css";

type Props = {
  onStartGame: (game: GameDefinition, player: Profile, settings: Record<string, unknown>) => void;
};

const SEEN_ACHIEVEMENTS_KEY = "traindarts-seen-achievements";
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function seenAchievements(profileId: string): string[] {
  try {
    return (JSON.parse(localStorage.getItem(SEEN_ACHIEVEMENTS_KEY) ?? "{}") as Record<string, string[]>)[profileId] ?? [];
  } catch {
    return [];
  }
}

function markAchievementsSeen(profileId: string, ids: string[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN_ACHIEVEMENTS_KEY) ?? "{}") as Record<string, string[]>;
    all[profileId] = ids;
    localStorage.setItem(SEEN_ACHIEVEMENTS_KEY, JSON.stringify(all));
  } catch {
    // ignorieren
  }
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function TrainingScreen({ onStartGame }: Props) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [rows, setRows] = useState<StoredMatch[] | null>(null);
  const [plan, setPlan] = useState<TrainingPlan | null>(null);
  const [duration, setDuration] = useState<Duration>(45);
  const [weeklyGoal, setGoal] = useState(DEFAULT_WEEKLY_GOAL);
  const [error, setError] = useState<string | null>(null);
  const [newAchievements, setNewAchievements] = useState<string[]>([]);

  const today = localDay(new Date());
  const profile = profiles.find((p) => p.id === profileId) ?? null;

  useEffect(() => {
    profilesDb
      .listProfiles()
      .then((list) => {
        setProfiles(list);
        const last = list.find((p) => p.id === getLastUsedProfileId());
        setProfileId((prev) => prev ?? last?.id ?? list[0]?.id ?? null);
      })
      .catch(() => setError("Profiles could not be loaded."));
  }, []);

  const reload = useCallback(async (pid: string) => {
    setRows(null);
    try {
      const [matches, goal] = await Promise.all([loadFinishedMatchesForProfile(pid), getWeeklyGoal(pid)]);
      setRows(matches);
      setGoal(goal);
      const stored = loadPlan(pid, localDay(new Date()));
      if (stored) {
        const synced = syncPlanWithMatches(stored, matches);
        savePlan(synced);
        setPlan(synced);
        setDuration(synced.duration);
      } else {
        setPlan(null);
      }
    } catch {
      setRows([]);
      setError("Your games could not be loaded - progress may be incomplete.");
    }
  }, []);

  useEffect(() => {
    if (profileId) void reload(profileId);
  }, [profileId, reload]);

  const progress: ProgressSummary | null = useMemo(
    () => (profileId && rows ? computeProgress(profileId, rows, weeklyGoal) : null),
    [profileId, rows, weeklyGoal]
  );

  // Neu freigeschaltete Erfolge einmalig hervorheben (Ueberraschung).
  useEffect(() => {
    if (!progress || !profileId) return;
    const unlocked = progress.achievements.filter((a) => a.unlockedAt).map((a) => a.id);
    const seen = seenAchievements(profileId);
    setNewAchievements(unlocked.filter((id) => !seen.includes(id)));
    markAchievementsSeen(profileId, unlocked);
  }, [progress, profileId]);

  function createPlan(d: Duration) {
    if (!profileId || !rows) return;
    const next = generatePlan(profileId, d, skillSnapshot(profileId, rows));
    savePlan(next);
    setPlan(next);
  }

  function updateBlock(blockId: string, patch: Partial<PlanBlock>) {
    if (!plan) return;
    const next = { ...plan, blocks: plan.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)) };
    savePlan(next);
    setPlan(next);
  }

  function startBlock(b: PlanBlock) {
    if (!profile || !b.gameId) return;
    const game = STATIC_GAMES.find((g) => g.id === b.gameId);
    if (!game) return;
    updateBlock(b.id, { startedAt: new Date().toISOString() });
    recordProfileUsed(profile.id);
    onStartGame(game, profile, { ...defaultsFor(game), ...b.settings });
  }

  function changeGoal(goal: number) {
    if (!profileId) return;
    setGoal(goal);
    void setWeeklyGoal(profileId, goal);
  }

  const doneCount = plan?.blocks.filter((b) => b.doneAt).length ?? 0;
  const planComplete = plan !== null && doneCount === plan.blocks.length;
  const totalMinutes = plan?.blocks.reduce((s, b) => s + b.minutes, 0) ?? 0;

  return (
    <div className="training-screen">
      <div className="training-head">
        <div>
          <h1 className="screen-title">Training</h1>
          <p className="screen-note">Your plan for today, built from your own results.</p>
        </div>
        {profiles.length > 1 && (
          <div className="training-profiles" role="radiogroup" aria-label="Player">
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`training-profile-chip ${p.id === profileId ? "active" : ""}`}
                onClick={() => setProfileId(p.id)}
              >
                <span className="training-profile-avatar" style={{ background: p.color || "#22e0b0" }}>
                  {(p.initials || p.name.slice(0, 2)).toUpperCase()}
                </span>
                {p.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <p className="screen-error">{error}</p>}
      {!profileId && profiles.length === 0 && !error && <p className="screen-note">Create a profile first to get a training plan.</p>}

      {progress && (
        <div className="training-progress">
          <div className="training-card training-level">
            <div className="training-card-label">
              <Sparkles size={16} /> Level
            </div>
            <div className="training-level-value">{progress.level}</div>
            <div className="training-bar" aria-label="XP to next level">
              <div
                className="training-bar-fill"
                style={{ width: `${Math.round(((progress.xp - progress.levelStartXp) / (progress.nextLevelXp - progress.levelStartXp)) * 100)}%` }}
              />
            </div>
            <div className="training-small">
              {progress.xp - progress.levelStartXp} / {progress.nextLevelXp - progress.levelStartXp} XP to level {progress.level + 1}
              {progress.xpToday > 0 && <span className="training-xp-today"> · +{progress.xpToday} XP today</span>}
            </div>
          </div>

          <div className="training-card training-week">
            <div className="training-card-label">
              <Flame size={16} /> Weekly goal
            </div>
            <div className="training-week-days">
              {WEEKDAYS.map((label, i) => {
                const [y, m, d] = progress.week.weekStart.split("-").map(Number);
                const date = localDay(new Date(y, m - 1, d + i));
                const trained = progress.trainingDaysThisWeek.includes(date);
                return (
                  <div key={label} className={`training-day ${trained ? "done" : ""} ${date === today ? "today" : ""}`}>
                    <span className="training-day-dot">{trained ? <Check size={14} strokeWidth={3} /> : null}</span>
                    <span className="training-day-label">{label}</span>
                  </div>
                );
              })}
            </div>
            <div className="training-small">
              {progress.week.reached
                ? `Goal reached: ${progress.week.trainingDays} of ${progress.week.goal} days this week.`
                : `${progress.week.trainingDays} of ${progress.week.goal} training days this week - one short game counts.`}
            </div>
            <div className="training-streak">
              {progress.weekStreak > 0 ? (
                <>
                  <b>{progress.weekStreak}</b> {progress.weekStreak === 1 ? "week" : "weeks"} in a row
                </>
              ) : progress.bestWeekStreak > 0 ? (
                <>Best streak: {progress.bestWeekStreak} weeks. This week is a fresh start.</>
              ) : (
                <>Reach your goal this week to start a streak.</>
              )}
            </div>
          </div>
        </div>
      )}

      <section className="training-card training-plan">
        <div className="training-plan-head">
          <div>
            <div className="training-card-label">Today's plan</div>
            {plan ? (
              <h2 className="training-plan-title">
                {plan.theme} · {plan.duration} min
              </h2>
            ) : (
              <h2 className="training-plan-title">How much time do you have?</h2>
            )}
            {plan?.focusReason && <p className="training-small">Focus: {plan.focusReason}</p>}
          </div>
          {plan && (
            <div className="training-plan-count">
              {doneCount}/{plan.blocks.length}
            </div>
          )}
        </div>

        {!plan && (
          <div className="training-plan-create">
            <SegmentedControl
              label="Duration"
              options={[
                { value: 20, label: "20 min" },
                { value: 45, label: "45 min" },
                { value: 75, label: "75 min" },
              ]}
              value={duration}
              onChange={(v) => setDuration(v as Duration)}
              hint="Warm-up, scoring, doubles, checkout and pressure - shorter plans focus on your weakest area."
            />
            <button type="button" className="btn-primary" disabled={!rows || !profileId} onClick={() => createPlan(duration)}>
              Create today's plan
            </button>
          </div>
        )}

        {plan && planComplete && (
          <div className="training-complete">
            <Trophy size={22} /> Training day complete - well done! Every finished game counts towards your weekly goal.
          </div>
        )}

        {plan && (
          <ol className="training-blocks">
            {plan.blocks.map((b, index) => {
              const active = !b.doneAt && plan.blocks.slice(0, index).every((x) => x.doneAt);
              return (
                <li key={b.id} className={`training-block ${b.doneAt ? "done" : ""} ${active ? "active" : ""}`}>
                  <div className="training-block-index">{b.doneAt ? <Check size={18} strokeWidth={3} /> : index + 1}</div>
                  <div className="training-block-body">
                    <div className="training-block-meta">
                      <span className={`training-skill skill-${b.skill}`}>{SKILL_LABELS[b.skill]}</span>
                      <span>~{b.minutes} min</span>
                    </div>
                    <div className="training-block-title">{b.title}</div>
                    <div className="training-small">{b.why}</div>
                  </div>
                  <div className="training-block-action">
                    {b.doneAt ? (
                      <span className="training-done-label">Done</span>
                    ) : b.gameId ? (
                      <button type="button" className={active ? "btn-primary" : "btn-secondary"} onClick={() => startBlock(b)}>
                        <Play size={16} /> {b.startedAt ? "Again" : "Start"}
                      </button>
                    ) : (
                      <button type="button" className="btn-secondary" onClick={() => updateBlock(b.id, { doneAt: new Date().toISOString() })}>
                        <Check size={16} /> Mark done
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {plan && (
          <div className="training-plan-footer">
            <span className="training-small">About {totalMinutes} minutes. Take a short break after 20–25 minutes.</span>
            {doneCount === 0 && (
              <button type="button" className="btn-secondary training-regenerate" onClick={() => setPlan(null)}>
                <RefreshCw size={16} /> Change plan
              </button>
            )}
          </div>
        )}
      </section>

      {progress && (
        <div className="training-progress">
          <section className="training-card">
            <div className="training-card-label">
              <Award size={16} /> Achievements
            </div>
            <ul className="training-achievements">
              {progress.achievements
                .filter((a) => a.unlockedAt)
                .sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? ""))
                .map((a) => (
                  <li key={a.id} className={`training-achievement ${newAchievements.includes(a.id) ? "new" : ""}`}>
                    <Award size={18} />
                    <div>
                      <div className="training-achievement-title">
                        {a.title}
                        {newAchievements.includes(a.id) && <span className="training-new-badge">NEW</span>}
                      </div>
                      <div className="training-small">
                        {a.description} · {shortDate(a.unlockedAt as string)}
                      </div>
                    </div>
                  </li>
                ))}
            </ul>
            <div className="training-small training-locked">
              <Lock size={14} /> {progress.achievements.filter((a) => !a.unlockedAt).length} more to discover
            </div>
          </section>

          <section className="training-card">
            <div className="training-card-label">
              <Trophy size={16} /> Personal bests
            </div>
            {progress.personalBests.length === 0 ? (
              <p className="training-small">Play a game twice with the same settings to start beating your bests.</p>
            ) : (
              <ul className="training-bests">
                {progress.personalBests.slice(0, 6).map((pb) => (
                  <li key={`${pb.gameId}-${pb.at}`}>
                    <span>{pb.gameName}</span>
                    <b>{pb.value}</b>
                    <span className="training-small">{shortDate(pb.at)}</span>
                  </li>
                ))}
              </ul>
            )}
            {progress.recentEvents.length > 0 && (
              <>
                <div className="training-card-label training-sub-label">Recent XP</div>
                <ul className="training-events">
                  {progress.recentEvents.slice(0, 5).map((e) => (
                    <li key={`${e.at}-${e.text}`}>
                      <span>{e.text}</span>
                      <b>+{e.xp}</b>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="training-goal-setting">
              <StepperRow
                label="Training days per week"
                value={weeklyGoal}
                min={1}
                max={7}
                onChange={changeGoal}
                hint="Your weekly goal. Rest days never break your streak - only the week counts."
              />
            </div>
            <div className="training-small">
              XP: 1 per visit (max {100} a day), +50 per personal best, +100 per achievement and per weekly goal reached. Week starts{" "}
              {shortDate(`${weekStartOf(new Date())}T12:00:00`)}.
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function defaultsFor(game: GameDefinition): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of game.settingsSchema) values[field.key] = field.default;
  return values;
}
