// Tests fuer die "All Checkouts Challenge" (Engine-Familie all_checkouts):
// berechnete Checkout-Werte (ohne Bogey-Zahlen), geteilter Rundenfortschritt
// und Auswertung pro Spieler.
import { describe, expect, it } from "vitest";
import { GameDefinition } from "../../api";
import { STATIC_GAMES } from "../../staticGames";
import * as allCheckouts from "../families/allCheckouts";
import { MatchEngine, MatchPlayerRef } from "../matchEngine";
import { Segment } from "../scoring";

function seg(label: string): Segment {
  const upper = label.toUpperCase();
  if (upper === "BULL") return { number: 25, multiplier: 2 };
  const number = parseInt(upper.slice(1), 10);
  const multiplier = ({ S: 1, D: 2, T: 3 } as Record<string, number>)[upper[0]];
  return { number, multiplier };
}

function visit(engine: MatchEngine, labels: string[]): void {
  for (const label of labels) engine.handleThrow(label, { segment: seg(label) });
  engine.confirmVisit();
}

const GAME = STATIC_GAMES.find((g) => g.id === "all_checkouts") as GameDefinition;
const PLAYERS: MatchPlayerRef[] = [
  { id: "p1", name: "Alice" },
  { id: "p2", name: "Bob" },
];
const DOUBLE_OUT_BOGEYS = [159, 162, 163, 165, 166, 168, 169];

describe("checkoutValues", () => {
  it("double out: 2 bis 170, ohne Bogey-Zahlen", () => {
    const values = allCheckouts.checkoutValues("double_out");
    expect(values[0]).toBe(2);
    expect(values[values.length - 1]).toBe(170);
    for (const bogey of DOUBLE_OUT_BOGEYS) expect(values).not.toContain(bogey);
    expect(values.length).toBe(169 - DOUBLE_OUT_BOGEYS.length);
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });

  it("master out und single out: 2 bis 180, alle Werte mit 3 Darts machbar", () => {
    for (const mode of ["master_out", "straight_out"] as const) {
      const values = allCheckouts.checkoutValues(mode);
      expect(values[0]).toBe(2);
      expect(values[values.length - 1]).toBe(180);
      // Jeder Wert der Liste hat wirklich einen Weg mit hoechstens 3 Darts.
      for (const v of values) expect(allCheckouts.routeFor(v, mode)).not.toBeNull();
    }
  });

  it("jede Liste ist eine Teilmenge der groesseren Regeln (double <= master <= single)", () => {
    const double = new Set(allCheckouts.checkoutValues("double_out"));
    const master = new Set(allCheckouts.checkoutValues("master_out"));
    const single = new Set(allCheckouts.checkoutValues("straight_out"));
    for (const v of double) expect(master.has(v)).toBe(true);
    for (const v of master) expect(single.has(v)).toBe(true);
  });
});

