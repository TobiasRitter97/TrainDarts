// 1:1-Port von backend/adapter/autodarts.py (Phase A des Client-
// Rewrites, siehe ~/.claude/plans/agile-brewing-wadler.md). Laeuft
// jetzt direkt im Browser gegen den STANDARD-Autodarts-Board-Manager
// (Port 3180) - keine eigenen Endpunkte erfinden, siehe CLAUDE.md
// "Verifizierte Autodarts-Anbindung". Reconnect alle 3s,
// Deduplizierung ueber throws[seen:], Takeout-Reset, Segment->Label -
// exakt wie im Python-Original.

export type BoardStatus = "connected" | "reconnecting" | "disconnected";

export type Segment = { number: number; multiplier: number; bed?: string };
export type RawThrow = { segment: Segment; coords?: { x: number; y: number } };

// Der Board Manager hat zwei Nachrichtenformate:
// - aelter (z.B. 1.0.x, Pi): event "Throw detected", Wurf mit
//   segment.number / segment.multiplier / segment.bed / coords.x / coords.y
// - neuer (gemessen an Autodarts Desktop, Board Manager 2.2.0, am
//   11.12.2026): event "throwDetected", Wurf flach mit segmentNumber /
//   multiplier / segmentName / bed ("singleInner") / coordsX / coordsY
// Beide werden hier auf dieselbe interne Form (RawThrow) gebracht, damit
// der Rest der App nichts vom Format wissen muss.

// "Throw detected", "throwDetected" und "THROW_DETECTED" -> "throwdetected".
export function normalizeEventName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/[^a-z]/gi, "").toLowerCase() : "";
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// Notnagel, falls ein Board Manager nur den Namen schickt ("S20", "D16",
// "T19", "Bull", "25").
function segmentFromName(name: unknown): { number: number; multiplier: number } | null {
  if (typeof name !== "string") return null;
  const upper = name.trim().toUpperCase();
  const m = /^([SDT])(\d{1,2})$/.exec(upper);
  if (m) return { number: Number(m[2]), multiplier: ({ S: 1, D: 2, T: 3 } as Record<string, number>)[m[1]] };
  if (upper === "BULL" || upper === "BULLSEYE" || upper === "DBULL") return { number: 25, multiplier: 2 };
  if (upper === "25" || upper === "SBULL") return { number: 25, multiplier: 1 };
  return null;
}

// "singleInner" -> "SingleInner" (die App vergleicht gegen die alten,
// grossgeschriebenen Werte, siehe CLAUDE.md "Verifizierte Werte von
// segment.bed").
function normalizeBed(bed: unknown): string | undefined {
  return typeof bed === "string" && bed.length > 0 ? bed.charAt(0).toUpperCase() + bed.slice(1) : undefined;
}

// Wandelt einen Wurf aus beiden Formaten in RawThrow um. Ein Fehlwurf
// hat number 0 oder multiplier 0 (-> Label "MISS").
export function normalizeThrow(raw: unknown): RawThrow | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;

  // Altes Format
  if (t.segment && typeof t.segment === "object") {
    const seg = t.segment as Record<string, unknown>;
    const coords = t.coords as { x?: unknown; y?: unknown } | undefined;
    const x = finiteNumber(coords?.x);
    const y = finiteNumber(coords?.y);
    return {
      segment: {
        number: finiteNumber(seg.number) ?? 0,
        multiplier: finiteNumber(seg.multiplier) ?? 0,
        bed: normalizeBed(seg.bed),
      },
      coords: x !== null && y !== null ? { x, y } : undefined,
    };
  }

  // Neues Format
  let number = finiteNumber(t.segmentNumber);
  let multiplier = finiteNumber(t.multiplier);
  if (number === null || multiplier === null) {
    const fromName = segmentFromName(t.segmentName);
    if (fromName) {
      number = fromName.number;
      multiplier = fromName.multiplier;
    }
  }
  if (number === null && multiplier === null && t.coordsX === undefined) return null;
  const x = finiteNumber(t.coordsX);
  const y = finiteNumber(t.coordsY);
  return {
    segment: { number: number ?? 0, multiplier: multiplier ?? 0, bed: normalizeBed(t.bed) },
    coords: x !== null && y !== null ? { x, y } : undefined,
  };
}

export function throwLabel(segment: Segment | undefined | null): string {
  const number = segment?.number ?? 0;
  const multi = segment?.multiplier ?? 0;
  if (!number || !multi) return "MISS";
  if (number === 25) return multi === 2 ? "BULL" : "S25";
  const prefix = ({ 1: "S", 2: "D", 3: "T" } as Record<number, string>)[multi] ?? "?";
  return `${prefix}${number}`;
}

type Callbacks = {
  onStatusChange?: (status: BoardStatus) => void;
  onThrow?: (label: string, raw: RawThrow) => void;
  onTakeout?: () => void;
  // Nur fuer die Diagnose im Board Test: jede ankommende Nachricht
  // ungefiltert und unveraendert (kann auch ein Blob/ArrayBuffer sein,
  // falls ein Board-Manager binaere Frames schickt).
  onRawMessage?: (data: unknown) => void;
};

const RECONNECT_DELAY_MS = 3000;
const UNREACHABLE_LOG_THROTTLE_MS = 60000;

