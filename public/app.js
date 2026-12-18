'use strict';

// ======================= helpers =======================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clone = (o) => JSON.parse(JSON.stringify(o));
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString() : '');
const pad2 = (n) => String(n).padStart(2, '0');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

function duration(a, b) {
  if (!a) return '';
  const s = Math.max(0, Math.round(((b ? new Date(b) : new Date()) - new Date(a)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${pad2(s % 60)}s`;
}

async function api(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const j = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
  if (!r.ok) throw new Error((j && j.error) || r.statusText);
  return j;
}

function getPath(o, p) {
  return p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
}
function setPath(o, p, v) {
  const ks = p.split('.');
  const last = ks.pop();
  const t = ks.reduce((x, k) => (x[k] ??= {}), o);
  t[last] = v;
}

// ======================= icons (stroke, 24 grid) =======================
const ICON_PATHS = {
  home: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5a14.5 14.5 0 0 1 4 9.5 14.5 14.5 0 0 1-4 9.5 14.5 14.5 0 0 1-4-9.5 14.5 14.5 0 0 1 4-9.5z"/>',
  flow: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M6.5 10v3.5a2 2 0 0 0 2 2H14"/>',
  shield: '<path d="M12 21.5s7.5-3.6 7.5-9.4V5.3L12 2.5 4.5 5.3v6.8c0 5.8 7.5 9.4 7.5 9.4z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  table: '<rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M3 9h18M3 14.5h18M9 9v11.5"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  activity: '<path d="M22 12h-4l-3 8.5L9 3.5 6 12H2"/>',
  network: '<rect x="9" y="2.5" width="6" height="5" rx="1"/><rect x="2.5" y="16.5" width="6" height="5" rx="1"/><rect x="15.5" y="16.5" width="6" height="5" rx="1"/><path d="M12 7.5v4.5M5.5 16.5v-2.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3.5 6h17M18.5 6l-.8 13.2a2 2 0 0 1-2 1.8H8.3a2 2 0 0 1-2-1.8L5.5 6M9 6V4.2A1.2 1.2 0 0 1 10.2 3h3.6A1.2 1.2 0 0 1 15 4.2V6M10 11v5.5M14 11v5.5"/>',
  copy: '<rect x="8.5" y="8.5" width="12.5" height="12.5" rx="2"/><path d="M15.5 8.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2h3.5"/>',
  download: '<path d="M12 3.5v12M7 11l5 5 5-5M4 20.5h16"/>',
  upload: '<path d="M12 16.5v-12M7 9l5-5 5 5M4 20.5h16"/>',
  check: '<path d="M20 6.5 9.5 17 4 11.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M18 13l-6 6-6-6"/>',
  shuffle: '<path d="M16 3.5h4.5V8M4 20 20.5 3.5M20.5 16v4.5H16M14.5 14.5l6 6M4 4l5 5"/>',
  refresh: '<path d="M3.5 12a8.5 8.5 0 0 1 14.6-5.9L20.5 8.5M20.5 3.5v5h-5M20.5 12a8.5 8.5 0 0 1-14.6 5.9L3.5 15.5M3.5 20.5v-5h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.5-4.5"/>',
  alert: '<path d="M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 16.5V11M12 7.5h.01"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  record: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
  flask: '<path d="M9.5 3v6.2L4.3 18.3A1.8 1.8 0 0 0 5.9 21h12.2a1.8 1.8 0 0 0 1.6-2.7L14.5 9.2V3M8 3h8M6.8 15h10.4"/>',
  image: '<rect x="3" y="3.5" width="18" height="17" rx="2"/><circle cx="9" cy="9.5" r="1.8"/><path d="m21 15.5-4.6-4.6a1.5 1.5 0 0 0-2.1 0L4.5 20.5"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  sheet: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8.5 12.5h7M8.5 16.5h7M12 12.5v4"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3 2"/>',
  edit: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  terminal: '<path d="m5 7 5 5-5 5M12.5 17.5H19"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a6.5 6.5 0 0 1 3.5 6.5"/>',
  link: '<path d="M10 13.5a4.5 4.5 0 0 0 6.4.4l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4L11.5 6M14 10.5a4.5 4.5 0 0 0-6.4-.4l-2.8 2.8a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3"/>',
  pause: '<rect x="6.5" y="5" width="3.5" height="14" rx="1"/><rect x="14" y="5" width="3.5" height="14" rx="1"/>',
  chevL: '<path d="m15 6-6 6 6 6"/>',
  skip: '<path d="m6 6 7 6-7 6zM17 6v12"/>',
  stepPlay: '<path d="M7 5v14l9-7z"/><path d="M19 5v14"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5v-6a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v8.5a7 7 0 0 1-7 7h-.6a6 6 0 0 1-4.7-2.3L3.5 16a1.6 1.6 0 0 1 2.4-2L8 15.5"/>',
  minimize: '<path d="M5 12h14"/>',
  package: '<path d="M21 7.5 12 2.5 3 7.5v9l9 5 9-5z"/><path d="m3 7.5 9 5 9-5M12 12.5v9M7.5 5l9 5"/>',
  compass: '<circle cx="12" cy="12" r="9.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  mail: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m3 6 9 7 9-7"/>',
};
function icon(name, size = 16, extra = '') {
  return `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICON_PATHS[name] || ''}</svg>`;
}

// ======================= feedback: toasts, dialogs =======================
/** `action`: an optional button in the toast, e.g. { label: 'Show in folder', run: () => … } */
function toast(msg, isErr = false, action = null) {
  const d = document.createElement('div');
  d.className = `toast${isErr ? ' err' : ''}`;
  d.innerHTML = `${icon(isErr ? 'alert' : 'check', 16)}<span>${esc(msg)}</span>${action ? `<button class="btn tiny toast-act">${esc(action.label)}</button>` : ''}`;
  if (action) $('.toast-act', d).addEventListener('click', () => guard(action.run)());
  $('#toast').appendChild(d);
  requestAnimationFrame(() => d.classList.add('in'));
  setTimeout(() => {
    d.classList.remove('in');
    setTimeout(() => d.remove(), 220);
  }, isErr ? 6500 : action ? 8000 : 3200);
}

/**
 * Exports go straight into the export folder (set under "Backup & data") - no "Save as" dialog, which on a
 * two-monitor setup could open off-screen or behind the live panel. `url` = the export's download address.
 */
async function saveExport(url) {
  const out = await api('GET', `${url}${url.includes('?') ? '&' : '?'}save=1`);
  toast(`Saved “${out.name}” to ${out.folder}`, false, { label: 'Show in folder', run: () => api('POST', '/api/show-in-folder', { path: out.path }) });
  return out;
}

/** Copy an export's CSV text to the clipboard (`url` = its CSV address), to paste anywhere. */
async function copyCsv(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error((await res.text()) || 'Could not read the CSV');
  const text = (await res.text()).replace(/^﻿/, ''); // no byte-order mark in the pasted text
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // clipboard API refused (e.g. the window lost focus): old-style copy from a hidden text box
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('Copied as CSV - paste it anywhere');
}

/** Reload the runs list and the open batch now (instead of waiting for the server's next update). */
async function refreshBatch() {
  await refreshRuns();
  render();
}

/** Promise-based dialog. `body` is HTML - escape user values. */
function dialog({ title, body = '', confirmText = 'OK', cancelText = 'Cancel', danger = false, alertOnly = false }) {
  return new Promise((resolve) => {
    const root = $('#modal');
    const prevFocus = document.activeElement;
    root.innerHTML = `<div class="scrim"><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
      <div class="dlg-icon ${danger ? 'danger' : ''}">${icon(danger ? 'alert' : 'info', 18)}</div>
      <div class="dlg-content"><h3 id="dlg-t">${esc(title)}</h3>${body ? `<div class="dlg-body">${body}</div>` : ''}</div>
      <div class="dlg-actions">${alertOnly ? '' : `<button class="btn" data-r="0">${esc(cancelText)}</button>`}<button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(confirmText)}</button></div>
    </div></div>`;
    const scrim = root.firstElementChild;
    requestAnimationFrame(() => scrim.classList.add('open'));
    const close = (v) => {
      document.removeEventListener('keydown', onKey, true);
      scrim.classList.remove('open');
      scrim.classList.add('closing');
      setTimeout(() => {
        // remove only this dialog: another one may have opened right after (e.g. a form re-shown with errors)
        scrim.remove();
        if (!root.firstElementChild) prevFocus?.focus?.();
      }, 160);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener('keydown', onKey, true);
    scrim.addEventListener('mousedown', (e) => e.target === scrim && close(false));
    $$('[data-r]', scrim).forEach((b) => b.addEventListener('click', () => close(b.dataset.r === '1')));
    $('[data-r="1"]', scrim).focus();
  });
}
const ask = (title, body, o = {}) => dialog({ title, body, ...o });

const guard = (fn) => async (...a) => {
  try {
    await fn(...a);
  } catch (e) {
    toast(e.message, true);
  }
};

// ======================= UI building blocks =======================
const STATUS_LABEL = {
  success: 'Succeeded', failed: 'Failed', running: 'Running', pending: 'Queued', stopped: 'Stopped', done: 'Done',
  'dry-run-ok': 'Dry run OK', ok: 'OK', skipped: 'Skipped', 'would-submit': 'Would submit', 'not-reached': 'Not reached', rule: 'Rule fired',
  new: 'Unused', used: 'Used',
};
const pill = (status, label) => `<span class="pill ${esc(status)}">${esc(label ?? STATUS_LABEL[status] ?? status)}</span>`;

function pageHead(title, sub, actions = '') {
  return `<header class="page-head"><div><h1 class="page-title">${title}</h1>${sub ? `<p class="page-sub">${sub}</p>` : ''}</div><div class="page-actions">${actions}</div></header>`;
}

/** page({ title, sub, actions, body }) or page({ ..., list, detail }) for master/detail screens */
function page({ title, sub, actions, body, list, detail, narrow }) {
  const inner =
    list !== undefined
      ? `<div class="md"><div class="md-split" title="Drag to make the list wider or narrower · double-click to reset"></div><div class="md-list" data-keep-scroll="list">${list}</div><div class="md-detail" data-keep-scroll="detail">${detail}</div></div>`
      : `<div class="page-body ${narrow ? 'narrow' : ''}" data-keep-scroll="body">${body}</div>`;
  return `<div class="page">${pageHead(title, sub, actions)}${inner}</div>`;
}

function empty(ic, title, text, actions = '', compact = false) {
  return `<div class="empty ${compact ? 'compact' : ''}"><div class="empty-icon">${icon(ic, 22)}</div><div class="empty-title">${title}</div>${text ? `<p class="empty-text">${text}</p>` : ''}${actions ? `<div class="empty-actions">${actions}</div>` : ''}</div>`;
}

const btn = (act, label, { cls = '', ic, attrs = '', title } = {}) =>
  `<button class="btn ${cls}" data-act="${act}" ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''} ${attrs}>${ic ? icon(ic, cls.includes('tiny') ? 13 : 15) : ''}${label}</button>`;
const iconBtn = (act, ic, title, cls = 'ghost small', attrs = '') => btn(act, '', { cls: `icon ${cls}`, ic, title, attrs });

function bar(parts) {
  const total = parts.reduce((n, p) => n + p.n, 0) || 1;
  return `<div class="bar">${parts.map((p) => (p.n ? `<i class="${p.cls}" style="width:${(p.n / total) * 100}%"></i>` : '')).join('')}</div>`;
}

// ======================= state =======================
const S = {
  tab: 'home',
  lastTab: null,
  catalog: null,
  FT: {},
  sites: [],
  flows: [],
  flow: null,
  flowDirty: false,
  configs: [],
  config: null,
  configDirty: false,
  preview: null,
  rules: [],
  rulesDirty: false,
  runs: [],
  batch: null,
  expanded: new Set(),
  record: { recording: false },
  logs: [],
  siteEdit: null,
  proxy: null,
  proxyDraft: null,
  proxyDirty: false,
  proxyTest: null,
  proxyBusy: false,
  flowTest: { network: 'direct', dryRun: true, browser: 'chromium', ...JSON.parse(localStorage.getItem('lancaster.flowTest') || '{}') },
  recNetwork: localStorage.getItem('lancaster.recNetwork') || 'direct',
  recBrowser: localStorage.getItem('lancaster.recBrowser') || 'chromium',
  datasets: [],
  ds: null,
  dsDirty: false,
  dsPage: 0,
  dsFilter: 'all',
  dsSearch: '',
  dsColumns: [],
  importMode: 'append',
  dsImportInfo: '',
  variants: [],
  variantSupport: null,
  variant: null,
  variantDirty: false,
  variantLogs: {},
};
/** a locked variant of the app: sites and flows are fixed, only testing */
const LOCKED = () => !!S.catalog?.variant;
const saveFlowTestPrefs = () => localStorage.setItem('lancaster.flowTest', JSON.stringify(S.flowTest));

const loadSites = async () => (S.sites = await api('GET', '/api/sites'));
const loadFlows = async () => (S.flows = await api('GET', '/api/flows'));
const loadConfigs = async () => (S.configs = await api('GET', '/api/configs'));
const loadRules = async () => (S.rules = await api('GET', '/api/rules'));
const loadRuns = async () => (S.runs = await api('GET', '/api/runs'));
const loadDatasets = async () => (S.datasets = await api('GET', '/api/datasets'));
// Temp mail tab (mail.tm inboxes)
S.tm = { list: [], domains: [], domainErr: '', sel: null, msgs: null, msgErr: '', msg: null, count: 5, prefix: '', domain: '', password: '', auto: true, creating: false, checking: false, filter: '' };
const loadTempMail = async () => (S.tm.list = await api('GET', '/api/tempmail'));
// Outlook tab (your own accounts, read through Microsoft Graph)
S.ol = { list: [], loaded: false, sel: null, msgs: null, msgErr: '', msg: null, auto: true, addText: '', adding: false, checking: false, filter: '' };
const loadOutlook = async () => {
  const r = await api('GET', '/api/outlook');
  Object.assign(S.ol, { list: r.accounts, loaded: true });
  return r.accounts;
};
/** unused mailboxes for pickers: signed-in Outlook accounts (Temp mail is no longer used) */
const freeMailboxes = () => (S.ol.list || []).filter((a) => !a.usedAt && a.status === 'ready').map((a) => ({ ...a, provider: 'outlook' }));
const loadVariants = async () => {
  if (LOCKED()) return;
  const r = await api('GET', '/api/variants');
  S.variants = r.items;
  S.variantSupport = r.support;
};
const loadProxy = async () => {
  S.proxy = await api('GET', '/api/proxy');
  S.proxyDraft = clone(S.proxy.settings);
  S.proxyDirty = false;
};
const NETWORK_OPTS = () => [
  ['direct', 'Direct connection'],
  ['proxy', `Proxy${S.proxy ? ` (${S.proxy.valid} saved)` : ''}`],
];
// browsers the server can launch (unavailable ones are shown but disabled)
const BROWSER_OPTS = () =>
  (S.catalog?.browsers ?? [{ value: 'chromium', label: 'Bundled Chromium', available: true }]).map((b) => [b.value, b.available ? b.label : `${b.label} (not found)`, b.available, b.hint]);
const browserLabel = (v) => S.catalog?.browsers?.find((b) => b.value === v)?.label ?? v;
const browserSelect = (attr, value) =>
  `<select ${attr}>${BROWSER_OPTS()
    .map(([v, l, ok, hint]) => `<option value="${v}" ${v === value ? 'selected' : ''} ${ok || v === value ? '' : 'disabled'} title="${esc(hint ?? '')}">${esc(l)}</option>`)
    .join('')}</select>`;
const netSelect = (attr, value) => `<select ${attr}>${NETWORK_OPTS().map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const siteName = (id) => S.sites.find((s) => s.id === id)?.name ?? 'Missing site';
const flowName = (id) => S.flows.find((f) => f.id === id)?.name ?? 'Missing flow';
const opts = (list, sel, val = (x) => x.id, lab = (x) => x.name) => list.map((x) => `<option value="${esc(val(x))}" ${val(x) === sel ? 'selected' : ''}>${esc(lab(x))}</option>`).join('');

// ======================= navigation =======================
const NAV = [
  { group: null, items: [['home', 'Overview', 'home']] },
  { group: 'Build', items: [['sites', 'Sites', 'globe', 'mainOnly'], ['flows', 'Flows', 'flow'], ['rules', 'Edge-case rules', 'shield']] },
  { group: 'Run', items: [['configs', 'Bot setup', 'sliders'], ['runs', 'Runs', 'activity']] },
  { group: 'Network', items: [['proxy', 'Proxy', 'network']] },
  { group: 'Mail', items: [['outlook', 'Outlook', 'mail']] },
  { group: 'Airbreed', items: [['breeders', 'Breeders', 'users']] },
  { group: 'Share', items: [['variants', 'Variants', 'package']], mainOnly: true },
];

function navCount(tab) {
  if (tab === 'flows') return S.flows.length || '';
  if (tab === 'sites') return S.sites.length || '';
  if (tab === 'data') {
    const ready = S.datasets.reduce((n, d) => n + d.summary.new, 0);
    return ready ? `${ready} ready` : '';
  }
  if (tab === 'configs') return S.configs.length || '';
  if (tab === 'tempmail') {
    const unseen = S.tm.list.reduce((n, a) => n + (a.unseen || 0), 0);
    return unseen ? `${unseen} new` : S.tm.list.length || '';
  }
  if (tab === 'outlook') {
    if (S.ol.list.some((a) => a.signingIn)) return { live: 1, label: 'signing in' };
    const unseen = S.ol.list.reduce((n, a) => n + (a.unseen || 0), 0);
    return unseen ? `${unseen} new` : S.ol.list.length || '';
  }
  if (tab === 'variants') return S.variants.some((v) => v.building) ? { live: 1, label: 'building' } : S.variants.length || '';
  if (tab === 'runs') {
    const live = S.runs.filter((b) => b.active).length;
    return live ? { live } : '';
  }
  return '';
}

/** a locked variant keeps it simple: only these screens */
const VARIANT_TABS = ['breeders', 'runs', 'outlook', 'proxy'];
const tabShown = (tab, only) => (LOCKED() ? VARIANT_TABS.includes(tab) : only !== 'mainOnly' || !LOCKED());
function renderNav() {
  $('#tabs').innerHTML = NAV.filter((g) => !(g.mainOnly && LOCKED()) && g.items.some(([tab, , , only]) => tabShown(tab, only))).map(
    (g) =>
      (g.group ? `<div class="nav-group">${g.group}</div>` : '') +
      g.items
        .filter(([tab, , , only]) => tabShown(tab, only))
        .map(([tab, label, ic]) => {
          const c = navCount(tab);
          const count = typeof c === 'object' ? `<span class="count live">${c.label ?? `${c.live} running`}</span>` : c !== '' ? `<span class="count">${esc(c)}</span>` : '';
          return `<button data-tab="${tab}" class="${S.tab === tab ? 'active' : ''}" title="${label}">${icon(ic, 17)}<span>${label}</span>${count}</button>`;
        })
        .join(''),
  ).join('');
}

function renderRecIndicator() {
  const el = $('#recIndicator');
  if (!el) return;
  el.innerHTML =
    (S.record.recording ? `<button class="rec-pill" data-goto="flows"><span class="rec-dot"></span><span>Recording · ${esc(S.record.name)}</span></button>` : '') +
    liveIndicator();
}

// ======================= boot / render =======================
async function boot() {
  S.catalog = await api('GET', '/api/catalog');
  S.FT = Object.fromEntries([...(S.catalog.legacyFieldTypes || []), ...S.catalog.fieldTypes].map((f) => [f.value, f]));
  applyVariant();
  await Promise.all([loadSites(), loadFlows(), loadConfigs(), loadRules(), loadRuns(), loadProxy(), loadDatasets(), loadVariants(), loadTempMail(), loadOutlook().catch(() => {})]);
  S.dsColumns = await api('GET', '/api/datasets/columns');
  S.record = await api('GET', '/api/record');
  connectEvents();
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) setTab(b.dataset.tab);
  });
  $('#recIndicator').addEventListener('click', (e) => {
    if (e.target.closest('[data-show-live]')) return guard(() => api('POST', '/api/ui/show-live'))();
    setTab('flows');
  });
  window.addEventListener('beforeunload', (e) => {
    if (S.flowDirty || S.configDirty || S.rulesDirty || S.proxyDirty || S.dsDirty || S.variantDirty) e.preventDefault();
  });
  window.addEventListener('keydown', onShortcut);
  $('.sidebar-foot').insertAdjacentHTML('afterbegin', `<button class="tour-btn" data-tour-start title="A quick look around the app">${icon('compass', 16)}<span>Take the tour</span></button>`);
  $('[data-tour-start]').addEventListener('click', () => (T.on ? endTour() : startTour()));
  $('[data-tour-start]').insertAdjacentHTML('afterend', `<button class="tour-btn" data-data-menu title="Export all data, import it on another computer, or clear it">${icon('download', 16)}<span>Backup &amp; data</span></button>`);
  $('[data-data-menu]').addEventListener('click', () => guard(openDataMenu)());
  setTab(location.hash.slice(1) || 'home');
  maybeStartTour();
}

// ======================= backup & data (whole app) =======================

/** the data on screen is gone (replaced / cleared): unsaved edits can't be kept, so reload without asking */
function reloadForNewData() {
  S.flowDirty = S.configDirty = S.rulesDirty = S.proxyDirty = S.dsDirty = S.variantDirty = false;
  location.hash = '#home';
  location.reload();
}

/** Small window with the whole-app data actions and the export folder. */
async function openDataMenu() {
  const ls = await api('GET', '/api/local-settings');
  const root = $('#modal');
  root.innerHTML = `<div class="scrim"><div class="dialog data-menu" role="dialog" aria-modal="true" aria-labelledby="dm-t">
      <div class="dlg-content"><h3 id="dm-t">Backup &amp; data</h3>
        <div class="dlg-body">
          <div class="dm-folder">
            <b>Export folder</b>
            <p class="muted small">Every export (backups, test data, run results, templates) is saved straight into this folder - no “Save as” window. This is a setting of this computer only.</p>
            <div class="dm-folder-row"><input data-dm-folder value="${esc(ls.exportFolder)}" placeholder="${esc(ls.defaultFolder)}" spellcheck="false" aria-label="Export folder">${btn('', 'Save', { cls: 'small', attrs: 'data-dm="folder"' })}${btn('', 'Open', { cls: 'small ghost', attrs: 'data-dm="openFolder"', title: 'Open the export folder' })}</div>
            <p class="faint small">Leave it empty for your Downloads folder (${esc(ls.defaultFolder)}).</p>
          </div>
          <div class="dm-row"><div><b>Export all data</b><p class="muted small">One backup file with everything in this app: sites, flows, bot setups, rules, test data, proxy settings, runs and screenshots.</p></div>${btn('', 'Export', { cls: 'small', ic: 'download', attrs: 'data-dm="export"' })}</div>
          <div class="dm-row"><div><b>Import data</b><p class="muted small">Load a backup file made with <i>Export all data</i> (e.g. on another computer). It <b>replaces all the data</b> in this app.</p></div><label class="btn small">${icon('upload', 15)}Import…<input type="file" accept=".autoreg" data-dm-file hidden></label></div>
          <div class="dm-row"><div><b>Clear all data</b><p class="muted small">Deletes everything in this app and starts empty. Export first if you might need it again.</p></div>${btn('', 'Clear all', { cls: 'small danger', ic: 'trash', attrs: 'data-dm="clear"' })}</div>
        </div>
      </div>
      <div class="dlg-actions"><button class="btn" data-dm="close">Close</button></div>
    </div></div>`;
  const scrim = root.firstElementChild;
  requestAnimationFrame(() => scrim.classList.add('open'));
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    scrim.remove();
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey, true);
  scrim.addEventListener('mousedown', (e) => e.target === scrim && close());
  scrim.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dm]');
    if (!b) return;
    e.preventDefault();
    if (b.dataset.dm === 'close') return close();
    if (b.dataset.dm === 'export') {
      close();
      toast('Exporting all data…');
      return guard(() => saveExport('/api/data/export'))();
    }
    if (b.dataset.dm === 'folder') {
      return guard(async () => {
        const out = await api('PUT', '/api/local-settings', { exportFolder: $('[data-dm-folder]', scrim).value });
        $('[data-dm-folder]', scrim).value = out.exportFolder;
        toast(`Exports will be saved to ${out.exportFolder}`);
      })();
    }
    if (b.dataset.dm === 'openFolder') return guard(() => api('POST', '/api/show-in-folder', {}))();
    if (b.dataset.dm === 'clear') {
      close(); // (the confirmation uses the same spot on screen)
      return guard(clearAllDataFlow)();
    }
  });
  $('[data-dm-file]', scrim).addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    close();
    guard(() => importDataFlow(file))();
  });
}

async function clearAllDataFlow() {
  if (!(await ask('Clear all data?', 'Every site, flow, bot setup, rule, test-data set, proxy setting, run and screenshot in this app is deleted. <b>This can’t be undone</b> - export a backup first if you might need it.', { confirmText: 'Clear all data', danger: true }))) return false;
  await api('POST', '/api/data/clear');
  toast('All data cleared');
  reloadForNewData();
  return true;
}

async function importDataFlow(file) {
  const body = await file.arrayBuffer();
  const post = async (url) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || out.message || `Import failed (${r.status})`);
    return out;
  };
  const info = await post('/api/data/import/check'); // checks the file first - nothing is changed yet
  const when = info.exportedAt ? new Date(info.exportedAt).toLocaleString() : 'an unknown date';
  if (
    !(await ask(
      'Replace all data in this app?',
      `“${esc(file.name)}” was exported on ${esc(when)}${info.appVersion ? ` (app version ${esc(info.appVersion)})` : ''} - ${plural(info.files, 'file')}.<br><br><b>Everything in this app now is deleted</b> and replaced by the backup’s data. Export this app’s data first if you want to keep it.`,
      { confirmText: 'Replace all data', danger: true },
    ))
  )
    return false;
  await post('/api/data/import');
  toast('Data imported');
  reloadForNewData();
  return true;
}

/** Locked variant: its name in place of the app's, and only its browsers in the pickers. */
function applyVariant() {
  const v = S.catalog.variant;
  const brand = $('.brand-text');
  if (brand) brand.style.visibility = '';
  if (!v) {
    document.title = 'Lancaster Helper';
    return;
  }
  document.title = v.name;
  if (brand) brand.innerHTML = `<b>${esc(v.name)}</b>`;
  $('.sidebar-foot .env')?.remove();
  const ok = (b) => S.catalog.browsers.some((x) => x.value === b);
  const def = S.catalog.browsers[0]?.value ?? 'chromium';
  if (!ok(S.flowTest.browser)) S.flowTest.browser = def;
  if (!ok(S.recBrowser)) S.recBrowser = def;
}

function setTab(t) {
  if (t === 'tempmail') t = 'outlook'; // Temp mail is gone: Outlook accounts only
  if (t === 'data') t = LOCKED() ? 'breeders' : 'configs'; // Test data is gone: runs take Outlook accounts
  if (!VIEWS[t]) t = LOCKED() ? 'breeders' : 'home';
  if (LOCKED() && !VARIANT_TABS.includes(t)) t = 'breeders';
  S.tab = t;
  history.replaceState(null, '', `#${t}`);
  if (t === 'runs') refreshRuns().then(() => S.tab === 'runs' && render());
  if (t === 'tempmail') tmEnter();
  if (t === 'outlook') olEnter();
  if (t === 'breeders') abEnter();
  render();
}

function render() {
  const main = $('#main');
  // keep scroll positions of panes across re-renders of the same screen
  const keep = {};
  const sameTab = S.lastTab === S.tab;
  if (sameTab) for (const el of $$('[data-keep-scroll]', main)) keep[el.dataset.keepScroll] = el.scrollTop;
  main.innerHTML = VIEWS[S.tab]();
  if (sameTab) for (const el of $$('[data-keep-scroll]', main)) el.scrollTop = keep[el.dataset.keepScroll] ?? 0;
  else $('.page', main)?.classList.add('enter');
  S.lastTab = S.tab;
  renderNav();
  renderRecIndicator();
  const logs = $('#logs');
  if (logs) logs.scrollTop = logs.scrollHeight;
  const vlog = $('#vlog');
  if (vlog) vlog.scrollTop = vlog.scrollHeight;
}

/** Ctrl+S saves whatever is being edited. */
function onShortcut(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    const map = { flows: 'saveFlow', rules: 'saveRules', configs: 'saveConfig', data: 'dsSave', proxy: 'saveProxy', variants: 'saveVariant' };
    const act = map[S.tab];
    const b = act && $(`[data-act="${act}"]`);
    if (b) {
      e.preventDefault();
      b.click();
    }
  }
}

// ======================= live events =======================
function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('log', (e) => {
    const d = JSON.parse(e.data);
    S.logs.push(d);
    if (S.logs.length > 600) S.logs.shift();
    const el = $('#logs');
    if (el && (!S.batch || !d.batchId || d.batchId === S.batch.id)) {
      el.insertAdjacentHTML('beforeend', logLine(d));
      el.scrollTop = el.scrollHeight;
    }
  });
  let pending = null;
  es.addEventListener('batch', () => {
    if (pending) return;
    pending = setTimeout(async () => {
      pending = null;
      await Promise.all([refreshRuns(), loadTempMail().catch(() => {}), loadOutlook().catch(() => {})]); // inboxes may have been marked used
      if (S.tab === 'runs' || S.tab === 'home') render();
      else renderNav();
      if (S.tab === 'breeders') Promise.all([abLoadVisits(), loadDatasets().catch(() => {})]).then(() => S.tab === 'breeders' && !$('.ipick-pop') && abRedrawResults()); // "Done" badges of breeder runs
    }, 600);
  });
  es.addEventListener('live', (e) => onLive(JSON.parse(e.data)));
  // all data was replaced (import) or cleared - in another window too: start from the new data
  es.addEventListener('ui', (e) => {
    const d = JSON.parse(e.data);
    if (d.reload) reloadForNewData();
    if (d.hideLive) dropLiveBatch(d.batchId);
  });
  // variant .exe builds: log lines while building, then the result
  es.addEventListener('variant', (e) => {
    const d = JSON.parse(e.data);
    if (d.line !== undefined) {
      const lines = (S.variantLogs[d.id] ??= []);
      lines.push(d.line);
      if (lines.length > 400) lines.shift();
      const el = $('#vlog');
      if (el && S.variant?.id === d.id) {
        el.insertAdjacentHTML('beforeend', `<div>${esc(d.line)}</div>`);
        el.scrollTop = el.scrollHeight;
      }
      return;
    }
    if (!d.build) return;
    const building = d.build.status === 'building';
    for (const v of [S.variants.find((x) => x.id === d.id), S.variant?.id === d.id ? S.variant : null]) if (v) Object.assign(v, { lastBuild: d.build, building });
    if (d.build.status === 'ok') toast('Variant .exe built - use “Show in folder” on the Variants screen');
    else if (d.build.status === 'failed') toast(`Variant build failed: ${d.build.error}`, true);
    if (S.tab === 'variants') render();
    else renderNav();
  });
  es.addEventListener('dataset', async (e) => {
    const { id } = JSON.parse(e.data);
    await loadDatasets();
    if (S.ds?.id === id) {
      const fresh = await api('GET', `/api/datasets/${id}`);
      const byId = new Map(fresh.records.map((r) => [r.id, r]));
      for (const r of S.ds.records) {
        const f = byId.get(r.id);
        if (f) Object.assign(r, { status: f.status, lastError: f.lastError, lastBatchId: f.lastBatchId, usedAt: f.usedAt });
      }
      S.ds.summary = fresh.summary;
    }
    if (S.tab === 'data' && !document.activeElement?.closest?.('table.dsgrid') && !$('.ipick-pop')) render();
    else renderNav();
  });
  es.addEventListener('record', async (e) => {
    const d = JSON.parse(e.data);
    if (d.savedFlowId) {
      S.record = { recording: false };
      await loadFlows();
      await openFlow(d.savedFlowId, true);
      if (S.tab !== 'flows') setTab('flows');
      toast('Recording saved. Check the field types, then run a test.');
    } else S.record = d;
    renderRecIndicator();
    const rb = $('#recbox');
    if (rb) rb.innerHTML = recBox();
  });
}

async function refreshRuns() {
  await loadRuns();
  if (S.batch) S.batch = await api('GET', `/api/runs/${S.batch.id}`).catch(() => null);
}

// ======================= OVERVIEW =======================
function viewHome() {
  const real = S.runs.filter((b) => !b.dryRun);
  const created = real.reduce((n, b) => n + (b.counts?.success || 0), 0);
  const failed = real.reduce((n, b) => n + (b.counts?.failed || 0), 0);
  const ready = S.datasets.reduce((n, d) => n + d.summary.new, 0);
  const live = S.runs.filter((b) => b.active);
  const steps = [
    ...(LOCKED()
      ? [{ done: S.runs.length > 0, t: 'Test a flow', d: 'Open a flow and run a dry test - it fills the form and stops before submitting.', tab: 'flows' }]
      : [
          { done: S.sites.length > 0, t: 'Add a staging site', d: 'The URL where signup starts.', tab: 'sites' },
          { done: S.flows.length > 0, t: 'Record a flow', d: 'Sign up once by hand; every click and field is captured.', tab: 'flows' },
        ]),
    { done: S.configs.length > 0, t: 'Create a bot setup', d: 'Pick the flow, data, job combinations and run settings.', tab: 'configs' },
    { done: S.runs.length > 0, t: 'Run it', d: 'Start with a dry run - it stops before submitting.', tab: 'runs' },
  ];
  const nextIdx = steps.findIndex((s) => !s.done);
  const recent = S.runs.slice(0, 7);
  const body = `
    <div class="stats">
      <div class="stat"><div class="stat-label">${icon('flow', 14)}Flows</div><div class="stat-value">${S.flows.length}<small>${plural(S.sites.length, 'site')}</small></div></div>
      <div class="stat"><div class="stat-label">${icon('mail', 14)}Outlook accounts ready</div><div class="stat-value">${S.ol.list.filter((a) => !a.usedAt && a.status === 'ready').length}<small>of ${S.ol.list.length}</small></div></div>
      <div class="stat ok"><div class="stat-label">${icon('users', 14)}Accounts created</div><div class="stat-value">${created}</div></div>
      <div class="stat ${failed ? 'bad' : ''}"><div class="stat-label">${icon('alert', 14)}Failed runs</div><div class="stat-value">${failed}</div></div>
    </div>
    ${live.length ? `<div class="note" style="margin-top:16px">${icon('activity', 16)}<span><b>${plural(live.length, 'batch', 'batches')} running</b> - ${live.map((b) => esc(b.configName)).join(', ')}. <a href="#runs" data-act="openBatch" data-id="${live[0].id}">Watch progress</a></span></div>` : ''}
    <div class="ov-grid">
      <section>
        <div class="section-head"><div><h2 class="section-title">Recent runs</h2><p class="section-desc">Latest batches across all bot setups.</p></div>${S.runs.length ? btn('goRuns', 'All runs', { cls: 'ghost small' }) : ''}</div>
        ${
          recent.length
            ? `<div class="tablewrap"><table class="hover runs"><thead><tr><th>Batch</th><th>Status</th><th>Result</th><th>Started</th></tr></thead><tbody>
              ${recent
                .map((b) => {
                  const c = b.counts || {};
                  const ok = (c.success || 0) + (c['dry-run-ok'] || 0);
                  return `<tr class="clickable" data-act="openBatch" data-id="${b.id}"><td><div class="cell-main">${b.dryRun ? `${icon('flask', 13)} ` : ''}${esc(b.configName)}</div><div class="cell-sub">${esc(b.flowName)}</div></td>
                  <td>${pill(b.active ? 'running' : b.status)}</td>
                  <td class="num-tab">${ok}/${b.total}${c.failed ? ` <span class="err">· ${c.failed} failed</span>` : ''}</td>
                  <td class="muted">${ago(b.startedAt)}</td></tr>`;
                })
                .join('')}</tbody></table></div>`
            : `<div class="panel">${empty('activity', 'No runs yet', 'Runs appear here once you start a dry run or a batch.', '', true)}</div>`
        }
      </section>
      <section>
        <div class="section-head"><div><h2 class="section-title">Getting set up</h2><p class="section-desc">${nextIdx < 0 ? 'Everything is in place.' : `${steps.filter((s) => s.done).length} of ${steps.length} done`}</p></div></div>
        <div class="steps-list">${steps
          .map(
            (s, i) => `<div class="step-item ${s.done ? 'done' : i === nextIdx ? 'next' : ''}">
            <div class="step-dot">${s.done ? icon('check', 13) : i + 1}</div>
            <div><div class="t">${s.t}${s.optional ? ' <span class="faint small">optional</span>' : ''}</div><div class="d">${s.d}</div></div>
            ${btn('goTab', s.done ? 'Open' : 'Start', { cls: `small ${i === nextIdx ? 'primary' : 'ghost'}`, attrs: `data-tab-go="${s.tab}"` })}
          </div>`,
          )
          .join('')}</div>
      </section>
    </div>`;
  return page({
    title: 'Overview',
    sub: LOCKED()
      ? 'Run signup flows on staging with fresh data and a fresh browser profile per run.'
      : 'Record a signup once, then replay it on staging with fresh data and a fresh browser profile per run.',
    actions: S.configs.length ? btn('goTab', 'New run', { cls: 'primary', ic: 'play', attrs: 'data-tab-go="configs"' }) : '',
    body,
  });
}

