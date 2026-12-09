/**
 * Tokens secretos URL-safe para os links de revelação.
 *
 * Funciona em qualquer contexto (HTTPS, localhost, file:// e Node.js) porque é
 * 100% síncrono e implementado em JavaScript puro — não depende de
 * `crypto.subtle`, que não existe em contextos inseguros.
 *
 * Formato do token (antes do Base64URL):
 *   [versão 1 byte][salt 12 bytes][conteúdo cifrado N bytes][tag 10 bytes]
 *
 * - Para cada token é gerado um salt aleatório (crypto.getRandomValues quando
 *   disponível), então dois tokens nunca são iguais, mesmo com o mesmo conteúdo.
 * - Chaves de cifra e de autenticação são derivadas do salt via HMAC-SHA-256.
 * - O conteúdo é cifrado com um fluxo HMAC-SHA-256 em modo contador (XOR).
 * - A tag HMAC-SHA-256 (truncada) garante integridade: qualquer caractere
 *   alterado/corrompido no link é detectado.
 *
 * Observação honesta: como não há servidor, a chave-base fica no próprio
 * código do app. Isso impede que alguém leia o resultado olhando a URL ou
 * a mensagem do WhatsApp, mas não é segredo contra alguém disposto a fazer
 * engenharia reversa do código. Para um amigo secreto, é exatamente o
 * nível de sigilo necessário.
 */

const VERSION = 1;
const SALT_LENGTH = 12;
const TAG_LENGTH = 10;
const APP_KEY = utf8Encode('amigo-secreto-natal::v1::🎄🎁✨::chave-base-de-ofuscacao');

export class TokenError extends Error {
  constructor(message = 'Link inválido ou corrompido.') {
    super(message);
    this.name = 'TokenError';
  }
}

/* ------------------------------------------------------------------ */
/* UTF-8                                                                */
/* ------------------------------------------------------------------ */

export function utf8Encode(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const bin = unescape(encodeURIComponent(str));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function utf8Decode(bytes) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return decodeURIComponent(escape(bin));
}

/* ------------------------------------------------------------------ */
/* Base64URL                                                           */
/* ------------------------------------------------------------------ */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

export function base64UrlEncode(bytes) {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63];
  }
  return out;
}

export function base64UrlDecode(str) {
  if (typeof str !== 'string') throw new TokenError();
  const clean = str.replace(/=+$/, '');
  if (clean.length % 4 === 1) throw new TokenError();
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const v = code < 128 ? B64_LOOKUP[code] : -1;
    if (v < 0) throw new TokenError();
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

/* ------------------------------------------------------------------ */
/* SHA-256 / HMAC (implementação pura, síncrona)                       */
/* ------------------------------------------------------------------ */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export function sha256(bytes) {
  const len = bytes.length;
  const paddedLen = (((len + 9 + 63) / 64) | 0) * 64;
  const data = new Uint8Array(paddedLen);
  data.set(bytes);
  data[len] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLen - 8, Math.floor(len / 0x20000000));
  view.setUint32(paddedLen - 4, (len << 3) >>> 0);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const w15 = W[i - 15];
      const w2 = W[i - 2];
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i]);
  return out;
}

function concat(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function hmacSha256(key, message) {
  let k = key.length > 64 ? sha256(key) : key;
  const block = new Uint8Array(64);
  block.set(k);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    ipad[i] = block[i] ^ 0x36;
    opad[i] = block[i] ^ 0x5c;
  }
  return sha256(concat(opad, sha256(concat(ipad, message))));
}

/* ------------------------------------------------------------------ */
/* Aleatoriedade                                                       */
/* ------------------------------------------------------------------ */

export function randomBytes(length) {
  const out = new Uint8Array(length);
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(out);
  } else {
    for (let i = 0; i < length; i++) out[i] = Math.floor(Math.random() * 256);
  }
  return out;
}

/** Identificador aleatório curto e URL-safe. */
export function randomId(bytes = 9) {
  return base64UrlEncode(randomBytes(bytes));
}

/* ------------------------------------------------------------------ */
/* Cifra autenticada                                                   */
/* ------------------------------------------------------------------ */

