// Tests fuer die Nachrichten-Erkennung des Board-Manager-Adapters. Die
// "2.2.0"-Nachrichten sind 1:1 aus einem echten Board-Report (Autodarts
// Desktop, Board Manager 2.2.0, 11.12.2026); das alte Format stammt aus
// CLAUDE.md "Verifizierte Autodarts-Anbindung" (Pi, 1.0.x).
import { describe, expect, it } from "vitest";
import { AutodartsAdapter, normalizeEventName, normalizeThrow, RawThrow } from "../autodartsAdapter";

function feed(messages: unknown[]) {
  const throws: { label: string; raw: RawThrow }[] = [];
  let takeouts = 0;
  const adapter = new AutodartsAdapter("test", 3180, {
    onThrow: (label, raw) => throws.push({ label, raw }),
    onTakeout: () => (takeouts += 1),
  });
  const handle = (adapter as unknown as { handleMessage(m: string): void }).handleMessage.bind(adapter);
  for (const m of messages) handle(JSON.stringify(m));
  return { throws, takeouts: () => takeouts };
}

const NEW_S1 = { bed: "singleInner", bouncer: false, cheated: false, coordsX: 0.078, coordsY: 0.342, failed: false, method: "UnanimousCam", multiplier: 1, points: 1, segmentName: "S1", segmentNumber: 1 };
const NEW_S5 = { bed: "singleInner", bouncer: false, cheated: false, coordsX: -0.078, coordsY: 0.21, failed: false, method: "UnanimousCam", multiplier: 1, points: 5, segmentName: "S5", segmentNumber: 5 };
const NEW_S1B = { ...NEW_S1, coordsX: 0.0998, coordsY: 0.498 };

const state = (event: string, throws: unknown[]) => ({
  type: "state",
  data: { connected: true, event, running: true, status: "throw", throws },
});

describe("Board Manager 2.2.0 (neues Format)", () => {
  it("erkennt Wuerfe, ohne Duplikate bei wiederholtem Array", () => {
    const { throws } = feed([
      state("throwDetected", [NEW_S1]),
      state("throwDetected", [NEW_S1, NEW_S5]),
      state("throwDetected", [NEW_S1, NEW_S5, NEW_S1B]),
    ]);
    expect(throws.map((t) => t.label)).toEqual(["S1", "S5", "S1"]);
    expect(throws[0].raw.segment).toEqual({ number: 1, multiplier: 1, bed: "SingleInner" });
    expect(throws[0].raw.coords).toEqual({ x: 0.078, y: 0.342 });
  });

  it("takeoutStarted wird ignoriert, takeoutFinished setzt die Aufnahme zurueck", () => {
    const { throws, takeouts } = feed([
      state("throwDetected", [NEW_S1]),
      state("takeoutStarted", [NEW_S1]),
      state("takeoutFinished", []),
      state("throwDetected", [NEW_S5]),
    ]);
    expect(takeouts()).toBe(1);
    expect(throws.map((t) => t.label)).toEqual(["S1", "S5"]);
  });
});

describe("Board Manager 1.0.x (altes Format)", () => {
  it("funktioniert unveraendert weiter", () => {
    const oldThrow = (number: number, multiplier: number) => ({ segment: { number, multiplier, bed: "Single", name: "x" }, coords: { x: 0.1, y: 0.2 } });
    const { throws, takeouts } = feed([
      state("Throw detected", [oldThrow(20, 3)]),
      state("Throw detected", [oldThrow(20, 3), oldThrow(25, 2)]),
      state("Takeout finished", []),
    ]);
    expect(throws.map((t) => t.label)).toEqual(["T20", "BULL"]);
    expect(takeouts()).toBe(1);
  });
});

describe("Hilfsfunktionen", () => {
  it("normalizeEventName vereinheitlicht beide Schreibweisen", () => {
    expect(normalizeEventName("Throw detected")).toBe("throwdetected");
    expect(normalizeEventName("throwDetected")).toBe("throwdetected");
    expect(normalizeEventName(undefined)).toBe("");
  });

  it("Fehlwurf (Nummer oder Multiplikator 0) wird zu MISS", () => {
    const miss = normalizeThrow({ segmentNumber: 0, multiplier: 0, bed: "outside" });
    expect(miss?.segment.number).toBe(0);
    const { throws } = feed([state("throwDetected", [{ segmentNumber: 0, multiplier: 0, bed: "outside" }])]);
    expect(throws[0].label).toBe("MISS");
  });

  it("faellt auf segmentName zurueck, wenn Zahlen fehlen", () => {
    expect(normalizeThrow({ segmentName: "T19" })?.segment).toMatchObject({ number: 19, multiplier: 3 });
    expect(normalizeThrow({ segmentName: "Bull" })?.segment).toMatchObject({ number: 25, multiplier: 2 });
  });
});