// ======================= SITES =======================
/** shown where a locked variant leaves something out */
const lockedNote = (what) =>
  `<div class="note" style="margin-bottom:18px">${icon('lock', 16)}<span>${what} are fixed in <b>${esc(S.catalog.variant.name)}</b>. Ask whoever gave you this app for a new version if something needs to change.</span></div>`;

function viewSites() {
  const locked = LOCKED();
  const e = locked ? null : S.siteEdit;
  const form = e
    ? `<div class="panel" style="margin-bottom:20px">
        <div class="grid" style="grid-template-columns: minmax(180px, 260px) minmax(240px, 1fr) auto; align-items:end">
          <label class="field"><span class="label">Name</span><input id="siteName" value="${esc(e.name)}" placeholder="Product – staging"></label>
          <label class="field"><span class="label">Signup URL</span><input id="siteUrl" value="${esc(e.url)}" placeholder="https://staging.yourproduct.com/signup"></label>
          <div class="row">${btn('cancelSite', 'Cancel', { cls: 'ghost' })}${btn('saveSite', e.id ? 'Save changes' : 'Add site', { cls: 'primary' })}</div>
        </div>
      </div>`
    : '';
  const table = S.sites.length
    ? `<div class="tablewrap"><table class="hover"><thead><tr><th>Name</th><th>Signup URL</th><th>Flows</th><th></th></tr></thead><tbody>
      ${S.sites
        .map(
          (s) => `<tr><td class="cell-main">${esc(s.name)}</td><td class="mono muted">${esc(s.url)}</td><td class="num-tab">${S.flows.filter((f) => f.siteId === s.id).length}</td>
          <td class="ops">${locked ? '' : `<span class="row-actions">${iconBtn('editSite', 'edit', 'Edit site', 'ghost small', `data-id="${s.id}"`)}${iconBtn('delSite', 'trash', 'Delete site', 'ghost small danger', `data-id="${s.id}"`)}</span>`}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : e
      ? ''
      : locked
        ? empty('globe', 'No sites', 'This version of the app came without sites.')
        : empty('globe', 'No sites yet', 'Add the staging URL where signup starts. Flows are recorded against a site.', btn('newSite', 'Add site', { cls: 'primary', ic: 'plus' }));
  return page({
    title: 'Sites',
    sub: 'Staging environments the bot is allowed to run against.',
    actions: locked || e || !S.sites.length ? '' : btn('newSite', 'Add site', { cls: 'primary', ic: 'plus' }),
    body: (locked ? lockedNote('Sites') : '') + form + table,
    narrow: true,
  });
}

// ======================= FLOWS =======================
// the sign-up: email → verification code → "What are you looking for?" (clicks) → first + last name → Create my account
const REQUIRED_FIELDS = ['email', 'otp', 'firstName', 'lastName'];
const OPTIONAL_FIELDS = [];

function viewFlows() {
  const locked = LOCKED();
  const list = `${locked ? '' : `<div id="recbox">${recBox()}</div>`}
    <div class="list-head"><span>Saved flows</span><span>${S.flows.length || ''}</span></div>
    ${
      S.flows.length
        ? S.flows
            .map(
              (f) => `<button class="li ${S.flow?.id === f.id ? 'sel' : ''}" data-act="openFlow" data-id="${f.id}">
          <span class="li-title">${esc(f.name)}</span><span class="li-side">${ago(f.updatedAt)}</span>
          <span class="li-meta">${esc(siteName(f.siteId))} · ${plural(f.stepCount, 'step')}</span></button>`,
            )
            .join('')
        : `<p class="muted small" style="padding:4px 10px">No flows yet.</p>`
    }`;
  const detail = S.flow
    ? flowEditor()
    : empty(
        'flow',
        S.flows.length ? 'Select a flow' : locked ? 'No flows' : 'Record your first flow',
        S.flows.length
          ? `Pick a flow on the left to ${locked ? 'test it' : 'review its steps and field mapping'}.`
          : locked
            ? 'This version of the app came without flows.'
            : 'Start a recording on the left, sign up once in the browser window that opens, then press Stop & save.',
      );
  return page({
    title: 'Flows',
    sub: locked ? 'The signup journeys this app tests, and how each field gets its value.' : 'Recorded signup journeys and how each field gets its value.',
    actions: locked ? '' : `<label class="btn ghost" title="Import a flow exported from this app">${icon('upload', 15)}Import<input type="file" accept=".json,application/json" data-change="importFlow" hidden></label>`,
    list,
    detail,
  });
}

function recBox() {
  const r = S.record;
  if (r.recording)
    return `<div class="rec-card on">
      <div class="t"><span class="rec-dot"></span>Recording “${esc(r.name)}”</div>
      <p class="small" style="color:var(--fg-2)">Sign up in the browser window on <b>${esc(r.site.name)}</b>. ${plural(r.steps.length, 'step')} captured.</p>
      <ol class="rec-steps">${r.steps
        .slice(-5)
        .map((s, k) => `<li data-n="${Math.max(1, r.steps.length - 4) + k}" title="${esc(stepSummary(s))}">${esc(stepSummary(s))}</li>`)
        .join('')}</ol>
      ${btn('stopRec', 'Stop & save', { cls: 'danger small', ic: 'stop', attrs: 'style="width:100%"' })}
    </div>`;
  if (!S.sites.length)
    return `<div class="rec-card"><div class="t">${icon('record', 15)}New recording</div><p class="small muted">Add a site first.</p><div style="margin-top:10px">${btn('goTab', 'Add a site', { cls: 'small', attrs: 'data-tab-go="sites"' })}</div></div>`;
  return `<div class="rec-card">
    <div class="t">${icon('record', 15)}New recording</div>
    <div class="stack">
      <label class="field"><span class="label">Site</span><select id="recSite">${opts(S.sites, S.flow?.siteId)}</select></label>
      <label class="field"><span class="label">Flow name</span><input id="recName" placeholder="Signup – full form"></label>
      <label class="field"><span class="label">Connection</span>${netSelect('id="recNet"', S.recNetwork)}</label>
      <label class="field"><span class="label">Browser</span>${browserSelect('id="recBrowser"', S.recBrowser)}</label>
      ${btn('startRec', 'Start recording', { cls: 'primary', attrs: 'style="width:100%"' })}
    </div>
  </div>`;
}

function isSecret(s) {
  return /password/i.test(s.field) || s.selector?.inputType === 'password';
}

function stepSummary(s) {
  const t = s.action === 'goto' ? s.url : s.selector?.label || s.selector?.text || s.selector?.css || '';
  const f = s.field && s.field !== 'none' ? ` → ${S.FT[s.field]?.label ?? s.field}` : '';
  const v = s.value && s.field === 'none' ? ` = "${isSecret(s) ? '••••' : s.value}"` : '';
  return `${s.action} ${t}${f}${v}`;
}

function coverage(f) {
  const has = new Set(f.steps.map((s) => s.field));
  const ok = (k) => (k === 'dob' ? has.has('dob') || (has.has('dobMonth') && has.has('dobDay') && has.has('dobYear')) : has.has(k));
  const mapped = REQUIRED_FIELDS.filter(ok).length;
  const submits = f.steps.filter((s) => s.isSubmit).length;
  const label = (k) => (k === 'dob' ? 'Date of birth' : S.FT[k].label);
  const chips = REQUIRED_FIELDS.map((k) => `<span class="chip ${ok(k) ? 'ok' : 'miss'}" title="${ok(k) ? 'Mapped to a step' : 'Not mapped to any step'}">${icon(ok(k) ? 'check' : 'x', 13)}${esc(label(k))}</span>`)
    .concat(OPTIONAL_FIELDS.map((k) => `<span class="chip ${ok(k) ? 'ok' : 'opt'}" title="Optional">${ok(k) ? icon('check', 13) : ''}${esc(S.FT[k].label)}</span>`))
    .concat(`<span class="chip ${submits ? 'ok' : 'miss'}">${icon(submits ? 'check' : 'x', 13)}Submit step</span>`)
    .join('');
  return `<section class="section">
    <div class="section-head"><div><h2 class="section-title">Field mapping</h2><p class="section-desc">Every required field should be filled by a step, and one click should be marked as the final submit.</p></div></div>
    <div class="mapping">
      <div class="mapping-figure">${mapped}<small>of ${REQUIRED_FIELDS.length} required</small></div>
      <div>${bar([{ n: mapped, cls: mapped === REQUIRED_FIELDS.length ? 'b-ok' : 'b-acc' }, { n: REQUIRED_FIELDS.length - mapped, cls: '' }])}</div>
    </div>
    <div class="chips" style="margin-top:12px">${chips}</div>
  </section>`;
}

// ---- searchable picker for Temp mail inboxes (values dialog, test-data grid) ----
/** `text` with the part matching `q` marked */
function markMatch(text, q) {
  const s = String(text ?? '');
  const i = q ? s.toLowerCase().indexOf(q) : -1;
  return i < 0 ? esc(s) : `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + q.length))}</mark>${esc(s.slice(i + q.length))}`;
}
/** an address as "name" (bold) + "@domain" (muted); the search match is marked */
function addrHtml(address, q = '') {
  const s = String(address ?? '');
  const at = s.lastIndexOf('@');
  const i = q ? s.toLowerCase().indexOf(q) : -1;
  // mark across the whole address, then split the marked text at the @
  const parts = at < 0 ? [s, ''] : [s.slice(0, at), s.slice(at)];
  const seg = (from, to) => {
    const a = Math.max(from, i), b = Math.min(to, i + q.length);
    const t = s.slice(from, to);
    if (i < 0 || a >= b) return esc(t);
    return `${esc(s.slice(from, a))}<mark>${esc(s.slice(a, b))}</mark>${esc(s.slice(b, to))}`;
  };
  return parts[1] ? `<span class="addr-local">${seg(0, at)}</span><span class="addr-dom">${seg(at, s.length)}</span>` : `<span class="addr-local">${seg(0, s.length)}</span>`;
}
/** the button that opens a picker: `valueHtml` (or the placeholder) and a chevron */
const pickBtn = (valueHtml, attrs = '', placeholder = 'Choose…') =>
  `<button type="button" class="ipick-btn" ${attrs}><span class="ipick-val">${valueHtml || `<span class="ipick-ph">${esc(placeholder)}</span>`}</span><span class="ipick-chev">${icon('chevD', 15)}</span></button>`;
const inboxPickBtn = (value, attrs = '', placeholder = 'Pick an inbox') => pickBtn(value ? addrHtml(value) : '', attrs, placeholder);

let closeInboxPicker = () => {};
/**
 * A drop-down list under (or above) `anchor`, with a search box when `search` is on.
 * items: { value, html(q) → the row's text (q = search, to mark the match), text (what search looks in), side (html), group }
 * onPick(value); `footer`: { value, label, ic } - an action row pinned at the bottom (e.g. "Make a new inbox").
 */
function openListPicker(anchor, { items, value = '', onPick, search = true, searchLabel = 'Search…', footer = null, emptyText = 'Nothing to pick', minWidth = 300 }) {
  if (anchor.classList.contains('open')) return closeInboxPicker(); // a second click on it closes it
  closeInboxPicker();
  const cur = String(value ?? '');
  const pop = document.createElement('div');
  pop.className = 'ipick-pop';
  pop.innerHTML = `${search ? `<div class="ipick-search">${icon('search', 15)}<input type="text" placeholder="${esc(searchLabel)}" aria-label="Search" spellcheck="false"><span class="ipick-count"></span></div>` : ''}
    <div class="ipick-list" role="listbox"></div>
    ${footer ? `<div class="ipick-foot"><button type="button" class="ipick-opt" data-v="${esc(footer.value)}"><span class="ipick-check">${icon(footer.ic || 'plus', 15)}</span><span class="ipick-main">${esc(footer.label)}</span></button></div>` : ''}`;
  document.body.appendChild(pop);
  anchor.classList.add('open');
  const input = $('input', pop);
  const list = $('.ipick-list', pop);
  const grouped = items.some((x) => x.group);
  let active = 0;
  const all = () => $$('.ipick-opt', pop);
  const setActive = (n) => {
    const o = all();
    if (!o.length) return;
    active = (n + o.length) % o.length;
    o.forEach((x, k) => x.classList.toggle('active', k === active));
    o[active].scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    const q = (input?.value || '').trim().toLowerCase();
    const shown = items.filter((x) => !q || String(x.text ?? '').toLowerCase().includes(q));
    const row = (x) => {
      const on = String(x.value) === cur;
      return `<button type="button" class="ipick-opt ${on ? 'sel' : ''}" role="option" data-v="${esc(x.value)}"><span class="ipick-check">${on ? icon('check', 15) : ''}</span><span class="ipick-main">${x.html(q)}</span>${x.side ? `<span class="ipick-side">${x.side}</span>` : ''}</button>`;
    };
    let html = '';
    if (grouped) {
      const groups = [...new Set(shown.map((x) => x.group || ''))];
      for (const g of groups) {
        const gs = shown.filter((x) => (x.group || '') === g);
        html += `${g ? `<div class="ipick-group">${esc(g)} · ${gs.length}</div>` : ''}${gs.map(row).join('')}`;
      }
    } else html = shown.map(row).join('');
    list.innerHTML = html || `<div class="ipick-empty">${items.length ? `Nothing matches “${esc((input?.value || '').trim())}”` : esc(emptyText)}</div>`;
    if (search) $('.ipick-count', pop).textContent = q ? `${shown.length} of ${items.length}` : '';
    const selIdx = all().findIndex((o) => o.classList.contains('sel'));
    setActive(q || selIdx < 0 ? 0 : selIdx);
  };
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, minWidth), innerWidth - 16);
    const below = innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 260 && above > below;
    const room = Math.max(160, (up ? above : below) - (footer ? 50 : 0) - (search ? 50 : 10));
    list.style.maxHeight = `${Math.min(360, room)}px`;
    pop.style.width = `${width}px`;
    pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px`;
    pop.style.top = up ? '' : `${r.bottom + 4}px`;
    pop.style.bottom = up ? `${innerHeight - r.top + 4}px` : '';
  };
  const done = (v) => {
    closeInboxPicker();
    if (v !== undefined) onPick(v);
  };
  const onKey = (e) => {
    // window capture runs before a dialog's own keys (Enter = OK, Escape = Cancel)
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'ArrowDown') setActive(active + 1);
    else if (e.key === 'ArrowUp') setActive(active - 1);
    else if (e.key === 'Enter') done(all()[active]?.dataset.v);
    else done();
  };
  const onDown = (e) => !pop.contains(e.target) && !anchor.contains(e.target) && done();
  const onScroll = (e) => !pop.contains(e.target) && done();
  pop.addEventListener('click', (e) => {
    const o = e.target.closest('.ipick-opt');
    if (o) done(o.dataset.v);
  });
  pop.addEventListener('mousemove', (e) => {
    const o = e.target.closest('.ipick-opt');
    const k = all().indexOf(o);
    if (o && k !== active) setActive(k);
  });
  input?.addEventListener('input', draw);
  window.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', done);
  closeInboxPicker = () => {
    closeInboxPicker = () => {};
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', done);
    anchor.classList.remove('open');
    pop.remove();
  };
  draw();
  place();
  (input || pop).focus?.();
}

/** the picker for Temp mail inboxes: grouped by mail service, mail counts on the right */
function openInboxPicker(anchor, { inboxes, value = '', onPick, allowNew = false, emptyText = 'No unused inboxes left' }) {
  const PROV = { outlook: 'Outlook', mailtm: 'mail.tm', guerrilla: 'Guerrilla Mail' };
  const ORDER = { outlook: 0, mailtm: 1, guerrilla: 2 };
  const several = new Set(inboxes.map((a) => a.provider || 'mailtm')).size > 1;
  const sorted = several ? [...inboxes].sort((a, b) => ORDER[a.provider || 'mailtm'] - ORDER[b.provider || 'mailtm']) : inboxes;
  openListPicker(anchor, {
    items: sorted.map((a) => ({
      value: a.address,
      text: a.address,
      html: (q) => addrHtml(a.address, q),
      side: a.unseen ? `<span class="ipick-tag" style="background:var(--accent-soft);color:var(--accent-fg)">${a.unseen} new</span>` : a.count ? `<span>${plural(a.count, 'mail')}</span>` : '',
      group: several ? PROV[a.provider || 'mailtm'] : '',
    })),
    value,
    onPick,
    searchLabel: `Search ${plural(inboxes.length, 'inbox', 'inboxes')}…`,
    footer: allowNew ? { value: '__new', label: 'Make a new inbox', ic: 'plus' } : null,
    emptyText,
    minWidth: 360,
  });
}

// ---- flow test with values typed in by the user ----
const MANUAL_KEY = 'lancaster.manualValues'; // kept on this PC only, for the next test
const loadManualValues = () => {
  try {
    return JSON.parse(localStorage.getItem(MANUAL_KEY) || 'null');
  } catch {
    return null;
  }
};

function manualFormHtml(v, errs, inboxes = []) {
  const wrap = (k, label, input, cls = '') =>
    `<label class="${cls} ${errs[k] ? 'bad' : ''}">${esc(label)}${input}${errs[k] ? `<span class="mv-err">${esc(errs[k])}</span>` : ''}</label>`;
  const txt = (k, label, extra = '', cls = '') => wrap(k, label, `<input data-mv="${k}" value="${esc(v[k] ?? '')}" ${extra}>`, cls);
  const sel = (k, label, list, blank) =>
    wrap(k, label, `<select data-mv="${k}"><option value="">${esc(blank)}</option>${list.map(([val, l]) => `<option value="${esc(val)}" ${String(v[k] ?? '') === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`);
  // only unused inboxes are offered (a successful run marks its inbox used)
  const picker = wrap(
    'email',
    `Email (an unused Outlook account · ${plural(inboxes.length, 'left', 'left')})`,
    `<input type="hidden" data-mv="email" value="${esc(v.email ?? '')}">${inboxPickBtn(v.email, 'data-mv-pick', inboxes.length ? 'Pick an account' : 'No unused Outlook accounts - add some on the Outlook tab')}`,
    'wide',
  );
  return `<span>Typed into the form exactly as entered. Saved on this PC for your next test. The verification code is read from the inbox (the code in the mail's <code>otp-code</code> box). If the run succeeds, the inbox is marked used and won't be offered again.</span>
    <div class="mv-grid">
      ${picker}
      ${txt('firstName', 'First name')}${txt('lastName', 'Last name')}
    </div>
    <div class="mv-bar"><button type="button" class="btn ghost small" data-mv-random>${icon('refresh', 13)}Random names</button><span class="faint small">New random first and last name (the email stays).</span></div>`;
}

/** Show the form; resolves with the checked values (also saved), or null when cancelled. */
async function manualValuesForm(start, { confirmText, validateOnly = false }) {
  let v = start || (await api('GET', '/api/sample-record'));
  let errs = {};
  let inboxes = await api('GET', '/api/mailboxes').catch(() => []);
  // the saved email is used up (or gone): start with the oldest unused inbox instead
  const lc = (s) => String(s ?? '').trim().toLowerCase();
  if (!inboxes.some((a) => lc(a.address) === lc(v.email))) v = { ...v, email: inboxes.at(-1)?.address ?? '' };
  for (;;) {
    const p = dialog({ title: 'Values for this test run', body: manualFormHtml(v, errs, inboxes), confirmText });
    const root = $('#modal');
    root.querySelector('.dialog')?.classList.add('wide');
    const read = () => {
      const out = { ...v };
      $$('[data-mv]', root).forEach((el) => (out[el.dataset.mv] = el.value));
      return out;
    };
    // listeners live on the dialog itself, so they survive redrawing the form
    const dlg = root.querySelector('.dialog');
    const redraw = () => ($('.dlg-body', root).innerHTML = manualFormHtml(v, errs, inboxes));
    dlg.addEventListener('click', (e) => {
      if (!e.target.closest('[data-mv-random]')) return;
      api('GET', '/api/sample-record')
        .then((s) => {
          v = { ...read(), firstName: s.firstName, lastName: s.lastName };
          errs = {};
          redraw();
        })
        .catch((err) => toast(err.message, true));
    });
    // the email: a searchable list of the unused inboxes; "+ Make a new inbox" creates one on Temp mail and picks it
    const setEmail = (email) => {
      v = { ...read(), email };
      delete errs.email;
      redraw();
    };
    dlg.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mv-pick]');
      if (!btn) return;
      e.preventDefault();
      openInboxPicker(btn, {
        inboxes,
        value: read().email,
        allowNew: false,
        onPick: (pick) => {
          if (pick !== '__new') return setEmail(pick);
          btn.disabled = true;
          $('.ipick-val', btn).innerHTML = '<span class="ipick-ph">Making a new inbox…</span>';
          api('POST', '/api/tempmail', { count: 1 })
            .then(({ made }) => {
              inboxes = [...made, ...inboxes];
              loadTempMail().catch(() => {});
              setEmail(made[0].address);
              toast('New inbox ' + made[0].address);
            })
            .catch((err) => {
              toast(err.message, true);
              redraw();
            });
        },
      });
    });
    const ok = await p;
    v = read(); // still in the page for a moment after the dialog closes
    if (!ok) return null;
    const { errors } = await api('POST', '/api/records/validate', v);
    if (!Object.keys(errors).length) {
      localStorage.setItem(MANUAL_KEY, JSON.stringify(v));
      if (validateOnly) toast('Values saved for the next test run');
      return v;
    }
    errs = errors; // show the problems next to the fields
  }
}

/** Dry run mode: say up front which steps a dry run will NOT test (everything after the Submit step). */
function dryStopNote(f) {
  let at = -1;
  for (let i = f.steps.length - 1; i >= 0; i--) if (f.steps[i].isSubmit) { at = i; break; }
  if (at < 0) return `<div class="note" style="margin:-14px 0 22px">${icon('info', 16)}<span>No step is marked <b>Submit</b>, so a dry run will run every step - including any click that creates an account.</span></div>`;
  const after = f.steps.length - 1 - at;
  if (!after) return '';
  const s = f.steps[at];
  const what = s.selector?.text || s.selector?.label || `step ${at + 1}`;
  return `<div class="note" style="margin:-14px 0 22px">${icon('info', 16)}<span>A dry run stops right before <b>step ${at + 1}</b> (“${esc(what)}”, marked <b>Submit</b>). The <b>${plural(after, 'step')}</b> after it (${at + 2}–${f.steps.length}) won't be tested. If that click creates the account, test the rest with <b>Real submit</b> on a test site. If it doesn't, untick <b>Submit</b> on it and tick it on the click that really creates the account.</span></div>`;
}

function flowEditor() {
  const f = S.flow;
  const dry = S.flowTest.dryRun;
  const locked = LOCKED();
  return `<div class="detail-head">
      <div class="dh-main">
        <input class="title-input" data-flow="name" value="${esc(f.name)}" aria-label="Flow name" ${locked ? 'readonly' : ''}>
        <div class="dh-meta">${locked ? `<span>${esc(siteName(f.siteId))}</span>` : `<select class="small" data-flow="siteId" title="Site" style="height:26px">${opts(S.sites, f.siteId)}</select>`}<span class="dot-sep">${plural(f.steps.length, 'step')}</span><span class="dot-sep">Updated ${ago(f.updatedAt)}</span></div>
      </div>
      <div class="dh-actions">
        ${
          locked
            ? ''
            : `${iconBtn('dupFlow', 'copy', 'Duplicate flow')}
        ${iconBtn('exportFlow', 'download', 'Export flow as JSON')}
        ${iconBtn('delFlow', 'trash', 'Delete flow', 'ghost small danger')}
        <span class="vsep"></span>
        ${btn('saveFlow', 'Save', { cls: `primary ${S.flowDirty ? 'dirty' : ''}`, title: 'Save (Ctrl+S)' })}`
        }
      </div>
    </div>
    <div class="detail-body">
      <div class="toolbar" style="margin-bottom:26px">
        <span class="toolbar-label">${icon('flask', 15)}Test run</span>
        <select id="dryCfg" title="Data used for the test run">
          <option value="">Generated test data</option>
          <option value="__manual" ${S.flowTest.data === '__manual' ? 'selected' : ''}>Values I enter myself…</option>
          ${S.configs.map((c) => `<option value="${c.id}" ${S.flowTest.data === c.id ? 'selected' : ''}>Data from: ${esc(c.name)}</option>`).join('')}
        </select>
        ${S.flowTest.data === '__manual' ? btn('editManual', 'Edit values', { cls: 'ghost small', ic: 'edit', title: 'Change the values this test types in' }) : ''}
        ${netSelect('id="testNet" title="Connection for the test run"', S.flowTest.network)}
        ${browserSelect('id="testBrowser" title="Browser for the test run"', S.flowTest.browser)}
        <div class="seg" role="group" aria-label="Submit mode">
          <button data-act="setDry" data-v="1" class="${dry ? 'on' : ''}" title="Fills the form and stops before the Submit step - no account is created">Dry run</button>
          <button data-act="setDry" data-v="0" class="${dry ? '' : 'on'}" title="Submits once and creates a real account">Real submit</button>
        </div>
        <span class="grow"></span>
        ${btn('dryRun', dry ? 'Run dry test' : 'Run and submit', { cls: dry ? '' : 'danger', ic: 'play' })}
      </div>
      ${dry ? dryStopNote(f) : ''}
      ${coverage(f)}
      <section class="section">
        <div class="section-head">
          <div><h2 class="section-title">Steps</h2><p class="section-desc">Replayed top to bottom. Field type decides where each value comes from on every run.</p></div>
          ${locked ? '' : btn('addStep', 'Add step', { cls: 'small', ic: 'plus' })}
        </div>
        <details class="disclosure" style="margin-bottom:12px"><summary>${icon('chevR', 14)}How flags work</summary>
          <div class="disclosure-body note">${icon('info', 16)}<span><b>Submit</b> marks the final “create account” click - a dry run stops right before it. <b>Rules</b> checks the edge-case rules (e.g. “email already exists”) after the step, useful on a <i>Next</i> button. <b>Optional</b> lets the run continue if the element is missing. <b>Type slowly</b> types key by key for masked inputs. The <b>Verification code</b> step waits for the code mailed to the run's Outlook account and types it into the code boxes.</span></div>
        </details>
        ${
          f.steps.length
            ? `<fieldset class="steps-lock" ${locked ? 'disabled' : ''}><div class="tablewrap"><table class="steps">
            <thead><tr><th class="num">#</th><th>Action</th><th>Target element</th><th>Field type</th><th>Value / format</th><th>Only if</th><th>Flags</th><th>Wait after</th><th></th></tr></thead>
            <tbody>${f.steps.map(stepRow).join('')}</tbody></table></div></fieldset>`
            : `<div class="panel">${empty('flow', 'No steps', 'Add a step, or record the flow again.', '', true)}</div>`
        }
      </section>
    </div>`;
}

const ACTIONS = ['goto', 'click', 'fill', 'select', 'check', 'uncheck', 'press', 'wait'];

