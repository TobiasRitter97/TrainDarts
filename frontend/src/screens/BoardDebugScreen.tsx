import { FormEvent, useState } from "react";
import { MatchThrow } from "../api";
import { LiveThrow, useAutodartsBoard } from "../board/useAutodartsBoard";
import { ThrowSequenceBar } from "../components/ThrowSequenceBar";
import { dartLabelValue } from "../dartLabel";
import { getStoredPiIp, normalizeHost } from "../piConnection";
import "../components/VisitLogList.css";
import "./BoardDebugScreen.css";

type Props = {
  onBack: () => void;
};

const STATUS_LABEL: Record<string, string> = {
  connected: "Connected",
  reconnecting: "Connecting…",
  disconnected: "Not connected",
};

function toMatchThrows(throws: LiveThrow[]): MatchThrow[] {
  return throws.map((t, i) => ({ throwSeq: i, label: t.label }));
}

function visitTotal(throws: LiveThrow[]): number {
  return throws.reduce((sum, t) => sum + dartLabelValue(t.label), 0);
}

// Test-Screen fuer die direkte Browser->Board-Verbindung (Port 3180) -
// zeigt live geworfene Darts, um die Anbindung an einem echten Board zu
// pruefen. Seit 14.11.2026 mit Rohdaten-Bericht ("Copy report") fuer
// fremde Boards (Autodarts Desktop), deren Format wir nicht selbst
// messen koennen.
//
// Redesign 24.11.2026 (Tobias: "klar und deutlich, die Aufnahmen sind
// das Wichtigste und sollten ohne grosses Scrollen sichtbar sein"):
// kompakte Kopfzeile, Verbindung + Board-Status in einem Panel, die
// laufende Aufnahme in derselben grossen Dart-Leiste wie im Spiel,
// darunter die letzten Aufnahmen. Die Rohdaten stecken eingeklappt
// darunter - der Kopier-Knopf bleibt trotzdem sofort sichtbar.
export function BoardDebugScreen({ onBack }: Props) {
  const storedIp = getStoredPiIp();
  const [ip, setIp] = useState(storedIp ?? "");
  // Mit gespeicherter IP sofort verbinden - ein Klick weniger.
  const [activeHost, setActiveHost] = useState<string | null>(storedIp);
  const board = useAutodartsBoard(activeHost, { captureRaw: true });
  const [copyStatus, setCopyStatus] = useState<"idle" | "ok" | "error">("idle");

  function handleConnect(e: FormEvent) {
    e.preventDefault();
    const host = normalizeHost(ip);
    if (host) setActiveHost(host);
  }

  function buildReport(): string {
    const counts = Object.entries(board.typeCounts)
      .map(([type, n]) => `${type}: ${n}`)
      .join(", ");
    const messages = [...board.rawMessages]
      .reverse()
      .map((m) => `[${new Date(m.at).toLocaleTimeString()}] ${m.text}`)
      .join("\n");
    const previous = board.visits.map((v) => v.throws.map((t) => t.label).join(" ")).join(" | ");
    return [
      `TrainDart board report - ${new Date().toISOString()}`,
      `Host: ${activeHost}`,
      `Connection: ${board.status}`,
      `Board Manager version: ${board.version ?? "unknown"}`,
      `Recognized throws (current visit): ${board.throws.map((t) => t.label).join(" ") || "none"}`,
      `Recognized throws (previous visits): ${previous || "none"}`,
      `Messages by type: ${counts || "none"}`,
      `Current state (/api/state): ${JSON.stringify(board.lastState)}`,
      `Messages (oldest first, without cam_stats/stats/motion_state):`,
      messages || "none",
    ].join("\n");
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(buildReport());
      setCopyStatus("ok");
    } catch {
      setCopyStatus("error");
    }
  }

  const darts = [0, 1, 2].map((i) => toMatchThrows(board.throws)[i] ?? null);
  const showRunning = board.hasControlApi && board.boardRunning !== null;

  return (
    <div className="board-debug">
      <div className="board-debug-top">
        <button type="button" className="btn-secondary" onClick={onBack}>
          ← Back
        </button>
        <h1 className="board-debug-title">Board Test</h1>
      </div>

      <form className="panel board-debug-connect" onSubmit={handleConnect}>
        <div className="board-debug-form">
          <input
            aria-label="Board IP address"
            placeholder="Board IP, e.g. 192.168.188.97"
            value={ip}
            onChange={(e) => setIp(e.target.value)}
            inputMode="decimal"
          />
          <button className="btn-primary" type="submit" disabled={!ip.trim()}>
            Connect
          </button>
        </div>

        {activeHost && (
          <div className="board-debug-status">
            <span className={`board-debug-chip ${board.status}`}>
              <span className="board-debug-dot" />
              {STATUS_LABEL[board.status]}
            </span>
            {showRunning && (
              <span className={`board-debug-chip ${board.boardRunning ? "connected" : "disconnected"}`}>
                <span className="board-debug-dot" />
                {board.boardRunning ? "Board active" : "Board inactive"}
              </span>
            )}
            {board.hasControlApi && (
              <div className="board-debug-actions">
                <button type="button" className="btn-outline" onClick={board.start}>
                  Start
                </button>
                <button type="button" className="btn-outline" onClick={board.stop}>
                  Stop
                </button>
                <button type="button" className="btn-outline" onClick={board.reset}>
                  Reset
                </button>
              </div>
            )}
          </div>
        )}
      </form>

      {activeHost && (
        <>
          <section className="panel board-debug-section">
            <h2 className="section-title">Visits</h2>
            <ThrowSequenceBar darts={darts} pendingConfirmation canAct={false} onSlotClick={() => {}} />
            {board.throws.length === 0 && (
              <p className="screen-note">
                {board.status !== "connected"
                  ? "Waiting for the connection to the board…"
                  : showRunning && !board.boardRunning
                    ? 'The board is inactive — press "Start", then throw a dart.'
                    : "Throw a dart — it should appear here within a second."}
              </p>
            )}

            {/* Vorherige Aufnahmen im selben Block direkt darunter - so
                stehen beide ohne Scrollen im Bild (Tablet quer). */}
            <h3 className="board-debug-subtitle">Previous visits</h3>
            {board.visits.length === 0 ? (
              <p className="visit-log-empty">None yet — a visit moves here once the darts are pulled out.</p>
            ) : (
              <div className="visit-log-list">
                {board.visits.map((visit) => (
                  <div key={visit.number} className="visit-log-row">
                    <span className="visit-log-index">#{visit.number}</span>
                    <span className="visit-log-throws">
                      {visit.throws.map((t, ti) => (
                        <span key={ti} className="visit-log-chip board-debug-chip-static">
                          {t.label}
                        </span>
                      ))}
                    </span>
                    <span className="visit-log-total">{visitTotal(visit.throws)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel board-debug-section">
            <div className="board-debug-section-head">
              <h2 className="section-title">Troubleshooting</h2>
              <button type="button" className="btn-primary" onClick={copyReport}>
                Copy report
              </button>
            </div>
            <p className="screen-note">
              Darts not showing up? Throw one, tap "Copy report" and send the copied text to whoever is helping you.
            </p>
            {copyStatus === "ok" && <p className="screen-note board-debug-copied">Copied to the clipboard.</p>}
            {copyStatus === "error" && (
              <p className="screen-error">Copying failed — please take a screenshot of this page instead.</p>
            )}
            <details className="board-debug-details">
              <summary>Show raw board data</summary>
              <div className="screen-note">Board Manager version: {board.version ?? "unknown"}</div>
              <div className="screen-note">
                Messages by type:{" "}
                {Object.entries(board.typeCounts)
                  .map(([type, n]) => `${type}: ${n}`)
                  .join(" · ") || "none yet"}
              </div>
              <div className="screen-note">Current state:</div>
              <pre className="board-debug-pre">{JSON.stringify(board.lastState, null, 2)}</pre>
              <div className="screen-note">Latest messages (newest first):</div>
              {board.rawMessages.length === 0 && <p className="screen-note">None yet.</p>}
              {board.rawMessages.map((m) => (
                <pre key={m.at + m.text} className="board-debug-pre">
                  {new Date(m.at).toLocaleTimeString()} — {m.text}
                </pre>
              ))}
            </details>
          </section>
        </>
      )}
    </div>
  );
}
