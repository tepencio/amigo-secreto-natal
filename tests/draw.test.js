import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  drawAssignments,
  checkFeasibility,
  expandRestrictions,
  isValidAssignment,
  auditAssignment,
  explainProblem,
  shuffle,
  DrawError,
} from '../src/draw.js';

/** PRNG determinístico (mulberry32) para testes reprodutíveis. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const people = (n) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe('drawAssignments — regras básicas', () => {
  test('ninguém tira a si mesmo (muitas rodadas, vários tamanhos)', () => {
    for (let n = 3; n <= 15; n++) {
      const ids = people(n);
      for (let round = 0; round < 50; round++) {
        const result = drawAssignments(ids);
        for (const id of ids) assert.notEqual(result[id], id, `${id} tirou a si mesmo`);
      }
    }
  });

  test('resultado é uma permutação completa (todos dão e todos recebem uma vez)', () => {
    for (let n = 3; n <= 30; n++) {
      const ids = people(n);
      const result = drawAssignments(ids, [], { random: seeded(n) });
      assert.deepEqual(Object.keys(result).sort(), [...ids].sort());
      assert.deepEqual(Object.values(result).sort(), [...ids].sort());
      assert.equal(new Set(Object.values(result)).size, n);
      assert.ok(isValidAssignment(ids, [], result));
    }
  });

  test('respeita restrições simples (direcionais)', () => {
    const ids = ['ana', 'bruno', 'carla', 'davi', 'eva'];
    const exclusions = [
      { from: 'ana', to: 'bruno' },
      { from: 'carla', to: 'davi' },
      { from: 'eva', to: 'ana' },
    ];
    for (let i = 0; i < 300; i++) {
      const r = drawAssignments(ids, exclusions);
      assert.notEqual(r.ana, 'bruno');
      assert.notEqual(r.carla, 'davi');
      assert.notEqual(r.eva, 'ana');
      assert.ok(isValidAssignment(ids, exclusions, r));
    }
  });

  test('restrição simples é direcional: o inverso continua permitido', () => {
    const ids = ['ana', 'bruno', 'carla', 'davi'];
    const exclusions = [{ from: 'ana', to: 'bruno' }];
    let brunoTirouAna = false;
    for (let i = 0; i < 500 && !brunoTirouAna; i++) {
      if (drawAssignments(ids, exclusions).bruno === 'ana') brunoTirouAna = true;
    }
    assert.ok(brunoTirouAna, 'Bruno deveria poder tirar Ana');
  });

  test('respeita restrições mútuas (casais)', () => {
    const ids = ['ana', 'bruno', 'carla', 'davi', 'eva', 'fabio'];
    const restrictions = [
      { from: 'ana', to: 'bruno', mutual: true },
      { from: 'carla', to: 'davi', mutual: true },
      { from: 'eva', to: 'fabio', mutual: true },
    ];
    const exclusions = expandRestrictions(restrictions);
    assert.equal(exclusions.length, 6);
    for (let i = 0; i < 300; i++) {
      const r = drawAssignments(ids, exclusions);
      assert.notEqual(r.ana, 'bruno');
      assert.notEqual(r.bruno, 'ana');
      assert.notEqual(r.carla, 'davi');
      assert.notEqual(r.davi, 'carla');
      assert.notEqual(r.eva, 'fabio');
      assert.notEqual(r.fabio, 'eva');
      assert.ok(isValidAssignment(ids, exclusions, r));
    }
  });

  test('restrições pesadas mas possíveis ainda encontram solução', () => {
    // Cada pessoa só pode tirar a próxima do círculo: solução única.
    const ids = people(8);
    const exclusions = [];
    ids.forEach((from, i) => {
      ids.forEach((to, j) => {
        if (from !== to && j !== (i + 1) % ids.length) exclusions.push({ from, to });
      });
    });
    const r = drawAssignments(ids, exclusions, { random: seeded(42) });
    ids.forEach((id, i) => assert.equal(r[id], ids[(i + 1) % ids.length]));
  });

  test('grupo grande com muitos casais é resolvido rapidamente', () => {
    const ids = people(80);
    const restrictions = [];
    for (let i = 0; i < ids.length; i += 2) restrictions.push({ from: ids[i], to: ids[i + 1], mutual: true });
    const exclusions = expandRestrictions(restrictions);
    const start = Date.now();
    const r = drawAssignments(ids, exclusions);
    assert.ok(isValidAssignment(ids, exclusions, r));
    assert.ok(Date.now() - start < 2000, 'deveria levar menos de 2s');
  });
});

describe('drawAssignments — casos impossíveis', () => {
  test('menos de 3 participantes', () => {
    for (const ids of [[], ['a'], ['a', 'b']]) {
      assert.throws(() => drawAssignments(ids), (err) => err instanceof DrawError && err.code === 'too-few');
    }
  });

  test('alguém que não pode tirar ninguém', () => {
    const ids = ['a', 'b', 'c'];
    const exclusions = [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }];
    const check = checkFeasibility(ids, exclusions);
    assert.equal(check.ok, false);
    assert.equal(check.code, 'giver-blocked');
    assert.equal(check.id, 'a');
    assert.throws(() => drawAssignments(ids, exclusions), { name: 'DrawError', code: 'giver-blocked' });
  });

  test('alguém que ninguém pode tirar', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const exclusions = [{ from: 'b', to: 'a' }, { from: 'c', to: 'a' }, { from: 'd', to: 'a' }];
    const check = checkFeasibility(ids, exclusions);
    assert.equal(check.code, 'receiver-blocked');
    assert.equal(check.id, 'a');
  });

  test('3 pessoas com um casal: impossível (ambos só poderiam tirar a terceira)', () => {
    const ids = ['ana', 'bruno', 'carla'];
    const exclusions = expandRestrictions([{ from: 'ana', to: 'bruno', mutual: true }]);
    const check = checkFeasibility(ids, exclusions);
    assert.equal(check.ok, false);
    assert.equal(check.code, 'impossible');
    assert.throws(() => drawAssignments(ids, exclusions), { code: 'impossible' });
  });

  test('impossível por Hall (grupo fechado sem destinos suficientes)', () => {
    // a, b e c só podem tirar d ou e: 3 pessoas para 2 destinos.
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const exclusions = [];
    for (const g of ['a', 'b', 'c']) for (const r of ['a', 'b', 'c']) if (g !== r) exclusions.push({ from: g, to: r });
    const check = checkFeasibility(ids, exclusions);
    assert.equal(check.code, 'impossible');
  });

  test('mensagens de erro são amigáveis e em português', () => {
    const names = { a: 'Ana', b: 'Bruno' };
    assert.match(explainProblem({ code: 'too-few', count: 2 }), /pelo menos 3 participantes/);
    assert.match(explainProblem({ code: 'giver-blocked', id: 'a' }, (id) => names[id]), /Ana não pode tirar ninguém/);
    assert.match(explainProblem({ code: 'receiver-blocked', id: 'b' }, (id) => names[id]), /ninguém pode tirar Bruno/);
    assert.match(explainProblem({ code: 'impossible' }), /impossível/);
  });

  test('restrições com ids desconhecidos ou auto-referentes são ignoradas', () => {
    const ids = ['a', 'b', 'c'];
    const r = drawAssignments(ids, [{ from: 'x', to: 'a' }, { from: 'a', to: 'a' }]);
    assert.ok(isValidAssignment(ids, [], r));
  });
});

describe('drawAssignments — aleatoriedade', () => {
  test('todas as 9 combinações possíveis de 4 pessoas aparecem com frequência razoável', () => {
    const ids = people(4);
    const counts = new Map();
    const runs = 4000;
    for (let i = 0; i < runs; i++) {
      const r = drawAssignments(ids);
      const key = ids.map((id) => r[id]).join(',');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    assert.equal(counts.size, 9, 'existem exatamente 9 desarranjos de 4 elementos');
    for (const [key, count] of counts) {
      assert.ok(count / runs > 0.04, `combinação ${key} apareceu pouco (${count})`);
    }
  });

  test('sorteios sucessivos produzem resultados diferentes', () => {
    const ids = people(10);
    const seen = new Set();
    for (let i = 0; i < 30; i++) seen.add(JSON.stringify(drawAssignments(ids)));
    assert.ok(seen.size > 20);
  });

  test('com a mesma semente o resultado é reprodutível', () => {
    const ids = people(12);
    assert.deepEqual(
      drawAssignments(ids, [], { random: seeded(7) }),
      drawAssignments(ids, [], { random: seeded(7) }),
    );
  });

  test('shuffle não altera o array original e mantém os elementos', () => {
    const arr = [1, 2, 3, 4, 5];
    const out = shuffle(arr, seeded(1));
    assert.deepEqual(arr, [1, 2, 3, 4, 5]);
    assert.deepEqual([...out].sort(), arr);
  });
});

describe('isValidAssignment e auditAssignment', () => {
  test('rejeita resultados inválidos', () => {
    const ids = ['a', 'b', 'c'];
    assert.equal(isValidAssignment(ids, [], { a: 'a', b: 'c', c: 'b' }), false); // auto-sorteio
    assert.equal(isValidAssignment(ids, [], { a: 'b', b: 'b', c: 'a' }), false); // repetido
    assert.equal(isValidAssignment(ids, [], { a: 'b', b: 'c' }), false); // incompleto
    assert.equal(isValidAssignment(ids, [{ from: 'a', to: 'b' }], { a: 'b', b: 'c', c: 'a' }), false);
    assert.equal(isValidAssignment(ids, [], { a: 'b', b: 'c', c: 'a' }), true);
  });

  test('auditAssignment retorna resumo numérico sem expor os pares', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const restrictions = [{ from: 'a', to: 'b', mutual: true }];
    const exclusions = expandRestrictions(restrictions);
    const result = drawAssignments(ids, exclusions, { random: seeded(42) });
    const audit = auditAssignment(ids, exclusions, result, { ruleCount: restrictions.length });

    assert.deepEqual(audit, {
      passed: true,
      participants: 4,
      noSelfDraws: true,
      everyoneGivesAndReceives: true,
      restrictionsRespected: true,
      restrictionsChecked: 2,
      restrictionRules: 1,
    });
  });

  test('auditAssignment identifica exatamente qual regra falhou', () => {
    const ids = ['a', 'b', 'c'];
    const selfFail = auditAssignment(ids, [], { a: 'a', b: 'c', c: 'b' });
    assert.equal(selfFail.passed, false);
    assert.equal(selfFail.noSelfDraws, false);

    const ruleFail = auditAssignment(ids, [{ from: 'a', to: 'b' }], { a: 'b', b: 'c', c: 'a' });
    assert.equal(ruleFail.passed, false);
    assert.equal(ruleFail.restrictionsRespected, false);
    assert.equal(ruleFail.noSelfDraws, true);
    assert.equal(ruleFail.everyoneGivesAndReceives, true);
  });
});
