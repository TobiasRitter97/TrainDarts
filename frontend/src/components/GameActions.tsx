type Props = {
  canUndo: boolean;
  // Ob "Next" ueberhaupt anklickbar ist - schon ab dem ERSTEN Dart der
  // Aufnahme, nicht erst nach allen 3 (Tobias-Feedback 11.09.2026:
  // manuelles vorzeitiges Abschliessen, z.B. wenn nur 1-2 Darts
  // geworfen werden sollen - die Engine wertet fehlende Darts genauso
  // wie bei einem echten fruehen Board-Takeout).
  canConfirm: boolean;
  // Aufnahme ist durch die Engine abgeschlossen (3 Darts, Bust,
  // Checkout) - "Next" wird dann hervorgehoben.
  visitComplete: boolean;
  canAct: boolean;
  // Beschriftung von "Next", z.B. "NEXT PLAYER" oder "BUST — NEXT PLAYER".
  confirmLabel: string;
  onUndo: () => void;
  onConfirm: () => void;
};

// Redesign 24.11.2026 (Tobias: "nur die wichtigsten Sachen"): nur noch
// Undo und Next. "+ DART" entfaellt (das naechste Dart-Feld oder die
// Scheibe antippen traegt einen Dart ein), "MENU" entfaellt (der
// Zurueck-Pfeil oben links verlaesst das Spiel). Im Normalfall braucht
// es gar keinen Knopf: das Rausziehen der Darts beendet die Aufnahme.
export function GameActions({ canUndo, canConfirm, visitComplete, canAct, confirmLabel, onUndo, onConfirm }: Props) {
  return (
    <div className="game-actions">
      <button className="action-btn" disabled={!canUndo || !canAct} onClick={onUndo}>
        UNDO
      </button>
      <button
        className={`action-btn action-btn-next ${visitComplete ? "action-btn-confirm" : ""}`}
        disabled={!canConfirm || !canAct}
        onClick={onConfirm}
      >
        {confirmLabel}
      </button>
    </div>
  );
}
