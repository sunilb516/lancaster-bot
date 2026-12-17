import type { BrowserContext, Frame, Locator, Page } from 'playwright';
import { CHOICE_FIELDS } from '../catalog';
import type { Identity, PageDiag, PageField, Rule, SelectorSet, Step } from '../types';
import { valueFor } from './identity';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

/**
 * Wait until the page has completely loaded (load event + network quiet for a moment) so the
 * bot never acts on a half-built page. Best effort: a page that keeps polling forever is
 * accepted after `quietMaxMs`.
 */
export async function waitForPageReady(page: Page, timeoutMs: number, quietMaxMs = 4000) {
  await page.waitForLoadState('load', { timeout: Math.max(timeoutMs, 30000) }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: quietMaxMs }).catch(() => {});
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 5000 }).catch(() => {});
}

/**
 * Is a "prove you're human" check on screen (Press & Hold, CAPTCHA…)? Only detects it so the
 * run can be handed to a person - the bot never interacts with it.
 */
export async function detectHumanCheck(page: Page): Promise<string | null> {
  // the check often lives in a frame (e.g. a "Join" pop-up served from another domain), so look in every frame
  const frames = page.frames();
  for (const f of frames) {
    if (/px-captcha|perimeterx|px-cdn|px-cloud|captcha\.px|challenges\.cloudflare\.com|hcaptcha\.com|recaptcha/i.test(f.url())) return f.url().includes('px') || /perimeterx/i.test(f.url()) ? 'Press & Hold check' : 'CAPTCHA';
  }
  const found = await Promise.all(frames.map((f) => humanCheckIn(f)));
  return found.find(Boolean) ?? null;
}

function humanCheckIn(frame: Frame): Promise<string | null> {
  return frame
    .evaluate(() => {
      const sel = ['#px-captcha', '[id^="px-captcha"]', 'iframe[src*="captcha"]', 'iframe[title*="captcha" i]', 'iframe[src*="challenges.cloudflare.com"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="recaptcha"]'];
      const hit = sel.find((s) => {
        const el = document.querySelector(s) as HTMLElement | null;
        return !!el && (el.offsetWidth > 0 || el.offsetHeight > 0);
      });
      if (hit) return hit.startsWith('#px') || hit.startsWith('[id^="px') ? 'Press & Hold check' : 'CAPTCHA';
      const text = (document.body?.innerText || '').slice(0, 4000);
      if (/press\s*(&|and)\s*hold|appuy(er|ez) et maint/i.test(text)) return 'Press & Hold check';
      if (/before we continue|avant de continuer|verify (that )?you are (a )?human|confirm you are a human|are you a robot|not a robot/i.test(text)) return 'Human check';
      return null;
    })
    .catch(() => null);
}

// Runs inside the page (plain text, see PAGE_FIELDS_JS). Finds a visible cookie / consent banner and marks the
// control that closes it with data-autoreg-close: its "X" (close / dismiss) button first, else "Reject non-essential".
const FIND_CONSENT_CLOSE_JS = String.raw`(function () {
  var CONSENT = /consent|cookie|targeted advertising|personal data|privacy (settings|preferences|choices)|non-essential/i;
  var CLOSE = /^(close|dismiss|×|✕|✖|x)$|\bclose\b|\bdismiss\b/i;
  var REJECT = /^(reject|decline|refuse|deny)( all| non[- ]?essential| optional| additional)?( cookies)?$|^(only )?(necessary|essential) (cookies )?only$|^continue without accepting$/i;
  var shown = function (el) { var r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  var nameOf = function (el) { return ((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.innerText || el.value || '')).replace(/\s+/g, ' ').trim(); };
  // inside a banner = a fixed / sticky box or dialog (it floats over the page) that talks about cookies / consent;
  // so an ordinary "Close" in the sign-up form is never touched just because the page footer mentions cookies
  var inBanner = function (el) {
    var p = el.parentElement;
    for (var k = 0; p && p !== document.body && k < 12; k++, p = p.parentElement) {
      var pos = getComputedStyle(p).position, role = p.getAttribute('role') || '';
      if (pos !== 'fixed' && pos !== 'sticky' && !/dialog/.test(role) && p.getAttribute('aria-modal') !== 'true') continue;
      var t = (p.innerText || '').slice(0, 3000);
      if (CONSENT.test(t) || CONSENT.test(p.id + ' ' + (typeof p.className === 'string' ? p.className : '') + ' ' + (p.getAttribute('aria-label') || ''))) return true;
    }
    return false;
  };
  var els = Array.prototype.slice.call(document.querySelectorAll('button, [role=button], a, input[type=button], [aria-label], [title]'), 0, 3000);
  var close = null, reject = null;
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    if (!shown(el)) continue;
    var n = nameOf(el), own = ((el.innerText || el.value || '') + '').replace(/\s+/g, ' ').trim();
    if (!close && CLOSE.test(n) && n.length < 80 && (CONSENT.test(n) || /banner/i.test(n) || inBanner(el))) close = el;
    else if (!reject && REJECT.test(own) && inBanner(el)) reject = el;
    if (close) break;
  }
  var hit = close || reject;
  if (!hit) return null;
  hit.setAttribute('data-autoreg-close', '1');
  return close ? 'closed' : 'rejected non-essential';
})()`;

/** A recorded click on a consent banner's own button ("Accept All", "Reject Non-Essential", its "X"). */
export const CONSENT_BUTTON = /^(accept|allow|agree|reject|decline|refuse|deny)( all| non[- ]?essential| optional| cookies)*( cookies)?$|^i agree$|close this consent|consent banner|cookie banner/i;

const bannerClosed = new WeakMap<Page, number>();

/**
 * Closes a cookie / consent banner if one is on screen (in the page or any of its frames). These banners often load
 * with the page and sit over it, so a button behind or near them ("Join Now" in the header) can't be found / clicked.
 * Returns what was done, or null when there was no banner.
 */
export async function dismissConsentBanner(page: Page): Promise<string | null> {
  for (const scope of scopes(page)) {
    const did = await scope.evaluate<string | null>(FIND_CONSENT_CLOSE_JS).catch(() => null);
    if (!did) continue;
    const btn = scope.locator('[data-autoreg-close]').first();
    await btn.click({ timeout: 3000 }).catch(() => btn.click({ force: true, timeout: 2000 })).catch(() => btn.evaluate((el: HTMLElement) => el.click()).catch(() => {}));
    await btn.waitFor({ state: 'hidden', timeout: 1500 }).catch(() => {});
    await btn.evaluate((el: HTMLElement) => el.removeAttribute('data-autoreg-close')).catch(() => {});
    bannerClosed.set(page, Date.now());
    return did;
  }
  return null;
}