function stepRow(s, i) {
  const ft = S.FT[s.field] || {};
  const sel = s.selector || { css: '', alternates: [] };
  let target;
  if (s.action === 'goto') target = `<input class="mono" style="width:100%" data-k="url" value="${esc(s.url || '')}" placeholder="/signup (relative to the site URL) or a full URL">`;
  else if (s.action === 'wait') target = '<span class="faint">-</span>';
  else
    target = `<div class="tl">${esc(sel.label || sel.text || '') || '<span class="faint">Unnamed element</span>'}${sel.tag ? ` <span class="muted">&lt;${esc(sel.tag)}${sel.inputType ? ` ${esc(sel.inputType)}` : ''}&gt;</span>` : ''}</div>
      <input class="mono" data-k="css" value="${esc(sel.css || '')}" placeholder="CSS selector">
      <details><summary>Fallbacks (${(sel.alternates || []).length}) · text · label</summary>
        <textarea class="mono" rows="3" data-k="alternates" placeholder="One selector per line">${esc((sel.alternates || []).join('\n'))}</textarea>
        <input data-k="selText" value="${esc(sel.text || '')}" placeholder="Visible text (buttons, links)">
        <input data-k="selLabel" value="${esc(sel.label || '')}" placeholder="Label">
      </details>
      ${s.action === 'press' ? `<div class="cell-hint">Key <input class="w-sm" data-k="key" value="${esc(s.key || 'Enter')}"></div>` : ''}`;

  const fieldCell = ['click', 'fill', 'select'].includes(s.action)
    ? `<select data-k="field">${[...S.catalog.fieldTypes, ...(S.catalog.fieldTypes.some((f) => f.value === s.field) || !S.FT[s.field] ? [] : [S.FT[s.field]])].map((f) => `<option value="${f.value}" ${f.value === s.field ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</select>
       ${s.value && !['none', 'static'].includes(s.field) ? `<div class="cell-hint">Recorded: ${esc(isSecret(s) ? '••••' : s.value)}</div>` : ''}`
    : '<span class="faint">-</span>';

  let valueCell = '';
  if (s.action === 'wait') valueCell = `<input type="number" class="w-num" data-k="value" value="${esc(s.value || '1000')}"> <span class="muted small">ms</span>`;
  else if (s.field === 'none' || s.field === 'static') {
    if (['fill', 'select'].includes(s.action)) valueCell = `<input data-k="value" type="${isSecret(s) ? 'password' : 'text'}" value="${esc(s.value || '')}" placeholder="Value">`;
  } else if (ft.formatHint) valueCell = `<input class="w-sm" data-k="format" value="${esc(s.format || '')}" placeholder="${esc(ft.formatHint.split(' | ')[0])}" title="Format options: ${esc(ft.formatHint)}"><div class="cell-hint">${esc(ft.formatHint)}</div>`;
  else valueCell = '<span class="muted small">From test data</span>';

  const w = s.when || {};
  const whenCell = `<select data-k="whenField"><option value="">Always</option>${[w.field].filter(Boolean)
    .map((f) => `<option value="${f}" ${w.field === f ? 'selected' : ''}>${esc(S.FT[f].label)} =</option>`)
    .join('')}</select>${w.field ? `<input class="w-sm" style="margin-top:5px;display:block" data-k="whenEquals" list="dl-${w.field}" value="${esc(w.equals || '')}">` : ''}`;

  const flag = (k, label, title) => `<label class="flag" title="${esc(title)}"><input type="checkbox" data-k="${k}" ${s[k] ? 'checked' : ''}>${label}</label>`;
  const flags =
    s.action === 'goto' || s.action === 'wait'
      ? ''
      : `<div class="flags">${flag('isSubmit', 'Submit', 'Final submit: a dry run stops here; rules are checked after it')}${flag('checkRules', 'Rules', 'Check edge-case rules after this step (e.g. a Next button)')}${flag('optional', 'Optional', "Don't fail the run if this element is missing")}${flag('typeSlowly', 'Type slowly', 'Type key by key (masked inputs like phone / DOB)')}</div>`;

  return `<tr data-i="${i}" class="${s.isSubmit ? 'submit' : ''} ${s.action === 'goto' ? 'goto' : ''}">
    <td class="num">${i + 1}</td>
    <td><select data-k="action" style="width:96px">${ACTIONS.map((a) => `<option ${a === s.action ? 'selected' : ''}>${a}</option>`).join('')}</select></td>
    <td class="target">${target}</td>
    <td>${fieldCell}</td>
    <td>${valueCell}</td>
    <td>${whenCell}</td>
    <td>${flags}</td>
    <td><input type="number" class="w-num" data-k="waitAfterMs" value="${s.waitAfterMs ?? ''}" placeholder="0 ms"></td>
    <td class="ops"><span class="row-actions">
      ${iconBtn('stepUp', 'up', 'Move up', 'ghost tiny')}${iconBtn('stepDown', 'down', 'Move down', 'ghost tiny')}${iconBtn('stepDup', 'copy', 'Duplicate step', 'ghost tiny')}${iconBtn('stepDel', 'trash', 'Delete step', 'ghost tiny danger')}
    </span></td>
  </tr>`;
}

function onStepEdit(el) {
  const i = Number(el.closest('tr').dataset.i);
  const s = S.flow.steps[i];
  const k = el.dataset.k;
  const v = el.type === 'checkbox' ? el.checked : el.value;
  let rerender = false;
  s.selector ??= { css: '', alternates: [] };
  switch (k) {
    case 'css':
      s.selector.css = v;
      break;
    case 'alternates':
      s.selector.alternates = v.split('\n').map((x) => x.trim()).filter(Boolean);
      break;
    case 'selText':
      s.selector.text = v || undefined;
      break;
    case 'selLabel':
      s.selector.label = v || undefined;
      break;
    case 'whenField':
      s.when = v ? { field: v, equals: v === 'jobStatus' ? 'Employed' : '' } : undefined;
      rerender = true;
      break;
    case 'whenEquals':
      if (s.when) s.when.equals = v;
      break;
    case 'waitAfterMs':
      s.waitAfterMs = v === '' ? undefined : Number(v);
      break;
    case 'field':
      s.field = v;
      if ((v === 'jobIndustry' || v === 'jobTitle') && !s.when) s.when = { field: 'jobStatus', equals: 'Employed' };
      if (v === 'middleName' || v === 'address2') s.optional = true;
      rerender = true;
      break;
    case 'action':
      s.action = v;
      rerender = true;
      break;
    case 'isSubmit':
      s.isSubmit = v;
      if (v) s.checkRules = true;
      rerender = true;
      break;
    default:
      s[k] = v;
  }
  markFlowDirty();
  if (rerender) render();
}

function markFlowDirty() {
  S.flowDirty = true;
  $('[data-act=saveFlow]')?.classList.add('dirty');
}

async function openFlow(id, force = false) {
  if (!force && S.flowDirty && S.flow?.id !== id && !(await ask('Discard unsaved changes?', 'Your edits to this flow have not been saved.', { confirmText: 'Discard', danger: true }))) return;
  S.flow = await api('GET', `/api/flows/${id}`);
  S.flowDirty = false;
  if (S.tab === 'flows') render();
}

async function saveFlow() {
  S.flow = await api('PUT', `/api/flows/${S.flow.id}`, S.flow);
  S.flowDirty = false;
  await loadFlows();
  render();
  toast('Flow saved');
}

// ======================= RULES =======================
const REGEN_FIELDS = ['email', 'firstName', 'lastName'];

function viewRules() {
  const body = `<p class="section-desc" style="margin-bottom:18px">After any step flagged <b>Submit</b> or <b>Rules</b>, the bot looks for these on the page. For example, when “email already exists” appears it generates a new email, re-fills every email field and clicks the same button again.
    Match plain text (case-insensitive) or a regex such as <code>/already (registered|exists)/i</code>.</p>
    ${S.rules.map(ruleCard).join('') || `<div class="panel">${empty('shield', 'No rules', 'Add a rule for each error message your signup can show.', btn('addRule', 'Add rule', { cls: 'primary', ic: 'plus' }), true)}</div>`}`;
  return page({
    title: 'Edge-case rules',
    sub: 'What the bot does when the site shows an error during a run.',
    actions: `${btn('resetRules', 'Reset to defaults', { cls: 'ghost' })}${btn('addRule', 'Add rule', { ic: 'plus' })}${btn('saveRules', 'Save', { cls: `primary ${S.rulesDirty ? 'dirty' : ''}`, title: 'Save (Ctrl+S)' })}`,
    body,
    narrow: true,
  });
}

function ruleCard(r, i) {
  return `<div class="rule ${r.enabled ? '' : 'off'}" data-ri="${i}">
    <div class="rule-head">
      <label class="switch" title="${r.enabled ? 'Enabled' : 'Disabled'}"><input type="checkbox" data-r="enabled" ${r.enabled ? 'checked' : ''}><span class="track"></span></label>
      <input class="title-input" data-r="name" value="${esc(r.name)}" aria-label="Rule name">
      ${iconBtn('delRule', 'trash', 'Delete rule', 'ghost small danger')}
    </div>
    <div class="grid3">
      <label class="field"><span class="label">Detect by</span><select data-r="detect.kind">${opts([{ id: 'text', name: 'Text visible on the page' }, { id: 'selector', name: 'Element visible (CSS)' }], r.detect.kind)}</select></label>
      <label class="field" style="grid-column: span 2"><span class="label">${r.detect.kind === 'text' ? 'Text or /regex/' : 'CSS selector'}</span><input class="mono" data-r="detect.value" value="${esc(r.detect.value)}"></label>
      <label class="field"><span class="label">Check after</span><select data-r="checkAfter">${opts([{ id: 'submit', name: 'Submit / Rules steps' }, { id: 'everyStep', name: 'Every step (slower)' }, { id: 'end', name: 'After the last step (result page)' }], r.checkAfter)}</select></label>
      <label class="field"><span class="label">Then</span><select data-r="action">${opts(
        [
          { id: 'regenerate', name: 'Regenerate fields and retry' },
          { id: 'retry', name: 'Click the same button again' },
          { id: 'login', name: 'Log in with the same email + password, continue' },
          { id: 'fail', name: 'Fail the run' },
          { id: 'pause', name: 'Pause the run for you' },
          { id: 'acceptTerms', name: 'Tick all boxes, click Continue' },
          { id: 'jobInfo', name: 'Pick the job again, Continue, “This information is correct”' },
          { id: 'clickContinue', name: 'Click Continue' },
          { id: 'success', name: 'Run succeeded' },
          { id: 'ignore', name: 'Ignore' },
        ],
        r.action,
      )}</select></label>
      <div class="grid2"><label class="field"><span class="label">Max retries</span><input type="number" data-r="maxRetries" value="${r.maxRetries}"></label><label class="field"><span class="label">Wait (ms)</span><input type="number" data-r="timeoutMs" value="${r.timeoutMs}"></label></div>
      <label class="field"><span class="label">Only after rule</span><select data-r="onlyAfter">${opts([{ id: '', name: '(always)' }, ...S.rules.filter((x) => x.id !== r.id).map((x) => ({ id: x.id, name: x.name }))], r.onlyAfter ?? '')}</select></label>
      ${r.action === 'retry' ? `<label class="field"><span class="label">Pause before clicking again (ms)</span><input type="number" data-r="waitMs" value="${r.waitMs ?? 4000}"></label>` : ''}
    </div>
    ${r.checkAfter === 'end' ? `<p class="muted" style="margin-top:10px">After the last step of a real run (a test with Real submit, or a batch), the bot keeps watching the page for up to <b>Wait</b> ms for the result. “Fail the run” rules are watched there too.</p>` : ''}
    ${r.action === 'acceptTerms' ? `<p class="muted" style="margin-top:10px">Ticks every box that isn't ticked yet (an “agree to all” box first), clicks <b>Continue</b>, waits for the page like after any button, then keeps watching for the result. Gives up after <b>Max retries</b> times on the same page.</p>` : ''}
    ${r.action === 'jobInfo' ? `<p class="muted" style="margin-top:10px">Picks this run's job status again, then job industry and job title when they show up (using the flow's own job steps), clicks <b>Continue</b>, then <b>This information is correct</b>, and keeps watching for the result.</p>` : ''}
    ${r.action === 'clickContinue' ? `<p class="muted" style="margin-top:10px">Clicks the page's <b>Continue</b> button, then keeps watching for the result.</p>` : ''}
    ${r.action === 'success' ? `<p class="muted" style="margin-top:10px">The run is green only once this shows up. If it doesn't within <b>Wait</b> ms, the run fails. Turn this rule off for sites that don't have this page.</p>` : ''}
    ${r.action === 'login' ? `<p class="muted" style="margin-top:10px">Clicks the “log in” link in the message, enters the run's email + password, clicks Log In, confirms the “Yes, I'm fit to…” prompt, then carries on with the next step. If it gets stuck, the run pauses for you (visible browser).</p>` : ''}
    ${r.action === 'fail' ? `<label class="flag" style="margin-top:12px"><input type="checkbox" data-r="markEmailUsed" ${r.markEmailUsed ? 'checked' : ''}> Also mark the run's Outlook account <b>used</b> (the address can't be used again, e.g. the account was put on hold)</label>` : ''}
    ${r.action === 'pause' ? `<p class="muted" style="margin-top:10px">The run stops where it is - like pressing <b>Take over</b> - and the live panel comes up. Sort it out in the browser (or use <b>Switch email</b>), then press <b>Resume auto</b>. It is watched on every page, whatever “Check after” says.</p>` : ''}
    ${r.detect.kind === 'text' && (r.action === 'fail' || r.action === 'success' || r.action === 'pause') ? `<p class="muted small" style="margin-top:8px">Caught even when it only shows for a moment (a toast), on any page of the run.</p>` : ''}
    ${r.action === 'regenerate' ? `<div class="field" style="margin-top:14px"><span class="label">Regenerate</span><div class="regen">${REGEN_FIELDS.map((f) => `<label><input type="checkbox" data-rregen="${f}" ${r.regenerate.includes(f) ? 'checked' : ''}>${esc(S.FT[f].label)}</label>`).join('')}</div></div>` : ''}
  </div>`;
}

function onRuleEdit(el) {
  const r = S.rules[Number(el.closest('[data-ri]').dataset.ri)];
  if (el.dataset.rregen) {
    const f = el.dataset.rregen;
    r.regenerate = el.checked ? [...new Set([...r.regenerate, f])] : r.regenerate.filter((x) => x !== f);
  } else {
    const k = el.dataset.r;
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    setPath(r, k, v);
    if (['enabled', 'detect.kind', 'action'].includes(k)) {
      S.rulesDirty = true;
      return render();
    }
  }
  S.rulesDirty = true;
  $('[data-act=saveRules]')?.classList.add('dirty');
}

// ======================= BOT SETUP (configs) =======================
function newConfig() {
  return {
    id: '',
    name: 'New bot setup',
    siteId: S.flow?.siteId || S.sites[0]?.id || '',
    flowId: S.flow?.id || S.flows[0]?.id || '',
    count: 5,
    concurrency: 1,
    headless: false,
    slowMoMs: 0,
    stepTimeoutMs: 15000,
    browserChannel: S.catalog.browsers[0]?.value ?? 'chromium', // a variant lists its default first
    network: 'direct',
    success: { kind: 'none', value: '', timeoutMs: 15000 },
    data: clone(S.catalog.defaultData),
    // by default every run gets a new Temp mail inbox (its verification code can be read) and random names;
    // "Use my test data" picks the first set that has unused rows
    dataSource: 'generated',
    datasetId: (S.datasets.find((d) => d.summary.new > 0) ?? S.datasets[0])?.id ?? '',
    datasetPick: 'new',
    pacing: defaultPacing(),
  };
}

/** How many rows of the setup's test-data set a run may take right now (unused, or unused + failed). */
function dsReady(c) {
  const s = S.datasets.find((x) => x.id === c.datasetId)?.summary;
  if (!s) return 0;
  return c.datasetPick === 'newAndFailed' ? s.readyWithFailed ?? s.new + s.failed : s.ready ?? s.new;
}

/**
 * Test data: the number of runs is 1 … the rows ready in the set. `reset` (new setup, another set or row choice)
 * sets it to every ready row; otherwise it only comes down when fewer rows are ready than it says.
 */
/** test data: no run count to set - a run takes every unused row (breeder runs: one row per picked breeder) */
function fitRunCount(c) {
  if (c.dataSource === 'dataset') c.count = 0;
  else if (!(Number(c.count) >= 1)) c.count = 1;
}
const defaultPacing = () => ({ enabled: true, stepMinMs: 600, stepMaxMs: 1600, typeMinMs: 10, typeMaxMs: 30, afterClickMinMs: 1500, afterClickMaxMs: 3500 });

function comboCount(d) {
  const st = d.jobStatuses.length ? d.jobStatuses : S.catalog.jobStatuses;
  const ni = d.jobIndustries.length || S.catalog.jobIndustries.length;
  const nt = d.jobTitles.length || S.catalog.jobTitles.length;
  return st.reduce((n, s) => n + (s === 'Employed' ? ni * nt : 1), 0);
}

function viewConfigs() {
  const list = `<div class="list-head"><span>Bot setups</span><span>${S.configs.length || ''}</span></div>
    ${
      S.configs
        .map(
          (c) => `<button class="li ${S.config?.id === c.id && c.id ? 'sel' : ''}" data-act="openConfig" data-id="${c.id}">
          <span class="li-title">${esc(c.name)}</span><span class="li-side">${c.dataSource === 'dataset' ? 'own data' : `${c.count} runs`}</span>
          <span class="li-meta">${esc(flowName(c.flowId))} · ${esc(siteName(c.siteId))}</span></button>`,
        )
        .join('') || `<p class="muted small" style="padding:4px 10px">No setups yet.</p>`
    }`;
  const detail = S.config
    ? configForm()
    : empty(
        'sliders',
        S.configs.length ? 'Select a bot setup' : 'Create a bot setup',
        'A bot setup ties a recorded flow to the data it should use, the job combinations to cover and how many runs to make.',
        S.flows.length ? btn('newConfig', 'New bot setup', { cls: 'primary', ic: 'plus' }) : btn('goTab', 'Record a flow first', { attrs: 'data-tab-go="flows"' }),
      );
  return page({
    title: 'Bot setup',
    sub: 'What to run, with which data, and how.',
    actions: btn('newConfig', 'New bot setup', { cls: 'primary', ic: 'plus' }),
    list,
    detail,
  });
}

function inp(path, label, type = 'text', extra = '', help = '') {
  const v = getPath(S.config, path);
  if (type === 'checkbox') return `<label class="check"><input type="checkbox" data-cfg="${path}" ${v ? 'checked' : ''}><span>${label}</span></label>`;
  return `<label class="field"><span class="label">${label}</span><input type="${type}" data-cfg="${path}" value="${esc(v ?? '')}" ${extra}>${help ? `<span class="help">${help}</span>` : ''}</label>`;
}
function sel(path, label, list, help = '') {
  const v = getPath(S.config, path);
  return `<label class="field"><span class="label">${label}</span><select data-cfg="${path}">${list.map(([val, lab]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>${help ? `<span class="help">${help}</span>` : ''}</label>`;
}

function checklist(path, items, { search = false, height = 220, cols = 2 } = {}) {
  const selected = getPath(S.config, path);
  return `<div class="checklist" data-path="${path}">
    <div class="checklist-head">
      ${search ? '<input class="filter" placeholder="Search…" data-filter>' : ''}
      ${btn('checkAll', search ? 'All shown' : 'All', { cls: 'tiny ghost' })}${btn('checkNone', 'None', { cls: 'tiny ghost' })}
      <span data-count>${countText(selected.length, items.length)}</span>
    </div>
    <div class="checks ${cols === 1 ? 'one' : ''}" style="max-height:${height}px">
      ${items.map((it) => `<label data-label="${esc(it.label.toLowerCase())}"><input type="checkbox" data-cfglist="${path}" value="${esc(it.value)}" ${selected.includes(it.value) ? 'checked' : ''}>${esc(it.label)}</label>`).join('')}
    </div></div>`;
}
const countText = (n, total) => (n ? `${n} of ${total}` : `All ${total}`);

function startLabel(c) {
  if (c.dataSource === 'dataset') return c.datasetId ? `Start ${plural(dsReady(c), 'run')}` : 'Start runs';
  return `Start ${plural(Number(c.count) || 0, 'run')}`;
}

const setting = (title, desc, content) => `<section class="setting"><div class="setting-label"><h4>${title}</h4>${desc ? `<p>${desc}</p>` : ''}</div><div class="setting-body">${content}</div></section>`;

function configForm() {
  const c = S.config;
  const d = c.data;
  const cat = S.catalog;
  // the setup's site / flow may have been deleted or re-recorded: the dropdowns would then *show* the first
  // option while the setup still points at the missing one (→ "Pick a flow" on Start). Take what's shown.
  if (!S.sites.some((s) => s.id === c.siteId) && S.sites.length) (c.siteId = S.sites[0].id), (S.configDirty = true);
  const flowsForSite = S.flows.filter((f) => f.siteId === c.siteId);
  if (!flowsForSite.some((f) => f.id === c.flowId)) {
    const next = flowsForSite[0]?.id || '';
    if (next !== c.flowId) (c.flowId = next), (S.configDirty = true);
  }
  const employed = !d.jobStatuses.length || d.jobStatuses.includes('Employed');
  c.pacing = { ...defaultPacing(), ...c.pacing }; // setups saved before pacing existed
  // setups saved with the old slow typing default (60-170 ms a key) get the new fast default
  if (c.pacing.typeMinMs === 60 && c.pacing.typeMaxMs === 170) Object.assign(c.pacing, { typeMinMs: defaultPacing().typeMinMs, typeMaxMs: defaultPacing().typeMaxMs });
  return `<div class="detail-head">
      <div class="dh-main">
        <input class="title-input" data-cfg="name" value="${esc(c.name)}" aria-label="Setup name">
        <div class="dh-meta"><span>${esc(flowName(c.flowId))}</span><span class="dot-sep">${esc(siteName(c.siteId))}</span><span class="dot-sep">${c.dataSource === 'dataset' ? 'Your test data' : 'Generated data'}</span></div>
      </div>
      <div class="dh-actions">
        ${c.id ? iconBtn('dupConfig', 'copy', 'Duplicate setup') + iconBtn('delConfig', 'trash', 'Delete setup', 'ghost small danger') + '<span class="vsep"></span>' : ''}
        ${btn('saveConfig', 'Save', { cls: S.configDirty ? 'dirty' : '', title: 'Save (Ctrl+S)' })}
        ${btn('cfgDryRun', 'Dry run', { ic: 'flask' })}
        ${btn('startRun', startLabel(c), { cls: 'primary', ic: 'play' })}
      </div>
    </div>
    <div class="detail-body">
      ${setting('Target', 'The site and the recorded flow to replay.', `<div class="grid2">
        <label class="field"><span class="label">Site</span><select data-cfg="siteId">${opts(S.sites, c.siteId)}</select></label>
        <label class="field"><span class="label">Flow</span><select data-cfg="flowId">${flowsForSite.length ? opts(flowsForSite, c.flowId) : '<option value="">No flows for this site</option>'}</select></label>
      </div>`)}
      ${setting('Execution', `Every run opens a fresh, isolated browser with its own random fingerprint (window, screen, CPU, memory, graphics card, canvas / WebGL / audio, time zone matched to the IP). ${cat.fingerprintsUsed.toLocaleString()} made so far, never the same twice.`, `<div class="grid3">
        ${
          c.dataSource === 'dataset'
            ? `<div class="field"><span class="label">Runs</span><div class="runs-auto">${c.datasetId ? `<b>${plural(dsReady(c), 'run')}</b><br><span class="faint small">one per unused test-data row</span>` : '<span class="faint">Choose a test-data set below</span>'}</div><div class="cell-hint">Breeder runs use one row per breeder you pick.</div></div>`
            : inp('count', 'Number of runs', 'number', 'min="1" max="10000"')
        }
        ${sel('browserChannel', 'Browser', BROWSER_OPTS().map(([v, l]) => [v, l]))}
        ${inp('stepTimeoutMs', 'Step timeout (ms)', 'number')}
        ${inp('slowMoMs', 'Slow motion (ms)', 'number')}
        ${sel('network', 'Connection', NETWORK_OPTS())}
      </div>
      ${inp('headless', 'Run in the background (no visible browser window)', 'checkbox')}
      ${c.network === 'proxy' ? `<div class="note">${icon('info', 16)}<span>Uses the settings on the <a href="#proxy" data-act="goProxy">Proxy</a> screen.${S.proxy && !S.proxy.valid ? ' <b class="err">No proxies saved yet.</b>' : ''}</span></div>` : ''}`)}
      ${setting('Human pacing', 'Random pauses so each run moves at a person’s speed: a short gap before every step, and typing one key at a time.', `
        ${inp('pacing.enabled', 'Pause like a person between steps and while typing', 'checkbox')}
        <div class="grid2" style="margin-top:12px">
          <div class="grid2">${inp('pacing.stepMinMs', 'Gap between steps - min (ms)', 'number', 'min="0" step="100"')}${inp('pacing.stepMaxMs', 'max (ms)', 'number', 'min="0" step="100"')}</div>
          <div class="grid2">${inp('pacing.typeMinMs', 'Between keystrokes - min (ms)', 'number', 'min="0" step="10"')}${inp('pacing.typeMaxMs', 'max (ms)', 'number', 'min="0" step="10"')}</div>
          <div class="grid2" title="After a click on Next / Continue / Create account (or any step flagged Rules or Submit), once the page has finished loading">${inp('pacing.afterClickMinMs', 'After Next / Continue / Submit - min (ms)', 'number', 'min="0" step="100"')}${inp('pacing.afterClickMaxMs', 'max (ms)', 'number', 'min="0" step="100"')}</div>
        </div>`)}
      ${setting('Account data', 'Every run takes an unused account from the Outlook tab; the names and other details are made up as it runs.', generatedDataFields(c, d, cat))}
      ${S.preview ? previewTable() : ''}
    </div>`;
}

function datasetInfo(c) {
  const ds = S.datasets.find((x) => x.id === c.datasetId);
  if (!ds) return `<div class="note">${icon('info', 16)}<span>Choose a set, or create one on the <a href="#data" data-act="goData">Test data</a> screen by typing rows in or importing Excel.</span></div>`;
  return `<p class="muted small">Each run takes the next ready row and marks it used or failed. Rows with errors are skipped. If an edge-case rule fires on your data, the row is marked failed with the reason instead of being changed. <a href="#data" data-act="goData">Edit test data</a></p>`;
}

function generatedDataFields(c, d, cat) {
  const free = (S.tm.list || []).filter((a) => !a.usedAt).length;
  const olFree = (S.ol.list || []).filter((a) => !a.usedAt && a.status === 'ready').length;
  const outlook = true; // Outlook accounts only
  return `<div class="grid3" style="margin-bottom:10px"><div class="field"><span class="label">Email from</span><div class="muted small" style="padding-top:6px">An unused account from the Outlook tab</div></div></div>
    <p class="muted small"><b>Email:</b> ${
      outlook
        ? `each run takes an unused, signed-in account from the <b>Outlook</b> tab (${plural(olFree, 'account', 'accounts')} ready right now${olFree ? '' : ' - <a href="#outlook" data-act="goTab" data-tab-go="outlook">add or sign in some</a>'}) and reads the verification code from its inbox and Junk folder. When none is left, the next run stops with a message.`
        : `each run takes an unused inbox from the <b>Temp mail</b> tab (${plural(free, 'unused inbox', 'unused inboxes')} right now; a new one is made only when none is left) and reads the verification code from it.`
    } A run that succeeds (dry or real) marks its address used; after a failed run it stays free for the next one. First and last names are random.</p>
    <div>${btn('previewData', S.preview ? 'Regenerate sample' : 'Preview sample data', { cls: 'small', ic: 'refresh' })}</div>`;
}

function jobFieldsets(c, d, cat, employed) {
  return setting(
    'Job combinations',
    `<span id="comboCount">${comboCount(d).toLocaleString()} possible combinations</span>. Nothing ticked means all options.${c.dataSource === 'dataset' ? ' Only used for rows with a blank job status.' : ''}`,
    `<div class="grid3">
      <div class="stack">
        <div><div class="cl-title">Job status</div>${checklist('data.jobStatuses', cat.jobStatuses.map((s) => ({ value: s, label: s })), { height: 140, cols: 1 })}</div>
        ${sel('data.comboMode', 'How to pick', [['random', 'Random from the ticked options'], ['cycle', 'Cycle through every combination']])}
      </div>
      <div class="${employed ? '' : 'dim'}"><div class="cl-title"><span>Industry</span>${employed ? '' : '<span class="faint">Employed only</span>'}</div>${checklist('data.jobIndustries', cat.jobIndustries.map((s) => ({ value: s, label: s })), { search: true, height: 300, cols: 1 })}</div>
      <div class="${employed ? '' : 'dim'}"><div class="cl-title"><span>Job title</span>${employed ? '' : '<span class="faint">Employed only</span>'}</div>${checklist('data.jobTitles', cat.jobTitles.map((s) => ({ value: s, label: s })), { search: true, height: 300, cols: 1 })}</div>
    </div>
    ${c.dataSource === 'dataset' ? '' : `<div>${btn('previewData', S.preview ? 'Regenerate sample' : 'Preview sample data', { cls: 'small', ic: 'refresh' })}</div>`}`,
  );
}

function previewTable() {
  const p = S.preview;
  return setting(
    'Sample data',
    'What generated accounts will look like with these settings.',
    `<div class="tablewrap"><table class="runs"><thead><tr><th>Email</th><th>First name</th><th>Last name</th></tr></thead><tbody>
    ${p.identities
      .map(
        (i) => `<tr><td><span class="muted">an unused Outlook account</span></td><td>${esc(i.firstName)}</td><td>${esc(i.lastName)}</td></tr>`,
      )
      .join('')}
    </tbody></table></div>`,
  );
}

function onCfgEdit(el) {
  const c = S.config;
  if (el.dataset.cfglist) {
    const path = el.dataset.cfglist;
    const list = getPath(c, path);
    const next = el.checked ? [...new Set([...list, el.value])] : list.filter((x) => x !== el.value);
    setPath(c, path, next);
    updateChecklistCount(el.closest('.checklist'));
  } else {
    const path = el.dataset.cfg;
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    setPath(c, path, v);
    if (path === 'siteId') {
      const f = S.flows.find((x) => x.siteId === v);
      c.flowId = f?.id || '';
    }
    // another set / row choice / switch to test data → one run per ready row (you can lower it)
    if (['dataSource', 'datasetId', 'datasetPick'].includes(path)) fitRunCount(c, true);
    if (['siteId', 'flowId', 'success.kind', 'data.passwordMode', 'data.emailSource', 'network', 'dataSource', 'datasetId', 'datasetPick'].includes(path) && el.tagName === 'SELECT') {
      S.configDirty = true;
      return render();
    }
    if (path === 'count') {
      const b = $('[data-act=startRun]');
      if (b) b.innerHTML = `${icon('play', 15)}${startLabel(c)}`;
    }
  }
  if (el.dataset.cfglist?.startsWith('data.job')) {
    const cc = $('#comboCount');
    if (cc) cc.textContent = `${comboCount(c.data).toLocaleString()} possible combinations`;
    if (el.dataset.cfglist === 'data.jobStatuses') {
      S.configDirty = true;
      return render();
    }
  }
  S.configDirty = true;
  $('[data-act=saveConfig]')?.classList.add('dirty');
}

function updateChecklistCount(box) {
  const path = box.dataset.path;
  const total = $$('input[type=checkbox]', box).length;
  $('[data-count]', box).textContent = countText(getPath(S.config, path).length, total);
}

function checklistBulk(b, on) {
  const box = b.closest('.checklist');
  const path = box.dataset.path;
  const list = new Set(getPath(S.config, path));
  for (const lbl of $$('.checks label', box)) {
    if (lbl.style.display === 'none') continue;
    const cb = $('input', lbl);
    cb.checked = on;
    if (on) list.add(cb.value);
    else list.delete(cb.value);
  }
  setPath(S.config, path, [...list]);
  updateChecklistCount(box);
  const cc = $('#comboCount');
  if (cc) cc.textContent = `${comboCount(S.config.data).toLocaleString()} possible combinations`;
  S.configDirty = true;
  $('[data-act=saveConfig]')?.classList.add('dirty');
  if (path === 'data.jobStatuses') render();
}

async function saveConfig(silent = false) {
  if (!S.config.flowId) throw new Error('Choose a flow first (record one on the Flows screen)');
  // no longer offered in the setup: one run at a time, and the result-page rules decide success
  S.config.concurrency = 1;
  S.config.success = { kind: 'none', value: '', timeoutMs: S.config.success?.timeoutMs ?? 15000 };
  fitRunCount(S.config); // test data: every unused row, no count
  S.config = await api('POST', '/api/configs', S.config);
  S.configDirty = false;
  await loadConfigs();
  if (!silent) {
    render();
    toast('Bot setup saved');
  }
}

async function startBatch(body) {
  const { id } = await api('POST', '/api/runs', body);
  S.batch = await api('GET', `/api/runs/${id}`);
  S.expanded = new Set(body.dryRun ? [0] : []);
  await loadRuns();
  setTab('runs');
}

// ======================= RUNS =======================
function viewRuns() {
  const list = `<div class="list-head"><span>Batches</span><span>${S.runs.length || ''}</span></div>
    ${
      S.runs
        .map((b) => {
          const c = b.counts || {};
          const ok = (c.success || 0) + (c['dry-run-ok'] || 0);
          const status = b.active ? 'running' : b.status;
          return `<button class="li ${S.batch?.id === b.id ? 'sel' : ''}" data-act="openBatch" data-id="${b.id}">
          <span class="li-title">${b.dryRun ? `${icon('flask', 13)} ` : ''}${esc(b.configName)}</span><span class="li-side">${ago(b.startedAt)}</span>
          <span class="li-meta">${STATUS_LABEL[status] ?? status} · ${ok}/${b.total}${c.failed ? ` · ${c.failed} failed` : ''}</span>
          ${bar([{ n: ok, cls: 'b-ok' }, { n: c.failed || 0, cls: 'b-bad' }, { n: (c.running || 0) + (b.active ? c.pending || 0 : 0), cls: 'b-run' }, { n: Math.max(0, b.total - ok - (c.failed || 0) - (c.running || 0) - (b.active ? c.pending || 0 : 0)), cls: '' }])}
          </button>`;
        })
        .join('') || `<p class="muted small" style="padding:4px 10px">No runs yet.</p>`
    }`;
  const detail = S.batch
    ? batchView(S.batch)
    : empty('activity', S.runs.length ? 'Select a batch' : 'No runs yet', 'Start a dry run from a flow, or a batch from a bot setup. Progress, per-step logs and screenshots show up here.', S.configs.length ? btn('goTab', 'Open bot setups', { attrs: 'data-tab-go="configs"' }) : '');
  return page({
    title: 'Runs',
    sub: 'Live progress, results and logs for every batch.',
    actions: btn('resetFp', 'Reset browser profiles', { cls: 'ghost', ic: 'refresh', title: 'Allow browser-profile combinations to be used again' }),
    list,
    detail,
  });
}

function logLine(d) {
  return `<div><span class="t">${new Date(d.t || Date.now()).toLocaleTimeString()}</span>${esc(d.msg)}</div>`;
}

function batchView(b) {
  const counts = {};
  for (const r of b.runs) counts[r.status] = (counts[r.status] || 0) + 1;
  const running = b.status === 'running';
  const ok = (counts.success || 0) + (counts['dry-run-ok'] || 0);
  const failed = counts.failed || 0;
  const inflight = (counts.running || 0) + (counts.pending || 0);
  const logs = S.logs.filter((l) => !l.batchId || l.batchId === b.id);
  return `<div class="detail-head">
      <div class="dh-main">
        <div class="row" style="gap:10px"><h2 class="page-title" style="font-size:17px">${b.dryRun ? 'Dry run · ' : ''}${esc(b.configName)}</h2>${pill(b.status)}${running && b.paused ? '<span class="pill warn">Paused</span>' : ''}</div>
        <div class="dh-meta"><span>${esc(b.flowName)}</span><span class="dot-sep">${esc(b.siteName)}</span>${b.breeders ? `<span class="dot-sep">${plural(b.breeders, 'breeder')} from Airbreed</span>` : ''}${b.datasetName ? `<span class="dot-sep">Test data: ${esc(b.datasetName)}</span>` : ''}${b.network === 'proxy' ? '<span class="dot-sep">Via proxy</span>' : ''}${b.browser ? `<span class="dot-sep">${esc(browserLabel(b.browser))}</span>` : ''}<span class="dot-sep">${fmtTime(b.startedAt)}</span><span class="dot-sep">${duration(b.startedAt, b.finishedAt)}</span></div>
      </div>
      <div class="dh-actions">
        ${running && !b.dryRun ? (b.paused ? btn('resumeBatch', 'Resume', { cls: 'primary', ic: 'play', title: 'The runs you paused go on, and new runs start again' }) : btn('pauseBatch', 'Pause', { ic: 'pause', title: 'No new run starts, and the runs going now wait at their current step' })) : ''}
        ${running ? btn('stopBatch', 'Stop', { cls: 'danger', ic: 'stop' }) : iconBtn('delBatch', 'trash', 'Delete batch', 'ghost small danger')}
        <span class="btn-group">${btn('saveExport', 'Export Excel', { ic: 'download', attrs: `data-url="/api/runs/${esc(b.id)}/xlsx"`, title: 'Every iteration: status, data used, browser fingerprint, IP - plus a sheet with every step. Saved to the export folder.' })}${btn('saveExport', 'CSV', { attrs: `data-url="/api/runs/${esc(b.id)}/csv"`, title: 'Same columns as the Excel Runs sheet. Saved to the export folder.' })}${btn('copyCsv', 'Copy CSV', { ic: 'copy', attrs: `data-url="/api/runs/${esc(b.id)}/csv"`, title: 'Copy the results as CSV text, to paste anywhere' })}</span>
      </div>
    </div>
    <div class="detail-body">
      <div class="stats">
        <div class="stat"><div class="stat-label">Runs</div><div class="stat-value">${b.total}</div></div>
        <div class="stat ok"><div class="stat-label">${b.dryRun ? 'Dry run OK' : 'Succeeded'}</div><div class="stat-value">${ok}</div></div>
        <div class="stat ${failed ? 'bad' : ''}"><div class="stat-label">Failed</div><div class="stat-value">${failed}</div></div>
        <div class="stat"><div class="stat-label">${running ? 'In progress' : 'Stopped / skipped'}</div><div class="stat-value">${running ? inflight : counts.stopped || 0}</div></div>
      </div>
      <div style="margin:12px 0 22px">${bar([{ n: ok, cls: 'b-ok' }, { n: failed, cls: 'b-bad' }, { n: counts.running || 0, cls: 'b-run' }, { n: (counts.pending || 0) + (counts.stopped || 0), cls: '' }])}</div>
      <div class="tablewrap"><table class="runs"><thead><tr><th class="num">#</th><th>Status</th><th>Account</th><th>Code</th><th>Browser profile</th><th>Problem</th><th></th></tr></thead><tbody>
        ${b.runs.map((r) => runRow(r)).join('')}
      </tbody></table></div>
      <details class="console" open>
        <summary>${icon('chevR', 14)}${icon('terminal', 15)}Log <span class="faint small" style="font-weight:400">${plural(logs.length, 'line')} this session</span></summary>
        <div id="logs">${logs.map(logLine).join('')}</div>
      </details>
    </div>`;
}

/** "Stopped before step 7 · 21 steps not tested" (full text in the tooltip / report) */
function dryStopShort(r) {
  const at = r.log.find((l) => l.status === 'would-submit');
  const left = r.log.filter((l) => l.status === 'not-reached').length;
  return at && left ? `Stopped before step ${at.stepIndex + 1} (Submit) · ${plural(left, 'step')} not tested` : r.note;
}

function runRow(r) {
  const i = r.identity;
  const open = S.expanded.has(r.index);
  const row = `<tr class="clickable ${open ? 'open' : ''}" data-act="toggleRun" data-idx="${r.index}">
    <td class="num"><span class="caret">${icon('chevR', 12)}</span>${r.index + 1}</td>
    <td>${pill(r.status)}</td>
    <td>${i ? `<div class="cell-main">${esc([i.firstName, i.lastName].filter(Boolean).join(' '))}</div><div class="cell-sub">${esc(i.email)}</div>` : '<span class="faint">-</span>'}${r.breeder ? `<div class="cell-sub run-breeder" title="${esc(r.breeder.url)}">${icon('users', 11)} ${esc(r.breeder.name)}${r.breederVisitedAt ? ' · profile opened' : ''}</div>` : ''}</td>
    <td class="mono">${esc(i?.otp ?? '')}</td>
    <td class="mono muted" style="font-size:11.5px">${esc(r.fingerprint?.key ?? '')}${r.proxy ? `<div class="cell-sub" title="${esc(r.proxy.label)}">via ${esc(r.proxy.ip ? `${r.proxy.ip} ${r.proxy.country || ''}` : 'proxy')}</div>` : ''}</td>
    <td class="cell-err">${r.failedStep !== undefined ? `<b>Step ${r.failedStep + 1}:</b> ` : ''}${esc(r.error ?? '')}${
      !r.error && r.note ? `<span style="color:var(--warn, #d97706)" title="${esc(r.note)}">${icon('info', 13)} ${esc(dryStopShort(r))}</span>` : ''
    }</td>
    <td class="ops"><span style="display:inline-flex;gap:4px">${
      (r.status === 'failed' || r.status === 'stopped') && !S.batch?.dryRun && S.batch?.configId
        ? btn('retryRun', 'Retry', { cls: 'tiny', ic: 'refresh', title: r.breeder ? `Run this again for ${r.breeder.name} - a new run, same bot setup` : 'Run this again - a new run, same bot setup (same test-data row if it is still unused)', attrs: `data-idx="${r.index}"` })
        : ''
    }${r.screenshot ? `<a class="btn ghost tiny" href="/shots/${esc(r.screenshot)}" target="_blank" onclick="event.stopPropagation()" title="Screenshot of the final page">${icon('image', 13)}Shot</a>` : ''}${
      r.status !== 'pending' ? btn('copyReport', 'Report', { cls: 'ghost tiny', ic: 'copy', title: 'Copy a troubleshooting report for this run (steps, selectors, what was on the page) - personal data removed', attrs: `data-idx="${r.index}"` }) : ''
    }</span></td>
  </tr>`;
  if (!open) return row;
  const lines = r.log
    .map(
      (l) =>
        `<div class="steplog-line">${pill(l.status)}<span class="s">#${l.stepIndex + 1}</span><span>${esc(l.action)}${l.field !== 'none' ? ` <span class="muted">· ${esc(S.FT[l.field]?.label ?? l.field)}</span>` : ''}${l.value ? ` <span class="mono">${esc(l.value)}</span>` : ''}${l.message ? ` <span class="muted">- ${esc(l.message)}</span>` : ''}</span><span class="ms">${l.ms ? `${l.ms} ms` : ''}</span></div>`,
    )
    .join('');
  const px = r.proxy ? ` · proxy ${esc(r.proxy.label)}${r.proxy.ip ? ` → ${esc(r.proxy.ip)} ${esc([r.proxy.city, r.proxy.country].filter(Boolean).join(', '))}` : ''}${r.proxy.blocked != null ? ` · ${r.proxy.blocked} media file(s) skipped` : ''}` : '';
  const extra = i ? `<div class="steplog-meta">${esc(i.email)}${r.finalUrl ? ` · ended on <span class="mono">${esc(r.finalUrl)}</span>` : ''}${px}</div>` : '';
  return row + `<tr><td colspan="7" class="steplog">${extra}${lines || '<span class="muted small">No steps yet.</span>'}</td></tr>`;
}

// ======================= PROXY =======================
function viewProxy() {
  const p = S.proxyDraft;
  const pxInp = (k, label, type = 'text', extra = '') =>
    type === 'checkbox'
      ? `<label class="flag" style="margin:6px 0 10px"><input type="checkbox" data-px="${k}" ${p[k] ? 'checked' : ''}> ${label}</label>`
      : `<label>${label}<input type="${type}" data-px="${k}" value="${esc(p[k] ?? '')}" ${extra}></label>`;
  const pxSel = (k, label, list) => `<label>${label}<select data-px="${k}">${list.map(([v, l]) => `<option value="${v}" ${v === p[k] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  const t = S.proxyTest;
  const body = `<div class="card">
    <div class="row between">
      <h2 style="margin:0">Proxy</h2>
      <div class="row">
        <button class="btn primary ${S.proxyDirty ? 'dirty' : ''}" data-act="saveProxy">Save</button>
        <button class="btn" data-act="testProxy" ${S.proxyBusy ? 'disabled' : ''}>${S.proxyBusy ? 'Testing…' : 'Test proxies'}</button>
        ${p.rotateUrl ? '<button class="btn ghost" data-act="rotateProxy">Call change-IP link now</button>' : ''}
        <button class="btn ghost" data-act="resetRotation" title="Start the round-robin from the first proxy again">Restart rotation</button>
      </div>
    </div>
    <p class="muted">Used by any run, flow test or recording where <b>Connection = Proxy</b>. Every run gets a <b>new IP</b>: the next line in the list (round-robin) with a fresh session id, so the provider hands out a new address. With <b>Check exit IP</b> on, a run never gets the same IP as the run just before it (or one running next to it).</p>

    <fieldset><legend>Proxy list <span class="muted small">${S.proxy.valid} valid saved${S.proxy.invalid.length ? ` · <span class="err">${S.proxy.invalid.length} line(s) not understood</span>` : ''}</span></legend>
      <textarea data-px="list" rows="8" class="mono" style="width:100%" placeholder="One proxy per line, e.g. (IPRoyal, sticky session)
geo.iproyal.com:12321:USERNAME:PASSWORD_country-ca_session-AbCd1234_lifetime-24h">${esc(p.list)}</textarea>
      <p class="muted small">IPRoyal: in the residential proxy generator pick <b>Protocol = HTTP</b>, the country (and city if you like), <b>Rotation = Sticky</b> with a lifetime, format <b>host:port:user:pass</b>, and paste the lines here.
        The <code>_session-…</code> id in the password is what keeps one IP for a whole signup; the bot swaps it for a new one every run. Other formats (<code>user:pass@host:port</code>, <code>http://…</code>) work too. Lines starting with # are ignored.
      ${S.proxy.invalid.length ? `<br><span class="err">Not understood: ${S.proxy.invalid.map(esc).join(' · ')}</span>` : ''}</p>
      ${S.proxy.perRequest ? `<p class="small err">⚠ ${S.proxy.perRequest} saved line(s) have no session id, so the IP changes on <b>every request</b>, even in the middle of a signup. Sites often flag or drop that. In IPRoyal choose <b>Rotation → Sticky</b> (the lines then get <code>_session-…_lifetime-…</code>) and paste those lines instead.</p>` : ''}
      ${pxInp('freshSession', 'New IP every run: replace the session id (<code>_session-…</code> in the password, or <code>-session-…</code> in the username) with a fresh random one, so even 1 line gives a new IP each run', 'checkbox')}
      <div class="grid4">
        ${pxSel('protocol', 'Protocol (lines without http:// etc.)', [['http', 'HTTP'], ['https', 'HTTPS'], ['socks5', 'SOCKS5 (no user/password in Chromium)']])}
        ${pxSel('rotation', 'Rotation', [['roundRobin', 'Next proxy every run (round-robin)'], ['random', 'Random proxy every run']])}
        ${pxInp('expectCountry', 'Required exit country (2 letters)', 'text', 'maxlength="2" placeholder="CA" style="text-transform:uppercase"')}
        <div>${pxInp('checkExit', 'Check exit IP + country before each run', 'checkbox')}</div>
      </div>
      <p class="muted small">With the check on, a run whose proxy doesn't come out in the required country (or doesn't connect) is switched to the next proxy, up to 3 tries, before the run is marked failed.</p>
    </fieldset>

    <fieldset><legend>Save proxy data</legend>
      ${pxInp('saveData', "Don't load images, videos, audio or fonts on proxy runs", 'checkbox')}
      <p class="muted small">Your proxy plan is billed per GB, and pictures, videos and fonts are usually most of a page's weight. Pages, scripts, styles and form submits still load normally, so the signup works the same. CAPTCHA images (reCAPTCHA, hCaptcha, Cloudflare) are never blocked. Screenshots of proxy runs will show empty boxes where images would be. Recording always loads everything so you can see the page. Turn this off if a site needs images to work (e.g. a picture you must click).</p>
    </fieldset>

    <fieldset><legend>Change-IP link (optional)</legend>
      <div class="grid4">
        <label style="grid-column:span 3">Called after every run (GET)<input data-px="rotateUrl" value="${esc(p.rotateUrl)}" placeholder="https://provider.example/api/rotate?key=…"></label>
        ${pxInp('rotateWaitMs', 'Then wait (ms)', 'number', 'min="0"')}
      </div>
      <p class="muted small">For rotating/mobile proxies that give you a “change IP” URL. Best with 1 run at a time - rotating while other runs are still going would cut them off.</p>
    </fieldset>

    ${
      t
        ? `<fieldset><legend>Test results <span class="muted small">${(() => {
            const want = (p.expectCountry || '').toUpperCase();
            const good = t.results.filter((r) => r.ok && (!want || r.country === want)).length;
            return `${plural(t.tested, 'proxy', 'proxies')} tested · ${good} OK${t.tested - good ? ` · <span class="err">${t.tested - good} not OK</span>` : ''}`;
          })()}</span></legend>
      <div class="tablewrap"><table><thead><tr><th>#</th><th>Proxy</th><th>Result</th><th>Exit IP</th><th>Location</th><th>Time</th></tr></thead><tbody>
      ${t.results
        .map((r) => {
          const want = (p.expectCountry || '').toUpperCase();
          const good = r.ok && (!want || r.country === want);
          return `<tr><td>${r.line}</td><td class="mono small">${esc(r.proxy)}</td>
          <td><span class="pill ${good ? 'success' : 'failed'}">${r.ok ? (good ? 'OK' : `wrong country`) : 'failed'}</span>${r.error ? ` <span class="err small">${esc(r.error)}</span>` : ''}</td>
          <td class="mono">${esc(r.ip ?? '')}</td><td>${esc([r.city, r.region, r.country].filter(Boolean).join(', '))}${r.org ? `<br><span class="muted small">${esc(r.org)}</span>` : ''}</td><td>${r.ms} ms</td></tr>`;
        })
        .join('')}
      </tbody></table></div></fieldset>`
        : ''
    }
  </div>`;
  return `<div class="page"><div class="page-body" data-keep-scroll="body">${body}</div></div>`;
}

function onProxyEdit(el) {
  const k = el.dataset.px;
  S.proxyDraft[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : k === 'expectCountry' ? el.value.toUpperCase() : el.value;
  S.proxyDirty = true;
  $('[data-act=saveProxy]')?.classList.add('dirty');
  if (el.tagName === 'SELECT') render();
}

async function saveProxy() {
  S.proxy = await api('PUT', '/api/proxy', S.proxyDraft);
  S.proxyDraft = clone(S.proxy.settings);
  S.proxyDirty = false;
}

// ======================= TEST DATA =======================
const DS_PAGE = 50;
const DS_DEFAULT_NAME = () => `Test data ${S.datasets.length + 1}`;

function viewData() {
  const list = `<div class="list-head"><span>Sets</span><span>${S.datasets.length || ''}</span></div>
    ${
      S.datasets
        .map((d) => {
          const s = d.summary;
          return `<button class="li ${S.ds?.id === d.id ? 'sel' : ''}" data-act="dsOpen" data-id="${d.id}">
            <span class="li-title">${esc(d.name)}</span><span class="li-side">${plural(s.total, 'row')}</span>
            <span class="li-meta">${s.new} unused · ${s.used} used${s.failed ? ` · ${s.failed} failed` : ''}${s.invalid ? ` · <span class="err">${s.invalid} need fixing</span>` : ''}</span>
            ${s.total ? bar([{ n: s.used, cls: 'b-ok' }, { n: s.failed, cls: 'b-bad' }, { n: s.new, cls: '' }]) : ''}
          </button>`;
        })
        .join('') || `<p class="muted small" style="padding:4px 10px">No sets yet.</p>`
    }`;
  return page({
    title: 'Test data',
    sub: 'Accounts to register - one row per run. Type them in or import a spreadsheet.',
    actions: `${btn('saveExport', 'Excel template', { cls: 'ghost', ic: 'sheet', attrs: 'data-url="/api/datasets/template.xlsx"', title: 'Saved to the export folder' })}${btn('dsNew', 'New set', { cls: 'primary', ic: 'plus' })}`,
    list,
    detail: S.ds
      ? dsEditor()
      : empty(
          'table',
          S.datasets.length ? 'Select a set' : 'No test data yet',
          'Create a set, then type rows in or import the Excel template. In Bot setup choose <b>Use my test data</b> - each row is used once and marked used or failed.',
          `${btn('dsNew', 'New set', { cls: 'primary', ic: 'plus' })}${btn('saveExport', 'Download template', { ic: 'download', attrs: 'data-url="/api/datasets/template.xlsx"' })}`,
        ),
  });
}

function dsVisible() {
  const q = S.dsSearch.trim().toLowerCase();
  const errs = S.ds.errors || {};
  const out = [];
  S.ds.records.forEach((r, i) => {
    if (S.dsFilter === 'invalid' ? !errs[r.id] : S.dsFilter !== 'all' && r.status !== S.dsFilter) return;
    if (q && ![r.email, r.firstName, r.lastName, r.mobile, r.city].join(' ').toLowerCase().includes(q)) return;
    out.push(i);
  });
  return out;
}

function dsEditor() {
  const d = S.ds;
  const s = d.summary;
  const vis = dsVisible();
  const pages = Math.max(1, Math.ceil(vis.length / DS_PAGE));
  S.dsPage = Math.min(S.dsPage, pages - 1);
  const pageRows = vis.slice(S.dsPage * DS_PAGE, (S.dsPage + 1) * DS_PAGE);
  const usedBy = S.configs.filter((c) => c.dataSource === 'dataset' && c.datasetId === d.id).map((c) => c.name);
  const nErr = Object.keys(d.errors || {}).length;
  const seg = (k, label, n) => `<button data-act="dsFilter" data-f="${k}" class="${S.dsFilter === k ? 'on' : ''}">${label}${n !== undefined ? ` <span class="n">${n}</span>` : ''}</button>`;
  return `<div class="detail-head">
      <div class="dh-main">
        <input class="title-input" data-ds="name" value="${esc(d.name)}" aria-label="Set name">
        <div class="dh-meta"><span>${plural(s.total, 'row')}</span><span class="dot-sep" id="dsInvalid">${nErr ? `<span class="err">${nErr} need fixing</span>` : 'No errors'}</span><span class="dot-sep">${usedBy.length ? `Used by ${esc(usedBy.join(', '))}` : 'Not used by a bot setup yet'}</span></div>
      </div>
      <div class="dh-actions">
        ${iconBtn('dsDelete', 'trash', 'Delete set', 'ghost small danger')}
        <span class="vsep"></span>
        <select id="importMode" title="What happens to the rows already here" style="width:auto">
          <option value="append" ${S.importMode === 'append' ? 'selected' : ''}>Import adds rows</option>
          <option value="replace" ${S.importMode === 'replace' ? 'selected' : ''}>Import replaces rows</option>
        </select>
        <label class="btn" title="Import an .xlsx or .csv file">${icon('upload', 15)}Import<input type="file" accept=".xlsx,.csv,.txt" data-change="importData" hidden></label>
        <span class="btn-group">${btn('dsExport', 'Excel', { ic: 'download', attrs: 'data-format="xlsx"', title: 'Export as Excel' })}${btn('dsExport', 'CSV', { attrs: 'data-format="csv"', title: 'Export as CSV' })}${btn('dsCopyCsv', 'Copy CSV', { ic: 'copy', title: 'Copy all rows as CSV text, to paste anywhere' })}</span>
        ${btn('dsSave', 'Save', { cls: `primary ${S.dsDirty ? 'dirty' : ''}`, title: 'Save (Ctrl+S)' })}
      </div>
    </div>
    <div class="detail-body">
      ${S.dsImportInfo ? `<div class="note" style="margin-bottom:16px">${icon('info', 16)}<span>${S.dsImportInfo}</span>${iconBtn('dsHideInfo', 'x', 'Dismiss', 'ghost tiny note-x')}</div>` : ''}
      <div class="row between" style="margin-bottom:12px">
        <div class="row">
          ${btn('dsAddRows', 'Add row', { cls: 'small', ic: 'plus', attrs: 'data-n="1"' })}
          ${btn('dsAddRows', 'Add 10', { cls: 'small ghost', attrs: 'data-n="10"' })}
          <span class="vsep"></span>
          ${btn('dsAddInboxes', 'Add unused inboxes', { cls: 'small ghost', ic: 'mail', title: 'A row (with random names) for every unused, signed-in Outlook account that is not in this set yet' })}
          <span class="vsep"></span>
          ${btn('dsNames', 'Fill empty names', { cls: 'small ghost', ic: 'edit', attrs: 'data-mode="fill"', title: 'A random first / last name where one is missing' })}
          ${btn('dsNames', 'Change names', { cls: 'small ghost', ic: 'shuffle', attrs: 'data-mode="change"', title: 'New random names: for the ticked rows, else for every row not used yet' })}
          <span class="vsep"></span>
          ${btn('dsResetAll', 'Mark all unused', { cls: 'small ghost', ic: 'refresh', title: 'Let runs use used and failed rows again' })}
        </div>
        <div class="row">
          <div class="seg" role="group" aria-label="Filter rows">${seg('all', 'All', s.total)}${seg('new', 'Unused', s.new)}${seg('used', 'Used', s.used)}${seg('failed', 'Failed', s.failed)}${seg('invalid', 'Errors', nErr)}</div>
          <input style="width:190px" placeholder="Search email or name" data-dssearch value="${esc(S.dsSearch)}" aria-label="Search rows">
        </div>
      </div>
      ${dsBulkBar()}
      ${
        d.records.length
          ? `<div class="tablewrap dswrap" data-keep-scroll="grid"><table class="dsgrid"><thead><tr><th class="sel">${dsPageCheckbox(pageRows)}</th><th class="num">#</th><th>Status</th>${S.dsColumns
              .map((c) => `<th>${esc(c.label)}${c.required ? '' : ' <span class="faint">optional</span>'}</th>`)
              .join('')}<th></th></tr></thead><tbody>${pageRows.map(dsRow).join('')}</tbody></table>
              ${pageRows.length ? '' : empty('search', 'No matching rows', 'Try another filter or search.', '', true)}</div>
            ${pages > 1 ? `<div class="pager">${btn('dsPage', 'Previous', { cls: 'tiny', attrs: `data-d="-1" ${S.dsPage ? '' : 'disabled'}` })}<span>Page ${S.dsPage + 1} of ${pages} · ${plural(vis.length, 'row')}</span>${btn('dsPage', 'Next', { cls: 'tiny', attrs: `data-d="1" ${S.dsPage < pages - 1 ? '' : 'disabled'}` })}</div>` : ''}`
          : `<div class="panel">${empty('table', 'No rows yet', 'Add a row to type one in, or import an Excel or CSV file. Columns are matched by name.', `${btn('dsAddRows', 'Add row', { cls: 'primary', ic: 'plus', attrs: 'data-n="1"' })}${btn('saveExport', 'Template', { ic: 'download', attrs: 'data-url="/api/datasets/template.xlsx"' })}`, true)}</div>`
      }
      <details class="disclosure" style="margin-top:14px"><summary>${icon('chevR', 14)}Format rules</summary>
        <div class="disclosure-body note">${icon('info', 16)}<span>Each row is one sign-up: <b>email</b>, <b>first name</b> and <b>last name</b>. The email is picked from your unused, signed-in <b>Outlook</b> accounts (<b>Add unused inboxes</b> adds a row for each), because the verification code is read from it. A successful run marks the inbox used, and used inboxes are no longer offered. Rows with errors are skipped by runs.</span></div>
      </details>
    </div>`;
}

function dsRow(i) {
  const r = S.ds.records[i];
  const errs = (S.ds.errors || {})[r.id] || {};
  const cell = (k, inner) => `<td data-cell="${k}" class="${errs[k] ? 'bad' : ''}" title="${esc(errs[k] || '')}">${inner}</td>`;
  const txt = (k, extra = '') => cell(k, `<input data-f="${k}" value="${esc(r[k])}" ${extra}>`);
  const employed = r.jobStatus === 'Employed';
  const statusTitle = r.status === 'failed' ? r.lastError || 'Failed' : r.usedAt ? `Used ${fmtTime(r.usedAt)}` : 'Not used yet';
  return `<tr data-ri="${i}" class="${dsSel().has(r.id) ? 'picked' : ''}">
    <td class="sel"><input type="checkbox" data-dssel="${esc(r.id)}" ${dsSel().has(r.id) ? 'checked' : ''} aria-label="Select row ${i + 1}"></td>
    <td class="num">${i + 1}</td>
    <td title="${esc(statusTitle)}">${pill(r.status)}</td>
    ${cell('email', dsInboxSelect(r))}
    ${txt('firstName')}${txt('lastName')}
    <td class="ops"><span class="row-actions">${r.status !== 'new' ? iconBtn('dsResetRow', 'refresh', 'Mark unused so a run can use it again', 'ghost tiny') : ''}${r.status !== 'used' ? iconBtn('dsUsedRow', 'check', 'Mark used so runs skip it', 'ghost tiny') : ''}${iconBtn('dsDupRow', 'copy', 'Duplicate row', 'ghost tiny')}${iconBtn('dsDelRow', 'trash', 'Delete row', 'ghost tiny danger')}</span></td>
  </tr>`;
}

/** the unused Temp mail inboxes / Outlook accounts a row may pick: none that another row of this set has already */
function dsFreeInboxes(r) {
  const taken = new Set(S.ds.records.filter((x) => x !== r).map((x) => String(x.email || '').trim().toLowerCase()));
  return freeMailboxes().filter((a) => !taken.has(a.address.toLowerCase()));
}
/** a row's email: a button that opens the searchable inbox list */
function dsInboxSelect(r) {
  return `<div class="w-email">${inboxPickBtn(r.email, 'data-act="dsPickEmail"', 'Pick an inbox')}</div>`;
}

/** ids of the rows ticked in the test-data grid (cleared when another set is opened) */
function dsSel() {
  if (S.dsSelFor !== S.ds?.id || !S.dsSelIds) (S.dsSelIds = new Set()), (S.dsSelFor = S.ds?.id);
  return S.dsSelIds;
}

/** header box: ticks / unticks every row on this page */
function dsPageCheckbox(pageRows) {
  const ids = pageRows.map((i) => S.ds.records[i].id);
  const n = ids.filter((id) => dsSel().has(id)).length;
  return `<input type="checkbox" data-dssel-page ${ids.length && n === ids.length ? 'checked' : ''} ${n && n < ids.length ? 'data-mixed' : ''} aria-label="Select all rows on this page">`;
}

/** a row's box, or the header box for the whole page, was ticked / unticked */
function onDsSelect(el) {
  const sel = dsSel();
  if (el.dataset.dsselPage !== undefined) {
    for (const tr of $$('table.dsgrid tbody tr[data-ri]')) {
      const id = S.ds.records[Number(tr.dataset.ri)].id;
      el.checked ? sel.add(id) : sel.delete(id);
    }
  } else el.checked ? sel.add(el.dataset.dssel) : sel.delete(el.dataset.dssel);
  render();
}

function dsBulkBar() {
  const sel = dsSel();
  const ids = new Set(S.ds.records.map((r) => r.id));
  for (const id of [...sel]) if (!ids.has(id)) sel.delete(id); // rows deleted meanwhile
  if (!sel.size) return '';
  const vis = dsVisible();
  const allVis = vis.length > 0 && vis.every((i) => sel.has(S.ds.records[i].id));
  return `<div class="ds-bulk">
      <b>${plural(sel.size, 'row')} selected</b>
      ${!allVis && vis.length > sel.size ? btn('dsSelAll', `Select all ${vis.length}`, { cls: 'tiny ghost', title: 'Every row that matches the filter / search, on every page' }) : ''}
      <span class="vsep"></span>
      ${btn('dsBulkUnused', 'Mark unused', { cls: 'small', ic: 'refresh', title: 'Let runs use these rows again' })}
      ${btn('dsBulkUsed', 'Mark used', { cls: 'small', ic: 'check', title: 'Runs skip these rows (e.g. the account already exists)' })}
      ${btn('dsBulkDelete', 'Delete', { cls: 'small danger', ic: 'trash' })}
      <span class="grow"></span>
      ${btn('dsSelNone', 'Clear selection', { cls: 'tiny ghost' })}
    </div>`;
}

/**
 * Blank job details → Employed + an industry and a title that go together. A title already there keeps its
 * industry (and the other way round); rows with another job status (Student, Retired…) are left as they are.
 * Returns how many rows changed.
 */
function fillJobDetails(rows) {
  const map = S.catalog.industryTitles || {};
  const industries = Object.keys(map).filter((k) => map[k].length);
  const any = (a) => a[Math.floor(Math.random() * a.length)];
  const lc = (s) => String(s || '').trim().toLowerCase();
  let n = 0;
  for (const r of rows) {
    const status = String(r.jobStatus || '').trim();
    if (status && status !== 'Employed') continue;
    if (status && String(r.jobIndustry || '').trim() && String(r.jobTitle || '').trim()) continue;
    let industry = industries.find((k) => lc(k) === lc(r.jobIndustry));
    let title = industry ? map[industry].find((t) => lc(t) === lc(r.jobTitle)) : undefined;
    if (!industry && String(r.jobTitle || '').trim()) {
      // a title without an industry: take the industry it belongs to
      industry = industries.find((k) => map[k].some((t) => lc(t) === lc(r.jobTitle)));
      title = industry && map[industry].find((t) => lc(t) === lc(r.jobTitle));
    }
    industry ??= any(industries);
    // an empty title, or one that doesn't belong to the industry → a title from that industry
    if (!title && !String(r.jobTitle || '').trim()) title = any(map[industry]);
    Object.assign(r, { jobStatus: 'Employed', jobIndustry: industry, jobTitle: title || r.jobTitle });
    n++;
  }
  return n;
}

const newRecord = () => ({
  id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  email: '', password: '', firstName: '', middleName: '', lastName: '', dob: '', mobile: '',
  address1: '', address2: '', city: '', province: '', postalCode: '', jobStatus: '', jobIndustry: '', jobTitle: '',
  status: 'new',
});

function markDsDirty() {
  S.dsDirty = true;
  $('[data-act=dsSave]')?.classList.add('dirty');
  scheduleDsValidate();
}

let dsValidateTimer = null;
function scheduleDsValidate() {
  clearTimeout(dsValidateTimer);
  dsValidateTimer = setTimeout(
    guard(async () => {
      if (!S.ds) return;
      const { errors } = await api('POST', '/api/datasets/validate', { records: S.ds.records });
      S.ds.errors = errors;
      paintDsErrors();
    }),
    450,
  );
}

/** Update red cells + the error counter without re-rendering (keeps focus while typing). */
function paintDsErrors() {
  const errs = S.ds.errors || {};
  for (const tr of $$('table.dsgrid tbody tr')) {
    const r = S.ds.records[Number(tr.dataset.ri)];
    const e = errs[r.id] || {};
    for (const td of $$('td[data-cell]', tr)) {
      const msg = e[td.dataset.cell];
      td.classList.toggle('bad', !!msg);
      td.title = msg || '';
    }
  }
  const n = Object.keys(errs).length;
  const el = $('#dsInvalid');
  if (el) el.innerHTML = n ? `<span class="err">${n} need fixing</span>` : 'No errors';
}

function onDsEdit(el) {
  if (el.dataset.ds === 'name') {
    S.ds.name = el.value;
    return markDsDirty();
  }
  const i = Number(el.closest('tr').dataset.ri);
  const r = S.ds.records[i];
  r[el.dataset.f] = el.value;
  if (el.dataset.f === 'email') {
    markDsDirty();
    return render(); // the other rows' inbox lists change
  }
  if (el.dataset.f === 'jobStatus') {
    if (el.value !== 'Employed') Object.assign(r, { jobIndustry: '', jobTitle: '' });
    markDsDirty();
    return render();
  }
  markDsDirty();
}

async function openDataset(id, force = false) {
  if (!force && S.dsDirty && S.ds?.id !== id && !(await ask('Discard unsaved changes?', 'Your edits to this test data have not been saved.', { confirmText: 'Discard', danger: true }))) return false;
  [S.ds] = await Promise.all([api('GET', `/api/datasets/${id}`), loadTempMail().catch(() => {}), loadOutlook().catch(() => {})]);
  S.dsDirty = false;
  S.dsPage = 0;
  S.dsImportInfo = '';
  if (S.tab === 'data') render();
  return true;
}

async function saveDataset(silent = false) {
  S.ds = await api('PUT', `/api/datasets/${S.ds.id}`, { name: S.ds.name, records: S.ds.records });
  S.dsDirty = false;
  await loadDatasets();
  if (!silent) {
    render();
    const n = S.ds.summary.invalid;
    toast(n ? `Saved. ${plural(n, 'row')} still need fixing and will be skipped.` : 'Test data saved');
  }
}

async function suggestValues(kind, n, province) {
  return (await api('POST', '/api/suggest', { kind, n, province })).values;
}

async function importData(el) {
  const file = el.files[0];
  el.value = '';
  if (!file) return;
  if (S.dsDirty) await saveDataset(true);
  if (S.importMode === 'replace' && S.ds.records.length && !(await ask('Replace all rows?', `All ${S.ds.records.length} rows in <b>${esc(S.ds.name)}</b> will be replaced by the rows in <b>${esc(file.name)}</b>.`, { confirmText: 'Replace', danger: true }))) return;
  const base64 = await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] || '');
    fr.onerror = () => rej(new Error('Could not read the file'));
    fr.readAsDataURL(file);
  });
  const out = await api('POST', `/api/datasets/${S.ds.id}/import`, { filename: file.name, base64, mode: S.importMode });
  const { imported, mapped, ignored, skippedEmpty, ...ds } = out;
  S.ds = ds;
  S.dsDirty = false;
  S.dsFilter = 'all';
  S.dsPage = 0;
  await loadDatasets();
  S.dsImportInfo =
    `<b>Imported ${plural(imported, 'row')}</b> from ${esc(file.name)}${skippedEmpty ? ` (${skippedEmpty} empty skipped)` : ''}. ` +
    `Matched: ${mapped.map((m) => `${esc(m.column)} → ${esc(m.field)}`).join(', ') || 'no columns'}.` +
    (ignored.length ? ` <span class="err">Ignored: ${ignored.map(esc).join(', ')}.</span>` : '') +
    (ds.summary.invalid ? ` <span class="err">${plural(ds.summary.invalid, 'row')} need fixing</span> - use the <b>Errors</b> filter.` : '');
  render();
}

