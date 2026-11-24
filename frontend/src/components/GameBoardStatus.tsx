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
};

// Board-Anzeige in der Spielleiste (Redesign 24.11.2026, ersetzt im
// Spiel die App-Kopfzeile mit Start/Stop/Reset/Calibration): im
// Normalfall nur "Board live". Eine Aktion erscheint nur, wenn es etwas
// zu tun gibt - "Start", wenn das Board pausiert ist (sonst kommen keine
// Wuerfe an), "Connect", wenn es nicht erreichbar ist.
export function GameBoardStatus({ boardStatus, onOpenSettings }: Props) {
  const board = useAutodartsBoard(getBoardHost());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState(false);

  async function start() {
    setStarting(true);
    setError(false);
    try {
      await board.start();
    } catch {
      setError(true);
    } finally {
      setStarting(false);
    }
  }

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
        <button type="button" className="game-board-action" onClick={start} disabled={starting}>
          {starting ? "Starting…" : "Start"}
        </button>
      </div>
    );
  }

  return (
    <div className="game-board-status" role="status">
      <span className="game-board-chip live">
        <span className="game-board-dot" />
        Board live
      </span>
    </div>
  );
}
