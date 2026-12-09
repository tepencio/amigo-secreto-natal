/**
 * Mensagens de Natal, links de revelação e URLs do WhatsApp.
 */

/** Mantém apenas dígitos. */
export function onlyDigits(value) {
  return String(value ?? '').replace(/\D+/g, '');
}

/**
 * Normaliza um telefone para o formato do wa.me (código do país + DDD + número).
 * Números brasileiros com 10 ou 11 dígitos (DDD + número) recebem o prefixo 55.
 * Números com 12 ou 13 dígitos são considerados já com código do país.
 */
export function normalizeWhatsAppNumber(phone) {
  const digits = onlyDigits(phone).replace(/^0+/, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

/** "2026-12-24" -> "24/12/2026"; qualquer outro texto é devolvido como veio. */
export function formatDateBR(value) {
  const str = String(value ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return str;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Monta o link de revelação: <base>#revelar=<token>. */
export function buildRevealLink(baseUrl, token) {
  const base = String(baseUrl ?? '').split('#')[0];
  return `${base}#revelar=${token}`;
}

/** Retorna true se a URL só funciona neste computador. */
export function isLocalUrl(href) {
  try {
    const url = new URL(href);
    if (url.protocol === 'file:') return true;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    return (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      /^127\./.test(host)
    );
  } catch {
    return true;
  }
}

/**
 * Valida/normaliza a URL pública colada pelo organizador.
 * Aceita "meu-site.netlify.app" (acrescenta https://). Retorna null se inválida.
 */
export function normalizePublicUrl(input) {
  let str = String(input ?? '').trim();
  if (!str) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(str)) str = `https://${str}`;
  try {
    const url = new URL(str);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Mensagem carinhosa de Natal com o link secreto.
 * @param {{name: string, link: string, eventName?: string, date?: string, budget?: string}} data
 */
export function buildChristmasMessage({ name, link, eventName = '', date = '', budget = '' }) {
  const first = String(name ?? '').trim().split(/\s+/)[0] || 'amigo(a)';
  const lines = [];
  lines.push(`🎄 Olá, ${first}! 🎅`);
  lines.push('');
  lines.push(
    eventName
      ? `O sorteio do Amigo Secreto *${eventName}* já foi feito! 🎁`
      : 'O sorteio do nosso Amigo Secreto de Natal já foi feito! 🎁',
  );
  const dateText = formatDateBR(date);
  if (dateText) lines.push(`📅 Encontro: ${dateText}`);
  if (budget) lines.push(`💰 Valor sugerido: ${budget}`);
  lines.push('');
  lines.push('Toque no link abaixo para descobrir, em segredo, quem você tirou:');
  lines.push(`👉 ${link}`);
  lines.push('');
  lines.push('🤫 Esse link é só seu, não compartilhe! Feliz Natal! ✨');
  return lines.join('\n');
}

/** URL do WhatsApp (com ou sem número de destino). */
export function buildWhatsAppUrl(phone, text) {
  const number = normalizeWhatsAppNumber(phone);
  const query = `text=${encodeURIComponent(text)}`;
  return number ? `https://wa.me/${number}?${query}` : `https://wa.me/?${query}`;
}