async function importFlow(el) {
  const file = el.files[0];
  el.value = '';
  if (!file) return;
  const flow = JSON.parse(await file.text());
  if (!S.sites.some((s) => s.id === flow.siteId)) flow.siteId = S.sites[0]?.id ?? '';
  const saved = await api('POST', '/api/flows/import', flow);
  await loadFlows();
  if (S.tab !== 'flows') setTab('flows');
  await openFlow(saved.id, true);
  toast('Flow imported');
}

/** copy the data fields of a row (not id / status) */
function pick(r) {
  const { id, status, lastError, lastBatchId, usedAt, ...rest } = r;
  return rest;
}

// ======================= actions =======================
const ACT = {
  // navigation
  goTab: (el) => setTab(el.dataset.tabGo),
  goRuns: () => setTab('runs'),
  goData: () => setTab('data'),
  goProxy: () => setTab('proxy'),

  // proxy
  saveProxy: async () => {
    await saveProxy();
    render();
    toast(`Proxy settings saved - ${S.proxy.valid} valid`);
  },
  testProxy: async () => {
    S.proxyBusy = true;
    render();
    try {
      S.proxyTest = await api('POST', '/api/proxy/test', S.proxyDraft);
    } finally {
      S.proxyBusy = false;
      render();
    }
  },
  rotateProxy: async () => {
    const r = await api('POST', '/api/proxy/rotate', S.proxyDraft);
    toast(`Change-IP link answered: ${r.response || '(empty)'}`);
  },
  resetRotation: async () => {
    await api('POST', '/api/proxy/reset-rotation');
    toast('Rotation restarts from proxy #1');
  },

  // sites
  newSite: () => {
    S.siteEdit = { id: '', name: '', url: '' };
    render();
    $('#siteName')?.focus();
  },
  saveSite: async () => {
    const body = { id: S.siteEdit?.id, name: $('#siteName').value, url: $('#siteUrl').value };
    await api('POST', '/api/sites', body);
    S.siteEdit = null;
    await loadSites();
    render();
    toast('Site saved');
  },
  editSite: (el) => {
    S.siteEdit = clone(S.sites.find((s) => s.id === el.dataset.id));
    render();
    $('#siteName')?.focus();
  },
  cancelSite: () => {
    S.siteEdit = null;
    render();
  },
  delSite: async (el) => {
    const s = S.sites.find((x) => x.id === el.dataset.id);
    const n = S.flows.filter((f) => f.siteId === el.dataset.id).length;
    if (!(await ask(`Delete “${s?.name}”?`, n ? `${plural(n, 'flow')} use this site and will need another site before they can run.` : 'This cannot be undone.', { confirmText: 'Delete site', danger: true }))) return;
    await api('DELETE', `/api/sites/${el.dataset.id}`);
    await loadSites();
    render();
  },

  // recording
  startRec: async () => {
    if (S.flowDirty && !(await ask('Start recording?', 'You have unsaved changes to the open flow. They stay in the editor, but save them first if you want to keep them.', { confirmText: 'Start recording' }))) return;
    S.record = await api('POST', '/api/record/start', { siteId: $('#recSite').value, name: $('#recName').value, network: S.recNetwork, browser: S.recBrowser });
    $('#recbox').innerHTML = recBox();
    renderRecIndicator();
  },
  stopRec: async () => {
    await api('POST', '/api/record/stop');
  },

  // flows
  openFlow: (el) => openFlow(el.dataset.id),
  saveFlow,
  setDry: (el) => {
    S.flowTest.dryRun = el.dataset.v === '1';
    saveFlowTestPrefs();
    render();
  },
  dryRun: async () => {
    const { network, dryRun, browser } = S.flowTest;
    if (network === 'proxy' && !S.proxy?.valid) throw new Error('No proxies saved yet - add them on the Proxy screen');
    if (!dryRun && !(await ask('Submit for real?', 'This test clicks <b>Submit</b> once and creates a real account on the site.', { confirmText: 'Run and submit', danger: true }))) return;
    if (S.flowDirty) await saveFlow();
    const pick = $('#dryCfg').value;
    if (pick === '__manual') {
      // show the values first; the run starts from the form
      const vals = await manualValuesForm(loadManualValues(), { confirmText: dryRun ? 'Run dry test' : 'Run and submit' });
      if (!vals) return;
      return startBatch({ flowId: S.flow.id, manual: vals, dryRun, network, browser });
    }
    await startBatch({ flowId: S.flow.id, configId: pick || undefined, dryRun, network, browser });
  },
  editManual: async () => {
    await manualValuesForm(loadManualValues(), { confirmText: 'Save values', validateOnly: true });
  },
  addStep: () => {
    S.flow.steps.push({ id: Date.now().toString(36), action: 'click', selector: { css: '', alternates: [] }, field: 'none' });
    markFlowDirty();
    render();
  },
  dupFlow: async () => {
    if (S.flowDirty) await saveFlow();
    const f = await api('POST', `/api/flows/${S.flow.id}/duplicate`);
    await loadFlows();
    await openFlow(f.id, true);
    toast('Flow duplicated');
  },
  exportFlow: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S.flow, null, 2)], { type: 'application/json' }));
    a.download = `${S.flow.name.replace(/[^a-z0-9-_]+/gi, '_')}.json`;
    a.click();
  },
  delFlow: async () => {
    if (!(await ask(`Delete “${S.flow.name}”?`, 'The flow and its field mapping will be removed. Bot setups that use it will need another flow.', { confirmText: 'Delete flow', danger: true }))) return;
    await api('DELETE', `/api/flows/${S.flow.id}`);
    S.flow = null;
    S.flowDirty = false;
    await loadFlows();
    render();
  },
  stepUp: (el) => moveStep(el, -1),
  stepDown: (el) => moveStep(el, 1),
  stepDup: (el) => {
    const i = Number(el.closest('tr').dataset.i);
    S.flow.steps.splice(i + 1, 0, { ...clone(S.flow.steps[i]), id: Date.now().toString(36) });
    markFlowDirty();
    render();
  },
  stepDel: (el) => {
    S.flow.steps.splice(Number(el.closest('tr').dataset.i), 1);
    markFlowDirty();
    render();
  },

  // rules
  saveRules: async () => {
    S.rules = await api('PUT', '/api/rules', S.rules);
    S.rulesDirty = false;
    render();
    toast('Rules saved');
  },
  addRule: () => {
    S.rules.push({ id: Date.now().toString(36), name: 'New rule', enabled: true, detect: { kind: 'text', value: '' }, checkAfter: 'submit', action: 'regenerate', regenerate: [], maxRetries: 3, timeoutMs: 2500 });
    S.rulesDirty = true;
    render();
    $$('.rule .title-input').pop()?.select();
  },
  delRule: async (el) => {
    const r = S.rules[Number(el.closest('[data-ri]').dataset.ri)];
    if (!(await ask(`Delete “${r.name}”?`, 'The rule is removed when you save.', { confirmText: 'Delete', danger: true }))) return;
    S.rules.splice(S.rules.indexOf(r), 1);
    S.rulesDirty = true;
    render();
  },
  resetRules: async () => {
    if (!(await ask('Reset rules to the defaults?', 'All current rules are replaced with the built-in ones.', { confirmText: 'Reset', danger: true }))) return;
    S.rules = await api('POST', '/api/rules/reset');
    S.rulesDirty = false;
    render();
  },

  // configs
  newConfig: async () => {
    if (S.configDirty && !(await ask('Discard unsaved changes?', 'Your edits to this bot setup have not been saved.', { confirmText: 'Discard', danger: true }))) return;
    if (S.tab !== 'configs') setTab('configs');
    S.config = newConfig();
    fitRunCount(S.config, true);
    S.preview = null;
    S.configDirty = true;
    render();
    $('.detail-head .title-input')?.select();
  },
  openConfig: async (el) => {
    if (S.configDirty && !(await ask('Discard unsaved changes?', 'Your edits to this bot setup have not been saved.', { confirmText: 'Discard', danger: true }))) return;
    S.config = clone(S.configs.find((c) => c.id === el.dataset.id));
    S.config.data = { ...S.catalog.defaultData, ...S.config.data };
    S.config.network ??= 'direct';
    S.config.dataSource = 'generated'; // test-data sets are gone
    S.config.datasetPick ??= 'new';
    fitRunCount(S.config); // rows may have been used since: never more runs than rows ready
    if (!S.catalog.browsers.some((b) => b.value === S.config.browserChannel)) S.config.browserChannel = S.catalog.browsers[0]?.value ?? 'chromium';
    S.preview = null;
    S.configDirty = false;
    render();
  },
  saveConfig: () => saveConfig(),
  dupConfig: async () => {
    S.config = { ...clone(S.config), id: '', name: `${S.config.name} (copy)` };
    await saveConfig();
  },
  delConfig: async () => {
    if (!(await ask(`Delete “${S.config.name}”?`, 'Past runs stay in the Runs screen.', { confirmText: 'Delete setup', danger: true }))) return;
    await api('DELETE', `/api/configs/${S.config.id}`);
    S.config = null;
    S.configDirty = false;
    await loadConfigs();
    render();
  },
  previewData: async () => {
    S.preview = await api('POST', '/api/preview', { data: S.config.data, n: 6 });
    render();
  },
  checkAll: (el) => checklistBulk(el, true),
  checkNone: (el) => checklistBulk(el, false),
  cfgDryRun: async () => {
    await saveConfig(true);
    await startBatch({ configId: S.config.id, dryRun: true });
  },
  startRun: async () => {
    await saveConfig(true);
    const c = S.config;
    if (c.dataSource === 'dataset' && !c.datasetId) throw new Error('Choose a test-data set under Account data');
    const what =
      c.dataSource === 'dataset'
        ? `<b>${plural(dsReady(c), 'run')}</b> (every unused row of <b>${esc(S.datasets.find((x) => x.id === c.datasetId)?.name ?? 'test data')}</b>)`
        : `<b>${plural(Number(c.count) || 0, 'run')}</b>`;
    if (!(await ask('Start registration runs?', `${what} will run on <b>${esc(siteName(c.siteId))}</b>. Each run submits the form and creates an account.`, { confirmText: 'Start runs' }))) return;
    await startBatch({ configId: c.id, dryRun: false });
  },

  // runs
  openBatch: async (el) => {
    S.batch = await api('GET', `/api/runs/${el.dataset.id}`);
    S.expanded = new Set();
    if (S.tab !== 'runs') setTab('runs');
    else render();
  },
  retryRun: async (el, ev) => {
    ev?.stopPropagation?.();
    const b = S.batch;
    if (!b) return;
    el.disabled = true;
    try {
      await startBatch({ retryOf: { batchId: b.id, index: Number(el.dataset.idx) } });
      toast('Started the retry run');
    } catch (e) {
      toast(e.message, true);
      el.disabled = false;
    }
  },
  copyReport: async (el) => {
    const r = await fetch(`/api/runs/${S.batch.id}/report/${el.dataset.idx}`);
    if (!r.ok) throw new Error(await r.text());
    const text = await r.text();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // older shells: copy through a temporary text box
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('Report copied - personal data removed. Paste it wherever you need it.');
  },
  toggleRun: (el) => {
    const i = Number(el.dataset.idx);
    S.expanded.has(i) ? S.expanded.delete(i) : S.expanded.add(i);
    render();
  },
  stopBatch: async () => {
    const id = S.batch.id;
    await api('POST', `/api/runs/${id}/stop`);
    toast('Stopping - open browsers are being closed');
    await refreshBatch(id);
  },
  pauseBatch: async () => {
    const id = S.batch.id;
    await api('POST', `/api/runs/${id}/pause`);
    toast('Batch paused - no new run starts, and the runs going now wait for you');
    await refreshBatch(id);
  },
  resumeBatch: async () => {
    const id = S.batch.id;
    await api('POST', `/api/runs/${id}/resume`);
    toast('Batch resumed');
    await refreshBatch(id);
  },
  copyCsv: (el) => copyCsv(el.dataset.url),
  delBatch: async () => {
    if (!(await ask('Delete this batch?', 'Its results and log are removed. Screenshots stay on disk.', { confirmText: 'Delete', danger: true }))) return;
    await api('DELETE', `/api/runs/${S.batch.id}`);
    S.batch = null;
    await loadRuns();
    render();
  },
  resetFp: async () => {
    if (!(await ask('Reset browser profiles?', 'Every screen size, language and timezone combination becomes available again, so later runs may repeat earlier profiles.', { confirmText: 'Reset' }))) return;
    await api('POST', '/api/fingerprints/reset');
    S.catalog = await api('GET', '/api/catalog');
    toast('Browser profiles reset');
  },

  // test data
  dsNew: async () => {
    if (S.dsDirty && !(await ask('Discard unsaved changes?', 'Your edits to this test data have not been saved.', { confirmText: 'Discard', danger: true }))) return;
    const d = await api('POST', '/api/datasets', { name: DS_DEFAULT_NAME() });
    await loadDatasets();
    await openDataset(d.id, true);
    $('.detail-head .title-input')?.select();
  },
  dsOpen: (el) => openDataset(el.dataset.id),
  dsSave: () => saveDataset(),
  dsDelete: async () => {
    if (!(await ask(`Delete “${S.ds.name}”?`, `${plural(S.ds.records.length, 'row')} will be removed. Export it first if you want a copy.`, { confirmText: 'Delete set', danger: true }))) return;
    await api('DELETE', `/api/datasets/${S.ds.id}`);
    S.ds = null;
    S.dsDirty = false;
    await loadDatasets();
    render();
  },
  dsExport: async (el) => {
    if (S.dsDirty) await saveDataset(true);
    await saveExport(`/api/datasets/${S.ds.id}/export?format=${el.dataset.format}`);
  },
  dsCopyCsv: async () => {
    if (S.dsDirty) await saveDataset(true);
    await copyCsv(`/api/datasets/${S.ds.id}/export?format=csv`);
  },
  dsHideInfo: () => {
    S.dsImportInfo = '';
    render();
  },
  dsAddRows: (el) => {
    const n = Number(el.dataset.n) || 1;
    for (let k = 0; k < n; k++) S.ds.records.push(newRecord());
    S.dsFilter = 'all';
    S.dsSearch = '';
    S.dsPage = Math.floor((S.ds.records.length - 1) / DS_PAGE);
    markDsDirty();
    render();
    const first = $(`table.dsgrid tr[data-ri="${S.ds.records.length - n}"]`);
    first?.scrollIntoView({ block: 'nearest' });
    $('input', first || document.body)?.focus();
  },
  dsPickEmail: (el) => {
    const r = S.ds.records[Number(el.closest('tr').dataset.ri)];
    openInboxPicker(el, {
      inboxes: dsFreeInboxes(r),
      value: r.email,
      emptyText: 'No unused Outlook accounts left - add or sign in some on the Outlook tab',
      onPick: (email) => {
        if (email === r.email) return;
        r.email = email;
        markDsDirty();
        render();
      },
    });
  },
  // names for the rows: blank ones only, or new names (selected rows, else every row not used yet)
  dsNames: async (el) => {
    const fillOnly = el.dataset.mode === 'fill';
    const sel = dsSel();
    let rows = fillOnly ? S.ds.records.filter((r) => !String(r.firstName || '').trim() || !String(r.lastName || '').trim()) : sel.size ? S.ds.records.filter((r) => sel.has(r.id)) : S.ds.records.filter((r) => r.status !== 'used');
    if (fillOnly && sel.size) rows = rows.filter((r) => sel.has(r.id));
    if (!rows.length) return toast(fillOnly ? 'Every row already has a first and last name' : 'No rows to change (rows marked used keep their names)');
    if (!fillOnly && !sel.size && rows.length > 1 && !(await ask(`New names for ${plural(rows.length, 'row')}?`, 'Every row that is not used yet gets a new random first and last name. Tick rows first to change only those.', { confirmText: 'Change names' }))) return;
    const keep = S.ds.records.filter((r) => !rows.includes(r)).map((r) => `${r.firstName} ${r.lastName}`);
    const names = await api('POST', '/api/names', { count: rows.length, avoid: keep });
    rows.forEach((r, k) => {
      const p = names[k];
      if (!p) return;
      if (fillOnly) {
        if (!String(r.firstName || '').trim()) r.firstName = p.firstName;
        if (!String(r.lastName || '').trim()) r.lastName = p.lastName;
      } else Object.assign(r, { firstName: p.firstName, lastName: p.lastName });
    });
    markDsDirty();
    render();
    toast(`${fillOnly ? 'Filled names in' : 'New names for'} ${plural(rows.length, 'row')} - review, then save`);
  },
  dsAddInboxes: async () => {
    await loadOutlook().catch(() => {});
    const have = new Set(S.ds.records.map((r) => r.email.trim().toLowerCase()));
    const isOl = (a) => a.provider === 'outlook';
    const all = freeMailboxes();
    const newOf = (ol) => all.filter((a) => isOl(a) === ol && !have.has(a.address.toLowerCase()));
    // which kind: Outlook accounts (default) or Temp mail inboxes
    const name = `addkind${Date.now()}`;
    let kind = 'outlook';
    const onChange = (e) => e.target.name === name && (kind = e.target.value);
    document.addEventListener('change', onChange, true);
    const opt = (v, label, n, note) =>
      `<label class="choice-card"><input type="radio" name="${name}" value="${v}" ${v === 'outlook' ? 'checked' : ''}>
        <span class="cc-text"><span class="cc-title">${label}</span><span class="cc-note">${note}</span></span>
        <span class="cc-count ${n ? '' : 'none'}">${n ? plural(n, 'new row') : 'none new'}</span></label>`;
    const ok = await ask(
      'Add unused Outlook accounts',
      `<p style="margin:0">Adds a row with random names for each unused, signed-in Outlook account that isn't in this set yet.</p>
      <div class="choice-list">
        ${opt('outlook', 'My Outlook accounts', newOf(true).length, 'Signed in on the Outlook tab')}
      </div>`,
      { confirmText: 'Add rows' },
    );
    document.removeEventListener('change', onChange, true);
    if (!ok) return;
    const unused = all.filter((a) => isOl(a) === (kind === 'outlook'));
    const fresh = newOf(kind === 'outlook');
    if (!fresh.length)
      return toast(
        unused.length
          ? `Every unused ${kind === 'outlook' ? 'Outlook account' : 'Temp mail inbox'} is already in this set`
          : kind === 'outlook'
            ? 'No unused, signed-in Outlook accounts - add or sign in some on the Outlook tab'
            : 'No unused Temp mail inboxes - make some on the Temp mail tab',
        true,
      );
    for (const a of fresh) {
      const p = await api('GET', '/api/sample-record');
      S.ds.records.push({ ...newRecord(), email: a.address, firstName: p.firstName, lastName: p.lastName });
    }
    markDsDirty();
    render();
    toast(`Added ${plural(fresh.length, 'row')} - review, then save`);
  },
  dsSuggest: async (el) => {
    const r = S.ds.records[Number(el.closest('tr').dataset.ri)];
    const kind = el.dataset.kind;
    [r[kind]] = await suggestValues(kind, 1, r.province);
    const input = $(`input[data-f="${kind}"]`, el.closest('td'));
    if (input) input.value = r[kind];
    markDsDirty();
  },
  dsFillBlank: async (el) => {
    const kind = el.dataset.kind;
    const blank = S.ds.records.filter((r) => !String(r[kind] || '').trim());
    if (!blank.length) return toast(`Every row already has a ${kind === 'password' ? 'password' : 'phone number'}`);
    if (kind === 'password') {
      const vals = await suggestValues('password', blank.length);
      blank.forEach((r, k) => (r.password = vals[k]));
    } else {
      for (const r of blank) [r.mobile] = await suggestValues('mobile', 1, r.province);
    }
    markDsDirty();
    render();
    toast(`Filled ${plural(blank.length, kind === 'password' ? 'password' : 'phone number')} - review, then save`);
  },
  saveExport: (el) => saveExport(el.dataset.url),
  dsFillJobs: () => {
    const n = fillJobDetails(S.ds.records);
    if (!n) return toast('Every row already has its job details (rows set to Student, Retired… are left as they are)');
    markDsDirty();
    render();
    toast(`Filled job details in ${plural(n, 'row')} - review, then save`);
  },
  dsSelAll: () => {
    for (const i of dsVisible()) dsSel().add(S.ds.records[i].id);
    render();
  },
  dsSelNone: () => {
    dsSel().clear();
    render();
  },
  dsBulkUnused: async () => {
    const ids = [...dsSel()];
    const n = S.ds.records.filter((r) => ids.includes(r.id) && r.status !== 'new').length;
    if (!n) return toast('The selected rows are already unused');
    if (!(await ask(`Mark ${plural(n, 'row')} as unused?`, 'Runs will use them again. Only do this if those accounts were removed from staging.', { confirmText: 'Mark unused' }))) return;
    if (S.dsDirty) await saveDataset(true);
    S.ds = await api('POST', `/api/datasets/${S.ds.id}/status`, { ids });
    await loadDatasets();
    render();
    toast(`${plural(n, 'row')} marked unused`);
  },
  dsBulkUsed: async () => {
    const ids = [...dsSel()];
    const n = S.ds.records.filter((r) => ids.includes(r.id) && r.status !== 'used').length;
    if (!n) return toast('The selected rows are already used');
    if (!(await ask(`Mark ${plural(n, 'row')} as used?`, 'Runs will skip them. You can mark them unused again later.', { confirmText: 'Mark used' }))) return;
    if (S.dsDirty) await saveDataset(true);
    S.ds = await api('POST', `/api/datasets/${S.ds.id}/status`, { ids, status: 'used' });
    await loadDatasets();
    render();
    toast(`${plural(n, 'row')} marked used`);
  },
  dsUsedRow: async (el) => {
    const r = S.ds.records[Number(el.closest('tr').dataset.ri)];
    if (S.dsDirty) await saveDataset(true);
    S.ds = await api('POST', `/api/datasets/${S.ds.id}/status`, { ids: [r.id], status: 'used' });
    await loadDatasets();
    render();
  },
  dsBulkJobs: () => {
    const sel = dsSel();
    const n = fillJobDetails(S.ds.records.filter((r) => sel.has(r.id)));
    if (!n) return toast('The selected rows already have their job details (rows set to Student, Retired… are left as they are)');
    markDsDirty();
    render();
    toast(`Filled job details in ${plural(n, 'row')} - review, then save`);
  },
  dsBulkDelete: async () => {
    const sel = dsSel();
    const n = sel.size;
    if (!(await ask(`Delete ${plural(n, 'row')}?`, 'They are removed from this set when you save. Export the set first if you want a copy.', { confirmText: 'Delete rows', danger: true }))) return;
    S.ds.records = S.ds.records.filter((r) => !sel.has(r.id));
    sel.clear();
    markDsDirty();
    render();
    toast(`${plural(n, 'row')} deleted - save to keep the change`);
  },
  dsResetAll: async () => {
    const n = S.ds.records.filter((r) => r.status !== 'new').length;
    if (!n) return toast('All rows are already unused');
    if (!(await ask(`Mark ${plural(n, 'row')} as unused?`, 'Runs will use them again. Only do this if those accounts were removed from staging.', { confirmText: 'Mark unused' }))) return;
    if (S.dsDirty) await saveDataset(true);
    S.ds = await api('POST', `/api/datasets/${S.ds.id}/status`, {});
    await loadDatasets();
    render();
  },
  dsResetRow: async (el) => {
    const r = S.ds.records[Number(el.closest('tr').dataset.ri)];
    if (S.dsDirty) await saveDataset(true);
    S.ds = await api('POST', `/api/datasets/${S.ds.id}/status`, { ids: [r.id] });
    await loadDatasets();
    render();
  },
  dsDupRow: (el) => {
    const i = Number(el.closest('tr').dataset.ri);
    S.ds.records.splice(i + 1, 0, { ...newRecord(), ...pick(S.ds.records[i]), email: '', status: 'new' });
    markDsDirty();
    render();
  },
  dsDelRow: (el) => {
    S.ds.records.splice(Number(el.closest('tr').dataset.ri), 1);
    markDsDirty();
    render();
  },
  dsFilter: (el) => {
    S.dsFilter = el.dataset.f;
    S.dsPage = 0;
    render();
  },
  dsPage: (el) => {
    S.dsPage += Number(el.dataset.d);
    render();
  },
};

