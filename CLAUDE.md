# Darts Training Platform — Projektanweisungen

## Was hier gebaut wird

Eine Custom Autodarts Training Platform: 10 Trainingsspiele, 1–4 Spieler,
Spielerprofile, Highscores, Statistiken, einheitlicher Game Screen mit
Dart-Korrektur. Die vollständige Anforderungsspezifikation liegt in
`docs/SPEC.md` — sie ist die Wahrheit für alle Produktfragen.
Die Analyse des Vorgängerprojekts und die beschlossene Zielarchitektur
liegen in `docs/ANALYSE.md`.

## Über den Auftraggeber (wichtig für die Zusammenarbeit)

Tobias ist Produktverantwortlicher, kein Programmierer. Konsequenzen:

- Erkläre bei jedem Arbeitsschritt in 2-3 Sätzen auf Deutsch, WAS du tust
  und WARUM — kein Fachjargon ohne Erklärung.
- Gib nach jeder abgeschlossenen Aufgabe eine klare Anleitung, wie er das
  Ergebnis selbst testen kann (welcher Befehl, welche URL, was er sehen
  sollte).
- Triff technische Detailentscheidungen selbstständig, aber lege ihm
  Produktentscheidungen (Verhalten, Optik, Reihenfolge) zur Wahl vor.
- Committe nach jedem funktionierenden Zwischenstand mit verständlicher
  deutscher Commit-Message.

## Zielumgebung

- Entwicklung: dieser Mac
- Produktion: Raspberry Pi 5 (gleicher Pi, auf dem der Autodarts Board
  Manager läuft), erreichbar im Heimnetz unter 192.168.188.97
- Anzeige: Tablet/TV im Browser, Touch-Bedienung, aus mehreren Metern
  lesbar (Design-Vorgaben in SPEC.md §11, §39, §40)

## Verifizierte Autodarts-Anbindung (NICHT erfinden, NICHT ändern)

Diese Fakten wurden am echten Board gemessen und sind verbindlich:

- Endpunkt: `ws://<board-host>:3180/api/events` (lokaler Board Manager,
  kein Auth, keine Cloud)
- Wurf-Event: JSON mit `type: "state"`, darin `data.event: "Throw
  detected"`; `data.throws[]` enthält die KOMPLETTE aktuelle Aufnahme.
  Jeder Wurf: `segment.number` (1-20, 25), `segment.multiplier` (1/2/3),
  `segment.bed`, `segment.name` (z.B. "S19"), `coords.x/y`.
  Verpasste Erkennung / Miss: number oder multiplier = 0.
  Bullseye: number 25, multiplier 2. Single Bull: number 25, multiplier 1.
- Deduplizierung nötig: nur `throws[seen:]` verarbeiten, da jedes Event
  das volle Array wiederholt.
- Takeout: `data.event: "Takeout started"` / `"Takeout finished"`;
  letzteres setzt die Aufnahme zurück (seen = 0).
- Rauschen ignorieren: Events mit type `motion_state`, `cam_stats`,
  `stats`.
- Die Schnittstelle ist inoffiziell und NUR LESEND verifiziert. Es werden
  keine Schreib-Endpunkte erfunden. Korrekturen wirken ausschließlich auf
  unseren eigenen Game State.
- Funktionierender Referenzcode: `docs/reference/darts_web.py`
  (der Prototyp — Doppel-Training mit Web-UI, läuft auf dem Pi).

### Neues Nachrichtenformat (Board Manager 2.2.0, Autodarts Desktop)

Gemessen am 11.12.2026 aus einem echten "Copy report" (Board Test) eines
Macs mit Autodarts Desktop, Board Manager 2.2.0 - dort erkannte die App
keine Wuerfe mehr, obwohl "Board Connected" angezeigt wurde. Unterschiede
zum aelteren Format oben (Pi, 1.0.x):

- Event-Namen in camelCase: `throwDetected`, `takeoutStarted`,
  `takeoutFinished` (statt "Throw detected" usw.). `status` ebenfalls
  camelCase (`throw`, `takeout`, `takeoutInProgress`).
- Wurf flach statt verschachtelt: `segmentNumber`, `multiplier`,
  `segmentName` (z.B. "S20"), `points`, `bed` (camelCase, z.B.
  `singleInner`), `coordsX`, `coordsY`, dazu `failed`, `bouncer`,
  `cheated`, `method`.
- Wie bisher: jedes Event wiederholt das KOMPLETTE `throws`-Array,
  `takeoutFinished` leert es.
- NICHT gemessen (bisher nur angenommen: number 0 oder multiplier 0 =
  Fehlwurf, Bullseye = segmentNumber 25 / multiplier 2): das genaue
  Format bei Fehlwurf und Bull im neuen Format.

`frontend/src/board/autodartsAdapter.ts` versteht beide Formate und
bringt sie auf dieselbe interne Form (Tests: `board/__tests__`).

### Verifizierte Board-Manager-REST-API (Start/Stop/Reset)

Zusätzlich zur WebSocket-Schnittstelle bietet der Board Manager eine
REST-API unter `http://<board-host>:3180/api/...`. Verifiziert am
02.09.2026 gegen den echten, produktiv laufenden Board Manager unter
`192.168.188.97:3180` — nicht durch Raten der Pfade, sondern durch
Analyse des offiziellen Board-Manager-Web-UI-Bundles
(`http://<board-host>:3180/assets/index-*.js`), das exakt diese Pfade
selbst verwendet:

