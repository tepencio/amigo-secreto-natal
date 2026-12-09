import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import {
  encodeToken,
  decodeToken,
  tryDecodeToken,
  createRevealToken,
  readRevealToken,
  base64UrlEncode,
  base64UrlDecode,
  sha256,
  hmacSha256,
  utf8Encode,
  utf8Decode,
  randomId,
  TokenError,
} from '../src/crypto.js';

const hex = (bytes) => Buffer.from(bytes).toString('hex');

describe('primitivas', () => {
  test('SHA-256 confere com node:crypto (vários tamanhos)', () => {
    for (const len of [0, 1, 3, 55, 56, 63, 64, 65, 119, 120, 500, 1000]) {
      const data = new Uint8Array(len).map((_, i) => (i * 31 + 7) & 0xff);
      assert.equal(hex(sha256(data)), createHash('sha256').update(data).digest('hex'), `tamanho ${len}`);
    }
    assert.equal(hex(sha256(utf8Encode('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('HMAC-SHA-256 confere com node:crypto (chave curta e longa)', () => {
    for (const keyLen of [0, 16, 64, 100]) {
      const key = new Uint8Array(keyLen).map((_, i) => i & 0xff);
      const msg = utf8Encode('Feliz Natal, João! 🎄');
      assert.equal(hex(hmacSha256(key, msg)), createHmac('sha256', key).update(msg).digest('hex'));
    }
  });

  test('Base64URL ida e volta, sem caracteres problemáticos em URL', () => {
    for (let len = 0; len < 70; len++) {
      const data = new Uint8Array(len).map(() => Math.floor(Math.random() * 256));
      const enc = base64UrlEncode(data);
      assert.match(enc, /^[A-Za-z0-9_-]*$/);
      assert.equal(enc, Buffer.from(data).toString('base64url'));
      assert.deepEqual(Array.from(base64UrlDecode(enc)), Array.from(data));
    }
  });

  test('Base64URL rejeita caracteres inválidos', () => {
    assert.throws(() => base64UrlDecode('abc$'), TokenError);
    assert.throws(() => base64UrlDecode('a'), TokenError);
    assert.throws(() => base64UrlDecode('ção'), TokenError);
  });

  test('UTF-8 com acentos e emojis', () => {
    const s = 'Conceição, João, Ângela, Çá, ñ, 🎅🎁';
    assert.equal(utf8Decode(utf8Encode(s)), s);
  });

  test('randomId é URL-safe e único', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => randomId()));
    assert.equal(ids.size, 1000);
    for (const id of ids) assert.match(id, /^[A-Za-z0-9_-]+$/);
  });
});

describe('encodeToken / decodeToken', () => {
  test('ida e volta preserva acentos do português', () => {
    const payload = {
      g: 'José da Conceição',
      t: 'Ângela Gonçalves Müller',
      msg: 'Ceia às 20h na casa da vovó — leve pavê! Não esqueça: "presente" & cartão 🎄',
    };
    const token = encodeToken(payload);
    assert.deepEqual(decodeToken(token), payload);
  });

  test('token é URL-safe e não expõe os nomes em texto claro', () => {
    const token = encodeToken({ g: 'Maria', t: 'Joaquim' });
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.equal(encodeURIComponent(token), token);
    const raw = Buffer.from(token, 'base64url').toString('latin1');
    for (const secret of ['Maria', 'Joaquim', 'Joaq', '"t"']) {
      assert.ok(!token.includes(secret), `token contém "${secret}"`);
      assert.ok(!raw.includes(secret), `bytes do token contêm "${secret}"`);
    }
    // Também não deve ser simplesmente Base64 do JSON.
    const plainB64 = Buffer.from(JSON.stringify({ g: 'Maria', t: 'Joaquim' })).toString('base64url');
    assert.ok(!token.includes(plainB64.slice(0, 10)));
  });

  test('cada token é único, mesmo com o mesmo conteúdo (salt aleatório)', () => {
    const payload = { g: 'Ana', t: 'Bruno' };
    const tokens = new Set(Array.from({ length: 200 }, () => encodeToken(payload)));
    assert.equal(tokens.size, 200);
    for (const t of tokens) assert.deepEqual(decodeToken(t), payload);
  });

  test('com salt fixo o token é determinístico (útil para depuração)', () => {
    const salt = new Uint8Array(12).fill(7);
    assert.equal(encodeToken({ a: 1 }, { salt }), encodeToken({ a: 1 }, { salt }));
  });

  test('detecta token corrompido em qualquer posição', () => {
    const token = encodeToken({ g: 'Lúcia', t: 'Antônio' });
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (let i = 0; i < token.length; i++) {
      const original = token[i];
      const replacement = alphabet[(alphabet.indexOf(original) + 1 + (i % 60)) % 64];
      const corrupted = token.slice(0, i) + replacement + token.slice(i + 1);
      if (corrupted === token) continue;
      // Último caractere pode ter bits de preenchimento ignorados; aceitamos
      // somente se o conteúdo decodificado for idêntico.
      const decoded = tryDecodeToken(corrupted);
      if (decoded !== null) {
        assert.equal(i, token.length - 1, `corrupção na posição ${i} não foi detectada`);
        assert.deepEqual(decoded, { g: 'Lúcia', t: 'Antônio' });
      }
    }
  });

  test('detecta token truncado (ex.: link cortado no WhatsApp)', () => {
    const token = encodeToken({ g: 'Ana', t: 'Bruno', e: { n: 'Natal da Família' } });
    for (let cut = 1; cut < token.length; cut += 3) {
      assert.equal(tryDecodeToken(token.slice(0, token.length - cut)), null, `corte de ${cut}`);
    }
    assert.equal(tryDecodeToken(token + 'AA'), null);
  });

  test('rejeita lixo, vazio e tipos errados', () => {
    for (const bad of ['', 'abc', 'não-é-token', '%%%%', null, undefined, 123, {}, 'A'.repeat(200)]) {
      assert.throws(() => decodeToken(bad), TokenError, `deveria rejeitar ${String(bad)}`);
      assert.equal(tryDecodeToken(bad), null);
    }
  });

  test('rejeita versão desconhecida', () => {
    const bytes = Buffer.from(encodeToken({ a: 1 }), 'base64url');
    bytes[0] = 99;
    assert.throws(() => decodeToken(bytes.toString('base64url')), TokenError);
  });
});

describe('tokens de revelação', () => {
  test('createRevealToken / readRevealToken preservam todos os dados', () => {
    const token = createRevealToken({
      drawId: 'abc123',
      guest: 'Conceição',
      target: 'João Pedro',
      event: { name: 'Natal da Família Gonçalves', date: '2026-12-24', budget: 'R$ 50 a R$ 80', message: 'Às 20h, na casa da vó 🎄' },
    });
    assert.deepEqual(readRevealToken(token), {
      drawId: 'abc123',
      guest: 'Conceição',
      target: 'João Pedro',
      event: { name: 'Natal da Família Gonçalves', date: '2026-12-24', budget: 'R$ 50 a R$ 80', message: 'Às 20h, na casa da vó 🎄' },
    });
  });

  test('campos opcionais ausentes viram strings vazias', () => {
    const data = readRevealToken(createRevealToken({ drawId: 'x', guest: 'Ana', target: 'Bia' }));
    assert.deepEqual(data.event, { name: '', date: '', budget: '', message: '' });
  });

  test('token válido mas com conteúdo estranho é rejeitado', () => {
    assert.throws(() => readRevealToken(encodeToken({ v: 1, g: 'Ana' })), TokenError);
    assert.throws(() => readRevealToken(encodeToken({ v: 2, g: 'Ana', t: 'Bia' })), TokenError);
    assert.throws(() => readRevealToken(encodeToken('texto')), TokenError);
    assert.throws(() => readRevealToken(encodeToken({ v: 1, g: '  ', t: 'Bia' })), TokenError);
  });

  test('funciona sem crypto.subtle (implementação síncrona)', () => {
    const original = globalThis.crypto;
    try {
      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
      const token = createRevealToken({ drawId: 'z', guest: 'Ana', target: 'Bia' });
      assert.equal(readRevealToken(token).target, 'Bia');
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true, writable: true });
    }
  });
});
