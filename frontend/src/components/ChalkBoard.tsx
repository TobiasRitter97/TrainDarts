import "./ChalkBoard.css";

export type ChalkEntry = { value: number; route: string[]; playerName: string };

type Props = {
  entries: ChalkEntry[]; // aelteste zuerst
  total: number; // Anzahl aller Checkouts im Spiel
  showPlayers: boolean; // Spielername nur im Mehrspielermodus
};

// Tafel am Rand der All Checkouts Challenge: bisher gecheckte Werte mit
// Dart-Weg (und Spieler in Klammern), wie mit Kreide von Hand
// geschrieben. Neueste Zeile oben, damit nie gescrollt werden muss.
// Die Handschrift kommt aus Systemschriften (Chalkduster auf dem Mac,
// Segoe Print unter Windows) - keine Schrift wird nachgeladen. Der
// SVG-Filter macht die Kanten leicht ungleichmaessig wie echte Kreide.
export function ChalkBoard({ entries, total, showPlayers }: Props) {
  const newestFirst = [...entries].reverse();
  return (
    <section className="chalk-board" aria-label="Checked out so far">
      <svg className="chalk-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <filter id="chalk-rough" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.6" />
        </filter>
      </svg>

      <header className="chalk-head chalk-text">
        <span className="chalk-title">Checked out</span>
        <span className="chalk-count">
          {entries.length} / {total}
        </span>
      </header>
      <div className="chalk-rule" aria-hidden="true" />

      {newestFirst.length === 0 ? (
        <p className="chalk-empty chalk-text">nothing yet…</p>
      ) : (
        <ol className="chalk-list">
          {newestFirst.map((entry, i) => (
            // Jede Zeile leicht schief und unterschiedlich eingerueckt -
            // deterministisch aus dem Wert, damit sie beim Neuzeichnen
            // nicht herumspringt.
            <li
              key={entry.value}
              className="chalk-line chalk-text"
              style={{
                transform: `rotate(${((entry.value * 37) % 7) / 3 - 1}deg)`,
                paddingLeft: `${(entry.value * 11) % 9}px`,
              }}
            >
              <span className="chalk-value">{entry.value}</span>
              <span className="chalk-route">{entry.route.join(" · ")}</span>
              {showPlayers && <span className="chalk-player">({entry.playerName})</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
