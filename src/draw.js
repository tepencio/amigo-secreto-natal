/**
 * Algoritmo de sorteio do Amigo Secreto.
 *
 * - Ninguém tira a si mesmo.
 * - Respeita todas as restrições ("Fulano não pode tirar Ciclano").
 * - Backtracking aleatorizado com heurística MRV (quem tem menos opções escolhe
 *   primeiro) e poda por emparelhamento bipartido: um candidato só é aceito se
 *   os participantes restantes ainda puderem ser todos atendidos. Assim o
 *   algoritmo nunca entra em becos sem saída exponenciais e termina rápido
 *   mesmo com muitas restrições.
 * - Detecta casos impossíveis antes de sortear e devolve um motivo legível.
 */

export const MIN_PARTICIPANTS = 3;

export class DrawError extends Error {
  /**
   * @param {'too-few'|'duplicate-id'|'giver-blocked'|'receiver-blocked'|'impossible'} code
   * @param {string} message
   * @param {{id?: string, count?: number}} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'DrawError';
    this.code = code;
    this.details = details;
  }
}

/** Embaralhamento Fisher–Yates (não altera o array original). */
export function shuffle(items, random = Math.random) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Converte as restrições da interface ({from, to, mutual}) em pares
 * direcionados {from, to}. Restrições mútuas viram duas regras.
 */
export function expandRestrictions(restrictions = []) {
  const out = [];
  for (const r of restrictions) {
    if (!r || r.from == null || r.to == null || r.from === r.to) continue;
    out.push({ from: r.from, to: r.to });
    if (r.mutual) out.push({ from: r.to, to: r.from });
  }
  return out;
}

/** Monta, para cada participante, a lista de quem ele PODE tirar. */
export function buildAllowed(ids, exclusions = []) {
  const idSet = new Set(ids);
  const forbidden = new Map(ids.map((id) => [id, new Set([id])]));
  for (const ex of exclusions) {
    if (!ex || !idSet.has(ex.from) || !idSet.has(ex.to)) continue;
    forbidden.get(ex.from).add(ex.to);
  }
  const allowed = new Map();
  for (const id of ids) {
    allowed.set(id, ids.filter((other) => !forbidden.get(id).has(other)));
  }
  return allowed;
}

/**
 * Verifica (algoritmo de Kuhn) se existe um emparelhamento perfeito entre
 * `givers` e os destinatários ainda livres (não presentes em `used`).
 */
function hasPerfectMatching(givers, allowed, used) {
  const matchOfReceiver = new Map();

  const augment = (giver, seen) => {
    for (const r of allowed.get(giver)) {
      if (used.has(r) || seen.has(r)) continue;
      seen.add(r);
      const current = matchOfReceiver.get(r);
      if (current === undefined || augment(current, seen)) {
        matchOfReceiver.set(r, giver);
        return true;
      }
    }
    return false;
  };

  for (const g of givers) {
    if (!augment(g, new Set())) return false;
  }
  return true;
}

/**
 * Checa se o sorteio é possível. Retorna `{ ok: true }` ou
 * `{ ok: false, code, id?, count? }`.
 */
export function checkFeasibility(ids, exclusions = []) {
  if (!Array.isArray(ids) || ids.length < MIN_PARTICIPANTS) {
    return { ok: false, code: 'too-few', count: Array.isArray(ids) ? ids.length : 0 };
  }
  if (new Set(ids).size !== ids.length) {
    return { ok: false, code: 'duplicate-id' };
  }
  const allowed = buildAllowed(ids, exclusions);

  for (const id of ids) {
    if (allowed.get(id).length === 0) return { ok: false, code: 'giver-blocked', id };
  }
  for (const id of ids) {
    const someoneCan = ids.some((g) => allowed.get(g).includes(id));
    if (!someoneCan) return { ok: false, code: 'receiver-blocked', id };
  }
  if (!hasPerfectMatching(ids, allowed, new Set())) {
    return { ok: false, code: 'impossible' };
  }
  return { ok: true };
}

/** Mensagem amigável (pt-BR) para um resultado de checkFeasibility/DrawError. */
export function explainProblem(problem, nameOf = (id) => String(id)) {
  switch (problem.code) {
    case 'too-few': {
      const n = problem.count ?? problem.details?.count ?? 0;
      return `Adicione pelo menos ${MIN_PARTICIPANTS} participantes para realizar o sorteio (agora ${n === 1 ? 'há 1 participante' : `há ${n} participantes`}).`;
    }
    case 'duplicate-id':
      return 'Há participantes repetidos na lista. Remova as duplicatas e tente novamente.';
    case 'giver-blocked': {
      const name = nameOf(problem.id ?? problem.details?.id);
      return `Com as restrições atuais, ${name} não pode tirar ninguém. Remova alguma restrição de ${name} ou adicione mais participantes.`;
    }
    case 'receiver-blocked': {
      const name = nameOf(problem.id ?? problem.details?.id);
      return `Com as restrições atuais, ninguém pode tirar ${name}. Remova alguma restrição envolvendo ${name} ou adicione mais participantes.`;
    }
    case 'impossible':
    default:
      return 'As restrições atuais tornam o sorteio impossível: não existe nenhuma combinação em que todos tirem alguém permitido. Remova algumas restrições ou adicione mais participantes.';
  }
}

/**
 * Realiza o sorteio.
 * @param {string[]} ids identificadores únicos dos participantes
 * @param {{from: string, to: string}[]} exclusions pares proibidos (direcionados)
 * @param {{random?: () => number}} [options]
 * @returns {Record<string, string>} mapa quemDá -> quemRecebe
 * @throws {DrawError} se o sorteio for impossível
 */
export function drawAssignments(ids, exclusions = [], { random = Math.random } = {}) {
  const feasibility = checkFeasibility(ids, exclusions);
  if (!feasibility.ok) {
    throw new DrawError(feasibility.code, explainProblem(feasibility), {
      id: feasibility.id,
      count: feasibility.count,
    });
  }

  const allowed = buildAllowed(ids, exclusions);
  const used = new Set();
  const result = {};

  const solve = (remaining) => {
    if (remaining.length === 0) return true;

    // MRV: escolhe quem tem menos opções livres (empates resolvidos ao acaso).
    let best = null;
    let bestCount = Infinity;
    for (const g of shuffle(remaining, random)) {
      const count = allowed.get(g).reduce((n, r) => (used.has(r) ? n : n + 1), 0);
      if (count < bestCount) {
        best = g;
        bestCount = count;
      }
    }
    if (bestCount === 0) return false;

    const rest = remaining.filter((g) => g !== best);
    const options = shuffle(allowed.get(best).filter((r) => !used.has(r)), random);

    for (const r of options) {
      used.add(r);
      result[best] = r;
      if (hasPerfectMatching(rest, allowed, used) && solve(rest)) return true;
      used.delete(r);
      delete result[best];
    }
    return false;
  };

  if (!solve(ids.slice())) {
    // Não deveria acontecer (a viabilidade já foi checada), mas por segurança:
    throw new DrawError('impossible', explainProblem({ code: 'impossible' }));
  }
  return result;
}

/** Confere se um resultado é uma permutação válida que respeita as regras. */
export function isValidAssignment(ids, exclusions, assignment) {
  return auditAssignment(ids, exclusions, assignment).passed;
}

/**
 * Audita um resultado de sorteio sem expor quem tirou quem.
 * Retorna contadores e verificações booleanas para exibir ao organizador.
 */
export function auditAssignment(ids, exclusions = [], assignment, { ruleCount } = {}) {
  const validIds = Array.isArray(ids) ? ids : [];
  const idSet = new Set(validIds);

  const uniqueExclusions = new Set();
  for (const ex of exclusions || []) {
    if (!ex || !idSet.has(ex.from) || !idSet.has(ex.to) || ex.from === ex.to) continue;
    uniqueExclusions.add(`${ex.from}\0${ex.to}`);
  }

  const hasObject = Boolean(assignment && typeof assignment === 'object');
  const keys = hasObject ? Object.keys(assignment) : [];
  const exactKeys = keys.length === validIds.length && validIds.every((id) => Object.prototype.hasOwnProperty.call(assignment, id));

  let noSelfDraws = validIds.length > 0 && exactKeys;
  let restrictionsRespected = exactKeys;
  const receivers = new Set();
  let validTargets = exactKeys;

  if (exactKeys) {
    for (const g of validIds) {
      const r = assignment[g];
      if (!idSet.has(r)) validTargets = false;
      if (r === g) noSelfDraws = false;
      if (uniqueExclusions.has(`${g}\0${r}`)) restrictionsRespected = false;
      receivers.add(r);
    }
  }

  const everyoneGivesAndReceives = validIds.length > 0 && validTargets && receivers.size === validIds.length;
  const passed = noSelfDraws && everyoneGivesAndReceives && restrictionsRespected;

  return {
    passed,
    participants: validIds.length,
    noSelfDraws,
    everyoneGivesAndReceives,
    restrictionsRespected,
    restrictionsChecked: uniqueExclusions.size,
    restrictionRules: typeof ruleCount === 'number' && ruleCount >= 0 ? ruleCount : uniqueExclusions.size,
  };
}