- `GET /api/ping` → Text `"pong"`, HTTP 200 (Health-Check)
- `GET /api/state` → JSON `{connected, running, status, event,
  numThrows, throws[]}` (aktueller Board-Zustand, read-only)
- `PUT /api/start` → HTTP 200, leerer Body. Setzt `running: true`,
  `status: "Throw"`, `event: "Started"`.
- `PUT /api/stop` → HTTP 200, leerer Body. Setzt `running: false`,
  `status: "Stopped"`, `event: "Stopped"`, `numThrows: 0`.
- `POST /api/reset` → HTTP 200, leerer Body. `event: "Manual reset"`,
  `numThrows: 0` (setzt die aktuelle Aufnahme zurück).

Alle vier Aufrufe wurden einzeln gegen das echte Board getestet und
funktionieren wie oben beschrieben; der Board-Zustand wurde danach in
den ursprünglich vorgefundenen Zustand (`Stopped`) zurückversetzt.

Kalibrierung (`/config/calibration*`, `/cams/calibrate/*`) wurde im
UI-Bundle ebenfalls gefunden, aber NICHT nachgebaut — dafür öffnet die
Anwendung stattdessen die echte Board-Manager-Oberfläche
(`http://<board-host>:3180`) in einem neuen Tab.

`GET /api/version` → Text mit der Board-Manager-Version (z.B. `1.0.7`),
verifiziert am 14.11.2026 im Bundle (`axios.get("/version")` mit
baseURL `.../api`) und live am Pi. Nur fuer die Diagnose im Board Test
genutzt.

`POST /api/restart` existiert laut Bundle ebenfalls, wurde aber nicht
getestet (nicht angefragt, vermutlich einschneidender als Start/Stop/
Reset) und wird bis auf Weiteres nicht verwendet.

### Verifizierte Werte von segment.bed

Verifiziert am 16.09.2026 aus dem Board-Manager-Bundle (dort als
TypeScript-Enum enthalten). Mögliche Werte von `segment.bed`:
`"Single"`, `"SingleInner"`, `"SingleOuter"`, `"Double"`, `"Triple"`,
`"Outside"`. Nur damit lassen sich GROSSE Singles (`SingleOuter`,
Ring zwischen Triple- und Doppelring) von KLEINEN Singles
(`SingleInner`, Ring zwischen Bull und Triplering) unterscheiden —
beide haben `multiplier: 1`. Genutzt von "Random Segment Training"
(`frontend/src/engine/families/randomSegment.ts`). Manuell erfasste
Darts (+ DART / Korrektur über das Zahlenraster) haben kein `bed`;
der DartboardPicker liefert es dagegen mit, weil er innere und äußere
Single ohnehin als getrennte Flächen zeichnet.

### Verifizierte Koordinaten-Skala (coords.x/y)

Verifiziert am 16.09.2026, wieder durch Analyse des offiziellen
Board-Manager-Web-UI-Bundles (nicht durch Raten oder Testwürfe):
`coords.x`/`coords.y` aus dem Wurf-Event sind normalisiert — **1.0
entspricht 170mm vom Bullseye-Zentrum** (Radius bis zum äußeren Rand
des Doppelrings). Im Bundle definiert das Board dieselbe Normierung
(`NORM = 170`) für alle Ring-Radien in Millimetern (z.B. `BULL_INNER =
7/NORM`, `DOUBLE_OUTER = 170/NORM`) UND für die Bildschirmposition
eines Wurfs beim Zeichnen (`cx: coords.x * RADIUS`, `cy: -coords.y *
RADIUS`, mit `RADIUS` aus derselben Normierung abgeleitet) — Wurf-
Koordinaten und Ring-Geometrie teilen sich also exakt dieselbe Skala.
Verwendet in `frontend/src/engine/families/grouping.ts`
(`MM_PER_COORD_UNIT = 170`). Eine Umrechnung `mm = coords.x * 170`
(bzw. `coords.y * 170`) ist damit verbindlich, keine Annahme mehr.

## Beschlossene Architektur (Details in docs/ANALYSE.md)

- Backend Python 3 / aiohttp auf dem Pi: AutodartsAdapter, GameEngine,
  GameDefinitions (Spiele als Konfiguration von Engine-Familien),
  SQLite-Persistenz, REST + ein Live-WebSocket an alle Clients.
- Game State per Event-Sourcing: chronologischer Event-Log, State ist
  immer Replay des Logs. Korrektur = Correction-Event anhängen + Replay.
  Undo = letztes Event entfernen + Replay. Keine direkte State-Mutation.
- Frontend: Vite + React + TypeScript, statisch vom Pi ausgeliefert.
  Browser spricht NUR mit unserem Backend, nie mit dem Board Manager.
- Fairness-Regel (SPEC §8): gemeinsame Zufallssequenzen werden von der
  Engine pro Runde erzeugt, nicht pro Spieler.

## Arbeitsweise

- Streng nach den Phasen in SPEC.md §42 vorgehen (Phase 1 ist erledigt,
  siehe ANALYSE.md). Immer nur eine Phase, dann Test durch Tobias.
- Phase 9 zuerst mit den drei Referenzspielen (170, Bob's 27, Random
  Checkout), erst danach weitere Spiele.
- Ähnliche Spiele teilen sich eine Engine-Familie und unterscheiden sich
  nur in der Konfiguration (SPEC §30).
- Keine unnötigen Dependencies. Auf dem Pi muss alles mit
  `pip install ... --break-system-packages` installierbar sein.
- Für lokale Tests ohne Dartscheibe: einen kleinen Wurf-Simulator
  vorsehen (CLI oder Test-Endpunkt), der Board-Manager-Events einspeist.
