# Trainingstag, Gamification und neue Trainingsspiele

Stand 03.12.2026. Grundlage ist die Recherche
[docs/research/Darts Training und Gamification.md](research/Darts%20Training%20und%20Gamification.md).
Produktentscheidungen von Tobias (03.12.2026):

- Trainingstag: **automatisch erstellt**, Dauer wählbar (20 / 45 / 75 min)
- Streak: **Wochen-Streak** (Ziel: X Trainingstage pro Woche, Standard 3)
- Gamification: **XP & Level** sowie **Erfolge & Bestwerte**
- Neue Spiele: **Hog, One Dart Double Race, Frustration, Checkout Block**

## Trainingstag (Menüpunkt „Training“)

Code: `frontend/src/data/trainingPlan.ts`, `frontend/src/screens/TrainingScreen.tsx`

- Aufbau: Aufwärmen → Scoring → Doppel → Checkout → Druck. 20 min =
  Aufwärmen + Fokusblock + Checkout/Druck; 75 min zusätzlich Fokus-Extra-
  block, Druck und ein Autodarts-Match.
- Wochenthema: Mo Scoring, Di Doppel/Checkout, Mi Matchtag (Autodarts
  online), Do locker, Fr Druck, Sa Benchmark (JDC bzw. Bob's 27 im
  Wechsel), So frei.
- Fokus: schwächste Fähigkeit der letzten 30 Tage (Doppelquote vs. ~30 %,
  Checkout-Erfolg vs. ~40 %, Triple-Quote vs. ~20 %). Ohne Daten gilt das
  Wochenthema.
- Schwierigkeit passt sich an (z. B. Hog mit 1 Treffer bei Doppelquote
  < 15 %, 121 mit 6 statt 9 Darts ab 60 % Erfolg, Checkout Block startet
  beim zuletzt erreichten Block, Pressure-501-Stufe knapp über dem eigenen
  Average, Autodarts-Bot = Average + 5).
- Autodarts-Blöcke (Bot/Quick Match) werden NICHT nachgebaut, sondern
  verordnet und von Hand abgehakt.
- Der Plan liegt pro Profil und Tag im `localStorage`. Erledigt ist ein
  Spiel-Block, sobald nach seinem Start ein beendetes Match desselben
  Spiels existiert.

## Gamification

Code: `frontend/src/data/progress.ts`. Alles wird aus der Match-Historie
berechnet (kein eigener Zähler in der Datenbank).

- XP: 1 pro Aufnahme (max. 100 pro Tag), +50 pro übertroffenem
  persönlichen Bestwert (je Spiel + Einstellungen), +100 pro Erfolg,
  +100 pro erreichtem Wochenziel.
- Level n braucht insgesamt 100 · n(n−1)/2 XP (0, 100, 300, 600, 1000 …).
- Wochen-Streak: Wochen (Mo–So) mit mindestens X Trainingstagen. Ein Tag
  zählt, sobald ein Spiel beendet wurde. Die laufende Woche bricht den
  Streak nie.
- Wochenziel je Profil: Firestore `users/{uid}/trainingPrefs/{profileId}`
  (Gast: localStorage). Wird beim Löschen von Profil/Konto mitgelöscht.
- Erfolge: 20 Meilensteine (z. B. 180, Shanghai, Ton-Plus-Finish,
  Bob's 27 100+/300+, JDC 300+/600+, Hog 10, Block-Aufstieg). Nicht
  erreichte bleiben verdeckt, neue werden einmal hervorgehoben.

## Neue Spiele

| Spiel | Familie | Regel |
|---|---|---|
| Hog | `doubles_drill` (hog) | D1–D20, 2× Bull; Doppel geschafft bei ≥ N Treffern (Standard 2) in einer Aufnahme |
| One Dart Double Race | `doubles_drill` (double_race) | Je 1 Dart auf die 3 offenen Doppel, Treffer werden gestrichen; endet mit Bull |
| Frustration | `doubles_drill` (frustration) | Dart 3 aufs Doppel zählt nur nach 60+ mit Dart 1+2; Strafstufen: keine / ein Doppel zurück / zurück auf D1 |
| Checkout Block | `checkout_block` | Jede Zahl eines Zehnerblocks einmal checken; ≥ 70 % (7/10) → nächster Block, sonst Wiederholung; Bogey-Zahlen werden übersprungen |

Bewusst vereinfacht: keine Extra-Aufnahme bei 3/3 im Double Race, keine
„Bull rettet“-Regel bei Hog.