// Runs inside the page (plain text, see PAGE_FIELDS_JS). A "Select a province" pop-up (shown by some sites after
// "Join Now", before the sign-up form): marks its "Ontario" choice (else its first choice) with data-autoreg-pick.
const FIND_PROVINCE_GATE_JS = String.raw`(function () {
  var HEAD = /^\s*(please\s+)?(select|choose)\s+(a|your)\s+province\b/i;
  var shown = function (el) { var r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  var own = function (el) { return (el.innerText || '').replace(/\s+/g, ' ').trim(); };
  // cheap first look: is that text on the page at all? (this runs about once a second while a step waits)
  if (!/(select|choose)\s+(a|your)\s+province/i.test(document.body ? document.body.innerText || '' : '')) return null;
  // the heading: a short visible element whose text is "Select a province"
  var heads = Array.prototype.slice.call(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,div,span,legend,label,[role=heading]'), 0, 5000)
    .filter(function (el) { if ((el.textContent || '').length > 80) return false; var t = own(el); return t.length < 60 && HEAD.test(t) && shown(el); });
  if (!heads.length) return null;
  var PROVS = /^(ontario|alberta|british columbia|quebec|québec|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland( and labrador)?|prince edward island|yukon|nunavut|northwest territories)$/i;
  for (var h = 0; h < heads.length; h++) {
    // the pop-up = the nearest box around the heading that also holds the province choices
    for (var box = heads[h].parentElement, k = 0; box && box !== document.documentElement && k < 10; box = box.parentElement, k++) {
      var items = Array.prototype.slice.call(box.querySelectorAll('a,button,li,[role=button],[role=link],[role=option],[role=menuitem],label,div,span'), 0, 2000)
        .filter(function (el) { return (el.textContent || '').length < 60 && PROVS.test(own(el)) && shown(el); });
      if (!items.length) continue;
      var pick = items.find(function (el) { return /^ontario$/i.test(own(el)); }) || items[0];
      // click the whole row (link / button / list item) rather than the bare text inside it
      var row = pick.closest('a,button,[role=button],[role=link],[role=option],[role=menuitem],li,label') || pick;
      if (!box.contains(row)) row = pick;
      row.setAttribute('data-autoreg-pick', '1');
      return own(pick);
    }
  }
  return null;
})()`;

/** The recorded click that opens the sign-up pop-up ("Join Now", "Join"). */
export const JOIN_BUTTON = /^join(\s*now)?\s*!?$/i;

// Runs inside the page / a frame (plain text, see PAGE_FIELDS_JS): has the "Join" pop-up opened? Its "Join" title,
// the "Select a province" question, or the sign-up form itself (an email box) is on screen.
const JOIN_OPENED_JS = String.raw`(function () {
  var shown = function (el) { var r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  var text = document.body ? document.body.innerText || '' : '';
  if (/(select|choose)\s+(a|your)\s+province/i.test(text)) return 'province';
  var emails = document.querySelectorAll('input[type=email], input[name*=email i], input[id*=email i], input[autocomplete=email]');
  for (var i = 0; i < emails.length; i++) if (shown(emails[i])) return 'form';
  if (!/(^|\n)\s*join\s*(\n|$)/i.test(text)) return null;
  // a "Join" title - not the "Join" / "Join Now" button that opens it
  var els = document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading],header,div,span,p');
  for (var j = 0; j < els.length && j < 6000; j++) {
    var el = els[j];
    if ((el.textContent || '').length > 12) continue;
    if (!/^\s*join\s*$/i.test(el.innerText || '')) continue;
    if (el.closest('button,a,[role=button],[role=link]')) continue;
    if (shown(el)) return 'join';
  }
  return null;
})()`;

/**
 * After a click on "Join Now": wait up to `ms` for the "Join" pop-up (its title, the "Select a province"
 * question, or the sign-up form) in the page or any of its frames. Returns what showed up, or null.
 */
export async function waitForJoinOpened(page: Page, ms: number): Promise<string | null> {
  const until = Date.now() + ms;
  for (;;) {
    for (const scope of scopes(page)) {
      const seen = await scope.evaluate<string | null>(JOIN_OPENED_JS).catch(() => null);
      if (seen) return seen;
    }
    if (Date.now() >= until) return null;
    await sleep(300);
  }
}

/** A recorded click on one of the province pop-up's own choices. */
export const PROVINCE_GATE_CHOICE = /^(ontario|alberta)$/i;
const provinceGatePicked = new WeakMap<Page, number>();

/**
 * Some sites ask "Select a province" (Ontario / Alberta…) in a pop-up after "Join Now", but only sometimes.
 * When it's on screen, picks Ontario so the sign-up form (email…) comes up. Returns the province picked, or null.
 */
export async function handleProvinceGate(page: Page): Promise<string | null> {
  for (const scope of scopes(page)) {
    const picked = await scope.evaluate<string | null>(FIND_PROVINCE_GATE_JS).catch(() => null);
    if (!picked) continue;
    const el = scope.locator('[data-autoreg-pick]').first();
    await el.click({ timeout: 3000 }).catch(() => el.click({ force: true, timeout: 2000 })).catch(() => el.evaluate((x: HTMLElement) => x.click()).catch(() => {}));
    await el.evaluate((x: HTMLElement) => x.removeAttribute('data-autoreg-pick')).catch(() => {});
    provinceGatePicked.set(page, Date.now());
    await waitForPageReady(page, 10000, 2000).catch(() => {});
    return picked;
  }
  return null;
}

export function describeSelector(sel?: SelectorSet) {
  if (!sel) return '(no selector)';
  return sel.label || sel.text || sel.css;
}