function moveStep(el, d) {
  const i = Number(el.closest('tr').dataset.i);
  const j = i + d;
  const st = S.flow.steps;
  if (j < 0 || j >= st.length) return;
  [st[i], st[j]] = [st[j], st[i]];
  markFlowDirty();
  render();
}

// ======================= VARIANTS (locked .exe for testers) =======================
const newVariantDraft = () => ({
  id: '',
  name: 'New variant',
  flowIds: S.flow ? [S.flow.id] : [],
  browsers: ['chromium'],
  includeRules: true,
  configIds: [],
});

function variantStatus(v) {
  const b = v.lastBuild;
  if (v.building) return 'building…';
  if (!b) return 'not built';
  if (b.status === 'ok') return `built ${ago(b.at)}`;
  if (b.status === 'failed') return 'build failed';
  return 'build interrupted'; // the app closed while it was building
}

function viewVariants() {
  const list = `<div class="list-head"><span>Variants</span><span>${S.variants.length || ''}</span></div>
    ${
      S.variants
        .map(
          (v) => `<button class="li ${S.variant?.id === v.id && v.id ? 'sel' : ''}" data-act="openVariant" data-id="${v.id}">
          <span class="li-title">${esc(v.name)}</span><span class="li-side">${esc(variantStatus(v))}</span>
          <span class="li-meta">${plural(v.flowIds.length, 'flow')} · ${esc(v.browsers.map(browserLabel).join(', ') || 'no browser')}</span></button>`,
        )
        .join('') || `<p class="muted small" style="padding:4px 10px">No variants yet.</p>`
    }`;
  const detail = S.variant
    ? variantForm()
    : empty(
        'package',
        S.variants.length ? 'Select a variant' : 'Make a locked version of this app',
        'A variant is a separate .exe with the sites, flows and browsers you pick. Its users can test and run those flows, and use test data, bot setups, rules and proxies, but they can’t add sites or record or edit flows.',
        S.flows.length ? btn('newVariant', 'New variant', { cls: 'primary', ic: 'plus' }) : btn('goTab', 'Record a flow first', { attrs: 'data-tab-go="flows"' }),
      );
  return page({
    title: 'Variants',
    sub: 'Locked copies of this app for testers, with fixed sites, flows and browsers.',
    actions: btn('newVariant', 'New variant', { cls: 'primary', ic: 'plus' }),
    list,
    detail,
  });
}

function variantForm() {
  const v = S.variant;
  const sup = S.variantSupport || { ok: false, reason: '' };
  const building = !!v.building;
  const anyBuilding = S.variants.some((x) => x.building);
  const check = (attr, on, label) => `<label class="check"><input type="checkbox" ${attr} ${on ? 'checked' : ''}><span>${label}</span></label>`;

  const groups = S.sites.map((s) => ({ s, fl: S.flows.filter((f) => f.siteId === s.id) })).filter((g) => g.fl.length);
  const orphans = S.flows.filter((f) => !S.sites.some((s) => s.id === f.siteId)).length;
  const flowPicker = groups.length
    ? groups
        .map(
          (g) => `<div class="vgroup"><div class="cl-title"><span>${esc(g.s.name)}</span><span class="faint mono">${esc(g.s.url)}</span></div>
          ${g.fl.map((f) => check(`data-vflow="${f.id}"`, v.flowIds.includes(f.id), `${esc(f.name)} <span class="faint">· ${plural(f.stepCount, 'step')}</span>`)).join('')}</div>`,
        )
        .join('') + (orphans ? `<p class="muted small">${plural(orphans, 'flow')} without a site ${orphans === 1 ? 'is' : 'are'} not listed.</p>` : '')
    : `<p class="muted small">No flows yet - record one on the <a href="#flows" data-act="goTab" data-tab-go="flows">Flows</a> screen.</p>`;

  const browsers = S.catalog.allBrowsers.map((b) => check(`data-vbrowser="${b.value}"`, v.browsers.includes(b.value), esc(b.label))).join('');
  const defaultPick =
    v.browsers.length > 1
      ? `<label class="field" style="max-width:260px;margin-top:12px"><span class="label">Default browser</span><select data-vdefault>${v.browsers.map((b) => `<option value="${b}" ${b === v.browsers[0] ? 'selected' : ''}>${esc(browserLabel(b))}</option>`).join('')}</select></label>`
      : '';

  const cfgs = S.configs.filter((c) => v.flowIds.includes(c.flowId));
  const cfgPicker = cfgs.length
    ? cfgs
        .map((c) => check(`data-vcfg="${c.id}"`, v.configIds.includes(c.id), `${esc(c.name)} <span class="faint">· ${esc(flowName(c.flowId))}${c.dataSource === 'dataset' ? ' · test-data sets aren’t shipped, so it generates data in the variant' : ''}</span>`))
        .join('')
    : '<p class="muted small">No bot setups use the picked flows.</p>';

  const b = v.lastBuild;
  const log = S.variantLogs[v.id] || [];
  const state = building ? ['running', 'Building'] : !b ? null : b.status === 'ok' ? ['success', 'Built'] : b.status === 'failed' ? ['failed', 'Failed'] : ['stopped', 'Interrupted'];
  const buildBox = `
    ${
      state
        ? `<div class="row" style="gap:10px;align-items:center;margin-bottom:10px">${pill(state[0], state[1])}<span class="muted small">${esc(fmtTime(b?.at))}</span>
            ${b?.status === 'ok' && !building ? btn('revealVariant', 'Show in folder', { cls: 'small', ic: 'file' }) : ''}</div>
          ${b?.status === 'ok' && b.exe && !building ? `<div class="mono small muted" style="word-break:break-all;margin-bottom:10px">${esc(b.exe)}</div>` : ''}
          ${b?.status === 'failed' && b.error && !building ? `<div class="note bad" style="margin-bottom:10px">${icon('alert', 16)}<span>${esc(b.error)}</span></div>` : ''}`
        : '<p class="muted small" style="margin-bottom:10px">Not built yet.</p>'
    }
    ${building || log.length ? `<div id="vlog" class="vlog">${log.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}`;

  const buildTitle = !sup.ok ? sup.reason : anyBuilding && !building ? 'Another variant is being built' : 'Save, then build a portable .exe';
  return `<div class="detail-head">
      <div class="dh-main">
        <input class="title-input" data-vname value="${esc(v.name)}" aria-label="Variant name">
        <div class="dh-meta"><span>${plural(v.flowIds.length, 'flow')}</span><span class="dot-sep">${plural(new Set(S.flows.filter((f) => v.flowIds.includes(f.id)).map((f) => f.siteId)).size, 'site')}</span><span class="dot-sep">${esc(variantStatus(v))}</span></div>
      </div>
      <div class="dh-actions">
        ${v.id ? iconBtn('delVariant', 'trash', 'Delete variant', 'ghost small danger') : ''}
        ${iconBtn('downloadVariant', 'download', 'Download the variant file (build it on another PC with: npm run build:variant -- <file>)')}
        <span class="vsep"></span>
        ${btn('saveVariant', 'Save', { cls: S.variantDirty ? 'dirty' : '', title: 'Save (Ctrl+S)' })}
        ${btn('buildVariant', building ? 'Building…' : 'Build .exe', { cls: 'primary', ic: 'package', title: buildTitle, attrs: !sup.ok || anyBuilding ? 'disabled' : '' })}
      </div>
    </div>
    <div class="detail-body">
      ${sup.ok ? '' : `<div class="note warn" style="margin-bottom:18px">${icon('alert', 16)}<span>${esc(sup.reason)}</span></div>`}
      ${setting('Sites and flows', 'The variant gets these flows and the sites they belong to. Its users can test and run them, but can’t change them, add sites or record new flows.', `<div class="stack">${flowPicker}</div>`)}
      ${setting('Browsers', 'Only these can be picked in the variant. The default is used for new bot setups and flow tests.', `<div class="vchecks">${browsers}</div>${defaultPick}`)}
      ${setting(
        'Starting point',
        'Copied in the first time the variant opens. Its users can change them afterwards.',
        `${check('data-vrules', v.includeRules, 'Include the current edge-case rules (otherwise the built-in defaults)')}
         <div class="cl-title" style="margin-top:14px">Bot setups</div><div class="stack">${cfgPicker}</div>`,
      )}
      ${setting(
        'What its users can do',
        '',
        `<ul class="vcan">
          <li class="y">${icon('check', 14)}Test flows (dry run or real submit), bot setups, batch runs, the live panel, run exports</li>
          <li class="y">${icon('check', 14)}Test data, edge-case rules, proxy settings</li>
          <li class="n">${icon('x', 14)}Add, edit or delete sites</li>
          <li class="n">${icon('x', 14)}Record, import, edit, duplicate or delete flows</li>
          <li class="n">${icon('x', 14)}Use browsers other than the ones ticked above</li>
        </ul>`,
      )}
      ${setting('Build', 'A portable .exe, like the main app. Takes a few minutes. It ships the flows as they are now, so build again after changing them. The variant keeps its own data, separate from this app.', buildBox)}
    </div>`;
}

const toggleIn = (list, x, on) => (on ? [...new Set([...list, x])] : list.filter((y) => y !== x));

/** edits on the Variants screen; false = not a variant field */
function onVariantEdit(el) {
  const v = S.variant;
  const d = el.dataset;
  let rerender = false;
  if (d.vname !== undefined) v.name = el.value;
  else if (d.vflow) {
    v.flowIds = toggleIn(v.flowIds, d.vflow, el.checked);
    // bot setups of flows that are no longer picked go too
    v.configIds = v.configIds.filter((id) => v.flowIds.includes(S.configs.find((c) => c.id === id)?.flowId));
    rerender = true;
  } else if (d.vbrowser) {
    v.browsers = toggleIn(v.browsers, d.vbrowser, el.checked);
    rerender = true;
  } else if (d.vdefault !== undefined) v.browsers = [el.value, ...v.browsers.filter((b) => b !== el.value)];
  else if (d.vcfg) v.configIds = toggleIn(v.configIds, d.vcfg, el.checked);
  else if (d.vrules !== undefined) v.includeRules = el.checked;
  else return false;
  S.variantDirty = true;
  if (rerender) render();
  else $('[data-act=saveVariant]')?.classList.add('dirty');
  return true;
}

async function saveVariant(silent = false) {
  const v = S.variant;
  const body = { name: v.name, flowIds: v.flowIds, browsers: v.browsers, includeRules: v.includeRules, configIds: v.configIds };
  const saved = v.id ? await api('PUT', `/api/variants/${v.id}`, body) : await api('POST', '/api/variants', body);
  S.variant = clone(saved);
  S.variantDirty = false;
  await loadVariants();
  if (!silent) {
    render();
    toast('Variant saved');
  }
}

async function openVariant(id) {
  S.variant = clone(S.variants.find((v) => v.id === id));
  S.variantDirty = false;
  if (!S.variantLogs[id]) S.variantLogs[id] = (await api('GET', `/api/variants/${id}/log`)).lines;
  render();
}

const discardVariant = async () => !S.variantDirty || ask('Discard unsaved changes?', 'Your edits to this variant have not been saved.', { confirmText: 'Discard', danger: true });

Object.assign(ACT, {
  newVariant: async () => {
    if (!(await discardVariant())) return;
    if (S.tab !== 'variants') setTab('variants');
    S.variant = newVariantDraft();
    S.variantDirty = true;
    render();
    $('.detail-head .title-input')?.select();
  },
  openVariant: async (el) => {
    if (S.variant?.id === el.dataset.id && S.variantDirty) return; // already open, keep the edits
    if (!(await discardVariant())) return;
    await openVariant(el.dataset.id);
  },
  saveVariant: () => saveVariant(),
  delVariant: async () => {
    if (!(await ask(`Delete “${S.variant.name}”?`, 'Only its settings here are removed. Variant .exe files you already built keep working.', { confirmText: 'Delete', danger: true }))) return;
    await api('DELETE', `/api/variants/${S.variant.id}`);
    S.variant = null;
    S.variantDirty = false;
    await loadVariants();
    render();
  },
  downloadVariant: async () => {
    if (S.variantDirty || !S.variant.id) await saveVariant(true);
    await saveExport(`/api/variants/${S.variant.id}/package`);
    render();
  },
  buildVariant: async () => {
    const v = S.variant;
    if (!v.flowIds.length) throw new Error('Pick at least one flow');
    if (!v.browsers.length) throw new Error('Tick at least one browser');
    await saveVariant(true);
    S.variantLogs[S.variant.id] = [];
    const out = await api('POST', `/api/variants/${S.variant.id}/build`);
    Object.assign(S.variant, { lastBuild: out.lastBuild, building: true });
    await loadVariants();
    render();
    toast('Building the variant - this takes a few minutes');
  },
  revealVariant: () => api('POST', `/api/variants/${S.variant.id}/reveal`),
});

// ======================= LIVE RUN PANEL =======================
// Floating panel (on every screen) for the run that is happening right now: IP, current step,
// details, and manual control - pause, run one step, step back / skip, jump, finish by hand.
const LIVE = { runs: new Map(), flows: new Map(), focus: null, collapsed: false, timer: null, stepsOpen: false, fpOpen: true, hold: false, pending: false };

const BROWSER_NAMES = { chromium: 'Bundled Chromium', chrome: 'Google Chrome', msedge: 'Microsoft Edge', brave: 'Brave', firefox: 'Firefox', camoufox: 'Camoufox' };

/** "Firefox 158" / "Chrome 131" / "Edge 131" from a user agent */
function uaBrowser(ua = '') {
  const m = ua.match(/(Edg|Firefox|Chrome|Safari)\/(\d+)/);
  return m ? `${{ Edg: 'Edge', Firefox: 'Firefox', Chrome: 'Chrome', Safari: 'Safari' }[m[1]]} ${m[2]}` : '';
}
function uaOs(ua = '') {
  if (/Windows NT 10/.test(ua)) return 'Windows 10/11';
  if (/Windows NT/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'macOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}

/** The run's browser fingerprint: what the bot set up, checked against what the page itself reports. */
function liveFingerprint(d, r) {
  const fp = r.fingerprint;
  const seen = r.seen;
  if (!fp && !seen) return '';
  const row = (label, value, seenValue) => {
    const differs = seen && seenValue !== undefined && value && String(seenValue) !== String(value);
    return `<dt>${label}</dt><dd>${esc(value || seenValue || '-')}${differs ? ` <span class="ld-fp-diff" title="What the website reads">${icon('alert', 12)} site sees ${esc(seenValue)}</span>` : ''}</dd>`;
  };
  const browserName = BROWSER_NAMES[d.browser] || browserLabel(d.browser || 'chromium');
  const ver = uaBrowser(seen?.userAgent);
  const vp = fp ? `${fp.viewport.width}×${fp.viewport.height}` : '';
  const seenVp = seen?.viewport?.replace('x', '×');
  return `<details class="ld-fp" ${LIVE.fpOpen ? 'open' : ''}>
    <summary>Browser fingerprint <span class="faint">· new for every run</span></summary>
    <dl class="ld-facts">
      <dt>Browser</dt><dd>${esc(browserName)}${ver ? ` <span class="faint">· ${esc(ver)}</span>` : ''}${d.network === 'proxy' ? ' <span class="faint">· via proxy</span>' : ''}</dd>
      ${seen ? `<dt>System</dt><dd>${esc(uaOs(seen.userAgent) || seen.platform || '-')}${seen.cores ? ` <span class="faint">· ${seen.cores} CPU cores</span>` : ''}${seen.memory ? ` <span class="faint">· ${seen.memory} GB</span>` : ''}</dd>` : ''}
      ${seen?.gpu || fp?.gpu ? row('Graphics', fp?.gpu?.renderer.replace(/^ANGLE \((.*?), (.*?) Direct3D.*$/, '$2'), seen?.gpu?.replace(/^ANGLE \((.*?), (.*?) Direct3D.*$/, '$2')) : ''}
      ${seen?.canvas ? `<dt>Canvas</dt><dd class="mono small">${esc(seen.canvas)} <span class="faint">· differs every run</span></dd>` : ''}
      ${seen && seen.webdriver ? `<dt>Automation</dt><dd class="ld-fp-diff">${icon('alert', 12)} the site sees navigator.webdriver</dd>` : ''}
      ${row('Window', vp && fp ? `${vp} @${fp.deviceScaleFactor}x` : '', seenVp && seen ? `${seenVp} @${seen.dpr}x` : undefined)}
      ${row('Screen', fp?.screen ? `${fp.screen.width}×${fp.screen.height}` : '', seen?.screen?.replace('x', '×'))}
      ${row('Language', fp?.locale, seen?.language)}
      ${row('Time zone', fp?.timezoneId, seen?.timeZone)}
      ${row('Theme', fp?.colorScheme, seen?.colorScheme)}
      ${seen ? `<dt>User agent</dt><dd class="mono small ld-ua" title="${esc(seen.userAgent)}">${esc(seen.userAgent)}</dd>` : '<dt></dt><dd class="faint small">Reading what the site sees…</dd>'}
      ${fp ? `<dt>Profile</dt><dd class="mono small">${esc(fp.key)}</dd>` : ''}
    </dl>
  </details>`;
}
const QS = new URLSearchParams(location.search);
/** this page IS the floating always-on-top "Live run" window of the desktop app */
const PANEL_MODE = QS.has('panel');
/** desktop app main window: the live panel is a separate always-on-top window, not drawn in here */
const DESKTOP = QS.get('shell') === 'desktop';

async function loadLive() {
  const list = await api('GET', '/api/live').catch(() => []);
  for (const d of list) LIVE.runs.set(liveKey(d), { ...d, at: Date.now() });
  if (list.length && (!LIVE.focus || !LIVE.runs.has(LIVE.focus))) LIVE.focus = liveKey(list[0]);
  renderLive();
}

/** sidebar button in the desktop app: brings the floating panel back after it was closed */
function liveIndicator() {
  if (!DESKTOP) return '';
  const live = [...LIVE.runs.values()].filter((x) => x.run.status === 'running');
  if (!live.length) return '';
  const manual = live.some((x) => x.run.mode === 'manual');
  return `<button class="rec-pill live-pill" data-show-live title="Show the live run panel"><span class="ld-dot ${manual ? 'manual' : 'on'}"></span><span>${live.length > 1 ? `${live.length} runs live` : `Run #${live[0].run.index + 1} live`}${manual ? ' · manual' : ''}</span><b>Show</b></button>`;
}
const liveKey = (d) => `${d.batchId}:${d.run.index}`;

function onLive(d) {
  const k = liveKey(d);
  LIVE.runs.set(k, { ...d, at: Date.now() });
  if (!LIVE.focus || !LIVE.runs.has(LIVE.focus) || (LIVE.runs.get(LIVE.focus).run.status !== 'running' && d.run.status === 'running')) LIVE.focus = k;
  if (d.run.status !== 'running') {
    // keep a finished run visible for a moment so its result can be read
    setTimeout(() => {
      const cur = LIVE.runs.get(k);
      if (cur && cur.run.status !== 'running') {
        LIVE.runs.delete(k);
        if (LIVE.focus === k) LIVE.focus = [...LIVE.runs.keys()].find((x) => LIVE.runs.get(x).run.status === 'running') ?? [...LIVE.runs.keys()][0] ?? null;
        renderLive();
      }
    }, 8000);
  }
  renderLive();
}

/** A batch ended because of you (Mark done / failed on its last run, or Stop): take its runs off the live panel now. */
function dropLiveBatch(batchId) {
  for (const [k, d] of LIVE.runs) if (d.batchId === batchId) LIVE.runs.delete(k);
  if (!LIVE.runs.has(LIVE.focus)) LIVE.focus = [...LIVE.runs.keys()][0] ?? null;
  renderLive();
}

function liveStepText(s) {
  if (!s) return 'End of the flow';
  const what = s.action === 'goto' ? `open ${s.url || '/'}` : s.selector?.label || s.selector?.text || (s.field !== 'none' ? S.FT[s.field]?.label : '') || s.selector?.css || '';
  const f = s.field && s.field !== 'none' ? S.FT[s.field]?.label ?? s.field : '';
  return `${s.action}${what ? ` · ${what}` : ''}${f && !String(what).includes(f) ? ` → ${f}` : ''}`;
}

function renderLive() {
  if (DESKTOP) return renderRecIndicator(); // shown in the floating window instead
  let dock = $('#liveDock');
  if (!dock) {
    dock = document.createElement('section');
    dock.id = 'liveDock';
    dock.className = 'live-dock';
    dock.setAttribute('aria-label', 'Live run');
    document.body.appendChild(dock);
    dock.addEventListener('click', onLiveClick);
    // the panel is redrawn on every update from the run; a redraw between pressing and releasing a button
    // swaps that button out and the click is lost - so hold redraws while a button is pressed
    dock.addEventListener('pointerdown', (e) => {
      if (e.target.closest('[data-live]')) LIVE.hold = true;
    });
    const release = () => {
      if (!LIVE.hold) return;
      // after the click event has fired
      setTimeout(() => {
        LIVE.hold = false;
        if (LIVE.pending) (LIVE.pending = false), renderLive();
      }, 0);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }
  if (LIVE.hold) return void (LIVE.pending = true);
  const d = LIVE.focus && LIVE.runs.get(LIVE.focus);
  if (!d && PANEL_MODE) {
    dock.classList.add('open');
    dock.innerHTML = `<div class="ld-empty">${icon('activity', 22)}<b>No run in progress</b><span>This window shows the current step, IP and controls while a test or batch runs. It hides itself when the runs finish.</span></div>`;
    return;
  }
  if (!d) {
    dock.classList.remove('open');
    clearInterval(LIVE.timer);
    LIVE.timer = null;
    return;
  }
  if (!LIVE.timer) LIVE.timer = setInterval(() => $('#liveElapsed') && ($('#liveElapsed').textContent = duration(LIVE.runs.get(LIVE.focus)?.run.startedAt)), 1000);
  const r = d.run;
  // the flow list has no steps; fetch the flow once per batch (the run uses the steps it started with)
  const fk = `${d.batchId}:${d.flowId}`;
  if (!LIVE.flows.has(fk)) {
    LIVE.flows.set(fk, null);
    api('GET', `/api/flows/${d.flowId}`).then((f) => (LIVE.flows.set(fk, f), renderLive())).catch(() => {});
  }
  const steps = LIVE.flows.get(fk)?.steps ?? [];
  const n = steps.length;
  const cur = r.cursor ?? 0;
  const running = r.status === 'running';
  const manual = r.mode === 'manual';
  const id = r.identity || {};
  const name = [id.firstName, id.middleName, id.lastName].filter(Boolean).join(' ');
  const ip = r.exit?.ip ? `${r.exit.ip}${r.exit.country ? ` · ${[r.exit.city, r.exit.country].filter(Boolean).join(', ')}` : ''}` : running ? 'Looking up…' : '-';
  const others = [...LIVE.runs.entries()].filter(([, x]) => x.batchId === d.batchId);
  const modePill = !running
    ? pill(r.status)
    : manual
      ? `<span class="pill warn">${r.waiting ? 'Manual · waiting for you' : 'Manual · running step'}</span>`
      : `<span class="pill running">Automatic</span>`;
  const lastLog = r.log?.[r.log.length - 1];
  const failedHere = running && manual && lastLog?.status === 'failed' && lastLog.stepIndex === cur;

  dock.classList.add('open');
  dock.classList.toggle('collapsed', LIVE.collapsed);
  dock.innerHTML = `
    <header class="ld-head">
      <span class="ld-dot ${running ? (manual ? 'manual' : 'on') : ''}"></span>
      <div class="ld-title">
        <b>Run #${r.index + 1}${d.total > 1 ? ` of ${d.total}` : ''}${d.dryRun ? ' · Dry run' : ''}</b>
        <span>${esc(d.flowName)} · ${esc(d.siteName)}</span>
      </div>
      ${modePill}
      ${PANEL_MODE ? '' : `<button class="btn icon ghost small" data-live="collapse" title="${LIVE.collapsed ? 'Expand' : 'Minimise'}" aria-label="${LIVE.collapsed ? 'Expand' : 'Minimise'}">${icon(LIVE.collapsed ? 'chevD' : 'minimize', 15)}</button>`}
    </header>
    <div class="ld-body">
      ${others.length > 1 ? `<div class="seg ld-runs">${others.map(([k, x]) => `<button class="${k === LIVE.focus ? 'on' : ''}" data-live="focus" data-k="${esc(k)}">#${x.run.index + 1}${x.run.mode === 'manual' ? ' ✋' : ''}</button>`).join('')}</div>` : ''}
      <div class="ld-step">
        <div class="ld-step-top"><span class="label">${n ? `Step ${Math.min(cur + 1, n)} of ${n}` : 'Loading steps…'}</span><span class="faint small" id="liveElapsed">${duration(r.startedAt, r.finishedAt)}</span></div>
        <div class="ld-step-now">${esc(!n ? '' : cur >= n ? 'End of the flow - finish the run or resume' : liveStepText(steps[cur]))}</div>
        <div class="bar"><i class="b-acc" style="width:${n ? (Math.min(cur, n) / n) * 100 : 0}%"></i></div>
        ${d.note && running ? `<div class="faint small">${esc(d.note)}</div>` : ''}
        ${r.handover && running && manual ? `<div class="ld-handover">${icon('hand', 16)}<span><b>Over to you</b>${esc(r.handover)}</span></div>` : ''}
        ${failedHere ? `<div class="ld-err">${icon('alert', 14)}<span>${esc(lastLog.message)}</span></div>` : r.error ? `<div class="ld-err">${icon('alert', 14)}<span>${esc(r.error)}</span></div>` : ''}
      </div>
      ${
        running
          ? `<div class="ld-controls">
        <button class="btn small" data-live="back" title="Step back (switches to manual)" ${cur <= 0 ? 'disabled' : ''}>${icon('chevL', 15)}Back</button>
        <button class="btn small" data-live="step" title="Run this step once (switches to manual)">${icon('stepPlay', 15)}Run step</button>
        <button class="btn small" data-live="forward" title="Skip this step (switches to manual)" ${cur >= n ? 'disabled' : ''}>Skip${icon('chevR', 15)}</button>
        ${manual ? `<button class="btn small primary" data-live="resume" title="Continue automatically from this step">${icon('play', 14)}Resume auto</button>` : `<button class="btn small" data-live="pause" title="Stop before the next step so you can take over">${icon('hand', 15)}Take over</button>`}
      </div>
      ${manual ? `<div class="ld-controls ld-finish"><span class="faint small">${d.headless ? 'This run’s browser is hidden, so you can only use the buttons here.' : 'You can type and click in the browser yourself, then:'}</span>
        <button class="btn small" data-live="finishOk">${icon('check', 14)}Mark done</button>
        <button class="btn small ghost danger" data-live="finishFail">${icon('x', 14)}Mark failed</button></div>` : `<div class="ld-controls ld-finish"><span class="faint small">End just this run now (the batch goes on):</span>
        <button class="btn small ghost danger" data-live="finishFail" title="Stop this run and count it as failed">${icon('stop', 14)}Stop run (failed)</button></div>`}
      <div class="ld-controls ld-finish"><span class="faint small">Start this run over (same account data, fresh browser):</span>
        <button class="btn small" data-live="restartSame" title="Close this browser and run the flow again from step 1${d.network === 'proxy' ? ' through the same proxy' : ''}">${icon('refresh', 14)}Restart${d.network === 'proxy' ? ' · same proxy' : ''}</button>
        ${d.network === 'proxy' ? `<button class="btn small" data-live="restartNext" title="Close this browser and run the flow again from step 1 through the next proxy">${icon('refresh', 14)}Restart · next proxy</button>` : ''}
      </div>`
          : ''
      }
      <dl class="ld-facts">
        <dt>IP</dt><dd class="mono">${esc(ip)}</dd>
        <dt>Email</dt><dd class="ld-email"><span>${esc(id.email || '-')}</span>${running && id.email ? `<button class="btn tiny" data-live="switchEmail" title="Go on with another Outlook account">${icon('mail', 12)}Switch email</button>` : ''}</dd>
        <dt>Name</dt><dd>${esc(name || '-')}</dd>
        <dt>Job</dt><dd>${esc([id.jobStatus, id.jobTitle].filter(Boolean).join(' · ') || '-')}</dd>
        ${r.proxy ? `<dt>Proxy</dt><dd class="mono small">${esc(r.proxy.label)}</dd>` : ''}
      </dl>
      ${liveFingerprint(d, r)}
      ${
        n
          ? `<details class="ld-steps" ${LIVE.stepsOpen ? 'open' : ''}><summary>All steps <span class="faint">· click one to jump there (manual)</span></summary>
        <ol>${steps
          .map((s, i) => {
            const last = [...(r.log || [])].reverse().find((l) => l.stepIndex === i);
            const st = i === cur && running ? 'cur' : last?.status ?? '';
            return `<li class="${st}"><button data-live="jump" data-to="${i}" ${running ? '' : 'disabled'}><span class="n">${i + 1}</span><span class="t">${esc(liveStepText(s))}</span>${last ? `<span class="s">${esc(STATUS_LABEL[last.status] ?? last.status)}</span>` : ''}</button></li>`;
          })
          .join('')}</ol></details>`
          : ''
      }
      <div class="ld-foot">
        ${PANEL_MODE ? '<span></span>' : `<button class="btn tiny ghost" data-live="openRuns">${icon('activity', 13)}Open in Runs</button>`}
        ${running ? `<button class="btn tiny ghost danger" data-live="stopBatch">${icon('stop', 13)}Stop batch</button>` : ''}
      </div>
    </div>`;
  const cur_ = $('.ld-steps li.cur', dock);
  if (cur_ && LIVE.stepsOpen) cur_.scrollIntoView({ block: 'nearest' });
  const det = $('.ld-steps', dock);
  det?.addEventListener('toggle', () => (LIVE.stepsOpen = det.open));
  const fp = $('.ld-fp', dock);
  fp?.addEventListener('toggle', () => (LIVE.fpOpen = fp.open));
}

/** live panel "Switch email": pick another unused Outlook account for this run */
async function liveSwitchEmail(anchor, d) {
  const list = await api('GET', '/api/mailboxes').catch(() => []);
  const cur = String(d.run.identity?.email || '').toLowerCase();
  const inboxes = list.filter((a) => a.address.toLowerCase() !== cur);
  const onOutlook = list.some((a) => a.provider === 'outlook' && a.address.toLowerCase() === cur) || (S.ol.list || []).some((a) => a.address.toLowerCase() === cur);
  void onOutlook;
  openInboxPicker(anchor, {
    inboxes,
    emptyText: 'No other unused Outlook accounts - add or sign in some on the Outlook tab',
    onPick: async (v) => {
      const fresh = false;
      const to = `<b class="mono">${esc(v)}</b>`;
      const res = await askSwitchEmail(d.run.identity.email, to);
      if (!res) return;
      await guard(async () => {
        const r = await api('POST', `/api/runs/${d.batchId}/email`, { index: d.run.index, email: fresh ? undefined : v, fresh, burnOld: res.burnOld });
        toast(`Run #${d.run.index + 1} now uses ${r.email}`);
      })();
    },
  });
}

