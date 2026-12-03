// Engine-Familie "checkout_block" (Tobias-Anforderung 03.12.2026, aus
// der Recherche): der Zehner-Checkoutblock, den Vincent van der Voort
// Michael van Gerwen empfohlen hat. Jede Zahl eines Zehnerblocks (z.B.
// 51-60) wird genau einmal angespielt. Mit mindestens 7 von 10
// Checkouts geht es in den naechsten Block (61-70), sonst wird derselbe
// Block wiederholt.
//
// Nutzt die Versuchs-Maschinerie der TASK_BASED_FAMILIES in
// matchEngine.ts (wie 121/Catch 40): pro Zahl "dartsPerCheckout" Darts,
// immer Double Out. Bogey-Zahlen ohne Checkout (159, 162, 163, 165,
// 166, 168, 169) werden uebersprungen, die Bestehensschwelle wird dann
// anteilig (70 %, aufgerundet) berechnet.
import { applyCountdownThrow, CountdownResult, Segment } from "../scoring";

export const BOGEY_NUMBERS = new Set([159, 162, 163, 165, 166, 168, 169]);
export const PASS_RATE = 0.7;
export const MIN_BLOCK_START = 41;
export const MAX_BLOCK_START = 161;

export type BlockResult = { start: number; success: number; total: number; passed: boolean };

export type CheckoutBlockPlayerState = {
  blockStart: number;
  blockNumbers: number[];
  blockIndex: number;
  blockSuccess: number;
  blocksCompleted: number;
  blockResults: BlockResult[];
  level: number; // aktuelle Zahl (Anzeige + TASK_NOMINAL_FIELD)
  highestLevel: number; // hoechster erreichter Blockstart (Wertung, generische Ergebnis-Anzeige)
  successfulCheckouts: number;
  attempts: number;
  attemptRemaining: number;
  taskVisitsUsed: number;
  taskDone: boolean;
};

export function blockNumbers(start: number): number[] {
  return Array.from({ length: 10 }, (_, i) => start + i).filter((n) => n <= 170 && !BOGEY_NUMBERS.has(n));
}

export function passMark(numbers: number[]): number {
  return Math.ceil(numbers.length * PASS_RATE);
}

export function normalizeStart(raw: unknown): number {
  const value = Math.round(Number(raw ?? 51));
  if (!Number.isFinite(value)) return 51;
  // auf einen gueltigen Blockanfang (x1) einrasten
  const snapped = Math.floor((value - 1) / 10) * 10 + 1;
  return Math.min(MAX_BLOCK_START, Math.max(MIN_BLOCK_START, snapped));
}

export function blockLabel(start: number): string {
  return `${start}–${Math.min(start + 9, 170)}`;
}

export function createPlayerState(settings: Record<string, unknown>): CheckoutBlockPlayerState {
  const start = normalizeStart(settings.startBlock);
  const numbers = blockNumbers(start);
  return {
    blockStart: start,
    blockNumbers: numbers,
    blockIndex: 0,
    blockSuccess: 0,
    blocksCompleted: 0,
    blockResults: [],
    level: numbers[0],
    highestLevel: start,
    successfulCheckouts: 0,
    attempts: 0,
    attemptRemaining: numbers[0],
    taskVisitsUsed: 0,
    taskDone: false,
  };
}

export function applyThrow(state: CheckoutBlockPlayerState, visitThrows: Segment[]): CountdownResult {
  return applyCountdownThrow(state.attemptRemaining, visitThrows, "double_out");
}

// GENAU EINMAL pro Zahl: nach Checkout oder wenn die Darts verbraucht sind.
export function resolveAttempt(state: CheckoutBlockPlayerState, success: boolean): void {
  state.attempts += 1;
  if (success) {
    state.successfulCheckouts += 1;
    state.blockSuccess += 1;
  }
  state.blockIndex += 1;

  if (state.blockIndex >= state.blockNumbers.length) {
    const passed = state.blockSuccess >= passMark(state.blockNumbers);
    state.blockResults.push({
      start: state.blockStart,
      success: state.blockSuccess,
      total: state.blockNumbers.length,
      passed,
    });
    state.blocksCompleted += 1;
    if (passed && state.blockStart < MAX_BLOCK_START) state.blockStart += 10;
    state.highestLevel = Math.max(state.highestLevel, state.blockStart);
    state.blockNumbers = blockNumbers(state.blockStart);
    state.blockIndex = 0;
    state.blockSuccess = 0;
  }
  state.level = state.blockNumbers[state.blockIndex];
}

export function numberOfBlocks(settings: Record<string, unknown>): number {
  const value = Math.round(Number(settings.numberOfBlocks ?? 5));
  return Number.isFinite(value) && value > 0 ? Math.min(20, value) : 5;
}