const stripQuery = (u: string) => u.replace(/[?#].*$/, '');

// Runs inside the page. Kept as plain text so no build tool can rewrite it (tsx/esbuild add
// helpers like __name() to functions, which don't exist in the page and break evaluate()).
const PAGE_FIELDS_JS = String.raw`function (max) {
  var clean = function (s, n) { var v = (s || '').replace(/\s+/g, ' ').trim().slice(0, n || 60); return v || undefined; };
  var SEL = 'input:not([type=hidden]), select, textarea, button, a[role=button], [role=button], [role=combobox], [role=textbox], [role=checkbox], [role=radio], [role=option], [contenteditable=true]';
  var out = [], more = false;
  function walk(root, shadow) {
    var els = root.querySelectorAll(SEL);
    for (var i = 0; i < els.length; i++) {
      if (out.length >= max) { more = true; return; }
      var el = els[i], r = el.getBoundingClientRect(), cs = getComputedStyle(el), tag = el.tagName.toLowerCase();
      var role = el.getAttribute('role');
      out.push({
        tag: tag,
        type: tag === 'input' ? el.type : undefined,
        id: clean(el.id),
        name: clean(el.getAttribute('name')),
        placeholder: clean(el.getAttribute('placeholder')),
        label: clean((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label')),
        text: tag === 'button' || tag === 'a' || role === 'button' || role === 'option' ? clean(el.innerText, 40) : undefined,
        role: clean(role),
        visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
        shadow: shadow || undefined
      });
    }
    var all = root.querySelectorAll('*');
    for (var j = 0; j < all.length; j++) if (all[j].shadowRoot) walk(all[j].shadowRoot, true);
  }
  walk(document, false);
  return { out: out, more: more };
}`;

/**
 * Snapshot of the form controls on the page and in its frames (incl. shadow DOM), so a failed
 * "Element not found" step can be diagnosed from the run report. Collects names/labels only - never values.
 */
export async function collectPageDiag(page: Page, maxPerFrame = 120): Promise<PageDiag> {
  const frames = scopes(page);
  const fields: PageField[] = [];
  let truncated = false;
  for (let fi = 0; fi < frames.length; fi++) {
    const got = await frames[fi]
      .evaluate<{ out: Omit<PageField, 'frame'>[]; more: boolean }>(`(${PAGE_FIELDS_JS})(${Number(maxPerFrame)})`)
      .catch(() => ({ out: [], more: false }));
    truncated ||= got.more;
    for (const f of got.out) fields.push({ frame: fi, ...f });
  }
  return { url: stripQuery(page.url()), title: await page.title().catch(() => ''), frames: frames.map((f) => stripQuery(f.url())), fields, truncated: truncated || undefined };
}

/** "Email address *" / "Email (required)" → "Email address" */
const cleanLabel = (s: string) => s.replace(/\s*(\*|\(required\)|\(optional\))\s*$/i, '').trim();

/** ids a page makes up on every load (React useId "_r_1_" / ":r1:", Base UI, Radix, Headless UI...): the same id
 *  can sit on another field next time (e.g. First name ↔ Last name), so such selectors are tried last */
export const MADE_UP_ID = /#[^\s>+~,]*(?:base-ui-|_r_[0-9a-z]*_|\\?:r[0-9a-z]+\\?:|«r|radix-|headlessui-|react-aria|mui-)/i;

function candidates(scope: Page | Frame, sel: SelectorSet): Locator[] {
  const out: Locator[] = [];
  const css = [sel.css, ...(sel.alternates ?? [])].map((s) => s?.trim()).filter((s): s is string => !!s);
  const late = css.filter((s) => MADE_UP_ID.test(s));
  for (const s of css) if (!late.includes(s)) out.push(scope.locator(s));
  if (sel.label) {
    out.push(scope.getByLabel(sel.label, { exact: true }));
    const loose = cleanLabel(sel.label);
    if (loose) out.push(scope.getByLabel(loose), scope.getByPlaceholder(loose));
  }
  if (sel.text && sel.role) out.push(scope.getByRole(sel.role as Parameters<Page['getByRole']>[0], { name: sel.text, exact: true }));
  if (sel.text) out.push(scope.getByText(sel.text, { exact: true }));
  for (const s of late) out.push(scope.locator(s));
  return out;
}

/** Main page first, then iframes (embedded sign-up forms, pop-ups served from another domain). */
export function scopes(page: Page): Frame[] {
  const main = page.mainFrame();
  return [main, ...page.frames().filter((f) => f !== main && !f.isDetached())];
}

/**
 * The first VISIBLE element a locator matches. `.first()` alone is wrong when a page has
 * hidden copies of a field (mobile + desktop layouts, templates, closed modals): it would keep
 * looking at the hidden copy while the visible one sits right there.
 */
export async function firstVisible(loc: Locator, accept?: (l: Locator) => Promise<boolean>): Promise<{ hit: Locator | null; count: number }> {
  const count = await loc.count();
  for (let i = 0; i < Math.min(count, 25); i++) {
    const l = loc.nth(i);
    if ((await l.isVisible()) && (!accept || (await accept(l)))) return { hit: l, count };
  }
  return { hit: null, count };
}

/** a box you can type into (not a label, a heading, a checkbox or a button that happens to match the recorded text) */
export const isTypable = (l: Locator) =>
  l
    .evaluate((el: HTMLElement) => {
      if (el instanceof HTMLInputElement) return !['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color'].includes(el.type) && !el.disabled;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return !el.disabled;
      if (el.isContentEditable) return true;
      return ['textbox', 'combobox', 'searchbox', 'spinbutton', 'listbox'].includes(el.getAttribute('role') ?? '') || el.hasAttribute('aria-haspopup');
    })
    .catch(() => false);

/** what a box holds now (null when it can't be read, e.g. it left the page) */
const boxValue = (l: Locator) =>
  l
    .evaluate((el: HTMLElement) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : el.isContentEditable ? (el.textContent ?? '') : null))
    .catch(() => null);
/** "the same" after the site's own formatting (spaces, dashes, brackets, case) */
const sameText = (got: string, want: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[\s\-().]/g, '');
  return n(got) === n(want) || (n(got).length > 0 && n(got).includes(n(want)));
};

/** Try each selector in priority order until one is visible (or attached, when allowHidden). */
/** Set `aborted` to make a waiting step give up early (e.g. a human check appeared). */
export interface StepSignal {
  aborted: boolean;
  reason?: string;
}

