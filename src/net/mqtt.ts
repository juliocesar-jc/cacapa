/**
 * Cliente MQTT 3.1.1 mínimo sobre WebSocket (só QoS 0), para usar brokers públicos
 * como ponto de encontro. Reconecta sozinho, com espera crescente.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();

function packet(head: number, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let len = 0;
  for (const p of parts) len += p.length;
  const size: number[] = [];
  let n = len;
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 128;
    size.push(b);
  } while (n > 0);
  const out = new Uint8Array(1 + size.length + len);
  out[0] = head;
  out.set(size, 1);
  let o = 1 + size.length;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function str(s: string): Uint8Array {
  const b = enc.encode(s);
  const out = new Uint8Array(b.length + 2);
  out[0] = b.length >> 8;
  out[1] = b.length & 255;
  out.set(b, 2);
  return out;
}

export class MqttLite {
  connected = false;
  private ws: WebSocket | null = null;
  private buf: Uint8Array = new Uint8Array(0);
  private tries = 0;
  private closed = false;
  private timer = 0;
  private lastRx = 0;

  constructor(
    readonly url: string,
    private topic: string,
    private onData: (d: Uint8Array) => void,
    private onStatus: () => void,
  ) {
    this.open();
  }

  private open() {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch { return this.retry(); }
    this.ws = ws;
    this.buf = new Uint8Array(0);
    ws.binaryType = 'arraybuffer';
    const giveUp = setTimeout(() => { if (!this.connected) ws.close(); }, 9000);
    ws.onopen = () => {
      const id = 'c' + Math.random().toString(36).slice(2, 14);
      // protocolo 4, sessão limpa, keepalive 40 s
      ws.send(packet(0x10, str('MQTT'), new Uint8Array([4, 2, 0, 40]), str(id)));
    };
    ws.onmessage = (e) => { this.lastRx = Date.now(); this.feed(new Uint8Array(e.data as ArrayBuffer)); };
    ws.onclose = () => {
      clearTimeout(giveUp);
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.connected) { this.connected = false; this.onStatus(); }
      this.retry();
    };
    ws.onerror = () => ws.close();
  }

  private retry() {
    if (this.closed) return;
    clearTimeout(this.timer);
    const wait = Math.min(20000, 700 * 2 ** Math.min(this.tries++, 5)) * (0.7 + Math.random() * 0.6);
    this.timer = setTimeout(() => this.open(), wait) as unknown as number;
  }

  private feed(chunk: Uint8Array) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf);
    b.set(chunk, this.buf.length);
    let o = 0;
    while (b.length - o >= 2) {
      let len = 0, mul = 1, p = o + 1, ok = false;
      while (p < b.length && p < o + 5) {
        const x = b[p++];
        len += (x & 127) * mul;
        mul *= 128;
        if (!(x & 128)) { ok = true; break; }
      }
      if (len > 300000) { this.buf = new Uint8Array(0); return this.ws?.close(); }
      if (!ok || b.length < p + len) break;
      this.handle(b[o] >> 4, b[o] & 15, b.subarray(p, p + len));
      o = p + len;
    }
    this.buf = b.slice(o);
  }

  private handle(type: number, flags: number, body: Uint8Array) {
    if (type === 2) {
      if (body[1] !== 0) return this.ws?.close();
      this.ws?.send(packet(0x82, new Uint8Array([0, 1]), str(this.topic), new Uint8Array([0])));
    } else if (type === 9) {
      this.connected = true;
      this.tries = 0;
      this.onStatus();
    } else if (type === 3) {
      const tl = (body[0] << 8) | body[1];
      if (dec.decode(body.subarray(2, 2 + tl)) !== this.topic) return;
      this.onData(body.slice(2 + tl + ((flags >> 1) & 3 ? 2 : 0)));
    }
  }

  publish(data: Uint8Array): boolean {
    if (!this.connected || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(packet(0x30, str(this.topic), data));
    return true;
  }

  /** Chamado periodicamente: mantém a conexão viva e detecta socket morto. */
  tick() {
    if (!this.connected || !this.ws) return;
    const idle = Date.now() - this.lastRx;
    if (idle > 45000) this.ws.close();
    else if (idle > 15000 && this.ws.readyState === WebSocket.OPEN) this.ws.send(packet(0xc0));
  }

  /** A rede voltou ou a aba acordou: tenta já. */
  poke() {
    if (this.connected || this.closed || this.ws) return;
    this.tries = 0;
    clearTimeout(this.timer);
    this.open();
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }
}
