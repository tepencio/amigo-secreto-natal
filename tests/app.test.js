import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  addParticipant,
  addMany,
  parseBulk,
  removeParticipant,
  addRestriction,
  removeRestriction,
  nameKey,
  validatePhone,
} from '../src/participants.js';
import {
  buildChristmasMessage,
  buildWhatsAppUrl,
  buildRevealLink,
  normalizeWhatsAppNumber,
  formatDateBR,
  isLocalUrl,
  normalizePublicUrl,
} from '../src/whatsapp.js';
import { loadState, saveState, sanitizeState, createEmptyState, STORAGE_KEY } from '../src/storage.js';

function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('participantes', () => {
  test('impede duplicatas ignorando maiúsculas e espaços', () => {
    let list = [];
    let res = addParticipant(list, { name: '  Maria   Clara ' });
    assert.ok(res.ok);
    assert.equal(res.participant.name, 'Maria Clara');
    list = res.participants;
    for (const dup of ['maria clara', 'MARIA CLARA', ' Maria  Clara']) {
      res = addParticipant(list, { name: dup });
      assert.equal(res.ok, false, dup);
      assert.match(res.error, /já está na lista/);
    }
    assert.equal(nameKey('JOÃO'), nameKey('joão'));
  });

  test('nome obrigatório e telefone opcional com DDD', () => {
    assert.equal(addParticipant([], { name: '   ' }).ok, false);
    assert.equal(addParticipant([], { name: 'Ana', phone: '1234' }).ok, false);
    const ok = addParticipant([], { name: 'Ana', phone: '(11) 98765-4321' });
    assert.ok(ok.ok);
    assert.equal(ok.participant.phone, '11987654321');
    assert.equal(validatePhone(''), '');
  });

  test('cadastro em lote: um por linha, telefone opcional, ignora repetidos', () => {
    assert.deepEqual(parseBulk('Ana, 11987654321\n\n Bruno \nCarla - (21) 99876-5432\nJean-Luc'), [
      { name: 'Ana', phone: '11987654321' },
      { name: 'Bruno', phone: '' },
      { name: 'Carla', phone: '21998765432' },
      { name: 'Jean-Luc', phone: '' },
    ]);
    const first = addParticipant([], { name: 'Ana' }).participants;
    const res = addMany(first, 'ana\nBruno\nbruno\nCarla');
    assert.deepEqual(res.added.map((p) => p.name), ['Bruno', 'Carla']);
    assert.equal(res.skipped.length, 2);
    assert.equal(res.participants.length, 3);
  });

  test('remover participante limpa as restrições associadas', () => {
    const { participants } = addMany([], 'Ana\nBruno\nCarla\nDavi');
    const [a, b, c, d] = participants.map((p) => p.id);
    let restrictions = addRestriction([], participants, { from: a, to: b }).restrictions;
    restrictions = addRestriction(restrictions, participants, { from: c, to: d, mutual: false }).restrictions;
    const res = removeParticipant(participants, restrictions, a);
    assert.equal(res.participants.length, 3);
    assert.equal(res.restrictions.length, 1);
    assert.equal(res.restrictions[0].from, c);
  });

  test('restrições: validações, duplicatas e combinação em mútua', () => {
    const { participants } = addMany([], 'Ana\nBruno\nCarla');
    const [a, b] = participants.map((p) => p.id);
    assert.equal(addRestriction([], participants, { from: a, to: a }).ok, false);
    assert.equal(addRestriction([], participants, { from: a, to: '' }).ok, false);

    let res = addRestriction([], participants, { from: a, to: b, mutual: false });
    assert.ok(res.ok);
    let list = res.restrictions;
    assert.equal(addRestriction(list, participants, { from: a, to: b, mutual: false }).ok, false);

    res = addRestriction(list, participants, { from: b, to: a, mutual: false });
    assert.ok(res.ok);
    assert.equal(res.restrictions.length, 1);
    assert.equal(res.restrictions[0].mutual, true);
    list = res.restrictions;
    assert.equal(addRestriction(list, participants, { from: b, to: a, mutual: true }).ok, false);
    assert.equal(removeRestriction(list, list[0].id).length, 0);
  });
});

