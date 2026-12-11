import { useState } from "react";
import { BoardStatus } from "../board/autodartsAdapter";
import { getBoardHost } from "../board/boardHost";
import { useAutodartsBoard } from "../board/useAutodartsBoard";
import "./GameBoardStatus.css";

type Props = {
  // Verbindungsstatus der Board-Verbindung, ueber die das Spiel seine
  // Wuerfe bekommt (useLocalMatch/useOnlineMatch).
  boardStatus: BoardStatus;
  onOpenSettings: () => void;
  // Zusaetzlich Start/Stop/Reset in der Spielleiste anzeigen (bisher nur
  // bei der All Checkouts Challenge, auf Wunsch). Ohne die Option bleibt
  // die Leiste wie im Redesign vom 24.11.2026.
  showControls?: boolean;
};

type ControlAction = "start" | "stop" | "reset";
const BUSY_LABEL: Record<ControlAction, string> = { start: "Starting…", stop: "Stopping…", reset: "Resetting…" };

// Board-Anzeige in der Spielleiste (Redesign 24.11.2026, ersetzt im
// Spiel die App-Kopfzeile mit Start/Stop/Reset/Calibration): im
// Normalfall nur "Board live". Eine Aktion erscheint nur, wenn es etwas
// zu tun gibt - "Start", wenn das Board pausiert ist (sonst kommen keine
// Wuerfe an), "Connect", wenn es nicht erreichbar ist.
export function GameBoardStatus({ boardStatus, onOpenSettings, showControls = false }: Props) {
  const board = useAutodartsBoard(getBoardHost());
  const [busy, setBusy] = useState<ControlAction | null>(null);
  const [error, setError] = useState(false);
  const starting = busy === "start";

  async function run(action: ControlAction) {
    setBusy(action);
    setError(false);
    try {
      if (action === "start") await board.start();
      if (action === "stop") await board.stop();
      if (action === "reset") await board.reset();
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }
  const start = () => run("start");

  // Start/Stop/Reset - nur mit showControls und nur, wenn das Board
  // wirklich eine Steuer-API hat (nicht beim lokalen Simulator).
  const controls =
    showControls && board.hasControlApi ? (
      <div className="game-board-controls">
        {(["start", "stop", "reset"] as const).map((action) => (
          <button
            key={action}
            type="button"
            className="game-board-control-btn"
            disabled={busy !== null}
            onClick={() => run(action)}
          >
            {busy === action ? BUSY_LABEL[action] : action.charAt(0).toUpperCase() + action.slice(1)}
          </button>
        ))}
      </div>
    ) : null;

  if (boardStatus !== "connected") {
    return (
      <div className="game-board-status" role="status">
        <span className="game-board-chip offline">
          <span className="game-board-dot" />
          {boardStatus === "reconnecting" ? "Connecting to board…" : "Board offline"}
        </span>
        <button type="button" className="game-board-action" onClick={onOpenSettings}>
          Connect
        </button>
      </div>
    );
  }

  if (board.hasControlApi && board.boardRunning === false) {
    return (
      <div className="game-board-status" role="status">
        <span className="game-board-chip paused">
          <span className="game-board-dot" />
          {error ? "Board not reachable" : "Board paused"}
        </span>
        {controls ?? (
          <button type="button" className="game-board-action" onClick={start} disabled={starting}>
            {starting ? "Starting…" : "Start"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="game-board-status" role="status">
      <span className={`game-board-chip ${error ? "offline" : "live"}`}>
        <span className="game-board-dot" />
        {error ? "Board not reachable" : "Board live"}
      </span>
      {controls}
    </div>
  );
}
