import { MatchThrow } from "../api";
import { dartLabelValue } from "../dartLabel";
import "./ThrowSequenceBar.css";

type Props = {
  darts: (MatchThrow | null)[];
  // Was mit dem jeweiligen Dart geworfen werden soll (z.B. Checkout-Weg
  // "T20", "T19", "D12" oder das Ziel "D7"), null = keine Vorgabe.
  // Nur fuer noch freie Felder relevant.
  aims?: (string | null)[];
  pendingConfirmation: boolean;
  canAct: boolean;
  onSlotClick: (index: number, dart: MatchThrow | null) => void;
};

// Die Aufnahme: drei Dart-Felder plus Summe. Redesign 24.11.2026
// (Tobias: "besser wenn dran steht was man werfen muss, im jeweiligen
// Feld des einzelnen Darts - intuitiv"): ein freies Feld zeigt GROSS
// das Ziel fuer diesen Dart, das naechste zu werfende Feld ist
// hervorgehoben. Nach dem Wurf steht dort das Ergebnis. Antippen eines
// Feldes korrigiert den Dart bzw. traegt ihn von Hand ein.
export function ThrowSequenceBar({ darts, aims = [], pendingConfirmation, canAct, onSlotClick }: Props) {
  const visitTotal = darts.reduce((sum, d) => sum + (d ? dartLabelValue(d.label) : 0), 0);
  const nextIndex = pendingConfirmation ? -1 : darts.findIndex((d) => !d);

  return (
    <div className="throw-sequence-bar">
      {darts.map((dart, i) => {
        const isNext = i === nextIndex;
        const aim = !dart && !pendingConfirmation ? (aims[i] ?? null) : null;
        const state = dart ? "filled" : isNext ? "next" : "empty";
        return (
          <button
            key={i}
            type="button"
            className={`throw-slot ${state}`}
            disabled={!canAct || (!dart && !isNext)}
            onClick={() => onSlotClick(i, dart)}
            aria-label={
              dart ? `Dart ${i + 1}: ${dart.label}` : aim ? `Dart ${i + 1}: aim for ${aim}` : `Dart ${i + 1}: not thrown yet`
            }
          >
            <span className="throw-slot-label">DART {i + 1}</span>
            {dart ? (
              <span className="throw-slot-value filled">{dart.label}</span>
            ) : aim ? (
              <>
                <span className="throw-slot-value aim">{aim}</span>
                <span className="throw-slot-hint">AIM</span>
              </>
            ) : (
              <span className="throw-slot-value empty">—</span>
            )}
          </button>
        );
      })}
      <div className="throw-slot throw-slot-total">
        <span className="throw-slot-label">TOTAL</span>
        <span className="throw-slot-value filled">{visitTotal}</span>
      </div>
    </div>
  );
}
