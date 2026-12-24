/**
 * Identidade de cada navegador: um par de chaves ECDSA. O id público é o hash da chave,
 * então ninguém consegue falar em nome de outra pessoa só por conhecer o id dela.
 */
export interface Identity { id: string; pub: string; key: CryptoKey }
export interface StoredKey { id: string; jwk: JsonWebKey }

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG = { name: 'ECDSA', hash: 'SHA-256' };
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
const raw = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function idOf(pub: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', raw(pub)));
  return 'p' + Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createIdentity(): Promise<{ who: Identity; stored: StoredKey }> {
  const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pub = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
  const id = await idOf(pub);
  return { who: { id, pub, key: pair.privateKey }, stored: { id, jwk } };
}

export async function loadIdentity(s: StoredKey): Promise<Identity> {
  const key = await crypto.subtle.importKey('jwk', s.jwk, ALG, false, ['sign']);
  const { kty, crv, x, y } = s.jwk;
  const open = await crypto.subtle.importKey('jwk', { kty, crv, x, y }, ALG, true, ['verify']);
  const pub = b64(await crypto.subtle.exportKey('raw', open));
  if ((await idOf(pub)) !== s.id) throw new Error('identidade corrompida');
  return { id: s.id, pub, key };
}

export const sign = async (who: Identity, text: string) => b64(await crypto.subtle.sign(SIG, who.key, enc.encode(text)));

/** Confere assinaturas, guardando as chaves já importadas. */
export class Verifier {
  private known = new Map<string, { id: string; key: CryptoKey }>();
  /** Devolve o id de quem assinou, ou null se a assinatura não bate. */
  async check(pub: string, sig: string, text: string): Promise<string | null> {
    if (typeof pub !== 'string' || pub.length > 100 || typeof sig !== 'string' || sig.length > 100) return null;
    let k = this.known.get(pub);
    if (!k) {
      k = { id: await idOf(pub), key: await crypto.subtle.importKey('raw', raw(pub), ALG, false, ['verify']) };
      if (this.known.size > 200) this.known.delete(this.known.keys().next().value!);
      this.known.set(pub, k);
    }
    return (await crypto.subtle.verify(SIG, k.key, raw(sig), enc.encode(text))) ? k.id : null;
  }
}

/** Janela contra repetição: cada número de mensagem vale uma vez, e os muito antigos não valem mais. */
export class Replay {
  private hi = 0;
  private got = new Set<number>();
  fresh(n: number): boolean {
    if (!Number.isSafeInteger(n) || n < 1 || n <= this.hi - 400 || this.got.has(n)) return false;
    this.got.add(n);
    if (n > this.hi) {
      this.hi = n;
      if (this.got.size > 800) for (const k of this.got) if (k <= n - 400) this.got.delete(k);
    }
    return true;
  }
}

/** Balde de fichas: deixa passar rajadas curtas e segura enxurradas. */
export class Bucket {
  private left: number;
  private at = 0;
  constructor(private burst: number, private perSec: number) { this.left = burst; }
  take(now: number): boolean {
    this.left = Math.min(this.burst, this.left + Math.max(0, now - (this.at || now)) / 1000 * this.perSec);
    this.at = now;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}
