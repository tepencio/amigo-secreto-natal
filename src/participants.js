/**
 * Regras puras de participantes e restrições (sem DOM), usadas pela interface
 * e pelos testes.
 */
import { randomId } from './crypto.js';
import { onlyDigits } from './whatsapp.js';

export const MAX_NAME_LENGTH = 60;

/** Nome "bonito": sem espaços extras. */
export function cleanName(name) {
  return String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

/** Chave de comparação: ignora maiúsculas/minúsculas e espaços extras. */
export function nameKey(name) {
  return cleanName(name).toLocaleLowerCase('pt-BR');
}

/** Telefone: só dígitos. Vazio é permitido. */
export function cleanPhone(phone) {
  return onlyDigits(phone);
}

/** Retorna mensagem de erro ou '' se o telefone for válido (ou vazio). */
export function validatePhone(phone) {
  const digits = cleanPhone(phone);
  if (!digits) return '';
  if (digits.length < 10 || digits.length > 13) {
    return 'Informe o WhatsApp com DDD, somente números (ex.: 11987654321).';
  }
  return '';
}

/**
 * Adiciona um participante.
 * @returns {{ok: true, participants: object[], participant: object} | {ok: false, error: string}}
 */
export function addParticipant(participants, { name, phone = '' }) {
  const clean = cleanName(name);
  if (!clean) return { ok: false, error: 'Informe o nome do participante.' };
  const key = nameKey(clean);
  if (participants.some((p) => nameKey(p.name) === key)) {
    return { ok: false, error: `"${clean}" já está na lista.` };
  }
  const phoneError = validatePhone(phone);
  if (phoneError) return { ok: false, error: phoneError };
  const participant = { id: randomId(), name: clean, phone: cleanPhone(phone) };
  return { ok: true, participants: [...participants, participant], participant };
}

/**
 * Lê vários participantes (um por linha). Aceita opcionalmente o telefone
 * depois de vírgula, ponto e vírgula, tab ou hífen: "Ana, 11987654321".
 */
export function parseBulk(text) {
  const out = [];
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = /^(.*?)[\s]*[,;\t|–—-][\s]*([+()\d\s.-]{8,})$/.exec(line);
    if (m && onlyDigits(m[2]).length >= 10) {
      out.push({ name: m[1], phone: onlyDigits(m[2]) });
    } else {
      out.push({ name: line, phone: '' });
    }
  }
  return out;
}

/**
 * Adiciona vários participantes de uma vez.
 * @returns {{participants: object[], added: object[], skipped: {name: string, reason: string}[]}}
 */
export function addMany(participants, text) {
  let list = participants;
  const added = [];
  const skipped = [];
  for (const entry of parseBulk(text)) {
    const res = addParticipant(list, entry);
    if (res.ok) {
      list = res.participants;
      added.push(res.participant);
    } else {
      skipped.push({ name: cleanName(entry.name), reason: res.error });
    }
  }
  return { participants: list, added, skipped };
}

/** Remove um participante e todas as restrições ligadas a ele. */
export function removeParticipant(participants, restrictions, id) {
  return {
    participants: participants.filter((p) => p.id !== id),
    restrictions: restrictions.filter((r) => r.from !== id && r.to !== id),
  };
}

/**
 * Adiciona uma restrição. Combina com uma existente quando fizer sentido
 * (ex.: "A não tira B" + "B não tira A" vira uma restrição mútua).
 */
export function addRestriction(restrictions, participants, { from, to, mutual = true }) {
  const ids = new Set(participants.map((p) => p.id));
  if (!from || !to) return { ok: false, error: 'Escolha as duas pessoas da restrição.' };
  if (!ids.has(from) || !ids.has(to)) return { ok: false, error: 'Participante não encontrado.' };
  if (from === to) {
    return { ok: false, error: 'Escolha duas pessoas diferentes (ninguém tira a si mesmo, isso já é garantido).' };
  }

  const existing = restrictions.find(
    (r) => (r.from === from && r.to === to) || (r.from === to && r.to === from),
  );
  if (existing) {
    const sameDirection = existing.from === from && existing.to === to;
    if (existing.mutual || (!mutual && sameDirection)) {
      return { ok: false, error: 'Essa restrição já existe.' };
    }
    const upgraded = { ...existing, mutual: true };
    return {
      ok: true,
      restrictions: restrictions.map((r) => (r === existing ? upgraded : r)),
      restriction: upgraded,
    };
  }

  const restriction = { id: randomId(), from, to, mutual: Boolean(mutual) };
  return { ok: true, restrictions: [...restrictions, restriction], restriction };
}

export function removeRestriction(restrictions, id) {
  return restrictions.filter((r) => r.id !== id);
}