describe('WhatsApp', () => {
  test('normaliza números brasileiros', () => {
    assert.equal(normalizeWhatsAppNumber('(11) 98765-4321'), '5511987654321');
    assert.equal(normalizeWhatsAppNumber('1133334444'), '551133334444');
    assert.equal(normalizeWhatsAppNumber('5511987654321'), '5511987654321');
    assert.equal(normalizeWhatsAppNumber(''), '');
  });

  test('gera URL com e sem telefone', () => {
    assert.equal(buildWhatsAppUrl('11987654321', 'Oi & tchau'), 'https://wa.me/5511987654321?text=Oi%20%26%20tchau');
    assert.equal(buildWhatsAppUrl('', 'Olá'), 'https://wa.me/?text=Ol%C3%A1');
  });

  test('mensagem de Natal contém o link e os dados do evento', () => {
    const link = buildRevealLink('https://exemplo.netlify.app/#antigo', 'TOKEN_123');
    assert.equal(link, 'https://exemplo.netlify.app/#revelar=TOKEN_123');
    const msg = buildChristmasMessage({ name: 'João Silva', link, eventName: 'Natal da Família', date: '2026-12-24', budget: 'R$ 50' });
    assert.match(msg, /Olá, João!/);
    assert.match(msg, /Natal da Família/);
    assert.match(msg, /24\/12\/2026/);
    assert.match(msg, /R\$ 50/);
    assert.ok(msg.includes(link));
    const url = new URL(buildWhatsAppUrl('', msg));
    assert.equal(url.searchParams.get('text'), msg);
  });

  test('formatação de data e detecção de URL local', () => {
    assert.equal(formatDateBR('2026-12-24'), '24/12/2026');
    assert.equal(formatDateBR('24 de dezembro'), '24 de dezembro');
    assert.ok(isLocalUrl('http://localhost:8080/'));
    assert.ok(isLocalUrl('http://127.0.0.1:5500/index.html'));
    assert.ok(isLocalUrl('file:///Users/ana/amigo/index.html'));
    assert.equal(isLocalUrl('https://amigo.netlify.app/'), false);
  });

  test('normaliza URL pública colada pelo organizador', () => {
    assert.equal(normalizePublicUrl('meu-amigo.netlify.app'), 'https://meu-amigo.netlify.app/');
    assert.equal(normalizePublicUrl('https://user.github.io/amigo/#x'), 'https://user.github.io/amigo/');
    assert.equal(normalizePublicUrl('javascript:alert(1)'), null);
    assert.equal(normalizePublicUrl('não é url'), null);
    assert.equal(normalizePublicUrl(''), null);
  });
});

describe('armazenamento', () => {
  test('salva e carrega o estado', () => {
    const storage = fakeStorage();
    const state = createEmptyState();
    state.event.name = 'Natal da Família';
    state.participants = [{ id: 'a', name: 'Ana', phone: '' }, { id: 'b', name: 'Bia', phone: '11987654321' }];
    state.restrictions = [{ id: 'r', from: 'a', to: 'b', mutual: true }];
    state.draw = { id: 'd', createdAt: 'x', tokens: { a: 't1', b: 't2' }, sent: { a: true }, eventSnapshot: '' };
    assert.ok(saveState(state, storage));
    assert.deepEqual(loadState(storage), state);
  });

  test('dados corrompidos não quebram o app', () => {
    const storage = fakeStorage();
    storage.setItem(STORAGE_KEY, '{isso não é json');
    assert.deepEqual(loadState(storage), createEmptyState());
    assert.deepEqual(sanitizeState(null), createEmptyState());
  });

  test('sanitiza restrições órfãs e sorteios inconsistentes', () => {
    const s = sanitizeState({
      participants: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bia' }, { id: 'x' }],
      restrictions: [{ id: 'r1', from: 'a', to: 'z' }, { id: 'r2', from: 'a', to: 'b' }],
      draw: { tokens: { a: 't1' } },
    });
    assert.equal(s.participants.length, 2);
    assert.deepEqual(s.restrictions.map((r) => r.id), ['r2']);
    assert.equal(s.draw, null);
  });

  test('preserva o resumo da auditoria ao salvar e carregar', () => {
    const storage = fakeStorage();
    const state = createEmptyState();
    state.participants = [
      { id: 'a', name: 'Ana', phone: '' },
      { id: 'b', name: 'Bia', phone: '' },
      { id: 'c', name: 'Caio', phone: '' },
    ];
    state.draw = {
      id: 'abc123',
      createdAt: '2026-12-09T12:00:00.000Z',
      tokens: { a: 't1', b: 't2', c: 't3' },
      sent: {},
      eventSnapshot: '{}',
      audit: {
        passed: true,
        participants: 3,
        noSelfDraws: true,
        everyoneGivesAndReceives: true,
        restrictionsRespected: true,
        restrictionsChecked: 0,
        restrictionRules: 0,
        tokensVerified: 3,
      },
    };
    saveState(state, storage);
    assert.deepEqual(loadState(storage).draw.audit, state.draw.audit);
  });

  test('localStorage indisponível não lança erro', () => {
    const broken = {
      getItem() { throw new Error('bloqueado'); },
      setItem() { throw new Error('cheio'); },
      removeItem() { throw new Error('bloqueado'); },
    };
    assert.deepEqual(loadState(broken), createEmptyState());
    assert.equal(saveState(createEmptyState(), broken), false);
  });
});
