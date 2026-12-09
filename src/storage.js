/**
 * Persistência segura no localStorage, com validação do formato salvo e
 * fallback em memória quando o localStorage não estiver disponível
 * (modo privado, cookies bloqueados, Node.js...).
 */

export const STORAGE_KEY = 'amigo-secreto-natal:v1';

export function createEmptyState() {
  return {
    version: 1,
    event: { name: '', date: '', budget: '', message: '' },
    participants: [],
    restrictions: [],
    draw: null,
    publicUrl: '',
  };
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

let fallback = null;

/** Retorna o localStorage se funcional; caso contrário, um armazenamento em memória. */
export function getStorage() {
  try {
    const ls = globalThis.localStorage;
    if (ls) {
      const probe = '__amigo_secreto_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    /* indisponível */
  }
  fallback ??= memoryStorage();
  return fallback;
}

const str = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Valida e normaliza qualquer objeto vindo do armazenamento. */
export function sanitizeState(raw) {
  const state = createEmptyState();
  if (!raw || typeof raw !== 'object') return state;

  const ev = raw.event && typeof raw.event === 'object' ? raw.event : {};
  state.event = {
    name: str(ev.name, 120),
    date: str(ev.date, 60),
    budget: str(ev.budget, 60),
    message: str(ev.message, 1000),
  };

  const seen = new Set();
  if (Array.isArray(raw.participants)) {
    for (const p of raw.participants) {
      if (!p || typeof p.id !== 'string' || !p.id || typeof p.name !== 'string' || !p.name.trim()) continue;
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      state.participants.push({ id: p.id, name: str(p.name, 60), phone: str(p.phone, 20).replace(/\D+/g, '') });
    }
  }

  if (Array.isArray(raw.restrictions)) {
    for (const r of raw.restrictions) {
      if (!r || typeof r.id !== 'string') continue;
      if (!seen.has(r.from) || !seen.has(r.to) || r.from === r.to) continue;
      state.restrictions.push({ id: r.id, from: r.from, to: r.to, mutual: Boolean(r.mutual) });
    }
  }

  const d = raw.draw;
  if (d && typeof d === 'object' && d.tokens && typeof d.tokens === 'object') {
    const ids = state.participants.map((p) => p.id);
    const tokenIds = Object.keys(d.tokens);
    const sameParticipants =
      ids.length > 0 &&
      tokenIds.length === ids.length &&
      ids.every((id) => typeof d.tokens[id] === 'string' && d.tokens[id]);
    if (sameParticipants) {
      const sent = {};
      if (d.sent && typeof d.sent === 'object') {
        for (const id of ids) if (d.sent[id]) sent[id] = true;
      }
      const rawAudit = d.audit && typeof d.audit === 'object' ? d.audit : null;
      const nonNegInt = (v, fallbackVal = 0) => (Number.isInteger(v) && v >= 0 ? v : fallbackVal);
      const audit = rawAudit
        ? {
            passed: Boolean(rawAudit.passed),
            participants: nonNegInt(rawAudit.participants, ids.length),
            noSelfDraws: Boolean(rawAudit.noSelfDraws),
            everyoneGivesAndReceives: Boolean(rawAudit.everyoneGivesAndReceives),
            restrictionsRespected: Boolean(rawAudit.restrictionsRespected),
            restrictionsChecked: nonNegInt(rawAudit.restrictionsChecked, 0),
            restrictionRules: nonNegInt(rawAudit.restrictionRules, 0),
            tokensVerified: nonNegInt(rawAudit.tokensVerified, 0),
          }
        : null;
      state.draw = {
        id: str(d.id, 40),
        createdAt: str(d.createdAt, 40),
        tokens: Object.fromEntries(ids.map((id) => [id, d.tokens[id]])),
        sent,
        eventSnapshot: str(d.eventSnapshot, 2000),
      };
      if (audit) state.draw.audit = audit;
    }
  }

  state.publicUrl = str(raw.publicUrl, 500);
  return state;
}

export function loadState(storage = getStorage()) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return createEmptyState();
  }
}

export function saveState(state, storage = getStorage()) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState(storage = getStorage()) {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    /* ignora */
  }
}
