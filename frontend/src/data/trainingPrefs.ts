// Wochenziel je Profil (Trainingstage pro Woche) fuer den Wochen-Streak.
// Angemeldet: Firestore (users/{uid}/trainingPrefs/{profileId}), damit
// das Ziel auf allen Geraeten gleich ist. Gast: nur lokal.
import { doc, getDoc, setDoc } from "firebase/firestore";
import { currentUid, db, ensureSignedIn } from "./firebase";
import { isGuest } from "./guestStore";
import { TRAINING_PREFS_COLLECTION } from "./profiles";

export const DEFAULT_WEEKLY_GOAL = 3;
const LOCAL_KEY = "traindarts-weekly-goal";

function localGoals(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

export async function getWeeklyGoal(profileId: string): Promise<number> {
  const local = localGoals()[profileId];
  if (isGuest()) return local ?? DEFAULT_WEEKLY_GOAL;
  try {
    await ensureSignedIn();
    const snap = await getDoc(doc(db, "users", currentUid(), TRAINING_PREFS_COLLECTION, profileId));
    const value = snap.exists() ? Number(snap.data().weeklyGoal) : NaN;
    return Number.isFinite(value) && value >= 1 && value <= 7 ? value : (local ?? DEFAULT_WEEKLY_GOAL);
  } catch {
    return local ?? DEFAULT_WEEKLY_GOAL;
  }
}

export async function setWeeklyGoal(profileId: string, goal: number): Promise<void> {
  const value = Math.min(7, Math.max(1, Math.round(goal)));
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...localGoals(), [profileId]: value }));
  } catch {
    // ignorieren
  }
  if (isGuest()) return;
  try {
    await ensureSignedIn();
    await setDoc(doc(db, "users", currentUid(), TRAINING_PREFS_COLLECTION, profileId), { weeklyGoal: value }, { merge: true });
  } catch {
    // offline - lokal ist es gespeichert
  }
}