/** confirm dialog with a "don't use the old address again" box (ticked: the old one is marked used) */
async function askSwitchEmail(old, toHtml) {
  const id = `burn${Date.now()}`;
  let burnOld = true; // the dialog is gone once ask() answers: keep the box's state as it changes
  const onChange = (e) => e.target.id === id && (burnOld = e.target.checked);
  document.addEventListener('change', onChange, true);
  const ok = await ask(
    'Switch this run’s email?',
    `The run goes on with ${toHtml} instead of <b class="mono">${esc(old)}</b>. It pauses at the email step - press <b>Resume auto</b> to type the new address (its code is read from the new inbox).
    <label class="flag" style="margin-top:10px"><input type="checkbox" id="${id}" checked> Don't use <span class="mono">${esc(old)}</span> again (mark it used)</label>`,
    { confirmText: 'Switch email' },
  );
  document.removeEventListener('change', onChange, true);
  return ok ? { burnOld } : null;
}

async function onLiveClick(e) {
  const b = e.target.closest('[data-live]');
  if (!b || b.disabled) return;
  const d = LIVE.runs.get(LIVE.focus);
  const act = b.dataset.live;
  if (act === 'collapse') return (LIVE.collapsed = !LIVE.collapsed), renderLive();
  if (act === 'focus') return (LIVE.focus = b.dataset.k), renderLive();
  if (!d) return;
  if (act === 'openRuns') {
    S.batch = await api('GET', `/api/runs/${d.batchId}`).catch(() => null);
    return setTab('runs');
  }
  if (act === 'switchEmail') return liveSwitchEmail(b, d);
  if (act === 'stopBatch') {
    if (!(await ask('Stop this batch?', 'Every open run is closed and counted as failed, and the rest are not started.', { confirmText: 'Stop batch', danger: true }))) return;
    return guard(() => api('POST', `/api/runs/${d.batchId}/stop`))();
  }
  const cmd =
    act === 'finishOk'
      ? { cmd: 'finish', result: 'success' }
      : act === 'finishFail'
        ? { cmd: 'finish', result: 'failed' }
        : act === 'restartSame' || act === 'restartNext'
          ? { cmd: 'restart', proxy: act === 'restartNext' ? 'next' : 'same' }
          : act === 'jump'
            ? { cmd: 'jump', to: Number(b.dataset.to) }
            : { cmd: act };
  if (cmd.cmd === 'restart' && !(await ask('Restart this run?', `This browser closes and the run starts again from step 1 with the same account data, ${cmd.proxy === 'next' ? 'through the <b>next proxy</b>' : d.network === 'proxy' ? 'through the <b>same proxy</b>' : 'in a fresh browser'}.`, { confirmText: 'Restart' }))) return;
  if (act === 'finishOk' && !d.dryRun && !(await ask('Mark this run as done?', 'Only do this once the account was actually created on the site - the run is counted as succeeded.', { confirmText: 'Mark done' }))) return;
  if (act === 'finishFail' && d.run.mode !== 'manual' && !(await ask('Stop this run?', 'It stops right away and is counted as failed. The other runs of the batch go on.', { confirmText: 'Stop run', danger: true }))) return;
  b.classList.add('busy');
  await guard(() => api('POST', `/api/runs/${d.batchId}/control`, { index: d.run.index, ...cmd }))();
  b.classList.remove('busy');
}

// ======================= event delegation =======================
const main = $('#main');

// ======================= TEMP MAIL (test tab) =======================
// Disposable inboxes from mail.tm's free API: make as many as you need, then read what arrives.
async function copyText(text, what = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(what);
}

async function tmEnter() {
  if (!S.tm.domains.length) {
    try {
      S.tm.domains = await api('GET', '/api/tempmail/domains');
      S.tm.domainErr = '';
    } catch (e) {
      S.tm.domainErr = e.message;
    }
    if (S.tab === 'tempmail') render();
  }
  if (S.tm.sel && !S.tm.msgs) tmLoadMsgs();
}

/** Load the open inbox's messages; re-renders only when something changed. */
async function tmLoadMsgs(force = false) {
  const id = S.tm.sel;
  if (!id) return;
  try {
    const msgs = await api('GET', `/api/tempmail/${encodeURIComponent(id)}/messages`);
    if (S.tm.sel !== id) return;
    const sig = (l) => (l || []).map((m) => `${m.id}:${m.seen}`).join(',');
    const changed = force || sig(msgs) !== sig(S.tm.msgs) || S.tm.msgErr;
    const before = S.tm.msgs;
    S.tm.msgs = msgs;
    S.tm.msgErr = '';
    const a = S.tm.list.find((x) => x.id === id);
    if (a) Object.assign(a, { count: msgs.length, unseen: msgs.filter((m) => !m.seen).length, lastChecked: new Date().toISOString() });
    if (before && msgs.length > before.length) toast(`${plural(msgs.length - before.length, 'new mail')} for ${a?.address ?? 'this inbox'}`);
    if (changed && S.tab === 'tempmail') tmRender();
  } catch (e) {
    if (S.tm.sel !== id) return;
    S.tm.msgErr = e.message;
    if (S.tab === 'tempmail') tmRender();
  }
}

/** Re-render, but not while you are typing in one of this screen's boxes. */
function tmRender() {
  const f = document.activeElement;
  if (f && $('#main').contains(f) && isTextish(f)) return renderNav();
  render();
}

// check the open inbox every 8 s while this screen is showing
setInterval(() => {
  if (S.tab === 'tempmail' && S.tm.sel && S.tm.auto && !S.tm.msg && !document.hidden) tmLoadMsgs();
}, 8000);

function tmMessageView(m, back = 'tmBack') {
  const doc = m.html
    ? `<base target="_blank"><style>body{font:14px system-ui,sans-serif;margin:12px;color:#111;background:#fff}img{max-width:100%}</style>${m.html}`
    : '';
  return `<div class="detail-body">
    <div class="row" style="margin-bottom:14px">${btn(back, 'Back to inbox', { cls: 'ghost small', ic: 'chevL' })}</div>
    <h2 style="font:600 18px var(--font-display);margin:0 0 6px">${esc(m.subject || '(no subject)')}</h2>
    <p class="muted small" style="margin:0 0 14px">From <b>${esc(m.from?.name || '')}</b> &lt;${esc(m.from?.address || '')}&gt; · ${esc(fmtTime(m.createdAt))}</p>
    ${
      m.codes?.length
        ? `<div class="section"><div class="section-title" style="margin-bottom:8px">Codes found</div><div class="chips">${m.codes
            .map((c) => `<button class="chip mono" data-act="tmCopy" data-text="${esc(c)}" title="Copy">${icon('copy', 13)} ${esc(c)}</button>`)
            .join('')}</div></div>`
        : ''
    }
    ${
      m.links?.length
        ? `<details class="section"><summary class="section-title" style="cursor:pointer">Links in this mail (${m.links.length})</summary><div style="margin-top:8px">${m.links
            .map(
              (l) => `<div class="row" style="flex-wrap:nowrap;margin-bottom:4px">${iconBtn('tmCopy', 'copy', 'Copy link', 'ghost small', `data-text="${esc(l)}"`)}<a class="mono small" href="${esc(l)}" target="_blank" rel="noopener" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l)}</a></div>`,
            )
            .join('')}</div></details>`
        : ''
    }
    ${m.attachments?.length ? `<p class="muted small">Attachments: ${m.attachments.map((x) => esc(x.filename)).join(', ')}</p>` : ''}
    ${
      doc
        ? `<iframe class="tm-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${esc(doc)}"></iframe>`
        : `<pre class="tm-text">${esc(m.text || '(empty message)')}</pre>`
    }
  </div>`;
}

function viewTempMail() {
  const t = S.tm;
  const q = t.filter.trim().toLowerCase();
  const shown = q ? t.list.filter((a) => a.address.includes(q)) : t.list;
  const domOpt = (d) => `<option value="${esc(d.domain)}" ${d.domain === t.domain ? 'selected' : ''}>@${esc(d.domain)}</option>`;
  const group = (p, label) => {
    const ds = t.domains.filter((d) => d.provider === p);
    return ds.length ? `<optgroup label="${esc(label)}">${ds.map(domOpt).join('')}</optgroup>` : '';
  };
  const domainSel = t.domains.length
    ? `<select data-tm="domain">
        <option value="random" ${t.domain === 'random' ? 'selected' : ''}>Random domain (each inbox)</option>
        ${group('mailtm', 'mail.tm (keeps mail)')}${group('guerrilla', 'Guerrilla Mail (mail kept ~1 hour)')}
      </select>`
    : `<select disabled><option>${t.domainErr ? 'mail.tm not reachable' : 'Loading…'}</option></select>`;
  const list = `<div class="panel" style="margin:4px 2px 10px">
      <div class="grid" style="grid-template-columns: 70px 1fr; gap:8px">
        <label class="field"><span class="label">How many</span><input type="number" min="1" max="200" data-tm="count" value="${esc(t.count)}"></label>
        <label class="field"><span class="label">Domain</span>${domainSel}</label>
      </div>
      <label class="field" style="margin-top:8px"><span class="label">Name start (optional)</span><input data-tm="prefix" value="${esc(t.prefix)}" placeholder="e.g. qa  →  qax7k2m9@…"></label>
      <label class="field" style="margin-top:8px"><span class="label">Password (optional, mail.tm only)</span><input data-tm="password" value="${esc(t.password)}" placeholder="blank = a random one per inbox"></label>
      <p class="faint small" style="margin:8px 0 0">Every address is new: never one that was made here before (deleted ones included).</p>
      ${t.domainErr ? `<p class="small err" style="margin:8px 0 0">${esc(t.domainErr)}</p>` : ''}
      <div class="row" style="margin-top:10px">${btn('tmCreate', t.creating ? 'Making…' : 'Make inboxes', { cls: 'primary', ic: 'plus', attrs: t.creating || !t.domains.length ? 'disabled' : '' })}</div>
    </div>
    <div class="list-head"><span>Inboxes</span><span>${t.list.length || ''}</span></div>
    ${
      t.list.length
        ? `<div class="row" style="padding:0 6px 8px;gap:4px">
            ${btn('tmCheckAll', t.checking ? 'Checking…' : 'Check all', { cls: 'ghost tiny', ic: 'refresh', attrs: t.checking ? 'disabled' : '', title: 'Count the mail in every inbox' })}
            ${btn('tmCopyAll', 'Copy all', { cls: 'ghost tiny', ic: 'copy', title: 'Copy every address and password (CSV)' })}
            ${t.list.some((a) => a.usedAt) ? btn('tmDelUsed', `Delete used (${t.list.filter((a) => a.usedAt).length})`, { cls: 'ghost tiny danger', ic: 'trash', title: 'Delete only the inboxes already used by a run' }) : ''}
            ${btn('tmDelAll', 'Delete all', { cls: 'ghost tiny danger', ic: 'trash' })}
          </div>
          ${t.list.length > 8 ? `<div style="padding:0 6px 8px"><input data-tm="filter" value="${esc(t.filter)}" placeholder="Find an address…" style="width:100%"></div>` : ''}`
        : ''
    }
    ${
      shown.length
        ? shown
            .map(
              (a) => `<button class="li ${t.sel === a.id ? 'sel' : ''}" data-act="tmOpen" data-id="${esc(a.id)}">
          <span class="li-title mono" style="font-size:12.5px">${esc(a.address)}</span><span class="li-side">${a.usedAt ? '<span class="pill">used</span> ' : ''}${a.unseen ? `<span class="pill running">${a.unseen} new</span>` : a.count ? esc(a.count) : ''}</span>
          <span class="li-meta">${a.usedAt ? `Used ${ago(a.usedAt)} · ` : ''}Made ${ago(a.createdAt)}${a.lastChecked ? ` · checked ${ago(a.lastChecked)}` : ''}</span></button>`,
            )
            .join('')
        : `<p class="muted small" style="padding:4px 10px">${t.list.length ? 'No address matches.' : 'No inboxes yet.'}</p>`
    }`;

  const a = t.list.find((x) => x.id === t.sel);
  let detail;
  if (!a) {
    detail = empty(
      'mail',
      t.list.length ? 'Pick an inbox' : 'Make some temp inboxes',
      t.list.length
        ? 'Choose an address on the left to see the mail it got.'
        : 'Uses mail.tm’s free public API (no key needed). Each inbox is a real address that can receive mail; they’re saved here so you can come back to them.',
    );
  } else {
    const head = `<div class="detail-head">
        <div class="dh-main">
          <div class="row" style="gap:6px;flex-wrap:nowrap"><b class="mono" style="font-size:15px;overflow:hidden;text-overflow:ellipsis">${esc(a.address)}</b>${iconBtn('tmCopy', 'copy', 'Copy address', 'ghost small', `data-text="${esc(a.address)}"`)}</div>
          <div class="dh-meta">${
            a.provider === 'guerrilla'
              ? '<span>Guerrilla Mail · no password · mail kept about an hour</span>'
              : `<span>Password <span class="mono">${esc(a.password)}</span></span>${iconBtn('tmCopy', 'copy', 'Copy password', 'ghost small', `data-text="${esc(a.password)}"`)}`
          }<span class="dot-sep">Made ${ago(a.createdAt)}</span><span class="dot-sep">${a.usedAt ? `Used by <b>${esc(a.usedBy || 'a run')}</b> ${ago(a.usedAt)}` : 'Unused: the next run can take it'}</span></div>
        </div>
        <div class="dh-actions">
          ${btn('tmUsed', a.usedAt ? 'Mark unused' : 'Mark used', { cls: 'small ghost', ic: a.usedAt ? 'refresh' : 'check', attrs: `data-id="${esc(a.id)}" data-used="${a.usedAt ? '' : '1'}"`, title: a.usedAt ? 'Let runs and pickers use this inbox again' : 'Runs and pickers skip it from now on' })}
          <label class="flag small" title="Check this inbox every 8 seconds"><input type="checkbox" data-tm="auto" ${t.auto ? 'checked' : ''}> Auto-refresh</label>
          ${btn('tmRefresh', 'Refresh', { cls: 'small', ic: 'refresh' })}
          ${iconBtn('tmDel', 'trash', 'Delete this inbox', 'ghost small danger', `data-id="${esc(a.id)}"`)}
        </div>
      </div>`;
    let body;
    if (t.msg) body = tmMessageView(t.msg);
    else if (t.msgErr) body = `<div class="detail-body"><p class="err">${esc(t.msgErr)}</p>${btn('tmRefresh', 'Try again', { cls: 'small', ic: 'refresh' })}</div>`;
    else if (!t.msgs) body = `<div class="detail-body"><div class="skel" style="height:44px"></div><div class="skel" style="height:44px;margin-top:8px"></div></div>`;
    else if (!t.msgs.length)
      body = `<div class="detail-body">${empty('mail', 'No mail yet', `Send something to <b class="mono">${esc(a.address)}</b>.${t.auto ? ' This inbox is checked every 8 seconds.' : ''}`, '', true)}</div>`;
    else
      body = `<div class="detail-body"><div class="tablewrap"><table class="hover"><thead><tr><th>From</th><th>Subject</th><th>Received</th></tr></thead><tbody>
        ${t.msgs
          .map(
            (m) => `<tr data-act="tmMsg" data-id="${esc(m.id)}" style="cursor:pointer${m.seen ? '' : ';font-weight:600'}">
            <td>${esc(m.from?.name || m.from?.address || '')}<div class="muted small mono" style="font-weight:400">${esc(m.from?.address || '')}</div></td>
            <td class="cell-main">${m.seen ? '' : '<span class="pill running" style="margin-right:6px">new</span>'}${esc(m.subject || '(no subject)')}<div class="muted small" style="font-weight:400">${esc((m.intro || '').slice(0, 140))}</div></td>
            <td class="muted small" style="white-space:nowrap">${esc(ago(m.createdAt))}</td></tr>`,
          )
          .join('')}</tbody></table></div></div>`;
    detail = head + body;
  }
  return `<div class="page">${pageHead('Temp mail', 'Test tab: make throwaway inboxes with mail.tm’s free API and read the mail they get.')}<div class="md"><div class="md-split" title="Drag to make the list wider or narrower · double-click to reset"></div><div class="md-list" data-keep-scroll="list">${list}</div><div class="md-detail" data-keep-scroll="detail">${detail}</div></div></div>`;
}

Object.assign(ACT, {
  tmUsed: async (el) => {
    const a = await api('POST', `/api/tempmail/${el.dataset.id}/used`, { used: !!el.dataset.used });
    S.tm.list = S.tm.list.map((x) => (x.id === a.id ? a : x));
    render();
    toast(a.usedAt ? 'Marked used: runs skip this inbox' : 'Marked unused: runs can take this inbox again');
  },
  tmCreate: async () => {
    const count = Math.floor(Number(S.tm.count));
    if (!(count >= 1 && count <= 200)) throw new Error('How many: 1 to 200');
    S.tm.creating = true;
    render();
    try {
      const r = await api('POST', '/api/tempmail', { count, domain: S.tm.domain || S.tm.domains[0]?.domain, prefix: S.tm.prefix, password: S.tm.password });
      S.tm.list = [...r.made, ...S.tm.list.filter((x) => !r.made.some((m) => m.id === x.id))];
      if (r.error) toast(`Made ${r.made.length} of ${count}: ${r.error}`, true);
      else toast(`Made ${plural(r.made.length, 'inbox', 'inboxes')}`);
      if (r.made.length === 1 || !S.tm.sel) {
        S.tm.sel = r.made[0].id;
        S.tm.msgs = [];
        S.tm.msg = null;
      }
    } finally {
      S.tm.creating = false;
      render();
    }
  },
  tmOpen: (el) => {
    if (S.tm.sel === el.dataset.id && !S.tm.msg) return;
    S.tm.sel = el.dataset.id;
    S.tm.msgs = null;
    S.tm.msg = null;
    S.tm.msgErr = '';
    render();
    return tmLoadMsgs(true);
  },
  tmRefresh: () => {
    S.tm.msg = null;
    return tmLoadMsgs(true);
  },
  tmMsg: async (el) => {
    const m = await api('GET', `/api/tempmail/${encodeURIComponent(S.tm.sel)}/messages/${encodeURIComponent(el.dataset.id)}`);
    const row = S.tm.msgs?.find((x) => x.id === m.id);
    if (row && !row.seen) {
      row.seen = true;
      const a = S.tm.list.find((x) => x.id === S.tm.sel);
      if (a) a.unseen = Math.max(0, (a.unseen || 0) - 1);
    }
    S.tm.msg = m;
    render();
  },
  tmBack: () => {
    S.tm.msg = null;
    render();
  },
  tmCopy: (el) => copyText(el.dataset.text, 'Copied'),
  tmCopyAll: () => copyText(['email,password', ...S.tm.list.map((a) => `${a.address},${a.password}`)].join('\n'), `Copied ${plural(S.tm.list.length, 'address', 'addresses')} with passwords`),
  tmCheckAll: async () => {
    S.tm.checking = true;
    render();
    try {
      const r = await api('POST', '/api/tempmail/check-all');
      await loadTempMail();
      const errs = r.filter((x) => x.error).length;
      const unseen = r.reduce((n, x) => n + (x.unseen || 0), 0);
      toast(`Checked ${plural(r.length, 'inbox', 'inboxes')}: ${unseen} new${errs ? ` · ${errs} failed` : ''}`, !!errs);
    } finally {
      S.tm.checking = false;
      render();
    }
  },
  tmDel: async (el) => {
    const a = S.tm.list.find((x) => x.id === el.dataset.id);
    if (!a || !(await ask('Delete this inbox?', `<b class="mono">${esc(a.address)}</b> is deleted on mail.tm too, with its mail. This can't be undone.`, { confirmText: 'Delete', danger: true }))) return;
    await api('DELETE', `/api/tempmail/${encodeURIComponent(a.id)}`);
    S.tm.list = S.tm.list.filter((x) => x.id !== a.id);
    if (S.tm.sel === a.id) Object.assign(S.tm, { sel: null, msgs: null, msg: null });
    render();
  },
  tmDelUsed: async () => {
    const used = S.tm.list.filter((a) => a.usedAt);
    if (!used.length) return;
    const names = used.slice(0, 6).map((a) => `<div class="mono small">${esc(a.address)}</div>`).join('') + (used.length > 6 ? `<div class="faint small">and ${used.length - 6} more</div>` : '');
    if (!(await ask(`Delete ${plural(used.length, 'used inbox', 'used inboxes')}?`, `These inboxes were already used by a run, so runs never pick them again. They're deleted with their mail, and the addresses are never made again. Unused inboxes are kept.<div style="margin-top:8px">${names}</div>`, { confirmText: 'Delete used', danger: true }))) return;
    let failed = 0;
    for (const a of used) {
      try {
        await api('DELETE', `/api/tempmail/${encodeURIComponent(a.id)}`);
        S.tm.list = S.tm.list.filter((x) => x.id !== a.id);
        if (S.tm.sel === a.id) Object.assign(S.tm, { sel: null, msgs: null, msg: null });
      } catch {
        failed++;
      }
    }
    toast(failed ? `Deleted ${used.length - failed}; ${failed} couldn't be deleted` : `Deleted ${plural(used.length, 'used inbox', 'used inboxes')}`, failed > 0);
    render();
  },
  tmDelAll: async () => {
    const n = S.tm.list.length;
    if (!(await ask(`Delete all ${n} inboxes?`, 'They are deleted on mail.tm too, with their mail. This can’t be undone.', { confirmText: 'Delete all', danger: true }))) return;
    for (const a of [...S.tm.list]) {
      await api('DELETE', `/api/tempmail/${encodeURIComponent(a.id)}`).catch(() => {});
      S.tm.list = S.tm.list.filter((x) => x.id !== a.id);
    }
    Object.assign(S.tm, { sel: null, msgs: null, msg: null });
    toast(`Deleted ${plural(n, 'inbox', 'inboxes')}`);
    render();
  },
});

// ======================= OUTLOOK (test tab) =======================
// Your own Outlook.com / Hotmail accounts: each signs in once in its own browser profile, then the app reads its mail
// off Outlook on the web in the background.
async function olEnter() {
  await loadOutlook().catch((e) => toast(e.message, true));
  if (S.tab === 'outlook') render();
  if (S.ol.sel && !S.ol.msgs && olSelReady()) olLoadMsgs();
}
const olSel = () => S.ol.list.find((x) => x.id === S.ol.sel);
const olSelReady = () => olSel()?.status === 'ready';

async function olLoadMsgs(force = false) {
  const id = S.ol.sel;
  if (!id || !olSelReady()) return;
  try {
    const msgs = await api('GET', `/api/outlook/${encodeURIComponent(id)}/messages`);
    if (S.ol.sel !== id) return;
    const sig = (l) => (l || []).map((m) => `${m.id}:${m.seen}`).join(',');
    const changed = force || sig(msgs) !== sig(S.ol.msgs) || S.ol.msgErr;
    const before = S.ol.msgs;
    S.ol.msgs = msgs;
    S.ol.msgErr = '';
    const a = olSel();
    if (a) Object.assign(a, { count: msgs.length, unseen: msgs.filter((m) => !m.seen).length, lastChecked: new Date().toISOString() });
    if (before && msgs.length > before.length) toast(`${plural(msgs.length - before.length, 'new mail')} for ${a?.address ?? 'this account'}`);
    if (changed && S.tab === 'outlook') olRender();
  } catch (e) {
    if (S.ol.sel !== id) return;
    S.ol.msgErr = e.message;
    await loadOutlook().catch(() => {}); // the account may need signing in again
    if (S.tab === 'outlook') olRender();
  }
}
function olRender() {
  const f = document.activeElement;
  if (f && $('#main').contains(f) && isTextish(f)) return renderNav();
  render();
}
// the open account's mail every 8 s; while signing in, the list every 2 s
setInterval(() => {
  if (S.tab === 'outlook' && S.ol.sel && S.ol.auto && !S.ol.msg && !document.hidden && olSelReady()) olLoadMsgs();
}, 8000);
setInterval(async () => {
  // (also for a while after "Sign in" was pressed: the window may not have started yet)
  if (!S.ol.list.some((a) => a.signingIn || a.queued) && !(Date.now() < (S.ol.watchUntil || 0))) return;
  const was = olSel()?.status;
  await loadOutlook().catch(() => {});
  if (S.tab === 'outlook') {
    if (was !== 'ready' && olSelReady()) (S.ol.msgs = null), olLoadMsgs(true);
    olRender();
  } else renderNav();
}, 2000);

const OL_STATUS = {
  new: ['Not signed in', ''],
  'signing-in': ['Signing in…', 'running'],
  ready: ['Signed in', 'success'],
  error: ['Sign in again', 'failed'],
};
const olStatusPill = (a) => (a.queued ? pill('pending', 'Waiting to sign in') : pill(OL_STATUS[a.status]?.[1] ?? '', OL_STATUS[a.status]?.[0] ?? a.status));

function viewOutlook() {
  const o = S.ol;
  const q = o.filter.trim().toLowerCase();
  const shown = q ? o.list.filter((a) => a.address.includes(q)) : o.list;
  const notReady = o.list.filter((a) => a.status !== 'ready' && !a.signingIn && !a.queued);
  const busy = o.list.some((a) => a.signingIn || a.queued);
  const list = `<div class="panel" style="margin:4px 2px 10px">
      <label class="field"><span class="label">Add accounts: one “email password” per line</span><textarea data-ol="addText" rows="4" class="mono" style="font-size:12.5px" placeholder="jane.doe@outlook.com  MyPassw0rd!&#10;john.roe@hotmail.com:Secret123">${esc(o.addText)}</textarea></label>
      <p class="faint small" style="margin:6px 0 0">Also “email:password”, “email,password”, two columns copied from Excel, or a provider's .txt list (“Account: email:password”). Passwords are kept encrypted on this PC; adding an address again changes its password.</p>
      <div class="row" style="margin-top:10px;gap:6px">${btn('olAdd', o.adding ? 'Adding…' : 'Add accounts', { cls: 'primary', ic: 'plus', attrs: o.adding ? 'disabled' : '' })}${btn('olImport', 'Import .txt', { ic: 'upload', attrs: o.adding ? 'disabled' : '', title: 'Pick one or more .txt files with accounts - they are added straight away' })}</div>
    </div>
    <div class="list-head"><span>Accounts</span><span>${o.list.length || ''}</span></div>
    ${
      o.list.length
        ? `<div class="row" style="padding:0 6px 8px;gap:4px">
            ${notReady.length ? btn('olSignInAll', `Sign in ${notReady.length === o.list.length ? 'all' : plural(notReady.length, 'more', 'more')}`, { cls: 'tiny', ic: 'lock', title: 'Sign the accounts that are not signed in yet in, one window after another' }) : ''}
            ${busy ? btn('olCancel', 'Stop signing in', { cls: 'ghost tiny danger', ic: 'stop' }) : ''}
            ${btn('olCheckAll', o.checking ? 'Checking…' : 'Check all', { cls: 'ghost tiny', ic: 'refresh', attrs: o.checking ? 'disabled' : '', title: 'Count the mail of every signed-in account' })}
            ${o.list.some((a) => a.usedAt) ? btn('olDelUsed', `Remove used (${o.list.filter((a) => a.usedAt).length})`, { cls: 'ghost tiny danger', ic: 'trash', title: 'Remove only the accounts already used by a run (from this list, not from Microsoft)' }) : ''}
          </div>
          ${o.list.length > 8 ? `<div style="padding:0 6px 8px"><input data-ol="filter" value="${esc(o.filter)}" placeholder="Find an address…" style="width:100%"></div>` : ''}`
        : ''
    }
    ${
      shown.length
        ? shown
            .map(
              (a) => `<button class="li ${o.sel === a.id ? 'sel' : ''}" data-act="olOpen" data-id="${esc(a.id)}">
          <span class="li-title mono" style="font-size:12.5px">${esc(a.address)}</span><span class="li-side">${a.usedAt ? '<span class="pill">used</span> ' : ''}${a.status !== 'ready' || a.queued ? olStatusPill(a) : a.unseen ? `<span class="pill running">${a.unseen} new</span>` : a.count ? esc(a.count) : ''}</span>
          <span class="li-meta">${a.usedAt ? `Used ${ago(a.usedAt)} · ` : ''}${a.signedInAt ? `Signed in ${ago(a.signedInAt)}` : `Added ${ago(a.createdAt)}`}${a.lastChecked ? ` · checked ${ago(a.lastChecked)}` : ''}</span></button>`,
            )
            .join('')
        : `<p class="muted small" style="padding:4px 10px">${o.list.length ? 'No address matches.' : 'No accounts yet.'}</p>`
    }`;

  const a = olSel();
  let detail;
  if (!a) {
    detail = empty(
      'mail',
      o.list.length ? 'Pick an account' : 'Add your Outlook accounts',
      o.list.length
        ? 'Choose an address on the left to see its inbox.'
        : 'Paste your accounts on the left, one “email password” per line. Each one then signs in once in its own browser window: the email and password are filled in for you, and you finish anything else Microsoft asks. After that the app reads its inbox and Junk off Outlook on the web in the background.',
    );
  } else {
    const ready = a.status === 'ready';
    const head = `<div class="detail-head">
        <div class="dh-main">
          <div class="row" style="gap:6px;flex-wrap:nowrap"><b class="mono" style="font-size:15px;overflow:hidden;text-overflow:ellipsis">${esc(a.address)}</b>${iconBtn('tmCopy', 'copy', 'Copy address', 'ghost small', `data-text="${esc(a.address)}"`)}</div>
          <div class="dh-meta">${olStatusPill(a)}<span class="dot-sep">Password ${iconBtn('olCopyPw', 'copy', 'Copy password', 'ghost tiny', `data-id="${esc(a.id)}"`)}</span><span class="dot-sep">${a.usedAt ? `Used by <b>${esc(a.usedBy || 'a run')}</b> ${ago(a.usedAt)}` : ready ? 'Unused: the next run can take it' : 'Runs use it once it is signed in'}</span></div>
        </div>
        <div class="dh-actions">
          ${a.signingIn || a.queued ? btn('olCancel', 'Stop signing in', { cls: 'small ghost danger', ic: 'stop' }) : btn('olSignIn', ready ? 'Sign in again' : 'Sign in', { cls: `small ${ready ? 'ghost' : 'primary'}`, ic: 'lock', attrs: `data-id="${esc(a.id)}"` })}
          ${btn('olUsed', a.usedAt ? 'Mark unused' : 'Mark used', { cls: 'small ghost', ic: a.usedAt ? 'refresh' : 'check', attrs: `data-id="${esc(a.id)}" data-used="${a.usedAt ? '' : '1'}"`, title: a.usedAt ? 'Let runs and pickers use this account again' : 'Runs and pickers skip it from now on' })}
          ${ready ? `<label class="flag small" title="Check this inbox every 8 seconds"><input type="checkbox" data-ol="auto" ${o.auto ? 'checked' : ''}> Auto-refresh</label>${btn('olRefresh', 'Refresh', { cls: 'small', ic: 'refresh' })}` : ''}
          ${iconBtn('olDel', 'trash', 'Remove this account from the list', 'ghost small danger', `data-id="${esc(a.id)}"`)}
        </div>
      </div>`;
    let body;
    if (!ready) {
      const what = a.signingIn
        ? 'A browser window is open on Outlook’s sign-in. The email and password are filled in for you - finish anything else Microsoft asks (a code, a check). It’s done when the mailbox shows; this updates by itself.'
        : a.queued
          ? 'Waiting for the sign-in before it to finish.'
          : 'Press <b>Sign in</b>: a browser window with this account’s own profile opens, the email and password are filled in, and you finish anything else Microsoft asks (a code, a check). Once is enough: the sign-in stays in the profile, and the app reads the mail in the background after that.';
      body = `<div class="detail-body">${a.error ? `<div class="note bad" style="margin-bottom:12px">${icon('alert', 16)}<span>${esc(a.error)}</span></div>` : ''}${empty('lock', a.signingIn ? 'Signing in…' : a.status === 'error' ? 'Sign in again' : 'Not signed in yet', what, '', true)}</div>`;
    } else if (o.msg) body = tmMessageView(o.msg, 'olBack');
    else if (o.msgErr) body = `<div class="detail-body"><p class="err">${esc(o.msgErr)}</p>${btn('olRefresh', 'Try again', { cls: 'small', ic: 'refresh' })}</div>`;
    else if (!o.msgs) body = `<div class="detail-body"><div class="skel" style="height:44px"></div><div class="skel" style="height:44px;margin-top:8px"></div></div>`;
    else if (!o.msgs.length)
      body = `<div class="detail-body">${empty('mail', 'No mail yet', `Nothing in the inbox or Junk of <b class="mono">${esc(a.address)}</b>.${o.auto ? ' Checked every 8 seconds.' : ''}`, '', true)}</div>`;
    else
      body = `<div class="detail-body"><div class="tablewrap"><table class="hover"><thead><tr><th>From</th><th>Subject</th><th>Received</th></tr></thead><tbody>
        ${o.msgs
          .map(
            (m) => `<tr data-act="olMsg" data-id="${esc(m.id)}" style="cursor:pointer${m.seen ? '' : ';font-weight:600'}">
            <td>${esc(m.from?.name || m.from?.address || '')}<div class="muted small mono" style="font-weight:400">${esc(m.from?.address || '')}</div></td>
            <td class="cell-main">${m.junk ? '<span class="pill failed" style="margin-right:6px">Junk</span>' : ''}${m.seen ? '' : '<span class="pill running" style="margin-right:6px">new</span>'}${esc(m.subject || '(no subject)')}<div class="muted small" style="font-weight:400">${esc((m.intro || '').slice(0, 140))}</div></td>
            <td class="muted small" style="white-space:nowrap">${esc(ago(m.createdAt))}</td></tr>`,
          )
          .join('')}</tbody></table></div></div>`;
    detail = head + body;
  }
  return `<div class="page">${pageHead('Outlook', 'Test tab: your own Outlook accounts - read their mail and codes here, and let runs use them.')}<div class="md md-wide"><div class="md-split" title="Drag to make the list wider or narrower · double-click to reset"></div><div class="md-list" data-keep-scroll="list">${list}</div><div class="md-detail" data-keep-scroll="detail">${detail}</div></div></div>`;
}