describe("all_checkouts engine", () => {
  it("startet bei 2 und zeigt die Runde an", () => {
    const engine = new MatchEngine("ac1", GAME, PLAYERS, { checkoutMode: "double_out" });
    const state = engine.toDict();
    expect(state.target).toBe("2");
    expect(state.attemptInfo?.label).toBe("CHECKOUT");
    expect(state.attemptInfo?.current).toBe(1);
  });

  it("Fehlversuch: Runde bleibt, naechster Spieler ist dran, kein Rest wird uebertragen", () => {
    const engine = new MatchEngine("ac2", GAME, PLAYERS, { checkoutMode: "double_out" });
    visit(engine, ["S1", "S1", "S1"]); // 2 nicht gecheckt (letzter Dart ist kein Doppel)
    const state = engine.toDict();
    expect(state.target).toBe("2");
    expect(state.attemptInfo?.current).toBe(1);
    expect(state.players[0].attempts).toBe(1);
    expect(state.players[0].successfulCheckouts).toBe(0);
    expect(state.activePlayerId ?? engine.players[engine.activeIndex].id).toBe("p2");
    expect(state.players[1].score).toBe(2); // frischer Startwert
  });

  it("Checkout: Spieler bekommt die Runde, alle gehen auf den naechsten Wert", () => {
    const engine = new MatchEngine("ac3", GAME, PLAYERS, { checkoutMode: "double_out" });
    visit(engine, ["S1", "S1", "S1"]); // Alice verfehlt
    visit(engine, ["D1"]); // Bob checkt 2
    const state = engine.toDict();
    expect(state.target).toBe("3");
    expect(state.players[1].successfulCheckouts).toBe(1);
    expect(state.players[0].successfulCheckouts).toBe(0);
    expect(state.players[1].drillSummary?.lines.join("|")).toContain("Checked: 2");
  });

  it("fuehrt eine Liste der gecheckten Werte mit Weg und Spieler (auch nach Undo)", () => {
    const engine = new MatchEngine("ac5", GAME, PLAYERS, { checkoutMode: "double_out" });
    visit(engine, ["S1", "S1", "S1"]); // Alice verfehlt die 2
    visit(engine, ["D1"]); // Bob: 2
    visit(engine, ["S1", "D1"]); // Alice: 3
    const log = engine.toDict().checkoutLog;
    expect(log).toEqual([
      { value: 2, route: ["D1"], playerId: "p2", playerName: "Bob" },
      { value: 3, route: ["S1", "D1"], playerId: "p1", playerName: "Alice" },
    ]);
    engine.undo();
    expect(engine.toDict().checkoutLog?.length).toBe(1);
  });

  it("Startzahl: beginnt beim naechsten moeglichen Checkout ab der gewaehlten Zahl", () => {
    const at = (mode: string, startValue?: number) =>
      new MatchEngine("ac6", GAME, PLAYERS, { checkoutMode: mode, ...(startValue ? { startValue } : {}) }).toDict();
    expect(at("double_out").target).toBe("2");
    expect(at("double_out", 100).target).toBe("100");
    // 159 ist bei Double Out ein Bogey -> naechster moeglicher Checkout ist 160
    expect(at("double_out", 159).target).toBe("160");
    // groesser als der groesste Checkout -> der groesste Checkout
    expect(at("double_out", 180).target).toBe("170");
    expect(at("straight_out", 180).target).toBe("180");
    const s = at("double_out", 160);
    expect(s.checkoutTotal).toBe(allCheckouts.checkoutValues("double_out").filter((v) => v >= 160).length);
    expect(s.attemptInfo?.current).toBe(allCheckouts.checkoutValues("double_out").indexOf(160) + 1);
  });

  it("Spiel mit Startzahl endet nach dem letzten Wert und zaehlt nur die gespielten Runden", () => {
    const engine = new MatchEngine("ac7", GAME, [{ id: "solo", name: "Solo" }], { checkoutMode: "double_out", startValue: 168 });
    const values = allCheckouts.checkoutValues("double_out").filter((v) => v >= 168);
    expect(values).toEqual([170]);
    visit(engine, ["T20", "T20", "BULL"]);
    const state = engine.toDict();
    expect(state.finished).toBe(true);
    expect(state.checkoutLog?.map((e) => e.value)).toEqual([170]);
  });

  it("endet nach dem letzten Wert (170 bei Double Out) und wertet den Sieger", () => {
    const engine = new MatchEngine("ac4", GAME, [{ id: "solo", name: "Solo" }], { checkoutMode: "double_out" });
    const values = allCheckouts.checkoutValues("double_out");
    // direkt auf die letzte Runde spulen: jede Runde mit einem 3-Dart-Weg checken
    for (const value of values) {
      const route = allCheckouts.routeFor(value, "double_out");
      expect(route).not.toBeNull();
      visit(engine, route as string[]);
    }
    const state = engine.toDict();
    expect(state.finished).toBe(true);
    expect(state.players[0].successfulCheckouts).toBe(values.length);
  });
});