/** a selector made for this one element (test id, real id, name): it's there or the page isn't ready yet */
const SOLID = /^(?:[a-z]+)?(?:\[(?:data-(?:testid|test|cy|qa)|name)=["'][^"']+["']\]|#[\w-]+)$/i;

export async function resolve(page: Page, sel: SelectorSet, timeoutMs: number, allowHidden = false, signal?: StepSignal, accept?: (l: Locator) => Promise<boolean>): Promise<Locator> {
  const deadline = Date.now() + timeoutMs;
  const hiddenAfter = Date.now() + timeoutMs / 3;
  // a step recorded with a solid selector (e.g. [data-testid="continue-signup"]) first waits for exactly that element:
  // its loose fallbacks ("Continue", a label) could match a button of the page before, still on screen - the run
  // would then jump ahead on the wrong page. Only after a while are the fallbacks tried too (the site may have changed).
  const solid = [sel.css, ...(sel.alternates ?? [])].map((s) => s?.trim() ?? '').filter((s) => SOLID.test(s) && !MADE_UP_ID.test(s));
  let looseAfter = solid.length ? Date.now() + Math.min(10_000, timeoutMs / 2) : 0;
  for (;;) {
    if (signal?.aborted) throw new Error(signal.reason ?? 'Step interrupted');
    let hiddenMatches = 0;
    let hiddenHit: Locator | null = null;
    for (const scope of scopes(page)) {
      for (const c of Date.now() < looseAfter ? solid.map((s) => scope.locator(s)) : candidates(scope, sel)) {
        try {
          const { hit, count } = await firstVisible(c, accept);
          if (hit) return hit;
          if (count > 0) {
            hiddenMatches += count;
            hiddenHit ??= c.first();
            // the step's own (solid) element is on the page, only hidden - e.g. a radio under a styled card:
            // this is the right page, so the label / text fallbacks may be used straight away
            if (Date.now() < looseAfter && /^(radio|checkbox)$/i.test(sel.inputType ?? '')) looseAfter = 0;
          }
        } catch {
          /* invalid selector or detached frame - try next */
        }
      }
    }
    if (allowHidden && hiddenHit && Date.now() > hiddenAfter) return hiddenHit;
    if (Date.now() > deadline) {
      const why = hiddenMatches ? `found on the page but hidden (${hiddenMatches} match${hiddenMatches > 1 ? 'es' : ''}, none visible)` : 'no matching element on the page or in its frames';
      throw new Error(`Element not found: ${describeSelector(sel)} - ${why}  [${sel.css}]`);
    }
    await sleep(200);
  }
}

async function highlight(loc: Locator) {
  await loc
    .evaluate((el: HTMLElement) => {
      const prev = el.style.outline;
      el.style.outline = '3px solid #f59e0b';
      el.style.outlineOffset = '2px';
      setTimeout(() => (el.style.outline = prev), 1500);
    })
    .catch(() => {});
}

/** Pick an <option> by label/value, tolerant to case, punctuation and leading/trailing text. Waits for options to load. */
async function selectNative(loc: Locator, wanted: string[], timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let available: { value: string; label: string }[] = [];
  for (;;) {
    available = await loc.evaluate((el: HTMLSelectElement) =>
      Array.from(el.options)
        .filter((o) => !o.disabled && !o.hidden)
        .map((o) => ({ value: o.value, label: (o.textContent ?? '').trim() })),
    );
    const match =
      wanted.map((w) => available.find((o) => o.label === w || o.value === w)).find(Boolean) ??
      wanted.map((w) => available.find((o) => norm(o.label) === norm(w) || norm(o.value) === norm(w))).find(Boolean) ??
      wanted.map((w) => available.find((o) => norm(w) && norm(o.label).startsWith(norm(w)))).find(Boolean);
    if (match) {
      // force: styled dropdowns often keep the real <select> invisible (zero-size / clipped) under a fancy box
      await loc.selectOption({ value: match.value }, { force: true, timeout: 5000 });
      return match.label;
    }
    if (Date.now() > deadline) break;
    await sleep(250);
  }
  const shown = available.slice(0, 8).map((o) => o.label).join(' | ');
  throw new Error(`No option matching "${wanted[0]}". Options: ${shown}${available.length > 8 ? ' …' : ''}`);
}

// Elements that look like an entry of an open custom dropdown list.
const OPTION_SEL = [
  '[role="option"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="treeitem"]',
  '[role="listbox"] li',
  '[role="menu"] li',
  'ul[class*="list" i] > li',
  'ul[class*="menu" i] > li',
  'ul[class*="dropdown" i] > li',
  'ul[class*="option" i] > li',
  '[class*="option" i]:not(select):not(option)',
].join(', ');

/** Index of the best match: exact text → same letters/digits → starts with → contains. Shortest text wins a tie. */
function bestOption(texts: (string | null)[], wanted: string[]): number {
  const tiers: ((t: string, w: string) => boolean)[] = [
    (t, w) => t === w.trim(),
    (t, w) => !!norm(w) && norm(t) === norm(w),
    (t, w) => !!norm(w) && norm(t).startsWith(norm(w)),
    (t, w) => norm(w).length >= 3 && norm(t).includes(norm(w)),
  ];
  for (const tier of tiers)
    for (const w of wanted) {
      let best = -1;
      texts.forEach((t, i) => {
        if (t != null && tier(t, w) && (best < 0 || t.length < (texts[best] as string).length)) best = i;
      });
      if (best >= 0) return best;
    }
  return -1;
}

/** Text of every option-like element (null = not visible), per frame. */
async function optionTexts(scope: Frame) {
  const loc = scope.locator(OPTION_SEL);
  const texts = await loc
    .evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        const st = getComputedStyle(e);
        if (r.width < 1 || r.height < 1 || st.visibility === 'hidden' || st.display === 'none' || e.getAttribute('aria-disabled') === 'true') return null;
        return ((e as HTMLElement).innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
      }),
    )
    .catch(() => [] as (string | null)[]);
  return { loc, texts };
}

/** A visible option matching one of `wanted`, waiting up to `waitMs` for the list to show it. */
async function findOption(page: Page, wanted: string[], waitMs: number): Promise<Locator | null> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    for (const scope of scopes(page)) {
      const { loc, texts } = await optionTexts(scope);
      const i = bestOption(texts, wanted);
      if (i >= 0) return loc.nth(i);
    }
    // lists built from plain divs/spans: exact visible text
    for (const scope of scopes(page))
      for (const w of wanted) {
        const { hit } = await firstVisible(scope.getByText(w, { exact: true })).catch(() => ({ hit: null }));
        if (hit) return hit;
      }
    if (Date.now() > deadline) return null;
    await sleep(150);
  }
}

/** The options currently on screen, for error messages. */
async function shownOptions(page: Page) {
  const all: string[] = [];
  for (const scope of scopes(page)) all.push(...(await optionTexts(scope)).texts.filter((t): t is string => !!t));
  const uniq = [...new Set(all)];
  return uniq.length ? ` Options on screen: ${uniq.slice(0, 8).join(' | ')}${uniq.length > 8 ? ' …' : ''}` : ' No option list was open.';
}

/** The search box of a dropdown that was just opened (usually focused automatically). */
async function searchBoxOf(page: Page): Promise<Locator | null> {
  const boxes = [
    'input:focus:not([readonly]):not([type="checkbox"]):not([type="radio"])',
    '[role="listbox"] input:not([readonly])',
    '[role="dialog"] input[type="search"], [role="dialog"] input[type="text"]:not([readonly])',
    '[class*="dropdown" i] input:not([readonly]), [class*="popover" i] input:not([readonly]), [class*="menu" i] input:not([readonly])',
    'input[type="search"]',
    '[role="searchbox"]',
  ];
  for (const scope of scopes(page))
    for (const s of boxes) {
      const { hit } = await firstVisible(scope.locator(s)).catch(() => ({ hit: null }));
      if (hit) return hit;
    }
  return null;
}

/**
 * Types key by key into the focused box with the pacing's per-key pause. The box is focused once and the keys go
 * straight to the keyboard (looking the element up again for every key made typing slow, whatever the pause).
 */
async function typeKeys(ctx: ExecContext, loc: Locator, text: string) {
  const { min, max } = ctx.typing!;
  await loc.focus().catch(() => {});
  for (const ch of text) {
    await ctx.page.keyboard.type(ch);
    const gap = min + Math.random() * Math.max(0, max - min);
    if (gap >= 1) await sleep(gap);
  }
}

async function typeInto(ctx: ExecContext, loc: Locator, text: string) {
  await loc.fill('').catch(() => {});
  if (ctx.typing) await typeKeys(ctx, loc, text);
  else await loc.pressSequentially(text, { delay: 20 });
}

/** when a custom dropdown was last picked on this page (lets a stale recorded "click the option" step be skipped) */
const lastPick = new WeakMap<Page, number>();

async function clickPicked(page: Page, opt: Locator, fallback: string) {
  await opt.scrollIntoViewIfNeeded().catch(() => {});
  const text = ((await opt.innerText().catch(() => '')) || fallback).replace(/\s+/g, ' ').trim();
  await opt.click();
  lastPick.set(page, Date.now());
  return text;
}

/**
 * Custom (non-<select>) dropdown: open it, search when it has a search box (or is itself a
 * type-to-search box), then click the matching option.
 */
