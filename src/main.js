/**
 * Interface do Amigo Secreto de Natal: modo organizador e modo revelação.
 */
import { drawAssignments, expandRestrictions, checkFeasibility, explainProblem, auditAssignment, DrawError } from './draw.js';
import { createRevealToken, readRevealToken, randomId } from './crypto.js';
import {
  buildChristmasMessage,
  buildRevealLink,
  buildWhatsAppUrl,
  formatDateBR,
  isLocalUrl,
  normalizePublicUrl,
} from './whatsapp.js';
import { loadState, saveState, clearState, createEmptyState } from './storage.js';
import {
  addParticipant,
  addMany,
  removeParticipant,
  addRestriction,
  removeRestriction,
  cleanPhone,
} from './participants.js';
import { startSnow } from './snow.js';

window.__amigoSecretoStarted = true;

const $ = (sel) => document.querySelector(sel);
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Pequeno criador de elementos (sempre com textContent — sem risco de XSS). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function icon(id, cls = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}

let toastTimer = 0;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2600);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* tenta o método antigo abaixo */
  }
  const ta = h('textarea', { readonly: true, style: 'position:fixed;top:-1000px;opacity:0' });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/* ================================================================== */
/* MODO ORGANIZADOR                                                    */
/* ================================================================== */

let state = loadState();
let saveTimer = 0;

function persist({ immediate = false } = {}) {
  clearTimeout(saveTimer);
  if (immediate) saveState(state);
  else saveTimer = setTimeout(() => saveState(state), 250);
}

const nameOf = (id) => state.participants.find((p) => p.id === id)?.name ?? '?';
const eventSnapshot = () => JSON.stringify(state.event);

function currentBaseUrl() {
  const { protocol, origin, pathname } = window.location;
  if (protocol === 'file:' || origin === 'null') return `${protocol}//${pathname}`;
  return origin + pathname;
}

function isRunningLocally() {
  return isLocalUrl(window.location.href);
}

function linkBaseUrl() {
  if (isRunningLocally() && state.publicUrl) return state.publicUrl;
  return currentBaseUrl();
}

function linkFor(id) {
  return buildRevealLink(linkBaseUrl(), state.draw.tokens[id]);
}

/* ---------- Evento ---------- */

function initEventForm() {
  const form = $('#event-form');
  for (const key of ['name', 'date', 'budget', 'message']) {
    const input = form.elements.namedItem(key);
    input.value = state.event[key] || '';
    input.addEventListener('input', () => {
      state.event[key] = input.value;
      persist();
      renderEventWarning();
    });
  }
  form.addEventListener('submit', (e) => e.preventDefault());
}

function renderEventWarning() {
  $('#event-changed-warning').hidden = !(state.draw && state.draw.eventSnapshot && state.draw.eventSnapshot !== eventSnapshot());
}

/* ---------- Participantes ---------- */

function initParticipants() {
  const form = $('#participant-form');
  const nameInput = $('#participant-name');
  const phoneInput = $('#participant-phone');
  const error = $('#participant-error');

  phoneInput.addEventListener('input', () => {
    const digits = cleanPhone(phoneInput.value);
    if (digits !== phoneInput.value) phoneInput.value = digits;
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.draw) return;
    const res = addParticipant(state.participants, { name: nameInput.value, phone: phoneInput.value });
    if (!res.ok) {
      error.textContent = res.error;
      nameInput.setAttribute('aria-invalid', 'true');
      nameInput.focus();
      return;
    }
    error.textContent = '';
    nameInput.removeAttribute('aria-invalid');
    state.participants = res.participants;
    nameInput.value = '';
    phoneInput.value = '';
    nameInput.focus();
    persist({ immediate: true });
    renderAll();
    toast(`${res.participant.name} entrou na brincadeira! 🎄`);
  });

  $('#bulk-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.draw) return;
    const textarea = $('#bulk-text');
    const res = addMany(state.participants, textarea.value);
    state.participants = res.participants;
    const parts = [];
    if (res.added.length) parts.push(`${res.added.length} adicionado(s).`);
    if (res.skipped.length) {
      parts.push(`Ignorados: ${res.skipped.map((s) => `${s.name || '(vazio)'} — ${s.reason}`).join(' · ')}`);
    }
    if (!parts.length) parts.push('Nenhum nome encontrado. Escreva um nome por linha.');
    $('#bulk-result').textContent = parts.join(' ');
    if (res.added.length) {
      textarea.value = res.skipped.length ? res.skipped.map((s) => s.name).join('\n') : '';
      persist({ immediate: true });
      renderAll();
    }
  });

  $('#unlock-btn').addEventListener('click', () => {
    if (!confirm('Descartar o sorteio atual para editar participantes e restrições?\n\nOs links já enviados deixarão de valer para este grupo.')) return;
    state.draw = null;
    persist({ immediate: true });
    renderAll();
    toast('Sorteio descartado. Agora você pode editar a lista.');
  });
}