export class AutodartsAdapter {
  private boardHost: string;
  private boardPort: number;
  private callbacks: Callbacks;
  private status: BoardStatus = "disconnected";
  private seenThrows = 0;
  private ws: WebSocket | null = null;
  private stopped = true;
  private lastUnreachableLog: number | null = null;

  constructor(boardHost: string, boardPort = 3180, callbacks: Callbacks = {}) {
    this.boardHost = boardHost;
    this.boardPort = boardPort;
    this.callbacks = callbacks;
  }

  getStatus(): BoardStatus {
    return this.status;
  }

  calibrationUrl(): string {
    return `http://${this.boardHost}:${this.boardPort}`;
  }

  // Live-Probe auf /api/ping statt Raten anhand des Hostnamens - siehe
  // CLAUDE.md "Verifizierte Board-Manager-REST-API".
  async hasControlApi(): Promise<boolean> {
    try {
      const res = await fetch(`http://${this.boardHost}:${this.boardPort}/api/ping`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.status === 200;
    } catch {
      return false;
    }
  }

  // Liefert den rohen Board-Zustand (CLAUDE.md "Verifizierte Board-
  // Manager-REST-API") - fuer die Anzeige "Board aktiv/inaktiv" in
  // BoardControlBar.tsx (Tobias-Feedback 10.09.2026), unabhaengig vom
  // WebSocket-Verbindungsstatus (der zeigt nur, ob WIR verbunden sind,
  // nicht ob das Board selbst gerade Wuerfe entgegennimmt).
  async getState(): Promise<{ connected: boolean; running: boolean; status: string; event: string; numThrows: number } | null> {
    try {
      const res = await fetch(`http://${this.boardHost}:${this.boardPort}/api/state`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  // GET /api/version - verifiziert am 14.11.2026 im Board-Manager-UI-
  // Bundle (axios-Instanz mit baseURL ".../api", Aufruf get("/version"))
  // und live am Pi (Antwort: Text "1.0.7"). Nur fuer die Diagnose.
  async getVersion(): Promise<string | null> {
    try {
      const res = await fetch(`http://${this.boardHost}:${this.boardPort}/api/version`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return null;
      return (await res.text()).trim();
    } catch {
      return null;
    }
  }

  async start(): Promise<void> {
    await this.control("PUT", "/api/start");
  }

  async stop(): Promise<void> {
    await this.control("PUT", "/api/stop");
  }

  async reset(): Promise<void> {
    await this.control("POST", "/api/reset");
  }

  private async control(method: string, path: string): Promise<void> {
    const res = await fetch(`http://${this.boardHost}:${this.boardPort}${path}`, {
      method,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Board control request failed: ${res.status}`);
  }

  private setStatus(status: BoardStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.callbacks.onStatusChange?.(status);
  }

  // Startet den endlosen Reconnect-Loop - Gegenstueck zu run() in
  // Python (dort eine async while-True-Schleife, hier ereignisbasiert
  // ueber WebSocket-Callbacks + setTimeout).
  run(): void {
    this.stopped = false;
    this.connect();
  }

  stopRunning(): void {
    this.stopped = true;
    this.ws?.close();
    this.ws = null;
  }

  private connect(): void {
    if (this.stopped) return;
    this.setStatus("reconnecting");
    const url = `ws://${this.boardHost}:${this.boardPort}/api/events`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      // Mixed-Content-Block (https-Seite ohne erlaubte unsichere
      // Inhalte) wirft SYNCHRON beim Konstruieren, nicht erst beim
      // Verbindungsversuch.
      this.logUnreachableThrottled();
      this.setStatus("disconnected");
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.seenThrows = 0;
    ws.onopen = () => this.setStatus("connected");
    ws.onmessage = (event) => {
      this.callbacks.onRawMessage?.(event.data);
      this.handleMessage(event.data);
    };
    ws.onclose = () => {
      if (this.stopped) return;
      this.setStatus("disconnected");
      this.logUnreachableThrottled();
      this.scheduleReconnect();
    };
    // onerror wird immer von onclose gefolgt (WebSocket-Spezifikation) -
    // der Reconnect passiert dort, hier ist nichts weiter zu tun.
    ws.onerror = () => {};
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    setTimeout(() => this.connect(), RECONNECT_DELAY_MS);
  }

  private logUnreachableThrottled(): void {
    const now = Date.now();
    if (this.lastUnreachableLog === null || now - this.lastUnreachableLog >= UNREACHABLE_LOG_THROTTLE_MS) {
      console.info("Board Manager nicht erreichbar - neuer Versuch alle 3s");
      this.lastUnreachableLog = now;
    }
  }

  private handleMessage(message: string): void {
    let data: { type?: string; data?: { event?: unknown; throws?: unknown } };
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    if (data?.type !== "state") return;
    const d = data.data ?? {};
    const eventName = normalizeEventName(d.event);
    if (eventName === "takeoutfinished") {
      this.seenThrows = 0;
      this.callbacks.onTakeout?.();
      return;
    }
    if (eventName === "throwdetected") {
      const rawThrows = Array.isArray(d.throws) ? d.throws : [];
      const throws = rawThrows.map(normalizeThrow).filter((t): t is RawThrow => t !== null);
      for (const t of throws.slice(this.seenThrows)) {
        this.callbacks.onThrow?.(throwLabel(t.segment), t);
      }
      this.seenThrows = throws.length;
    }
  }
}