Object.assign(ACT, {
  olAdd: async () => {
    S.ol.adding = true;
    render();
    try {
      const r = await api('POST', '/api/outlook', { text: S.ol.addText });
      await loadOutlook();
      S.ol.addText = r.skipped.length ? r.skipped.join('\n') : '';
      const parts = [r.added.length && `added ${plural(r.added.length, 'account')}`, r.updated.length && `new password for ${plural(r.updated.length, 'account')}`].filter(Boolean).join(', ');
      toast(`${parts[0].toUpperCase()}${parts.slice(1)}${r.skipped.length ? ` · ${r.skipped.length} line(s) not understood (left in the box)` : ''} - now press “Sign in”`, r.skipped.length > 0);
      const first = S.ol.list.find((a) => a.address === String(r.added[0] || r.updated[0]).toLowerCase());
      if (first) Object.assign(S.ol, { sel: first.id, msgs: null, msg: null, msgErr: '' });
    } finally {
      S.ol.adding = false;
      render();
    }
  },
  olImport: () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.txt,.csv,text/plain';
    inp.multiple = true;
    inp.onchange = async () => {
      const files = [...(inp.files || [])];
      if (!files.length) return;
      const text = (await Promise.all(files.map((f) => f.text()))).join('\n');
      // added like typed-in lines (anything already in the box stays and is added too)
      S.ol.addText = [S.ol.addText.trim(), text].filter(Boolean).join('\n');
      await ACT.olAdd();
    };
    inp.click();
  },
  olOpen: (el) => {
    if (S.ol.sel === el.dataset.id && !S.ol.msg) return;
    Object.assign(S.ol, { sel: el.dataset.id, msgs: null, msg: null, msgErr: '' });
    render();
    return olLoadMsgs(true);
  },
  olSignIn: async (el) => {
    S.ol.watchUntil = Date.now() + 20_000;
    await api('POST', '/api/outlook/signin', { ids: [el.dataset.id] });
    await loadOutlook();
    toast('A browser window opens on Outlook’s sign-in - finish anything Microsoft asks there');
    render();
  },
  olSignInAll: async () => {
    const ids = S.ol.list.filter((a) => a.status !== 'ready' && !a.signingIn && !a.queued).map((a) => a.id);
    S.ol.watchUntil = Date.now() + 20_000;
    const r = await api('POST', '/api/outlook/signin', { ids });
    await loadOutlook();
    toast(`Signing in ${plural(r.queued, 'account')}, one window after another`);
    render();
  },
  olCancel: async () => {
    await api('POST', '/api/outlook/signin/cancel');
    setTimeout(() => loadOutlook().then(() => S.tab === 'outlook' && render()), 1200);
    toast('Signing in stopped');
  },
  olCopyPw: async (el) => {
    const { password } = await api('GET', `/api/outlook/${encodeURIComponent(el.dataset.id)}/password`);
    if (!password) return toast('No password saved for this account (add it again with its password)', true);
    copyText(password, 'Password copied');
  },
  olUsed: async (el) => {
    const a = await api('POST', `/api/outlook/${encodeURIComponent(el.dataset.id)}/used`, { used: !!el.dataset.used });
    S.ol.list = S.ol.list.map((x) => (x.id === a.id ? a : x));
    render();
    toast(a.usedAt ? 'Marked used: runs skip this account' : 'Marked unused: runs can take this account again');
  },
  olRefresh: () => {
    S.ol.msg = null;
    return olLoadMsgs(true);
  },
  olMsg: async (el) => {
    const m = await api('GET', `/api/outlook/${encodeURIComponent(S.ol.sel)}/messages/${encodeURIComponent(el.dataset.id)}`);
    const row = S.ol.msgs?.find((x) => x.id === m.id);
    if (row && !row.seen) {
      row.seen = true;
      const a = olSel();
      if (a) a.unseen = Math.max(0, (a.unseen || 0) - 1);
    }
    S.ol.msg = m;
    render();
  },
  olBack: () => {
    S.ol.msg = null;
    render();
  },
  olCheckAll: async () => {
    S.ol.checking = true;
    render();
    try {
      const r = await api('POST', '/api/outlook/check-all');
      await loadOutlook();
      const errs = r.filter((x) => x.error).length;
      const unseen = r.reduce((n, x) => n + (x.unseen || 0), 0);
      toast(`Checked ${plural(r.length, 'account')}: ${unseen} new${errs ? ` · ${errs} failed` : ''}`, !!errs);
    } finally {
      S.ol.checking = false;
      render();
    }
  },
  olDel: async (el) => {
    const a = S.ol.list.find((x) => x.id === el.dataset.id);
    if (!a || !(await ask('Remove this account?', `<b class="mono">${esc(a.address)}</b> is removed from this list with its saved password and browser profile. The Outlook account itself and its mail stay as they are.`, { confirmText: 'Remove', danger: true }))) return;
    await api('DELETE', `/api/outlook/${encodeURIComponent(a.id)}`);
    S.ol.list = S.ol.list.filter((x) => x.id !== a.id);
    if (S.ol.sel === a.id) Object.assign(S.ol, { sel: null, msgs: null, msg: null });
    render();
  },
  olDelUsed: async () => {
    const used = S.ol.list.filter((a) => a.usedAt);
    if (!used.length) return;
    const names = used.slice(0, 6).map((a) => `<div class="mono small">${esc(a.address)}</div>`).join('') + (used.length > 6 ? `<div class="faint small">and ${used.length - 6} more</div>` : '');
    if (!(await ask(`Remove ${plural(used.length, 'used account')}?`, `These were already used by a run, so runs never pick them again. They're removed from this list with their saved browser profile (not from Microsoft). Unused accounts are kept.<div style="margin-top:8px">${names}</div>`, { confirmText: 'Remove used', danger: true }))) return;
    for (const a of used) {
      await api('DELETE', `/api/outlook/${encodeURIComponent(a.id)}`).catch(() => {});
      if (S.ol.sel === a.id) Object.assign(S.ol, { sel: null, msgs: null, msg: null });
    }
    await loadOutlook();
    toast(`Removed ${plural(used.length, 'used account')}`);
    render();
  },
});

main.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (!a || !ACT[a.dataset.act]) return;
  e.preventDefault();
  // show a spinner on the button if the action takes a moment
  // (not while a confirmation dialog is waiting for an answer)
  const b = a.classList.contains('btn') ? a : null;
  const t = b && setInterval(() => !$('#modal').firstChild && b.classList.add('busy'), 160);
  await guard(ACT[a.dataset.act])(a, e);
  clearInterval(t);
  b?.classList.remove('busy');
});

const isTextish = (el) => (el.tagName === 'INPUT' && !['checkbox', 'radio', 'file'].includes(el.type)) || el.tagName === 'TEXTAREA';

function routeEdit(el) {
  if (LOCKED() && (el.dataset.flow || el.closest('table.steps'))) return; // flows are read-only in a variant
  if (S.tab === 'variants' && S.variant && onVariantEdit(el)) return;
  if (el.dataset.k && el.closest('table.steps')) return onStepEdit(el);
  if (el.dataset.flow) {
    S.flow[el.dataset.flow] = el.value;
    return markFlowDirty();
  }
  if (el.dataset.r || el.dataset.rregen) return onRuleEdit(el);
  if (el.dataset.cfg || el.dataset.cfglist) return onCfgEdit(el);
  if (el.dataset.px) return onProxyEdit(el);
  if (el.dataset.abf !== undefined) return onAbFilter(el);
  if (el.dataset.abDay !== undefined) {
    S.ab.date = el.value;
    return abLoad();
  }
  if (el.dataset.ol) {
    S.ol[el.dataset.ol] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.ol === 'auto') render();
    if (el.dataset.ol === 'filter') {
      render();
      const f = $('[data-ol="filter"]');
      f?.focus();
      f?.setSelectionRange(f.value.length, f.value.length);
    }
    return;
  }
  if (el.dataset.tm) {
    S.tm[el.dataset.tm] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.tm === 'auto') render();
    if (el.dataset.tm === 'filter') {
      render();
      const f = $('[data-tm="filter"]');
      f?.focus();
      f?.setSelectionRange(f.value.length, f.value.length);
    }
    return;
  }
  if (el.dataset.ds || (el.dataset.f && el.closest('table.dsgrid'))) return onDsEdit(el);
  if (el.id === 'importMode') return (S.importMode = el.value);
  if (el.id === 'testNet') return (S.flowTest.network = el.value), saveFlowTestPrefs();
  if (el.id === 'dryCfg') {
    S.flowTest.data = el.value;
    saveFlowTestPrefs();
    render(); // shows / hides "Edit values"
    if (el.value === '__manual' && !loadManualValues()) ACT.editManual().catch((e) => toast(e.message, true));
    return;
  }
  if (el.id === 'recNet') return (S.recNetwork = el.value), localStorage.setItem('lancaster.recNetwork', el.value);
  if (el.id === 'testBrowser') return (S.flowTest.browser = el.value), saveFlowTestPrefs();
  if (el.id === 'recBrowser') return (S.recBrowser = el.value), localStorage.setItem('lancaster.recBrowser', el.value);
}

// Enter in the Airbreed sign-in form signs in
main.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset?.abLogin !== undefined) {
    e.preventDefault();
    guard(ACT.abLogin)();
  }
});

main.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.filter !== undefined) {
    const q = el.value.toLowerCase();
    for (const l of $$('.checks label', el.closest('.checklist'))) l.style.display = l.dataset.label.includes(q) ? '' : 'none';
    return;
  }
  if (el.dataset.dssearch !== undefined) {
    S.dsSearch = el.value;
    S.dsPage = 0;
    render();
    const s = $('[data-dssearch]');
    s.focus();
    s.setSelectionRange(s.value.length, s.value.length);
    return;
  }
  if (isTextish(el)) routeEdit(el);
});

main.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.change === 'importFlow') return guard(importFlow)(el);
  if (el.dataset.change === 'importData') return guard(importData)(el);
  if (el.dataset.dssel !== undefined || el.dataset.dsselPage !== undefined) return onDsSelect(el);
  if (!isTextish(el)) routeEdit(el);
});

// ======================= TOUR =======================
// A short guided look around: dims the app, highlights one thing at a time and explains it.
// Each app gets its own: the full app's tour covers sites, recording and variants; a locked app's tour
// only covers what that app has, under its own name.
const tourSteps = () => {
  const name = S.catalog.variant?.name ?? 'Lancaster Helper';
  const locked = LOCKED();
  // main: only in the full app · locked: only in a variant · tab: a variant only shows its own tabs (VARIANT_TABS)
  const all = [
    { title: `Welcome to ${esc(name)}`, body: locked ? 'A quick look around - about a minute. Pick breeders, start a run, and the bot signs up with one of your Outlook accounts and brings their phone number back to Airbreed. Use <b>Next</b> / <b>Back</b> or the arrow keys; <b>Esc</b> closes the tour.' : 'A quick look around - about a minute. Use <b>Next</b> / <b>Back</b> or the arrow keys; <b>Esc</b> closes the tour.' },
    { tab: 'home', sel: '.stats', title: 'Overview', body: 'Your flows, the Outlook accounts ready for runs, accounts created and failed runs at a glance.' },
    { tab: 'home', sel: '.steps-list', title: 'Getting set up', body: 'The way from a fresh start to a running batch. <b>Start</b> / <b>Open</b> takes you to the right screen.' },
    { main: true, tab: 'sites', sel: ['.page-actions .btn', '.empty .btn', '.page-body'], title: 'Sites', body: 'Add the staging site: a name and the URL where signup starts. Flows are recorded against a site.' },
    { main: true, tab: 'flows', sel: '#recbox', title: 'Record a flow', body: 'Pick a site and press <b>Record</b>. A browser opens: sign up once by hand, including the final submit, then <b>Stop &amp; save</b>. Every click and field is captured.' },
    { main: true, tab: 'flows', sel: ['.md-list'], title: 'Saved flows', body: 'Every recorded flow. Open one to check its field types and test it.' },
    {
      main: true, tab: 'flows', flow: true, sel: '.detail-body .toolbar', title: 'Test a flow',
      body: 'Run the flow once while you watch. <b>Dry run</b> fills every field and stops right before the final submit; <b>Real submit</b> creates an account. Choose the connection and browser here.',
    },
    { main: true, tab: 'flows', flow: true, sel: '.mapping', title: 'Field mapping', body: 'Every required field should be filled by a step. Red chips are fields no step fills yet.' },
    {
      main: true, tab: 'flows', flow: true, sel: 'table.steps', title: 'Steps',
      body: 'Replayed top to bottom. <b>Field type</b> decides where each value comes from on every run. Flags: <b>Submit</b> (a dry run stops here), <b>Rules</b> (check the edge-case rules after this click), <b>Optional</b>, <b>Type slowly</b>.',
    },
    {
      main: true, tab: 'rules', sel: ['.rule', '.page-body'], title: 'Edge-case rules',
      body: 'What the bot does when the site shows something, e.g. <i>account put on hold</i> → fail the run and use the email up. Add your own here.',
    },
    { main: true, tab: 'configs', sel: ['.page-actions', '.md-list', '.page-body'], title: 'Bot setup', body: 'A saved recipe for a batch: the flow, how many runs and how many at once, browser and connection. Every run takes an unused Outlook account and makes up the names as it goes.' },
    { tab: 'outlook', sel: ['textarea[data-ol=addText]', '.md-list'], title: 'Outlook accounts', body: 'The emails runs sign up with. Paste them as <code>email password</code>, one per line, or press <b>Import .txt</b> for a provider\'s list. Each run takes one unused account and reads its verification code from it.' },
    { tab: 'outlook', sel: ['.md-list .list-head', '.md-list'], title: 'Sign them in', body: 'An account must be <b>Signed in</b> before a run can use it: press <b>Sign in all</b> (one window after another). Used accounts show <b>used</b>; <b>Remove used</b> clears them out. Click an account to read its mail.' },
    { tab: 'proxy', sel: ['textarea[data-px=list]', '.page-body'], title: 'Proxy', body: 'Paste your proxies, one per line (<code>host:port:user:pass</code>). Every run gets a fresh session and so a new IP; <b>Test proxies</b> checks them all. <b>Don\'t load images…</b> saves proxy data.' },
    { tab: 'breeders', sel: ['.ab-top', '.ab-login', '.page-body'], title: 'Breeders', body: 'New and updated breeders from the Airbreed portal (sign in with your Airbreed account first). Pick the day with the arrows, and <b>Refresh</b> for the latest.' },
    { tab: 'breeders', sel: ['.ab-filters', '.page-body'], title: 'Find the right breeders', body: 'Search and filter by state, breed, price, phone or last call. <b>Bot run: Not done</b> hides the breeders a run already did.' },
    { tab: 'breeders', sel: ['.ab-selbar', '#abResults', '.page-body'], title: 'Start a run', body: 'Tick breeders (or the box in the header for all shown). A bar appears at the bottom: pick the bot setup and browser, then <b>Start run</b> - one run per breeder. <b>Unselect done</b> drops the ones already done.' },
    { tab: 'breeders', sel: ['#abResults', '.page-body'], title: 'What a run does', body: 'It first opens the breeder\'s profile. No <b>Call</b> button → <i>No phone available</i>, nothing signed up and no email used. Otherwise it signs up with an Outlook account, presses <b>Call</b> and saves the number to Airbreed - you see it in the <b>Phone</b> column.' },
    { tab: 'runs', sel: ['.md', '.page-body'], title: 'Runs', body: 'Live progress of every batch and the step-by-step log of each run. A failed run has <b>Retry</b>; <b>Take over</b> lets you finish a run by hand. Export the results to Excel / CSV.' },
    { main: true, tab: 'variants', sel: ['.md-list', '.page-body'], title: 'Variants', body: 'Make a separate, simple app for others: pick its bot setups and browsers, then build an .exe. It only has Breeders, Runs, Outlook and Proxy.' },
    { sel: '[data-tour-start]', title: 'That’s it', body: 'Open this tour again any time from here.' },
  ];
  return all.filter((s) => !(s.main && locked) && !(s.locked && !locked) && (!locked || !s.tab || VARIANT_TABS.includes(s.tab)) && (!s.flow || S.flows.length));
};

const T = { on: false, i: 0, steps: [], timer: 0, scrolled: -1 };
const tourKey = () => `lancaster.tourSeen.${S.catalog.variant?.name ?? 'main'}`;

function startTour() {
  T.steps = tourSteps();
  T.i = 0;
  T.on = true;
  if (!$('#tour')) {
    document.body.insertAdjacentHTML('beforeend', '<div id="tour"><div class="tour-block"></div><div class="tour-spot"></div><div class="tour-card" role="dialog" aria-live="polite"></div></div>');
    $('#tour').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tour]');
      if (b) tourGo(b.dataset.tour);
    });
  }
  document.addEventListener('keydown', tourKeys, true);
  clearInterval(T.timer);
  T.timer = setInterval(tourPlace, 250); // screens re-render (live updates): keep the highlight on its element
  tourShow();
}

function endTour() {
  T.on = false;
  clearInterval(T.timer);
  document.removeEventListener('keydown', tourKeys, true);
  $('#tour')?.remove();
  localStorage.setItem(tourKey(), '1');
}

function tourKeys(e) {
  if (!T.on || $('#modal .scrim')) return;
  const k = { ArrowRight: 'next', Enter: 'next', ArrowLeft: 'back', Escape: 'close' }[e.key];
  if (!k) return;
  e.preventDefault();
  e.stopPropagation();
  tourGo(k);
}

function tourGo(what) {
  if (what === 'close') return endTour();
  const to = T.i + (what === 'back' ? -1 : 1);
  if (to >= T.steps.length) return endTour();
  T.i = Math.max(0, to);
  tourShow();
}

async function tourShow() {
  const s = T.steps[T.i];
  if (s.tab && S.tab !== s.tab) setTab(s.tab);
  if (s.flow && !S.flow && S.flows.length) {
    await openFlow(S.flows[0].id, true).catch(() => {});
    if (S.tab !== 'flows') setTab('flows');
  }
  const n = T.steps.length;
  $('#tour .tour-card').innerHTML = `
    <div class="tour-count">${T.i + 1} of ${n}</div>
    <div class="tour-title">${s.title}</div>
    <div class="tour-body">${s.body}</div>
    <div class="tour-actions">
      <button class="btn ghost small" data-tour="close">${T.i === n - 1 ? 'Close' : 'Skip tour'}</button>
      <span class="grow"></span>
      ${T.i ? '<button class="btn small" data-tour="back">Back</button>' : ''}
      <button class="btn primary small" data-tour="next">${T.i === n - 1 ? 'Done' : T.i ? 'Next' : 'Start'}</button>
    </div>`;
  T.scrolled = -1;
  tourPlace();
  $('#tour [data-tour="next"]')?.focus();
}

function tourTarget(s) {
  for (const sel of [].concat(s.sel ?? [])) {
    const el = $$(sel).find((x) => x.getClientRects().length && !x.closest('#tour'));
    if (el) return el;
  }
  return null;
}

function tourPlace() {
  if (!T.on || !$('#tour')) return;
  const s = T.steps[T.i];
  const el = tourTarget(s);
  const spot = $('#tour .tour-spot');
  const card = $('#tour .tour-card');
  const vw = innerWidth;
  const vh = innerHeight;
  if (el && T.scrolled !== T.i) {
    el.scrollIntoView({ block: 'nearest' });
    T.scrolled = T.i;
  }
  const r = el?.getBoundingClientRect();
  $('#tour').classList.toggle('no-spot', !r);
  if (!r) {
    card.style.left = `${Math.max(16, (vw - card.offsetWidth) / 2)}px`;
    card.style.top = `${Math.max(16, (vh - card.offsetHeight) / 2.4)}px`;
    return;
  }
  const pad = 6;
  // a tall element (a whole table) is cut to what's on screen
  const top = Math.max(8, r.top - pad);
  const bottom = Math.min(vh - 8, r.bottom + pad);
  Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${top}px`, width: `${r.width + pad * 2}px`, height: `${Math.max(24, bottom - top)}px` });
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  const gap = 14;
  let x;
  let y;
  if (r.right + gap + cw < vw - 12) [x, y] = [r.right + gap, top];
  else if (bottom + gap + ch < vh - 12) [x, y] = [r.left, bottom + gap];
  else if (top - gap - ch > 12) [x, y] = [r.left, top - gap - ch];
  else if (r.left - gap - cw > 12) [x, y] = [r.left - gap - cw, top];
  else [x, y] = [vw - cw - 16, vh - ch - 16];
  card.style.left = `${Math.min(Math.max(12, x), vw - cw - 12)}px`;
  card.style.top = `${Math.min(Math.max(12, y), vh - ch - 12)}px`;
}

/** first start of this app: offer the tour once */
function maybeStartTour() {
  if (localStorage.getItem(tourKey())) return;
  setTimeout(() => !T.on && !$('#modal .scrim') && startTour(), 700);
}

// ======================= BREEDERS (Airbreed portal, read only) =======================
const AB_FILTERS_KEY = 'lancaster.abFilters2';
// by default only breeders without a phone number (the ones still to be found)
const AB_DEFAULT_F = { q: '', state: '', breed: '', kind: 'all', phone: 'no', call: 'any', minPrice: '', maxPrice: '', listings: 'any', done: 'any', sort: 'newest' };
S.ab = {
  session: null, // { signedIn, user, portal }
  data: null, // the portal's answer for the shown day
  loading: false,
  err: '',
  signingIn: false,
  source: 'lancaster', // Lancaster Puppies only
  view: localStorage.getItem('lancaster.abView') === 'grid' ? 'grid' : 'list', // list unless grid was picked
  sel: new Map(), // breeders picked for a run: key → { id, name, url } (kept when the day changes)
  visits: new Map(), // breeder id → its successful run (account made, profile opened)
  cfg: localStorage.getItem('lancaster.abConfig') || '', // bot setup used for breeder runs
  browser: localStorage.getItem('lancaster.abBrowser') || '', // '' = the bot setup's own browser
  date: '',
  f: (() => {
    try {
      return { ...AB_DEFAULT_F, ...JSON.parse(localStorage.getItem(AB_FILTERS_KEY) || '{}') };
    } catch {
      return { ...AB_DEFAULT_F };
    }
  })(),
};

/** a drawn puppy face (like the sample pictures) for listings whose photo can't be loaded - its colour follows the puppy */
function pupArt(seed) {
  let h = 0;
  for (const c of String(seed || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = [28, 200, 340, 120, 45, 265, 12, 175][h % 8];
  return `<svg class="ab-art" viewBox="0 0 92 92" aria-hidden="true"><rect width="92" height="92" fill="hsl(${hue},55%,84%)"/><circle cx="46" cy="52" r="22" fill="hsl(${hue},45%,64%)"/><circle cx="29" cy="31" r="9.5" fill="hsl(${hue},45%,56%)"/><circle cx="63" cy="31" r="9.5" fill="hsl(${hue},45%,56%)"/><circle cx="39" cy="49" r="2.4" fill="hsl(${hue},35%,30%)"/><circle cx="53" cy="49" r="2.4" fill="hsl(${hue},35%,30%)"/><ellipse cx="46" cy="58" rx="4" ry="3" fill="hsl(${hue},35%,30%)"/></svg>`;
}
/**
 * a listing's picture: the real photo when it loads, the drawn puppy face underneath otherwise. `w`: the width
 * it is shown at (CSS px) - the server sends a copy that small (sharp on 2x screens), not the full-size photo.
 */
const pupImg = (s, w = 38) =>
  `<div class="ab-img">${pupArt(s.source_id || s.listing_slug || s.pet_name)}${s.profile_image_url ? `<img src="/api/thumb?w=${w * 2}&u=${encodeURIComponent(s.profile_image_url)}" alt="" loading="lazy" decoding="async" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">` : ''}</div>`;

async function abLoadVisits() {
  try {
    S.ab.visits = new Map((await api('GET', '/api/airbreed/visits')).map((v) => [String(v.id), v]));
  } catch {
    /* only shown as badges */
  }
}

async function abEnter() {
  await Promise.all([abLoadVisits(), loadDatasets().catch(() => {}), loadConfigs().catch(() => {})]); // unused rows per bot setup
  if (!S.configs.some((c) => c.id === S.ab.cfg) && S.configs.length === 1) S.ab.cfg = S.configs[0].id;
  try {
    if (!S.ab.session) S.ab.session = await api('GET', '/api/airbreed/session');
  } catch (e) {
    S.ab.err = e.message;
  }
  if (S.ab.session?.signedIn && !S.ab.data && !S.ab.loading) return abLoad();
  if (S.tab === 'breeders') render();
}

async function abLoad() {
  S.ab.loading = true;
  S.ab.err = '';
  abDetails.clear(); // listing details are fetched again for the new list
  if (S.tab === 'breeders') render();
  try {
    const q = new URLSearchParams({ source: S.ab.source, ...(S.ab.date ? { date: S.ab.date } : {}) });
    S.ab.data = await api('GET', `/api/airbreed/breeders?${q}`);
    S.ab.date = S.ab.data.date || S.ab.date;
  } catch (e) {
    S.ab.err = e.message;
    S.ab.data = null;
    if (/sign in/i.test(e.message)) S.ab.session = { ...(S.ab.session || {}), signedIn: false, user: null };
  }
  S.ab.loading = false;
  if (S.tab === 'breeders') render();
}

const abMoney = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !isFinite(n) ? '' : `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
};
const abPhone = (p) => {
  const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || '');
};
const abProfile = (b) => b.lancaster_profile_url || b.puppies_profile_url || '';
const abDay = (d) => {
  const [y, m, dd] = String(d).split('-').map(Number);
  return y ? new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : d;
};
const abCallLabel = (s) => (s ? String(s).replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Never called');

/** the breeders that pass the filters, sorted */
function abFiltered() {
  const f = S.ab.f;
  const list = S.ab.data?.breeders || [];
  const q = f.q.trim().toLowerCase();
  const min = f.minPrice === '' ? null : Number(f.minPrice);
  const max = f.maxPrice === '' ? null : Number(f.maxPrice);
  const out = list.filter((b) => {
    if (q) {
      const hay = [b.display_name, b.city, b.state, b.state_code, ...(b.breeds || []), ...(b.samples || []).flatMap((s) => [s.pet_name, s.breed_name]), b.phone_number].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.state && b.state_code !== f.state) return false;
    if (f.breed && !(b.breeds || []).includes(f.breed) && !(b.samples || []).some((s) => s.breed_name === f.breed)) return false;
    if (f.kind === 'new' && !b.is_new) return false;
    if (f.kind === 'updated' && b.is_new) return false;
    const hasPhone = !!String(b.phone_number || '').trim();
    if (f.phone === 'yes' && !hasPhone) return false;
    if (f.phone === 'no' && hasPhone) return false;
    if (f.call === 'never' && b.last_call_status) return false;
    if (f.call !== 'any' && f.call !== 'never' && b.last_call_status !== f.call) return false;
    // price: the breeder's price range overlaps the asked range
    const lo = b.min_price != null && b.min_price !== '' ? Number(b.min_price) : null;
    const hi = b.max_price != null && b.max_price !== '' ? Number(b.max_price) : lo;
    if (min !== null && !isNaN(min) && (hi === null || hi < min)) return false;
    if (max !== null && !isNaN(max) && (lo === null || lo > max)) return false;
    if (f.done === 'yes' && !S.ab.visits.has(String(b.id))) return false;
    if (f.done === 'no' && S.ab.visits.has(String(b.id))) return false;
    if (f.listings === '2' && (b.new_listings || 0) < 2) return false;
    if (f.listings === '5' && (b.new_listings || 0) < 5) return false;
    return true;
  });
  const num = (v, d) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));
  const by = {
    newest: (a, b) => Number(!!b.is_new) - Number(!!a.is_new) || (b.new_listings || 0) - (a.new_listings || 0),
    listings: (a, b) => (b.new_listings || 0) - (a.new_listings || 0) || (b.active_listings || 0) - (a.active_listings || 0),
    active: (a, b) => (b.active_listings || 0) - (a.active_listings || 0),
    priceLow: (a, b) => num(a.min_price, Infinity) - num(b.min_price, Infinity),
    priceHigh: (a, b) => num(b.max_price, -1) - num(a.max_price, -1),
    name: (a, b) => String(a.display_name || '').localeCompare(String(b.display_name || '')),
    state: (a, b) => String(a.state_code || '').localeCompare(String(b.state_code || '')) || String(a.city || '').localeCompare(String(b.city || '')),
  }[f.sort] || (() => 0);
  return out.sort(by);
}

const abActiveFilters = () => Object.keys(AB_DEFAULT_F).filter((k) => k !== 'sort' && S.ab.f[k] !== AB_DEFAULT_F[k]).length;