function renderParticipants() {
  const list = $('#participant-list');
  const locked = Boolean(state.draw);
  list.replaceChildren(
    ...state.participants.map((p) =>
      h(
        'li',
        { class: 'person' },
        h('span', { class: 'person__avatar', 'aria-hidden': 'true' }, p.name.charAt(0).toUpperCase()),
        h(
          'span',
          { class: 'person__info' },
          h('span', { class: 'person__name' }, p.name),
          h('span', { class: 'person__phone' }, p.phone ? `📱 ${p.phone}` : 'sem WhatsApp'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn',
            'aria-label': `Remover ${p.name}`,
            title: `Remover ${p.name}`,
            disabled: locked,
            onclick: () => {
              const res = removeParticipant(state.participants, state.restrictions, p.id);
              state.participants = res.participants;
              state.restrictions = res.restrictions;
              persist({ immediate: true });
              renderAll();
              toast(`${p.name} foi removido(a).`);
            },
          },
          icon('i-trash'),
        ),
      ),
    ),
  );
  const n = state.participants.length;
  $('#participant-count').textContent = String(n);
  $('#participant-count').setAttribute('aria-label', `${n} participante${n === 1 ? '' : 's'}`);
  $('#participants-empty').hidden = n > 0;
  $('#participants-fieldset').disabled = locked;
  $('#lock-notice').hidden = !locked;
}

/* ---------- Restrições ---------- */

function initRestrictions() {
  $('#restriction-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.draw) return;
    const error = $('#restriction-error');
    const res = addRestriction(state.restrictions, state.participants, {
      from: $('#restriction-from').value,
      to: $('#restriction-to').value,
      mutual: $('#restriction-mutual').checked,
    });
    if (!res.ok) {
      error.textContent = res.error;
      return;
    }
    error.textContent = '';
    state.restrictions = res.restrictions;
    persist({ immediate: true });
    renderAll();
    toast('Restrição adicionada.');
  });
}

function renderRestrictions() {
  const fromSel = $('#restriction-from');
  const toSel = $('#restriction-to');
  const prevFrom = fromSel.value;
  const prevTo = toSel.value;
  const options = (placeholder) => [
    h('option', { value: '' }, placeholder),
    ...state.participants.map((p) => h('option', { value: p.id }, p.name)),
  ];
  fromSel.replaceChildren(...options('Escolha…'));
  toSel.replaceChildren(...options('Escolha…'));
  if (state.participants.some((p) => p.id === prevFrom)) fromSel.value = prevFrom;
  if (state.participants.some((p) => p.id === prevTo)) toSel.value = prevTo;

  const locked = Boolean(state.draw);
  $('#restrictions-fieldset').disabled = locked || state.participants.length < 2;

  $('#restriction-list').replaceChildren(
    ...state.restrictions.map((r) =>
      h(
        'li',
        { class: 'rule' },
        h(
          'span',
          { class: 'rule__text' },
          r.mutual
            ? [h('strong', {}, nameOf(r.from)), ' e ', h('strong', {}, nameOf(r.to)), ' não se tiram ', h('span', { class: 'tag' }, 'mútua')]
            : [h('strong', {}, nameOf(r.from)), ' não pode tirar ', h('strong', {}, nameOf(r.to))],
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn',
            disabled: locked,
            'aria-label': `Remover restrição entre ${nameOf(r.from)} e ${nameOf(r.to)}`,
            onclick: () => {
              state.restrictions = removeRestriction(state.restrictions, r.id);
              persist({ immediate: true });
              renderAll();
            },
          },
          icon('i-trash'),
        ),
      ),
    ),
  );
  $('#restrictions-empty').hidden = state.restrictions.length > 0;
}