async function pickChoice(ctx: ExecContext, loc: Locator, info: { typable: boolean; strict: boolean }, v: { text: string; candidates: string[] }) {
  const { page, timeoutMs } = ctx;
  const wanted = v.candidates.filter((c) => c && c.trim());
  if (!wanted.length) throw new Error('No value to pick in this dropdown');

  await loc.click();
  if (info.typable) {
    // a type-to-search box: typing filters the list
    await typeInto(ctx, loc, v.text);
    const opt = await findOption(page, wanted, info.strict ? timeoutMs : 2500);
    if (opt) return clickPicked(page, opt, v.text);
    if (!info.strict) return v.text; // plain text box with optional suggestions: the typed text is the value
    throw new Error(`Typed "${v.text}" but no matching option appeared.${await shownOptions(page)}`);
  }

  let opt = await findOption(page, wanted, 1500);
  if (!opt) {
    // long / lazy lists only show the option after searching
    const box = await searchBoxOf(page);
    if (box) {
      await typeInto(ctx, box, v.text);
      opt = await findOption(page, wanted, timeoutMs);
    } else opt = await findOption(page, wanted, Math.max(0, timeoutMs - 1500));
  }
  if (!opt) throw new Error(`Dropdown option "${wanted[0]}" not found.${await shownOptions(page)}`);
  return clickPicked(page, opt, v.text);
}

/** Click a visible option of a custom dropdown that is already open. */
async function clickOption(page: Page, wanted: string[], timeoutMs: number) {
  const opt = await findOption(page, wanted, timeoutMs);
  if (!opt) throw new Error(`Dropdown option "${wanted[0]}" not found.${await shownOptions(page)}`);
  return clickPicked(page, opt, wanted[0]);
}

/** true/false for a checkbox, radio or ARIA checkbox/switch (e.g. <button role="checkbox" aria-checked>); null for anything else */
async function checkState(loc: Locator): Promise<boolean | null> {
  return loc
    .evaluate((el: HTMLElement) => {
      if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) return el.checked;
      if (/^(checkbox|switch|radio|menuitemcheckbox)$/.test(el.getAttribute('role') ?? '')) return el.getAttribute('aria-checked') === 'true';
      return null;
    })
    .catch(() => null);
}

/** Tick / untick and verify. Returns false when it already was in that state. */
async function ensureChecked(loc: Locator, want: boolean): Promise<boolean> {
  if ((await checkState(loc)) === want) return false;
  const attempts = [
    () => loc.click({ timeout: 3000 }),
    () => loc.click({ force: true, timeout: 3000 }),
    // a hidden native box under a styled one: click its label, or click it from inside the page
    () => loc.evaluate((el: HTMLElement) => ((el as HTMLInputElement).labels?.[0] ?? el).click()),
  ];
  for (const attempt of attempts) {
    await attempt().catch(() => {});
    await sleep(150);
    if ((await checkState(loc)) === want) return true;
  }
  throw new Error(`Could not ${want ? 'tick' : 'untick'} the checkbox`);
}

export interface ExecContext {
  page: Page;
  identity: Identity;
  siteUrl: string;
  timeoutMs: number;
  dryRun: boolean;
  /** type key-by-key with this per-key delay range (human pacing); undefined = instant fill */
  typing?: { min: number; max: number };
  signal?: StepSignal;
  /** the verification code sent to this run's email (waits for the mail to arrive) */
  otp?: (signal?: StepSignal) => Promise<string>;
}

/**
 * Types a verification code. Codes are often split into one box per digit (6 boxes that jump to the next one
 * as you type): the code is typed from the first box, and boxes that didn't get their digit are filled one by one.
 */
async function fillOtp(ctx: ExecContext, loc: Locator, code: string) {
  const handle = await loc.elementHandle();
  const frame = (await handle?.ownerFrame()) ?? ctx.page.mainFrame();
  const n = await loc.evaluate((el: HTMLElement) => {
    document.querySelectorAll('[data-lh-otp]').forEach((x) => x.removeAttribute('data-lh-otp'));
    // (no named helper functions in here: the bundler would wrap them in a helper the page doesn't have)
    if (!(el instanceof HTMLInputElement && el.maxLength === 1)) return 0;
    // the smallest container around this box that holds several one-digit boxes
    let box = el.parentElement;
    while (box && box !== document.body) {
      const inputs = Array.from(box.querySelectorAll('input')).filter((x) => x.maxLength === 1);
      if (inputs.length >= 4) {
        inputs.forEach((x, k) => x.setAttribute('data-lh-otp', String(k)));
        return inputs.length;
      }
      box = box.parentElement;
    }
    return 0;
  });
  if (n < 2) {
    // one box for the whole code
    await loc.click().catch(() => {});
    await loc.fill('');
    if (ctx.typing) await typeKeys(ctx, loc, code);
    else await loc.pressSequentially(code, { delay: 40 });
    return;
  }
  const boxes = frame.locator('[data-lh-otp]');
  // a code typed before (it was wrong): empty the boxes first, last to first
  for (let k = n - 1; k >= 0; k--) if (await boxes.nth(k).inputValue().catch(() => '')) await boxes.nth(k).fill('').catch(() => {});
  await boxes.nth(0).click().catch(() => {});
  for (const ch of code) {
    await ctx.page.keyboard.type(ch);
    await sleep(ctx.typing ? ctx.typing.min + Math.random() * Math.max(0, ctx.typing.max - ctx.typing.min) + 40 : 60);
  }
  // boxes that don't jump to the next one by themselves: fill each digit into its own box
  for (let k = 0; k < Math.min(n, code.length); k++) {
    const b = boxes.nth(k);
    if ((await b.inputValue().catch(() => '')) !== code[k]) {
      await b.click().catch(() => {});
      await b.fill(code[k]);
    }
  }
}

const WRONG_CODE = /\b(?:wrong|invalid|incorrect)\s+(?:verification\s+|one[- ]time\s+|security\s+)?code\b|\bcode\s+(?:is\s+)?(?:invalid|incorrect|wrong|expired)\b|\bcode\s+has\s+expired\b/i;

/** "Wrong code" (or "Invalid code", "Code expired"...) on the page within `ms`: the message, else null.
 *  Stops early once the code boxes are gone (the site took the code and moved on). */
export async function wrongCodeShown(page: Page, ms: number): Promise<string | null> {
  const msg = page.getByText(WRONG_CODE).first();
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await msg.isVisible().catch(() => false)) return ((await msg.innerText().catch(() => '')) || 'Wrong code').replace(/\s+/g, ' ').trim().slice(0, 80);
    const boxes = await page.locator('[data-lh-otp]').count().catch(() => 0);
    if (!boxes && Date.now() > end - ms + 700) {
      // single code box (no marks): keep looking the whole time; boxes gone → moved on
      const single = await page.locator('input[autocomplete="one-time-code"]').count().catch(() => 0);
      if (!single) return null;
    }
    await sleep(250);
  }
  return null;
}

const TOO_MANY = /too many (?:failed |unsuccessful )?(?:log ?in |sign ?in |login )?(?:attempts|tries|requests)/i;

/** "Too many failed log in attempts" (the site blocked this email for now) within `ms`: the message, else null */
export async function tooManyAttemptsShown(page: Page, ms: number, movedOn?: () => Promise<boolean>): Promise<string | null> {
  const msg = page.getByText(TOO_MANY).first();
  const start = Date.now();
  for (const end = start + ms; ; ) {
    if (await msg.isVisible().catch(() => false)) return ((await msg.innerText().catch(() => '')) || 'Too many failed log in attempts').replace(/\s+/g, ' ').trim().slice(0, 90);
    if (Date.now() >= end) return null;
    // the site took it and went on (e.g. the email box is gone): no message coming
    if (movedOn && Date.now() - start > 800 && (await movedOn().catch(() => false))) return null;
    await sleep(250);
  }
}