function deriveKeys(salt) {
  return {
    encKey: hmacSha256(APP_KEY, concat(utf8Encode('enc'), salt)),
    macKey: hmacSha256(APP_KEY, concat(utf8Encode('mac'), salt)),
  };
}

function xorKeystream(key, data) {
  const out = new Uint8Array(data.length);
  const counter = new Uint8Array(4);
  const counterView = new DataView(counter.buffer);
  for (let block = 0, off = 0; off < data.length; block++, off += 32) {
    counterView.setUint32(0, block);
    const ks = hmacSha256(key, counter);
    for (let i = 0; i < 32 && off + i < data.length; i++) out[off + i] = data[off + i] ^ ks[i];
  }
  return out;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Codifica qualquer valor serializável em JSON num token URL-safe.
 * @param {unknown} payload
 * @param {{salt?: Uint8Array}} [options] salt fixo (apenas para testes)
 */
export function encodeToken(payload, { salt } = {}) {
  const plain = utf8Encode(JSON.stringify(payload));
  const s = salt ? Uint8Array.from(salt) : randomBytes(SALT_LENGTH);
  if (s.length !== SALT_LENGTH) throw new Error(`Salt deve ter ${SALT_LENGTH} bytes.`);
  const { encKey, macKey } = deriveKeys(s);
  const cipher = xorKeystream(encKey, plain);
  const header = concat(Uint8Array.of(VERSION), s, cipher);
  const tag = hmacSha256(macKey, header).subarray(0, TAG_LENGTH);
  return base64UrlEncode(concat(header, tag));
}

/**
 * Decodifica e valida um token. Lança TokenError se estiver inválido,
 * corrompido ou adulterado.
 */
export function decodeToken(token) {
  if (typeof token !== 'string' || token.length === 0) throw new TokenError();
  let raw;
  try {
    raw = base64UrlDecode(token.trim());
  } catch {
    throw new TokenError();
  }
  if (raw.length < 1 + SALT_LENGTH + 1 + TAG_LENGTH) throw new TokenError();
  if (raw[0] !== VERSION) throw new TokenError('Versão de link não suportada.');

  const header = raw.subarray(0, raw.length - TAG_LENGTH);
  const tag = raw.subarray(raw.length - TAG_LENGTH);
  const salt = header.subarray(1, 1 + SALT_LENGTH);
  const cipher = header.subarray(1 + SALT_LENGTH);
  const { encKey, macKey } = deriveKeys(salt);
  const expected = hmacSha256(macKey, header).subarray(0, TAG_LENGTH);
  if (!constantTimeEqual(tag, expected)) throw new TokenError();

  try {
    return JSON.parse(utf8Decode(xorKeystream(encKey, cipher)));
  } catch {
    throw new TokenError();
  }
}

/** Versão que nunca lança: devolve `null` em caso de token inválido. */
export function tryDecodeToken(token) {
  try {
    return decodeToken(token);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Payload específico do Amigo Secreto                                 */
/* ------------------------------------------------------------------ */

/**
 * @param {{drawId: string, guest: string, target: string,
 *          event?: {name?: string, date?: string, budget?: string, message?: string}}} data
 */
export function createRevealToken({ drawId, guest, target, event = {} }) {
  return encodeToken({
    v: 1,
    d: drawId,
    g: guest,
    t: target,
    e: {
      n: event.name || '',
      dt: event.date || '',
      b: event.budget || '',
      m: event.message || '',
    },
  });
}

/** Lê um token de revelação. Lança TokenError se inválido. */
export function readRevealToken(token) {
  const p = decodeToken(token);
  if (
    !p || typeof p !== 'object' || p.v !== 1 ||
    typeof p.g !== 'string' || !p.g.trim() ||
    typeof p.t !== 'string' || !p.t.trim()
  ) {
    throw new TokenError();
  }
  const e = p.e && typeof p.e === 'object' ? p.e : {};
  const str = (v) => (typeof v === 'string' ? v : '');
  return {
    drawId: str(p.d),
    guest: p.g,
    target: p.t,
    event: { name: str(e.n), date: str(e.dt), budget: str(e.b), message: str(e.m) },
  };
}