/* ---------- Sorteio ---------- */

function showDrawError(message) {
  const box = $('#draw-error');
  box.textContent = '';
  box.append(h('strong', {}, 'Não foi possível sortear. '), message);
  box.hidden = false;
  box.scrollIntoView?.({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
}

function performDraw() {
  $('#draw-error').hidden = true;
  const ids = state.participants.map((p) => p.id);
  const exclusions = expandRestrictions(state.restrictions);

  const feasibility = checkFeasibility(ids, exclusions);
  if (!feasibility.ok) {
    showDrawError(explainProblem(feasibility, nameOf));
    return false;
  }

  let assignment;
  try {
    assignment = drawAssignments(ids, exclusions);
  } catch (err) {
    showDrawError(err instanceof DrawError ? explainProblem({ code: err.code, ...err.details }, nameOf) : 'Erro inesperado. Tente novamente.');
    return false;
  }

  const drawId = randomId(6);
  const tokens = {};
  let tokensVerified = 0;
  for (const id of ids) {
    const expectedGuest = nameOf(id);
    const expectedTarget = nameOf(assignment[id]);
    const token = createRevealToken({
      drawId,
      guest: expectedGuest,
      target: expectedTarget,
      event: state.event,
    });
    const decoded = readRevealToken(token);
    if (
      decoded &&
      decoded.drawId === drawId &&
      decoded.guest === expectedGuest &&
      decoded.target === expectedTarget
    ) {
      tokensVerified += 1;
    }
    tokens[id] = token;
  }

  const audit = auditAssignment(ids, exclusions, assignment, { ruleCount: state.restrictions.length });
  // O mapa "quem tirou quem" NÃO é salvo: só os tokens cifrados e o resumo numérico da auditoria.
  assignment = null;

  if (!audit.passed || tokensVerified !== ids.length) {
    showDrawError('A auditoria automática detectou uma inconsistência inesperada. Tente sortear novamente.');
    return false;
  }

  state.draw = {
    id: drawId,
    createdAt: new Date().toISOString(),
    tokens,
    sent: {},
    eventSnapshot: eventSnapshot(),
    audit: {
      ...audit,
      tokensVerified,
    },
  };
  persist({ immediate: true });
  return true;
}

function initDraw() {
  $('#draw-btn').addEventListener('click', () => {
    if (performDraw()) {
      renderAll();
      toast('🎉 Sorteio realizado em segredo!');
      $('#draw-status').focus?.();
      $('#draw-done').scrollIntoView?.({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  });

  $('#redraw-btn').addEventListener('click', () => {
    if (!confirm('Refazer o sorteio?\n\nTodos os links atuais deixarão de corresponder ao novo resultado e precisarão ser enviados de novo.')) return;
    const previous = state.draw;
    state.draw = null;
    if (performDraw()) {
      renderAll();
      toast('🔄 Novo sorteio realizado! Reenvie os links.');
    } else {
      state.draw = previous;
      renderAll();
    }
  });

  $('#clear-btn').addEventListener('click', () => {
    if (!confirm('Apagar TUDO (evento, participantes, restrições e sorteio)?\n\nEssa ação não pode ser desfeita.')) return;
    clearState();
    state = createEmptyState();
    const form = $('#event-form');
    for (const key of ['name', 'date', 'budget', 'message']) form.elements.namedItem(key).value = '';
    $('#draw-error').hidden = true;
    $('#bulk-result').textContent = '';
    renderAll();
    toast('Tudo limpo. Bom recomeço! ✨');
  });

  $('#public-url-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#public-url');
    const status = $('#public-url-status');
    if (!input.value.trim()) {
      state.publicUrl = '';
      status.textContent = 'URL removida. Os links usam o endereço local.';
    } else {
      const url = normalizePublicUrl(input.value);
      if (!url) {
        status.textContent = 'Essa URL não parece válida. Exemplo: https://meu-amigo-secreto.netlify.app/';
        return;
      }
      if (isLocalUrl(url)) {
        status.textContent = 'Essa ainda é uma URL local. Cole o endereço publicado na internet.';
        return;
      }
      state.publicUrl = url;
      input.value = url;
      status.textContent = '✅ Pronto! Os links agora usam a URL publicada.';
    }
    persist({ immediate: true });
    renderLinks();
  });

  $('#copy-audit-btn').addEventListener('click', async () => {
    if (!state.draw?.audit) return;
    const btn = $('#copy-audit-btn');
    const ok = await copyText(buildAuditSummaryText(state.draw));
    const label = btn.querySelector('.label');
    label.textContent = ok ? 'Resumo copiado!' : 'Não foi possível copiar';
    btn.classList.toggle('is-copied', ok);
    setTimeout(() => {
      label.textContent = 'Copiar resumo da auditoria';
      btn.classList.remove('is-copied');
    }, 2000);
    if (ok) toast('Resumo da auditoria copiado! ✅');
  });
}

function buildAuditItems(audit) {
  const n = audit.participants;
  const rulesText =
    audit.restrictionRules > 0
      ? `${audit.restrictionRules} ${audit.restrictionRules === 1 ? 'restrição configurada' : 'restrições configuradas'} (${audit.restrictionsChecked} ${audit.restrictionsChecked === 1 ? 'combinação bloqueada' : 'combinações bloqueadas'}) 100% respeitadas`
      : 'Nenhuma restrição configurada';
  return [
    `${n} participantes — todos dão e recebem exatamente 1 presente`,
    '0 auto-sorteios (ninguém tirou a si mesmo)',
    rulesText,
    `${audit.tokensVerified} de ${n} links secretos testados e íntegros (sigilo preservado)`,
  ];
}

function buildAuditSummaryText(draw) {
  const eventTitle = state.event.name.trim() || 'Amigo Secreto de Natal';
  const lines = [
    `✅ Auditoria do Amigo Secreto — ${eventTitle} (código #${draw.id})`,
    ...buildAuditItems(draw.audit).map((item) => `• ${item}`),
  ];
  return lines.join('\n');
}

function renderAudit(draw) {
  const box = $('#draw-audit');
  if (!draw?.audit?.passed) {
    box.hidden = true;
    $('#draw-audit-list').replaceChildren();
    return;
  }
  box.hidden = false;
  $('#draw-audit-code').textContent = `código #${draw.id}`;
  $('#draw-audit-list').replaceChildren(...buildAuditItems(draw.audit).map((text) => h('li', {}, text)));
}

function renderLinks() {
  const draw = state.draw;
  $('#draw-pending').hidden = Boolean(draw);
  $('#draw-done').hidden = !draw;
  if (!draw) {
    renderAudit(null);
    $('#link-list').replaceChildren();
    return;
  }

  renderAudit(draw);

  const local = isRunningLocally();
  $('#local-warning').hidden = !local;
  if (local) {
    $('#local-origin').textContent = window.location.protocol === 'file:' ? 'file://' : window.location.host;
    if (document.activeElement !== $('#public-url')) $('#public-url').value = state.publicUrl || '';
  }

  const total = state.participants.length;
  const sentCount = state.participants.filter((p) => draw.sent[p.id]).length;
  $('#sent-count').textContent = String(sentCount);
  $('#total-count').textContent = String(total);

  $('#link-list').replaceChildren(
    ...state.participants.map((p) => {
      const isSent = Boolean(draw.sent[p.id]);
      const checkboxId = `sent-${p.id}`;

      const setSent = (value) => {
        if (value) draw.sent[p.id] = true;
        else delete draw.sent[p.id];
        persist({ immediate: true });
        renderLinks();
      };

      const copyBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--secondary btn--small',
          onclick: async () => {
            const ok = await copyText(linkFor(p.id));
            const label = copyBtn.querySelector('.label');
            label.textContent = ok ? 'Copiado!' : 'Não deu :(';
            copyBtn.classList.toggle('is-copied', ok);
            setTimeout(() => {
              label.textContent = 'Copiar link';
              copyBtn.classList.remove('is-copied');
            }, 2000);
            if (!ok) toast('Não foi possível copiar automaticamente. Use o botão do WhatsApp.');
          },
        },
        icon('i-copy'),
        h('span', { class: 'label' }, 'Copiar link'),
      );

      const whatsappUrl = () =>
        buildWhatsAppUrl(
          p.phone,
          buildChristmasMessage({
            name: p.name,
            link: linkFor(p.id),
            eventName: state.event.name,
            date: state.event.date,
            budget: state.event.budget,
          }),
        );

      const waBtn = h(
        'a',
        {
          class: 'btn btn--whatsapp btn--small',
          target: '_blank',
          rel: 'noopener noreferrer',
          href: whatsappUrl(),
          onclick: (e) => {
            // Atualiza a URL na hora do clique (dados do evento podem ter mudado).
            e.currentTarget.href = whatsappUrl();
            if (!draw.sent[p.id]) setTimeout(() => setSent(true), 300);
          },
        },
        icon('i-whatsapp'),
        h('span', {}, 'Enviar no WhatsApp'),
      );

      return h(
        'li',
        { class: `link-card${isSent ? ' is-sent' : ''}` },
        h(
          'div',
          { class: 'link-card__head' },
          h('span', { class: 'person__avatar', 'aria-hidden': 'true' }, p.name.charAt(0).toUpperCase()),
          h(
            'span',
            { class: 'person__info' },
            h('span', { class: 'person__name' }, p.name),
            h('span', { class: 'person__phone' }, p.phone ? `📱 ${p.phone}` : 'escolha o contato no WhatsApp'),
          ),
          h(
            'label',
            { class: 'sent-toggle', for: checkboxId },
            h('input', {
              type: 'checkbox',
              id: checkboxId,
              checked: isSent,
              onchange: (e) => setSent(e.currentTarget.checked),
            }),
            h('span', {}, isSent ? 'Enviado ✓' : 'Enviado'),
          ),
        ),
        h('div', { class: 'link-card__actions' }, waBtn, copyBtn),
      );
    }),
  );
}

function renderAll() {
  renderParticipants();
  renderRestrictions();
  renderLinks();
  renderEventWarning();
}

function showOrganizer() {
  document.title = 'Amigo Secreto de Natal — Organizador';
  $('#reveal-view').hidden = true;
  $('#organizer-view').hidden = false;
  renderAll();
}

/* ================================================================== */
/* MODO REVELAÇÃO                                                      */
/* ================================================================== */

function launchConfetti() {
  if (reducedMotion()) return;
  const box = $('#confetti');
  box.replaceChildren();
  const colors = ['#d4af37', '#f3d27a', '#b91c1c', '#dc2626', '#ffffff', '#1f5a43'];
  const pieces = window.innerWidth < 600 ? 70 : 120;
  for (let i = 0; i < pieces; i++) {
    const star = Math.random() < 0.35;
    const piece = h('span', { class: star ? 'confetti__piece confetti__piece--star' : 'confetti__piece' });
    piece.style.setProperty('--x', `${Math.random() * 100}vw`);
    piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 30}vw`);
    piece.style.setProperty('--delay', `${Math.random() * 0.6}s`);
    piece.style.setProperty('--duration', `${2.4 + Math.random() * 2}s`);
    piece.style.setProperty('--rot', `${Math.random() * 720 - 360}deg`);
    piece.style.setProperty('--size', `${6 + Math.random() * 8}px`);
    piece.style.setProperty('--color', colors[i % colors.length]);
    box.append(piece);
  }
  setTimeout(() => box.replaceChildren(), 5200);
}

function showReveal(token) {
  $('#organizer-view').hidden = true;
  $('#reveal-view').hidden = false;
  $('#confetti').replaceChildren();

  let data = null;
  try {
    data = readRevealToken(decodeURIComponent(token));
  } catch {
    data = null;
  }

  const okBox = $('#reveal-ok');
  const invalidBox = $('#reveal-invalid');
  const meta = $('#reveal-meta');
  meta.replaceChildren();
  $('#reveal-message').hidden = true;

  if (!data) {
    document.title = 'Link inválido — Amigo Secreto de Natal';
    $('#reveal-event').textContent = 'Amigo Secreto';
    okBox.hidden = true;
    invalidBox.hidden = false;
    return;
  }

  const { guest, target, event } = data;
  document.title = `${event.name || 'Amigo Secreto'} — Revelação`;
  $('#reveal-event').textContent = event.name || 'Amigo Secreto de Natal';
  if (event.date) meta.append(h('li', {}, '📅 ', formatDateBR(event.date)));
  if (event.budget) meta.append(h('li', {}, '💰 ', event.budget));
  if (event.message) {
    $('#reveal-message').textContent = event.message;
    $('#reveal-message').hidden = false;
  }

  invalidBox.hidden = true;
  okBox.hidden = false;
  $('#reveal-greeting').textContent = `Olá, ${guest}!`;
  $('#reveal-name').textContent = '';
  $('#reveal-closed').hidden = false;
  $('#reveal-opened').hidden = true;
  $('#gift-btn').classList.remove('is-opening');

  $('#gift-btn').onclick = () => {
    const btn = $('#gift-btn');
    if (btn.classList.contains('is-opening')) return;
    btn.classList.add('is-opening');
    const delay = reducedMotion() ? 0 : 650;
    setTimeout(() => {
      $('#reveal-name').textContent = target;
      $('#reveal-closed').hidden = true;
      $('#reveal-opened').hidden = false;
      $('#reveal-opened').classList.add('is-in');
      launchConfetti();
      $('#reveal-name').focus({ preventScroll: true });
    }, delay);
  };

  $('#hide-btn').onclick = () => {
    $('#reveal-name').textContent = '';
    $('#reveal-opened').hidden = true;
    $('#reveal-opened').classList.remove('is-in');
    $('#reveal-closed').hidden = false;
    $('#gift-btn').classList.remove('is-opening');
    $('#confetti').replaceChildren();
    $('#gift-btn').focus();
  };
}

/* ================================================================== */
/* ROTEAMENTO                                                          */
/* ================================================================== */

function getRevealToken() {
  const m = /^#revelar=(.*)$/.exec(window.location.hash);
  return m ? m[1] : null;
}

let organizerReady = false;

function route() {
  const token = getRevealToken();
  if (token !== null) {
    showReveal(token);
    return;
  }
  if (!organizerReady) {
    initEventForm();
    initParticipants();
    initRestrictions();
    initDraw();
    organizerReady = true;
  }
  showOrganizer();
}

window.addEventListener('hashchange', route);
// Mantém várias abas do organizador sincronizadas.
window.addEventListener('storage', (e) => {
  if (organizerReady && getRevealToken() === null && e.key && e.key.startsWith('amigo-secreto-natal')) {
    state = loadState();
    const form = $('#event-form');
    for (const key of ['name', 'date', 'budget', 'message']) form.elements.namedItem(key).value = state.event[key] || '';
    renderAll();
  }
});

startSnow($('#snow'));
route();