/** "Resend code": waits (up to 75 s) for its countdown to end, then presses it. false when there's no such button. */
export async function resendCode(page: Page, signal?: StepSignal, say?: (m: string) => void): Promise<boolean> {
  const btn = page.getByRole('button', { name: /resend/i }).or(page.getByRole('link', { name: /resend/i })).first();
  for (const end = Date.now() + 75_000; Date.now() < end; ) {
    if (signal?.aborted) return false;
    const text = (await btn.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (text && !/\d:\d\d|\bin\s+\d/.test(text) && (await btn.isEnabled().catch(() => false))) {
      await btn.click({ timeout: 5000 }).catch(() => {});
      say?.('pressed "Resend code" - waiting for the new code…');
      return true;
    }
    if (!text && !(await btn.isVisible().catch(() => false)) && Date.now() > end - 70_000) return false;
    say?.(text ? `waiting to press "Resend code" (${text})…` : 'looking for "Resend code"…');
    await sleep(1000);
  }
  return false;
}

/** The site's header shows a signed-in person: a profile / account control at the top, and no "Sign in" or
 *  "Log in" button there any more. */
export function signedInHeader(page: Page): Promise<boolean> {
  return page.evaluate(`(() => {
    const top = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.top > 220 || r.bottom < 0) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
    };
    const ctrls = Array.from(document.querySelectorAll('a, button, [role="button"], [role="link"]')).filter(top);
    const words = (el) => (el.innerText || '').replace(/\\s+/g, ' ').trim();
    if (ctrls.some((el) => /^(sign ?in|log ?in|sign ?up|register|join( now)?)$/i.test(words(el)))) return false;
    return ctrls.some((el) => {
      const a = [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-testid'), el.getAttribute('href'), el.id].join(' ');
      return /account|profile|avatar|user[-_ ]?(menu|nav|button|icon)|my[-_ ]?(account|profile)|log ?out|sign ?out|dashboard/i.test(a);
    });
  })()`) as Promise<boolean>;
}

export function resolveUrl(stepUrl: string | undefined, siteUrl: string) {
  if (!stepUrl) return siteUrl;
  if (/^https?:\/\//i.test(stepUrl)) return stepUrl;
  return new URL(stepUrl, siteUrl).toString();
}

const CREATE_ACCOUNT = /create\s*(my\s*)?account|sign\s*-?\s*up|register/i;
const CLICKABLE = 'button, a, [role="button"], [role="link"], input[type="submit"], input[type="button"]';

/** Recorded button text vs. what an element shows: same letters/digits, ignoring case, spaces and punctuation ("Join Now!" = "Join Now"). */
async function showsText(loc: Locator, text: string) {
  const want = norm(text);
  if (!want) return true;
  const got = norm(((await loc.innerText().catch(() => '')) || (await loc.getAttribute('value').catch(() => '')) || (await loc.getAttribute('aria-label').catch(() => '')) || '').slice(0, 200));
  return got === want || (want.length >= 4 && got.startsWith(want));
}

/** A visible button / link anywhere on the page (or its frames) whose text is the recorded text. */
async function findByText(page: Page, text: string): Promise<Locator | null> {
  for (const scope of scopes(page)) {
    const all = scope.locator(CLICKABLE).filter({ hasText: new RegExp(text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i') });
    const n = Math.min(await all.count().catch(() => 0), 25);
    for (let k = 0; k < n; k++) {
      const c = all.nth(k);
      if ((await c.isVisible().catch(() => false)) && (await showsText(c, text))) return c;
    }
  }
  return null;
}

/**
 * The element to click. Recorded position-based selectors ("header > div:nth-of-type(2) > button:nth-of-type(2)")
 * can land on a different button when the page lays out a little differently (cookie banner, logged-out header…),
 * so when the step knows the button's text, the element must show that text - otherwise the button is looked up by its text.
 */
async function resolveClickTarget(ctx: ExecContext, sel: SelectorSet): Promise<Locator> {
  const { page, timeoutMs } = ctx;
  const text = sel.text?.trim();
  if (!text) return resolve(page, sel, timeoutMs, false, ctx.signal);
  const deadline = Date.now() + timeoutMs;
  let lastErr: Error | null = null;
  for (;;) {
    const hit = await resolve(page, sel, Math.min(3000, Math.max(500, deadline - Date.now())), false, ctx.signal).catch((e: Error) => {
      if (ctx.signal?.aborted) throw e;
      lastErr = e;
      return null;
    });
    if (hit && (await showsText(hit, text))) return hit;
    const byText = await findByText(page, text);
    if (byText) return byText;
    // not there (yet): a cookie / consent banner that just popped up may be in the way - close it and look again
    if (Date.now() <= deadline && !CONSENT_BUTTON.test(text) && (await dismissConsentBanner(page))) continue;
    if (Date.now() > deadline) {
      // nothing on the page shows that text: never click whatever else sits where the button was recorded
      // (e.g. "Log in" instead of "Join Now") and carry on as if it worked - the step fails here instead
      if (hit) throw new Error(`Element not found: "${text}" - no button or link on the page shows that text (the recorded spot now holds something else)`);
      throw lastErr ?? new Error(`Element not found: "${text}"`);
    }
    await sleep(300);
  }
}

/** Moves the mouse onto a button the way a person does: in from the side, a little drift around it, then settles on it. */
export async function moveMouseAround(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const box = await loc.boundingBox().catch(() => null);
  if (!box) return;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  const clampX = (x: number) => Math.max(2, Math.min(vp.width - 2, x));
  const clampY = (y: number) => Math.max(2, Math.min(vp.height - 2, y));
  // approach from somewhere off to the side
  await page.mouse.move(clampX(cx + rnd(-220, 220)), clampY(cy + rnd(60, 160) * (Math.random() < 0.5 ? -1 : 1)), { steps: 4 }).catch(() => {});
  const moves = 3 + Math.floor(Math.random() * 3);
  for (let k = 0; k < moves; k++) {
    // around and over the button, never far from it
    const x = clampX(cx + rnd(-0.8, 0.8) * (box.width / 2 + 25));
    const y = clampY(cy + rnd(-0.8, 0.8) * (box.height / 2 + 20));
    await page.mouse.move(x, y, { steps: 6 + Math.floor(Math.random() * 8) }).catch(() => {});
    await sleep(rnd(80, 260));
  }
  // settle on the button itself
  await page.mouse.move(cx + rnd(-0.3, 0.3) * box.width, cy + rnd(-0.25, 0.25) * box.height, { steps: 8 }).catch(() => {});
  await sleep(rnd(150, 400));
}

/** Executes a single step. Returns the value used (for the log). */
export async function executeStep(ctx: ExecContext, step: Step): Promise<string | undefined> {
  const { page, identity, timeoutMs } = ctx;
  const sel = step.selector;
  const needSel = () => {
    if (!sel?.css && !sel?.text && !sel?.label) throw new Error('Step has no selector');
    return sel!;
  };

  switch (step.action) {
    case 'goto': {
      const url = resolveUrl(step.url, ctx.siteUrl);
      // a slow proxy: the first try may time out with nothing on screen - one more try; a page that did arrive
      // but is still loading its extras is used as it is
      const go = (ms: number) => page.goto(url, { waitUntil: 'domcontentloaded', timeout: ms });
      try {
        await go(Math.max(timeoutMs, 45_000));
      } catch (e) {
        if (!/timeout/i.test((e as Error).message)) throw e;
        const arrived = page.url() !== 'about:blank' && (await page.locator('body *').count().catch(() => 0)) > 10;
        if (!arrived) await go(45_000);
      }
      await waitForPageReady(page, timeoutMs);
      // a cookie / consent banner loads with the page and covers it - close it before the first step needs the page
      // (one that shows up a bit later is closed by the next click step)
      const banner = await dismissConsentBanner(page);
      return banner ? `${url} (consent banner ${banner})` : url;
    }

    case 'wait': {
      const ms = Number(step.value) || 1000;
      await page.waitForTimeout(ms);
      return `${ms}ms`;
    }

    case 'press': {
      if (sel?.css) {
        const loc = await resolve(page, sel, timeoutMs, false, ctx.signal);
        await loc.press(step.key || 'Enter');
      } else await page.keyboard.press(step.key || 'Enter');
      return step.key || 'Enter';
    }

    case 'click': {
      if (CHOICE_FIELDS.includes(step.field)) {
        // recorded click on an option of a custom dropdown → click the option for our value instead
        const v = valueFor(step, identity);
        return clickOption(page, v.candidates, timeoutMs);
      }
      if (sel && /^(option|menuitem|menuitemradio|treeitem)$/.test(sel.role ?? '') && Date.now() - (lastPick.get(page) ?? 0) < 20000) {
        // a recorded "click this option" right after the bot already picked from that dropdown → the list is closed now
        const loc = await resolve(page, sel, Math.min(timeoutMs, 2500), false, ctx.signal).catch(() => null);
        if (!loc) return '(option already picked in the step before)';
        await loc.click();
        return sel.text;
      }
      const target = needSel();
      const consentStep = CONSENT_BUTTON.test(`${target.text ?? ''}`.trim()) || CONSENT_BUTTON.test(`${target.label ?? ''}`.trim());
      if (consentStep && bannerClosed.has(page)) {
        // a recorded click on the banner's own button, but the bot already closed that banner
        const own = await resolve(page, target, Math.min(timeoutMs, 2500), false, ctx.signal).catch(() => null);
        if (!own) return '(consent banner already closed)';
      }
      if (PROVINCE_GATE_CHOICE.test(`${target.text ?? ''}`.trim())) {
        // a recorded click on "Ontario" in the "Select a province" pop-up - that pop-up only shows sometimes,
        // and the bot may already have picked it while the step before was waiting
        const own = await resolveClickTarget({ ...ctx, timeoutMs: Math.min(timeoutMs, provinceGatePicked.has(page) ? 2500 : 6000) }, target).catch(() => null);
        if (!own) return provinceGatePicked.has(page) ? '(province already picked in the pop-up)' : '(no "Select a province" pop-up this time)';
        await own.click();
        provinceGatePicked.set(page, Date.now());
        return target.text;
      }
      // a cookie / consent banner over the page can block the button (or hide it) - close it first
      if (!consentStep) await dismissConsentBanner(page);
      const loc = await resolveClickTarget(ctx, target);
      if (ctx.dryRun) await highlight(loc);
      // a recorded click on a checkbox / switch means "make sure it's ticked" - a plain click would
      // untick it again when it's already ticked (retries, re-fills, a click on its box just before)
      if ((await checkState(loc)) !== null) return (await ensureChecked(loc, true)) ? 'checked' : 'already checked';
      if (step.isSubmit || CREATE_ACCOUNT.test(sel?.text ?? '')) await moveMouseAround(page, loc);
      await loc.click();
      return sel?.text;
    }

    case 'check':
    case 'uncheck': {
      const loc = await resolve(page, needSel(), timeoutMs, true, ctx.signal);
      if (ctx.dryRun) await highlight(loc);
      const want = step.action === 'check';
      await ensureChecked(loc, want);
      return want ? 'checked' : 'unchecked';
    }

    case 'fill':
    case 'select': {
      // a text field must land on a box you can type into - never on its caption or some other element
      const textField = step.action === 'fill' && !CHOICE_FIELDS.includes(step.field);
      const loc = await resolve(page, needSel(), timeoutMs, !textField, ctx.signal, textField ? isTypable : undefined);
      if (ctx.dryRun) await highlight(loc);
      const info = await loc.evaluate((el: HTMLElement) => {
        const hasPopup = (el.getAttribute('aria-haspopup') ?? 'false') !== 'false';
        return {
          tag: el.tagName.toLowerCase(),
          type: (el as HTMLInputElement).type ?? '',
          editable: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable,
          readonly: (el as HTMLInputElement).readOnly === true || el.getAttribute('aria-readonly') === 'true',
          // looks like a dropdown rather than a plain text box
          combo: el.getAttribute('role') === 'combobox' || hasPopup || el.hasAttribute('aria-autocomplete') || el.hasAttribute('aria-expanded') || !!el.closest('[role="combobox"]'),
        };
      });
      if (step.field === 'otp') {
        if (!ctx.otp) throw new Error('No verification code: this run has no inbox to read it from');
        const code = await ctx.otp(ctx.signal);
        identity.otp = code;
        await fillOtp(ctx, loc, code);
        return code;
      }
      const v = valueFor(step, identity, info.type);

      if (info.tag === 'select') return selectNative(loc, v.candidates, timeoutMs);

      const dropdown = step.action === 'select' || info.combo || (info.readonly && CHOICE_FIELDS.includes(step.field));
      if (dropdown && info.type !== 'date') {
        return pickChoice(ctx, loc, { typable: info.editable && !info.readonly, strict: info.combo || info.readonly || !info.editable }, v);
      }

      if (step.field === 'middleName' || step.field === 'address2') {
        if (!v.text) {
          await loc.fill('').catch(() => {});
          return '(left blank)';
        }
      }

      const write = async () => {
        if (ctx.typing && v.text) {
          await loc.click();
          await loc.fill('');
          await typeKeys(ctx, loc, v.text);
        } else if (step.typeSlowly) {
          await loc.click();
          await loc.fill('');
          await loc.pressSequentially(v.text, { delay: 45 });
        } else {
          await loc.fill(v.text);
        }
      };
      // check the text really is in the box: a page that is still starting up can wipe it (or the box is
      // swapped for a new one), and the run must not go on to "Continue" with the field empty
      for (let attempt = 1; ; attempt++) {
        await write();
        if (!v.text) break;
        await sleep(attempt === 1 ? 350 : 800);
        const got = await boxValue(loc);
        if (got === null || sameText(got, v.text)) break;
        if (attempt >= 3) {
          throw new Error(`Element not filled: ${describeSelector(needSel())} - the text didn't stay in the box (${got ? 'it shows something else' : 'it stayed empty'}, tried 3 times)`);
        }
        if (ctx.signal?.aborted) throw new Error(ctx.signal.reason ?? 'Step interrupted');
        await waitForPageReady(page, 5000, 1500).catch(() => {});
      }
      return step.field.toLowerCase().includes('password') ? '••••••' : v.text;
    }
  }
}

/**
 * Start watching network activity BEFORE a submit-like step; `settle()` afterwards waits until the
 * requests it caused are done and the page has been quiet for a moment (or it navigated).
 */
export function watchNetwork(page: Page) {
  let inflight = 0;
  let last = Date.now();
  let activity = false;
  const on = () => {
    inflight++;
    activity = true;
    last = Date.now();
  };
  const off = () => {
    inflight = Math.max(0, inflight - 1);
    last = Date.now();
  };
  const nav = (f: Frame) => {
    if (f === page.mainFrame()) {
      activity = true;
      last = Date.now();
    }
  };
  page.on('request', on);
  page.on('requestfinished', off);
  page.on('requestfailed', off);
  page.on('framenavigated', nav);
  return {
    async settle(maxMs = 10000, quietMs = 500) {
      const start = Date.now();
      try {
        while (Date.now() - start < maxMs) {
          const quiet = inflight === 0 && Date.now() - last >= quietMs;
          if (quiet && (activity || Date.now() - start >= 1000)) break;
          await sleep(100);
        }
        await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});
      } finally {
        page.off('request', on);
        page.off('requestfinished', off);
        page.off('requestfailed', off);
        page.off('framenavigated', nav);
      }
    },
  };
}

/** a rule for the result page after the last step ("Tick all boxes + Continue" / "Run succeeded" only make sense there) */
export const isEndRule = (r: Rule) => r.checkAfter === 'end' || ['acceptTerms', 'jobInfo', 'clickContinue', 'success'].includes(r.action);

/**
 * Polls the page (and its frames - sign-up forms are often embedded) for any enabled rule's
 * condition. Returns the first rule that matches. `fired` = ids of rules that already fired this
 * run (for rules that only apply after another one).
 */
export async function detectRule(
  page: Page,
  rules: Rule[],
  when: 'submit' | 'everyStep' | 'end',
  fired: Set<string> = new Set(),
  /** checked on every poll: a rule that was already seen elsewhere (e.g. a toast caught by the fail watcher) */
  stopIf?: () => Rule | undefined,
): Promise<Rule | null> {
  // end: after the last step - the result-page rules, plus every "fail the run" / "click again" rule (those messages can come late)
  const applies = (r: Rule) =>
    when === 'end' ? isEndRule(r) || r.action === 'fail' || r.action === 'retry' :!isEndRule(r) && (when === 'submit' || r.checkAfter === 'everyStep');
  const active = rules
    .filter((r) => r.enabled && r.action !== 'ignore' && r.action !== 'pause' && applies(r) /* pause: the run's watcher */ && (!r.onlyAfter || fired.has(r.onlyAfter)))
    // a page that still needs something done ("Continue", Terms…) wins over a "run succeeded" text that may also be on it
    .sort((a, b) => Number(a.action === 'success') - Number(b.action === 'success'));
  if (!active.length) return stopIf?.() ?? null;
  const timeout = Math.max(...active.map((r) => r.timeoutMs || 2000));
  const deadline = Date.now() + timeout;
  for (;;) {
    const early = stopIf?.();
    if (early) return early;
    const hit = await matchRuleNow(page, active);
    if (hit) return hit;
    if (Date.now() > deadline) return stopIf?.() ?? null;
    await sleep(250);
  }
}

/** a rule's text as a regular expression: "/…/flags" as written, plain text case-insensitive (like getByText) */
export function ruleRegex(r: Rule): { src: string; flags: string } {
  const m = r.detect.value.match(/^\/(.+)\/([a-z]*)$/s);
  if (m) return { src: m[1], flags: m[2].replace(/[gy]/g, '') };
  return { src: r.detect.value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), flags: 'i' };
}

/**
 * Toasts that show for a moment only ("Welcome back", "Your account has been put on hold…"): every page of the
 * run watches for new text itself and reports a text rule the moment its text appears - even if it is gone again
 * before the run looks at the page, or the site moves to another page straight after.
 */
export async function installFlashCatcher(c: BrowserContext, rules: Rule[], onSeen: (id: string) => void) {
  const pats = rules.filter((r) => r.detect.kind === 'text' && r.detect.value.trim()).map((r) => ({ id: r.id, ...ruleRegex(r) }));
  if (!pats.length) return;
  await c.exposeBinding('__lhSeen', (_src, id: unknown) => onSeen(String(id)));
  // plain-text script: build tools can't rewrite it (see collectPageDiag)
  await c.addInitScript(`(() => {
    const pats = ${JSON.stringify(pats)}.map((p) => { try { return { id: p.id, re: new RegExp(p.src, p.flags) }; } catch (e) { return null; } }).filter(Boolean);
    const sent = new Set();
    const TOASTY = '[role=alert],[role=status],[aria-live],[class*=toast],[class*=Toast],[class*=notif],[class*=Notif],[class*=snack],[class*=alert],[class*=message]';
    // cheap first (textContent, no layout); only a match is checked for being on screen
    const test = (el, deep) => {
      if (sent.size >= pats.length || !el || el.nodeType !== 1) return;
      const raw = el.textContent || '';
      if (!raw.trim()) return;
      if (raw.length > 3000) { if (deep) el.querySelectorAll(TOASTY).forEach((x) => test(x, false)); return; }
      const t = raw.replace(/\\s+/g, ' ').trim();
      for (const p of pats) {
        if (sent.has(p.id) || !p.re.test(t) || !el.getClientRects().length) continue;
        sent.add(p.id);
        try { window.__lhSeen(p.id); } catch (e) {}
      }
    };
    const start = () => {
      new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.type === 'characterData') test(m.target.parentElement, false);
          else if (m.type === 'attributes') test(m.target, false); // a toast that was already there is shown
          else m.addedNodes.forEach((n) => test(n.nodeType === 3 ? n.parentElement : n, true));
        }
      }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] });
      if (document.body) test(document.body, true);
    };
    if (document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start);
  })();`);
}

/** One look at the page (and its frames): the first of these rules whose text / element is visible right now. */
export async function matchRuleNow(page: Page, rules: Rule[]): Promise<Rule | null> {
  for (const r of rules) {
    for (const scope of scopes(page)) {
      try {
        let loc: Locator;
        if (r.detect.kind === 'selector') loc = scope.locator(r.detect.value);
        else {
          const m = r.detect.value.match(/^\/(.+)\/([a-z]*)$/s);
          loc = m ? scope.getByText(new RegExp(m[1], m[2])) : scope.getByText(r.detect.value);
        }
        if ((await firstVisible(loc)).hit) return r;
      } catch {
        /* ignore bad selectors / detached frames */
      }
    }
  }
  return null;
}