function abCard(b) {
  const url = abProfile(b);
  const phone = String(b.phone_number || '').trim();
  const price = b.min_price || b.max_price ? (b.min_price === b.max_price || !b.max_price ? abMoney(b.min_price) : `${abMoney(b.min_price)} – ${abMoney(b.max_price)}`) : '';
  const breeds = b.breeds || [];
  const samples = b.samples || [];
  const where = [b.city, b.state_code || b.state].filter(Boolean).join(', ');
  return `<article class="ab-card ${S.ab.sel.has(abKey(b)) ? 'sel' : ''}">
    <header class="ab-head">
      <div class="ab-title">
        ${abSelBox(b)}
        ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" title="Open the breeder's profile">${esc(b.display_name || 'Unnamed breeder')}</a>` : `<b>${esc(b.display_name || 'Unnamed breeder')}</b>`}
        <span class="pill ${b.is_new ? 'success' : 'running'}">${b.is_new ? 'New' : 'Updated'}</span>${abDoneBadge(b)}
      </div>
      <div class="ab-meta">
        ${where ? `<span>${esc(where)}</span>` : ''}
        ${price ? `<span>${esc(price)}</span>` : ''}
        <span><b>${b.new_listings || 0}</b> new · ${b.active_listings || 0} active listing${(b.active_listings || 0) === 1 ? '' : 's'}</span>
      </div>
    </header>
    <div class="ab-row">
      ${abPhoneCell(b)}
      <span class="ab-call ${b.last_call_status ? '' : 'never'}" title="${esc(b.last_call_at ? fmtTime(b.last_call_at) : '')}">${esc(abCallLabel(b.last_call_status))}${b.last_call_at ? ` · ${esc(ago(b.last_call_at))}` : ''}${b.last_caller ? ` · ${esc(b.last_caller)}` : ''}</span>
      ${url ? `<span class="grow"></span>${iconBtn('tmCopy', 'link', 'Copy profile link', 'ghost tiny', `data-text="${esc(url)}"`)}` : ''}
    </div>
    ${breeds.length ? `<div class="ab-breeds">${breeds.slice(0, 5).map((x) => `<button class="ab-tag" data-act="abBreed" data-v="${esc(x)}" title="Only ${esc(x)}">${esc(x)}</button>`).join('')}${breeds.length > 5 ? `<span class="faint small">+${breeds.length - 5}</span>` : ''}</div>` : ''}
    ${
      samples.length
        ? `<div class="ab-pups">${samples
            .map(
              (s, k) => `<div class="ab-pup" data-pup="${esc(abKey(b))}:${k}">
          ${pupImg(s, 92)}
          <div class="ab-pup-name">${esc(s.pet_name || 'No name')}</div>
          <div class="ab-pup-sub">${esc([s.breed_name, abMoney(s.price_amount)].filter(Boolean).join(' · '))}</div>
          ${s.listing_status && s.listing_status !== 'active' ? `<div class="ab-pup-st">${esc(s.listing_status)}</div>` : ''}
        </div>`,
            )
            .join('')}</div>`
        : ''
    }
  </article>`;
}

/** one breeder as a row (list view) */
function abLine(b) {
  const url = abProfile(b);
  const phone = String(b.phone_number || '').trim();
  const price = b.min_price || b.max_price ? (b.min_price === b.max_price || !b.max_price ? abMoney(b.min_price) : `${abMoney(b.min_price)} – ${abMoney(b.max_price)}`) : '';
  const samples = b.samples || [];
  const breeds = b.breeds || [];
  return `<div class="ab-line ${S.ab.sel.has(abKey(b)) ? 'sel' : ''}">
    <div>${abSelBox(b)}</div>
    <div class="ab-line-main">
      <div class="ab-title">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" title="Open the breeder's profile">${esc(b.display_name || 'Unnamed breeder')}</a>` : `<b>${esc(b.display_name || 'Unnamed breeder')}</b>`}<span class="pill ${b.is_new ? 'success' : 'running'}">${b.is_new ? 'New' : 'Updated'}</span>${abDoneBadge(b)}</div>
      <div class="ab-meta">${[b.city, b.state_code].filter(Boolean).length ? `<span>${esc([b.city, b.state_code].filter(Boolean).join(', '))}</span>` : ''}${breeds.length ? `<span title="${esc(breeds.join(', '))}">${esc(breeds.slice(0, 2).join(', '))}${breeds.length > 2 ? ` +${breeds.length - 2}` : ''}</span>` : ''}</div>
    </div>
    <div>${abPhoneCell(b)}</div>
    <div class="ab-call ${b.last_call_status ? '' : 'never'}" title="${esc([b.last_call_at ? fmtTime(b.last_call_at) : '', b.last_caller || ''].filter(Boolean).join(' · '))}">${esc(abCallLabel(b.last_call_status))}${b.last_call_at ? `<div class="faint small">${esc(ago(b.last_call_at))}</div>` : ''}</div>
    <div class="ab-num">${esc(price || '–')}</div>
    <div class="ab-num"><b>${b.new_listings || 0}</b> new<div class="faint small">${b.active_listings || 0} active</div></div>
    <div class="ab-line-pups">${samples.slice(0, 4).map((s, k) => `<span class="ab-pupcell" data-pup="${esc(abKey(b))}:${k}">${pupImg(s)}</span>`).join('')}${samples.length > 4 ? `<span class="ab-more" data-pup-more="${esc(abKey(b))}">+${samples.length - 4}</span>` : ''}</div>
    <div>${url ? iconBtn('tmCopy', 'link', 'Copy profile link', 'ghost tiny', `data-text="${esc(url)}"`) : ''}</div>
  </div>`;
}

/* ---- puppy hover card ---- */
const abKey = (b) => String(b.id ?? b.display_name ?? '');
const abBreeder = (key) => (S.ab.data?.breeders || []).find((b) => abKey(b) === key);
const abCap = (s) => String(s || '').replace(/[_-]+/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
/** breeder key → { state: 'loading' | 'ok' | 'err', list, err } - full listing details from the portal */
const abDetails = new Map();

function abNeedDetails(b) {
  const key = abKey(b);
  if (abDetails.has(key) || b.id == null) return;
  abDetails.set(key, { state: 'loading' });
  api('GET', `/api/airbreed/listings?${new URLSearchParams({ breeder: b.id, name: b.display_name || '' })}`)
    .then((list) => abDetails.set(key, { state: 'ok', list: list || [] }))
    .catch((e) => abDetails.set(key, { state: 'err', err: e.message }))
    .finally(() => abTipFor && document.body.contains(abTipFor) && abTipShow(abTipFor));
}

function abAge(iso) {
  const born = new Date(iso);
  if (isNaN(born)) return '';
  const days = Math.floor((Date.now() - born.getTime()) / 864e5);
  const when = born.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  if (days < 0) return `due ${when}`;
  const age = days < 14 ? plural(days, 'day') : days < 7 * 16 ? plural(Math.floor(days / 7), 'week') : plural(Math.floor(days / 30.4), 'month');
  return `${age} old <span class="faint">· born ${esc(when)}</span>`;
}

function abPupTip(b, s) {
  const litter = /litter-of-(\d+)/i.exec(s.listing_slug || '')?.[1];
  const st = String(s.listing_status || '').toLowerCase();
  const where = [b.city, b.state_code || b.state].filter(Boolean).join(', ');
  const det = abDetails.get(abKey(b));
  const d = det?.state === 'ok' ? det.list.find((x) => x.source_id === s.source_id) : null;
  const sex = d?.sex ? abCap(d.sex) : '';
  const sexIc = /^f/i.test(sex) ? '♀' : /^m/i.test(sex) ? '♂' : '';
  const rows = [
    ['Status', st ? `<span class="ab-tip-st ${st === 'active' || st === 'for_sale' ? 'ok' : 'warn'}">${esc(abCap(st))}</span>` : ''],
    ['Sex', sex ? `<span class="ab-tip-sex ${sexIc === '♀' ? 'f' : 'm'}">${sexIc}</span> ${esc(sex)}` : ''],
    ['Age', d?.birthdate ? abAge(d.birthdate) : ''],
    ['Litter', litter ? `${esc(litter)} puppies` : ''],
    ['Listed', d?.published_at ? `${esc(ago(d.published_at))}` : S.ab.data?.date ? esc(abDay(S.ab.data.date)) : ''],
    ['Call', s.call_status ? esc(abCap(s.call_status)) : ''],
    ['Breeder', esc(b.display_name || '')],
    ['Location', esc(where)],
  ].filter(([, v]) => v);
  const feats = d
    ? [['vaccinated', 'Vaccinated'], ['health_guarantee', 'Health guarantee'], ['pedigree', 'Pedigree'], ['pickup', 'Pickup'], ['delivery', 'Local delivery']]
        .filter(([k]) => d[k] !== null && d[k] !== undefined)
        .map(([k, l]) => `<span class="ab-tip-feat ${d[k] ? 'yes' : 'no'}">${icon(d[k] ? 'check' : 'x', 11)}${l}</span>`)
        .join('')
    : '';
  const stats = d ? [d.views != null ? plural(d.views, 'view') : '', d.likes != null ? plural(d.likes, 'like') : '', d.photos ? plural(d.photos, 'photo') : ''].filter(Boolean).join(' · ') : '';
  const foot =
    det?.state === 'loading' || (!det && b.id != null)
      ? '<div class="ab-tip-foot faint"><span class="spin-dot"></span>Loading more details…</div>'
      : det?.state === 'err'
        ? `<div class="ab-tip-foot faint">More details unavailable: ${esc(det.err)}</div>`
        : det?.state === 'ok' && !d
          ? '<div class="ab-tip-foot faint">No more details on the portal (the listing may no longer be active).</div>'
          : '';
  return `<div class="ab-tip-head">${pupImg(s, 72)}<div class="ab-tip-who">
      <div class="ab-tip-name">${esc(s.pet_name || 'No name')}${d?.premium ? '<span class="ab-tip-prem">Premium</span>' : ''}</div>
      <div class="ab-tip-breed">${esc(s.breed_name || 'Breed not given')}</div>
      <div class="ab-tip-price">${esc(abMoney(s.price_amount) || 'No price')}</div>
    </div></div>
    ${d?.title ? `<div class="ab-tip-title2">${esc(d.title)}</div>` : ''}
    <dl class="ab-tip-rows">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${feats ? `<div class="ab-tip-feats">${feats}</div>` : ''}
    ${stats ? `<div class="ab-tip-stats">${esc(stats)}</div>` : ''}
    ${foot}`;
}

function abMoreTip(b) {
  const rest = (b.samples || []).slice(4);
  return `<div class="ab-tip-title">${plural(rest.length, 'more puppy', 'more puppies')} from ${esc(b.display_name || 'this breeder')}</div>
    <div class="ab-tip-list">${rest
      .map((s) => `<div class="ab-tip-item">${pupImg(s, 36)}<div class="ab-tip-who"><div class="ab-tip-name">${esc(s.pet_name || 'No name')}</div><div class="ab-tip-breed">${esc([s.breed_name, abMoney(s.price_amount)].filter(Boolean).join(' · '))}</div></div></div>`)
      .join('')}</div>
    <div class="ab-tip-foot faint">Switch to Grid to see every puppy.</div>`;
}

let abTipFor = null;
function abTipHide() {
  abTipFor = null;
  document.getElementById('abTip')?.classList.remove('show');
}
function abTipShow(anchor) {
  const more = anchor.dataset.pupMore;
  const m = /^(.*):(\d+)$/.exec(anchor.dataset.pup ?? '');
  const b = abBreeder(more ?? m?.[1]);
  const s = m ? b?.samples?.[Number(m[2])] : null;
  if (!b || (!more && !s)) return abTipHide();
  if (s) abNeedDetails(b);
  let tip = document.getElementById('abTip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'abTip';
    tip.className = 'ab-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  abTipFor = anchor;
  tip.innerHTML = s ? abPupTip(b, s) : abMoreTip(b);
  tip.classList.add('show');
  const r = anchor.getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight, gap = 8;
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
  const below = r.bottom + gap + h <= innerHeight - 8 || r.top - gap - h < 8;
  tip.style.left = `${left}px`;
  tip.style.top = `${below ? r.bottom + gap : Math.max(8, r.top - gap - h)}px`;
}
document.addEventListener('mouseover', (e) => {
  const a = e.target.closest?.('[data-pup], [data-pup-more]');
  if (a === abTipFor) return;
  if (a) abTipShow(a);
  else if (abTipFor) abTipHide();
});
addEventListener('scroll', () => abTipFor && abTipHide(), true);
addEventListener('mousedown', () => abTipFor && abTipHide(), true);

/* ---- picking breeders for a run ---- */
const abCanRun = (b) => b.id != null && /^https?:\/\//i.test(abProfile(b));
function abSelBox(b) {
  if (!abCanRun(b)) return `<span class="ab-cb off" title="No profile link - this breeder can't be run">${icon('x', 11)}</span>`;
  const on = S.ab.sel.has(abKey(b));
  return `<button class="ab-cb ${on ? 'on' : ''}" data-act="abSel" data-id="${esc(abKey(b))}" role="checkbox" aria-checked="${on}" title="${on ? 'Unselect' : 'Select for a bot run'}">${on ? icon('check', 12) : ''}</button>`;
}
function abSelAllBox(shown) {
  const can = shown.filter(abCanRun);
  const n = can.filter((b) => S.ab.sel.has(abKey(b))).length;
  const state = !can.length || !n ? '' : n === can.length ? 'on' : 'some';
  return `<button class="ab-cb ${state}" data-act="abSelAll" role="checkbox" aria-checked="${state === 'on' ? 'true' : state === 'some' ? 'mixed' : 'false'}" title="${state === 'on' ? 'Unselect the breeders shown' : 'Select every breeder shown'}" ${can.length ? '' : 'disabled'}>${state === 'on' ? icon('check', 12) : state === 'some' ? '<i></i>' : ''}</button>`;
}
/** the breeder's phone: Airbreed's, else the one its bot run read from the profile (with how its sync went) */
function abPhoneCell(b) {
  const chip = (p, extra = '') => `<button class="chip mono" data-act="tmCopy" data-text="${esc(p)}" title="Copy phone${extra ? ` - ${esc(extra)}` : ''}">${icon('copy', 12)} ${esc(abPhone(p))}</button>`;
  const phone = String(b.phone_number || '').trim();
  if (phone) return chip(phone);
  const v = S.ab.visits.get(String(b.id));
  if (v?.phone) {
    if (v.sync === 'failed')
      return `<span class="ab-phone-wrap">${chip(v.phone, 'read by the bot run')}<button class="chip ab-sync-bad" data-act="abSync" data-id="${esc(String(b.id))}" title="${esc(`Not saved to Airbreed: ${v.syncError || 'unknown error'} - click to try again`)}">${icon('refresh', 11)} Sync</button></span>`;
    return chip(v.portalPhone || v.phone, v.sync === 'already_had_phone' ? 'Airbreed already had this number' : 'read by the bot run and saved to Airbreed');
  }
  if (v && v.phone === null) return '<span class="ab-nophone" title="The bot run found no &quot;Call&quot; button on the profile">No phone available</span>';
  return '<span class="ab-nophone">No phone</span>';
}
function abDoneBadge(b) {
  const v = S.ab.visits.get(String(b.id));
  return v ? `<span class="ab-done" title="${esc(`Bot run succeeded ${fmtTime(v.at)}${v.email ? ` with ${v.email}` : ''}`)}">${icon('check', 11)}Done</span>` : '';
}
/** how many breeders the chosen bot setup can run: its unused test-data rows (no limit for generated data) */
function abRowCap() {
  const c = S.configs.find((x) => x.id === S.ab.cfg);
  return c && c.dataSource === 'dataset' ? dsReady(c) : Infinity;
}
function abCapMsg() {
  const c = S.configs.find((x) => x.id === S.ab.cfg);
  const ds = S.datasets.find((x) => x.id === c?.datasetId);
  const n = abRowCap();
  return n
    ? `"${c.name}" has ${plural(n, 'unused test-data row')}${ds ? ` in "${ds.name}"` : ''} - you can pick up to ${plural(n, 'breeder')}. Add rows on the Test data tab for more.`
    : `"${c.name}" has no unused test-data rows${ds ? ` in "${ds.name}"` : ''} - add rows on the Test data tab first.`;
}
const abPick1 = (b) => ({ id: b.id, name: b.display_name || `Breeder ${b.id}`, url: abProfile(b) });

/** the browser for breeder runs: the bot setup's own, or one picked here (only browsers found on this PC) */
function abBrowserSelect(cfg) {
  const list = BROWSER_OPTS();
  if (S.ab.browser && !list.some(([v, , ok]) => v === S.ab.browser && ok)) S.ab.browser = '';
  const own = cfg ? browserLabel(cfg.browserChannel) : '';
  return `<select data-ab-browser title="Which browser the runs open" style="width:auto;min-width:150px">
    <option value="" ${S.ab.browser ? '' : 'selected'}>${esc(own ? `Bot setup's (${own})` : "Bot setup's")}</option>
    ${list.map(([v, l, ok]) => `<option value="${esc(v)}" ${v === S.ab.browser ? 'selected' : ''} ${ok ? '' : 'disabled'}>${esc(l)}</option>`).join('')}
  </select>`;
}
document.addEventListener('change', (e) => {
  const sel = e.target.closest?.('[data-ab-browser]');
  if (!sel) return;
  S.ab.browser = sel.value;
  localStorage.setItem('lancaster.abBrowser', sel.value);
});
function abSelBar() {
  const n = S.ab.sel.size;
  if (!n) return '';
  const onDay = new Set((S.ab.data?.breeders || []).map(abKey));
  const other = [...S.ab.sel.keys()].filter((k) => !onDay.has(k)).length;
  const cfg = S.configs.find((c) => c.id === S.ab.cfg);
  const cap = abRowCap();
  const over = n > cap;
  return `<div class="ab-selbar ${over ? 'over' : ''}">
      <span class="ab-selbar-n">${icon('check', 14)}<b>${plural(n, 'breeder')}</b> selected${other ? ` <span class="faint">(${other} from other days)</span>` : ''}</span>
      ${btn('abSelClear', 'Clear', { cls: 'ghost tiny' })}
      ${(() => {
        const done = [...S.ab.sel.keys()].filter((k) => S.ab.visits.has(String(S.ab.sel.get(k)?.id)));
        return done.length ? btn('abSelDropDone', `Unselect done (${done.length})`, { cls: 'ghost tiny', ic: 'x', title: 'Unselect the breeders that already had a successful bot run' }) : '';
      })()}
      <span class="grow"></span>
      <span class="faint small">Bot setup</span>
      <div class="ab-cfgpick">${pickBtn(cfg ? `${esc(cfg.name)} <span class="faint">· ${esc(flowName(cfg.flowId))}</span>` : '', 'data-act="abCfgPick"', S.configs.length ? 'Pick a bot setup' : 'No bot setups yet')}</div>
      <span class="faint small">Browser</span>
      ${abBrowserSelect(cfg)}
      ${btn('abStart', `Start run (${n})`, { cls: 'primary', ic: 'play', attrs: cfg && !over ? '' : 'disabled', title: !cfg ? 'Pick a bot setup first' : over ? abCapMsg() : 'One run per selected breeder' })}
    </div>`;
}
/** redraw only the results (keeps the scroll position and the search box) */
function abRedrawResults() {
  const r = $('#abResults');
  if (r) r.innerHTML = abResultsHtml();
  else render();
}

function abResultsHtml() {
  const shown = abFiltered();
  const all = S.ab.data?.breeders || [];
  const n = abActiveFilters();
  const listings = shown.reduce((k, b) => k + (b.new_listings || 0), 0);
  const list = S.ab.view === 'list';
  const viewSeg = `<div class="seg" role="group" aria-label="View">${[['grid', 'Grid', 'home'], ['list', 'List', 'table']].map(([v, l, ic]) => `<button data-act="abView" data-v="${v}" class="${S.ab.view === v ? 'on' : ''}">${icon(ic, 13)} ${l}</button>`).join('')}</div>`;
  return `<div class="ab-count"><span>Showing <b>${shown.length}</b> of ${plural(all.length, 'breeder')} · ${plural(listings, 'new listing')}${S.ab.f.phone === 'no' ? ' · <span class="faint">without a phone number</span>' : ''}</span>${n ? btn('abClear', `Clear ${plural(n, 'filter')}`, { cls: 'tiny ghost', ic: 'x' }) : ''}<span class="grow"></span>${viewSeg}</div>
    ${
      shown.length
        ? list
          ? `<div class="ab-lines"><div class="ab-line ab-line-head"><div>${abSelAllBox(shown)}</div><div>Breeder</div><div>Phone</div><div>Last call</div><div>Price</div><div>Listings</div><div>Puppies</div><div></div></div>${shown.map(abLine).join('')}</div>`
          : `<div class="ab-grid">${shown.map(abCard).join('')}</div>`
        : empty('search', all.length ? 'No breeder matches these filters' : 'No breeders on this day', all.length ? 'Loosen a filter, or clear them all.' : 'Pick another day above.', all.length ? btn('abClear', 'Clear filters', { cls: 'small' }) : '', true)
    }
    ${abSelBar()}`;
}

function abLoginView() {
  const s = S.ab;
  return `<div class="ab-login panel">
      <div class="ab-login-icon">${icon('lock', 22)}</div>
      <h2>Sign in to Airbreed</h2>
      <p class="muted">Use your Airbreed portal account to see the new and updated Lancaster Puppies breeders and their listings.</p>
      <label class="field"><span class="label">Email</span><input type="email" data-ab-login="email" autocomplete="username" value="${esc(s.loginEmail || '')}"></label>
      <label class="field"><span class="label">Password</span><input type="password" data-ab-login="password" autocomplete="current-password"></label>
      ${s.err ? `<p class="err small" style="margin:10px 0 0">${esc(s.err)}</p>` : ''}
      ${btn('abLogin', s.signingIn ? 'Signing in…' : 'Sign in', { cls: 'primary', attrs: s.signingIn ? 'disabled' : '' })}
      <p class="faint small" style="margin:14px 0 0">${icon('shield', 12)} Your password is never saved. Only the login session is kept, encrypted for your Windows user on this PC.${s.session?.portal ? ` Portal: ${esc(s.session.portal.replace(/^https?:\/\//, ''))}` : ''}</p>
    </div>`;
}

function viewBreeders() {
  const s = S.ab;
  if (!s.session) return `<div class="page">${pageHead('Breeders', 'New & updated breeders from the Airbreed portal.')}<div class="page-body"><div class="skel" style="height:220px;max-width:420px;margin:40px auto"></div></div></div>`;
  if (!s.session.signedIn) return `<div class="page">${pageHead('Breeders', 'New & updated breeders from the Airbreed portal.')}<div class="page-body">${abLoginView()}</div></div>`;
  const d = s.data;
  const f = s.f;
  const days = d?.days || [];
  const all = d?.breeders || [];
  const pick = (k, label) => {
    const o = abOptions(k).find((x) => String(x.value) === String(k === 'day' ? s.date : f[k]));
    return `<div class="field"><span class="label">${label}</span>${pickBtn(o ? esc(o.label) : '', `data-act="abPick" data-k="${k}"`)}</div>`;
  };
  const seg = (k, list) => `<div class="seg" role="group">${list.map(([v, l]) => `<button data-act="abSeg" data-k="${k}" data-v="${esc(v)}" class="${f[k] === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
  const dayIdx = days.findIndex((x) => x.day === s.date);
  const sum = d?.summary || {};
  const withPhone = all.filter((b) => String(b.phone_number || '').trim()).length;
  const user = s.session.user || {};
  const head = pageHead(
    'Breeders',
    'New & updated breeders from the Airbreed portal, with their listings of the day.',
    `<span class="faint small" title="${esc(user.email || '')}">${esc(user.name || user.email || 'Signed in')}</span>${btn('abLogout', 'Sign out', { cls: 'ghost small' })}`,
  );
  const top = `<div class="ab-top">
      <span class="ab-srcname">${icon('globe', 14)} Lancaster Puppies</span>
      <div class="ab-day">
        ${iconBtn('abDayStep', 'chevL', 'Day before', 'ghost small', `data-d="1" ${dayIdx >= 0 && dayIdx < days.length - 1 ? '' : 'disabled'}`)}
        <div class="ab-daypick">${pickBtn(`<b>${esc(abDay(s.date))}</b>${days[dayIdx] ? ` <span class="faint">· +${days[dayIdx].new_breeders} breeders · +${days[dayIdx].new_listings} listings</span>` : ''}`, 'data-act="abPick" data-k="day"', 'Pick a day')}</div>
        ${iconBtn('abDayStep', 'chevR', 'Day after', 'ghost small', `data-d="-1" ${dayIdx > 0 ? '' : 'disabled'}`)}
      </div>
      <span class="grow"></span>
      ${btn('abRefresh', s.loading ? 'Loading…' : 'Refresh', { cls: 'small', ic: 'refresh', attrs: s.loading ? 'disabled' : '' })}
    </div>`;
  const tiles = `<div class="ab-tiles">
      <div class="ab-tile"><span>New breeders</span><b>${sum.new_breeders ?? '–'}</b></div>
      <div class="ab-tile"><span>Updated breeders</span><b>${sum.updated_breeders ?? '–'}</b></div>
      <div class="ab-tile"><span>New listings</span><b>${sum.new_listings ?? '–'}</b></div>
      <div class="ab-tile"><span>With a phone number</span><b>${d ? `${withPhone}<small> / ${all.length}</small>` : '–'}</b></div>
    </div>`;
  const filters = `<div class="ab-filters panel">
      <label class="field ab-search"><span class="label">Search</span><input data-abf="q" value="${esc(f.q)}" placeholder="Breeder, city, breed, puppy name, phone…"></label>
      ${pick('state', 'State')}
      ${pick('breed', 'Breed')}
      ${pick('call', 'Last call')}
      <label class="field"><span class="label">Price ($)</span><span class="ab-price"><input type="number" min="0" data-abf="minPrice" value="${esc(f.minPrice)}" placeholder="Min"><span class="faint">–</span><input type="number" min="0" data-abf="maxPrice" value="${esc(f.maxPrice)}" placeholder="Max"></span></label>
      ${pick('sort', 'Sort')}
      <div class="ab-segs">
        <div><span class="label">Breeder</span>${seg('kind', [['all', 'All'], ['new', 'New'], ['updated', 'Updated']])}</div>
        <div><span class="label">Phone</span>${seg('phone', [['any', 'Any'], ['yes', 'Has phone'], ['no', 'No phone']])}</div>
        <div><span class="label">New listings</span>${seg('listings', [['any', 'Any'], ['2', '2+'], ['5', '5+']])}</div>
        <div><span class="label">Bot run</span>${seg('done', [['any', 'Any'], ['no', 'Not done'], ['yes', 'Done']])}</div>
      </div>
    </div>`;
  let body;
  if (s.err) body = `<div class="note bad-note">${icon('alert', 16)}<span>${esc(s.err)}</span>${btn('abRefresh', 'Try again', { cls: 'small' })}</div>`;
  else if (!d) body = `<div class="ab-grid">${'<div class="skel" style="height:230px"></div>'.repeat(4)}</div>`;
  else body = `<div id="abResults">${abResultsHtml()}</div>`;
  return `<div class="page">${head}<div class="page-body ab-page${s.loading && d ? ' ab-busy' : ''}" data-keep-scroll="body">${top}${tiles}${filters}${body}</div></div>`;
}

/** the choices of one picker (day, state, breed, last call, sort), with how many breeders each has */
function abOptions(k) {
  const all = S.ab.data?.breeders || [];
  const count = (fn) => all.filter(fn).length;
  const side = (n) => `<span>${n}</span>`;
  if (k === 'day')
    return (S.ab.data?.days || [{ day: S.ab.date }]).map((x) => ({ value: x.day, label: abDay(x.day), side: x.new_breeders !== undefined ? `<span>+${x.new_breeders} breeders · +${x.new_listings} listings</span>` : '' }));
  if (k === 'state') {
    const names = new Map();
    for (const b of all) if (b.state_code) names.set(b.state_code, b.state || names.get(b.state_code) || b.state_code);
    const list = [...names].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    return [{ value: '', label: `All states (${list.length})`, side: side(all.length) }, ...list.map(([code, name]) => ({ value: code, label: name && name !== code ? `${name} (${code})` : code, side: side(count((b) => b.state_code === code)) }))];
  }
  if (k === 'breed') {
    const has = (b, x) => (b.breeds || []).includes(x) || (b.samples || []).some((s) => s.breed_name === x);
    const list = [...new Set(all.flatMap((b) => [...(b.breeds || []), ...(b.samples || []).map((x) => x.breed_name)]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return [{ value: '', label: `All breeds (${list.length})`, side: side(all.length) }, ...list.map((x) => ({ value: x, label: x, side: side(count((b) => has(b, x))) }))];
  }
  if (k === 'call') {
    const list = [...new Set(all.map((b) => b.last_call_status).filter(Boolean))].sort();
    return [
      { value: 'any', label: 'Any', side: side(all.length) },
      { value: 'never', label: 'Never called', side: side(count((b) => !b.last_call_status)) },
      ...list.map((x) => ({ value: x, label: abCallLabel(x), side: side(count((b) => b.last_call_status === x)) })),
    ];
  }
  return [['newest', 'New first'], ['listings', 'Most new listings'], ['active', 'Most active listings'], ['priceLow', 'Price: low to high'], ['priceHigh', 'Price: high to low'], ['name', 'Name A–Z'], ['state', 'State, city']].map(([value, label]) => ({ value, label }));
}

/** a filter changed: redraw only the results (keeps the cursor in the search box) */
function onAbFilter(el) {
  S.ab.f[el.dataset.abf] = el.value;
  localStorage.setItem(AB_FILTERS_KEY, JSON.stringify(S.ab.f));
  const r = $('#abResults');
  if (r) r.innerHTML = abResultsHtml();
  else render();
}

Object.assign(ACT, {
  abLogin: async () => {
    const email = $('[data-ab-login="email"]')?.value || '';
    const password = $('[data-ab-login="password"]')?.value || '';
    S.ab.loginEmail = email;
    S.ab.signingIn = true;
    S.ab.err = '';
    render();
    try {
      S.ab.session = await api('POST', '/api/airbreed/login', { email, password });
      S.ab.signingIn = false;
      toast('Signed in to Airbreed');
      await abLoad();
    } catch (e) {
      S.ab.signingIn = false;
      S.ab.err = e.message;
      render();
      $('[data-ab-login="password"]')?.focus();
    }
  },
  abLogout: async () => {
    S.ab.session = await api('POST', '/api/airbreed/logout');
    S.ab.data = null;
    S.ab.err = '';
    render();
  },
  abRefresh: () => abLoad(),
  abPick: (el) => {
    const k = el.dataset.k;
    const opts = abOptions(k);
    openListPicker(el, {
      items: opts.map((o) => ({ ...o, text: o.label, html: (q) => markMatch(o.label, q) })),
      value: k === 'day' ? S.ab.date : S.ab.f[k],
      search: k === 'state' || k === 'breed' || k === 'call',
      searchLabel: { state: 'Search states…', breed: 'Search breeds…', call: 'Search…' }[k],
      minWidth: k === 'day' ? 360 : 260,
      onPick: (v) => {
        if (k === 'day') {
          if (v === S.ab.date) return;
          S.ab.date = v;
          return abLoad();
        }
        S.ab.f[k] = v;
        localStorage.setItem(AB_FILTERS_KEY, JSON.stringify(S.ab.f));
        render();
      },
    });
  },
  abView: (el) => {
    S.ab.view = el.dataset.v === 'list' ? 'list' : 'grid';
    localStorage.setItem('lancaster.abView', S.ab.view);
    render();
  },
  abDayStep: (el) => {
    const days = S.ab.data?.days || [];
    const i = days.findIndex((x) => x.day === S.ab.date) + Number(el.dataset.d);
    if (!days[i]) return;
    S.ab.date = days[i].day;
    return abLoad();
  },
  abSeg: (el) => {
    S.ab.f[el.dataset.k] = el.dataset.v;
    localStorage.setItem(AB_FILTERS_KEY, JSON.stringify(S.ab.f));
    render();
  },
  abBreed: (el) => {
    S.ab.f.breed = el.dataset.v;
    localStorage.setItem(AB_FILTERS_KEY, JSON.stringify(S.ab.f));
    render();
  },
  abSel: (el) => {
    const key = el.dataset.id;
    if (S.ab.sel.has(key)) S.ab.sel.delete(key);
    else {
      const b = abBreeder(key);
      if (!b || !abCanRun(b)) return;
      if (S.ab.sel.size >= abRowCap()) return toast(abCapMsg(), true);
      S.ab.sel.set(key, abPick1(b));
    }
    abRedrawResults();
  },
  abSelAll: () => {
    const can = abFiltered().filter(abCanRun);
    const all = can.every((b) => S.ab.sel.has(abKey(b)));
    let left = 0;
    for (const b of can) {
      if (all) S.ab.sel.delete(abKey(b));
      else if (!S.ab.sel.has(abKey(b))) {
        if (S.ab.sel.size >= abRowCap()) left++;
        else S.ab.sel.set(abKey(b), abPick1(b));
      }
    }
    abRedrawResults();
    if (left) toast(`${plural(left, 'breeder')} not selected. ${abCapMsg()}`, true);
  },
  abSelClear: () => {
    S.ab.sel.clear();
    abRedrawResults();
  },
  abSelDropDone: () => {
    let n = 0;
    for (const [k, b] of [...S.ab.sel]) if (S.ab.visits.has(String(b.id))) S.ab.sel.delete(k), n++;
    abRedrawResults();
    toast(`Unselected ${plural(n, 'breeder')} that already had a successful run`);
  },
  abSync: async (el) => {
    const id = el.dataset.id;
    el.disabled = true;
    try {
      const v = await api('POST', `/api/airbreed/visits/${encodeURIComponent(id)}/sync`);
      S.ab.visits.set(String(id), v);
      toast(v.sync === 'saved' ? `Phone ${abPhone(v.phone)} saved to Airbreed` : `Airbreed already had ${abPhone(v.portalPhone || v.phone)} - kept that one`);
    } catch (e) {
      const v = S.ab.visits.get(String(id));
      if (v) S.ab.visits.set(String(id), { ...v, sync: 'failed', syncError: e.message });
      toast(`Not saved to Airbreed: ${e.message}`, true);
    }
    abRedrawResults();
  },
  abCfgPick: (el) => {
    if (!S.configs.length) return toast('Make a bot setup first (Bot setup tab)', true);
    openListPicker(el, {
      items: S.configs.map((c) => ({
        value: c.id,
        text: `${c.name} ${flowName(c.flowId)}`,
        html: (q) => `${markMatch(c.name, q)} <span class="faint small">· ${esc(flowName(c.flowId))}</span>`,
        side: `<span>${c.dataSource === 'dataset' ? plural(dsReady(c), 'unused row') : 'generated data'}</span>`,
      })),
      value: S.ab.cfg,
      search: S.configs.length > 6,
      searchLabel: 'Search bot setups…',
      minWidth: 320,
      onPick: (v) => {
        S.ab.cfg = v;
        localStorage.setItem('lancaster.abConfig', v);
        abRedrawResults();
        if (S.ab.sel.size > abRowCap()) toast(`${abCapMsg()} Unselect ${S.ab.sel.size - abRowCap()} to start.`, true);
      },
    });
  },
  abStart: async () => {
    const cfg = S.configs.find((c) => c.id === S.ab.cfg);
    let list = [...S.ab.sel.values()];
    if (!cfg || !list.length) return;
    await loadDatasets(); // rows may have been used since
    if (list.length > abRowCap()) {
      abRedrawResults();
      return toast(abCapMsg(), true);
    }
    const done = list.filter((b) => S.ab.visits.has(String(b.id)));
    const names = list.slice(0, 8).map((b) => `<div class="small">${esc(b.name)}${S.ab.visits.has(String(b.id)) ? ' <span class="faint">(already done)</span>' : ''}</div>`).join('') + (list.length > 8 ? `<div class="faint small">and ${list.length - 8} more</div>` : '');
    const skipId = `skipdone${Date.now()}`;
    let skipDone = done.length > 0;
    const onSkip = (e) => e.target.id === skipId && (skipDone = e.target.checked);
    document.addEventListener('change', onSkip, true);
    const ok = await ask(
      `Start a run for ${plural(list.length, 'breeder')}?`,
      `<b>${esc(cfg.name)}</b> runs its flow once per selected breeder (${plural(list.length, 'run')}) - only these breeders. When the account is made (the "Welcome back" message), the run opens that breeder's profile, waits for it to load and 3 more seconds, and only then counts as a success.
      ${done.length ? `<p class="small" style="color:var(--warn);margin:8px 0 0">${plural(done.length, 'breeder')} already had a successful run.</p>
        <label class="flag" style="margin-top:6px"><input type="checkbox" id="${skipId}" checked> Leave out the ${plural(done.length, 'breeder')} already done (run ${plural(list.length - done.length, 'breeder')})</label>` : ''}
      <div style="margin-top:8px">${names}</div>`,
      { confirmText: `Start ${plural(list.length, 'run')}` },
    );
    document.removeEventListener('change', onSkip, true);
    if (!ok) return;
    if (skipDone) {
      for (const [k, b] of [...S.ab.sel]) if (S.ab.visits.has(String(b.id))) S.ab.sel.delete(k);
      list = list.filter((b) => !S.ab.visits.has(String(b.id)));
      if (!list.length) {
        abRedrawResults();
        return toast('Every selected breeder already had a successful run - nothing to start', true);
      }
    }
    await startBatch({ configId: cfg.id, breeders: list, ...(S.ab.browser ? { browser: S.ab.browser } : {}) });
    S.ab.sel.clear();
    toast(`Started ${plural(list.length, 'breeder run')}`);
  },
  abClear: () => {
    S.ab.f = { ...AB_DEFAULT_F, sort: S.ab.f.sort };
    localStorage.setItem(AB_FILTERS_KEY, JSON.stringify(S.ab.f));
    render();
  },
});

const VIEWS = { breeders: viewBreeders, home: viewHome, sites: viewSites, flows: viewFlows, rules: viewRules, data: viewData, configs: viewConfigs, runs: viewRuns, proxy: viewProxy, variants: viewVariants, tempmail: viewTempMail, outlook: viewOutlook };

/** the floating "Live run" window: only the live panel, nothing else */
async function bootPanel() {
  document.body.classList.add('panel-mode');
  document.title = 'Live run';
  S.catalog = await api('GET', '/api/catalog');
  document.title = `Live run - ${S.catalog.variant?.name ?? 'Lancaster Helper'}`;
  S.FT = Object.fromEntries([...(S.catalog.legacyFieldTypes || []), ...S.catalog.fieldTypes].map((f) => [f.value, f]));
  const es = new EventSource('/api/events');
  es.addEventListener('live', (e) => onLive(JSON.parse(e.data)));
  es.addEventListener('ui', (e) => {
    const d = JSON.parse(e.data);
    if (d.reload) location.reload(); // data replaced / cleared
    if (d.hideLive) dropLiveBatch(d.batchId);
  });
  es.addEventListener('open', loadLive); // also after a reconnect
  await loadLive();
}

(PANEL_MODE ? bootPanel() : boot().then(loadLive)).catch((e) => {
  $('#main').innerHTML = `<div class="page"><div class="page-body">${empty('alert', 'Could not load the app', esc(e.message), '<button class="btn primary" onclick="location.reload()">Reload</button>')}</div></div>`;
});

// ---- two-pane screens (Outlook, Test data, Runs...): drag the split to size the list; remembered on this PC ----
(() => {
  const KEY = 'lancaster.listW2';
  const MIN = 220;
  const max = () => Math.max(MIN + 40, Math.round(window.innerWidth * 0.7));
  const apply = (w) => document.documentElement.style.setProperty('--list-w-user', `${Math.min(max(), Math.max(MIN, w))}px`);
  const saved = Number(localStorage.getItem(KEY));
  if (saved) apply(saved);
  document.addEventListener('mousedown', (e) => {
    const h = e.target.closest?.('.md-split');
    if (!h || e.button !== 0) return;
    e.preventDefault();
    const md = h.closest('.md');
    const left = md.getBoundingClientRect().left;
    h.classList.add('drag');
    document.body.classList.add('md-resizing');
    let w = 0;
    const move = (ev) => {
      w = ev.clientX - left;
      apply(w);
    };
    const up = () => {
      h.classList.remove('drag');
      document.body.classList.remove('md-resizing');
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
      if (w) localStorage.setItem(KEY, String(Math.round(Math.min(max(), Math.max(MIN, w)))));
    };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  });
  document.addEventListener('dblclick', (e) => {
    if (!e.target.closest?.('.md-split')) return;
    localStorage.removeItem(KEY);
    document.documentElement.style.removeProperty('--list-w-user');
  });
})();
