// "Service unavailable" on Create account often still creates the account; the retry then says
// "There's already an account registered to that email address. Please log in…". This logs in with
// the same email + password instead, so the run can carry on with the rest of the flow.
import type { Locator, Page } from 'playwright';
import type { Step } from '../types';
import { executeStep, firstVisible, resolve, scopes, waitForPageReady, watchNetwork, type ExecContext } from './executor';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const between = (min: number, max: number) => Math.round(min + Math.random() * Math.max(0, max - min));

export interface RecoveryOptions {
  /** pause before each click, like a person (ms range) */
  beforeClick: [number, number];
  /** pause after a click that sends something to the site (ms range) */
  afterClick: [number, number];
  /** progress for the run log */
  say: (msg: string) => void;
}

const LOGIN_TEXT = /^\s*(log\s*-?\s*in|sign\s*-?\s*in)\s*$/i;
const FIT_TEXT = /^\s*yes\s*,?\s*i\s*['’`]?\s*a?m\s+fit/i;
const CLICKABLE = 'a, button, [role="link"], [role="button"], input[type="submit"], input[type="button"]';

/** The first visible clickable element with matching text - optionally only ones close to text matching `near`. */
async function findClickable(page: Page, text: RegExp, waitMs: number, near?: RegExp, within?: Locator): Promise<Locator | null> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const roots: { locator: (s: string) => Locator }[] = within ? [within] : scopes(page);
    for (const root of roots) {
      const all = root.locator(CLICKABLE).filter({ hasText: text });
      const n = await all.count().catch(() => 0);
      for (let k = 0; k < Math.min(n, 20); k++) {
        const c = all.nth(k);
        if (!(await c.isVisible().catch(() => false))) continue;
        const label = ((await c.innerText().catch(() => '')) || (await c.getAttribute('value').catch(() => '')) || '').trim();
        if (!text.test(label)) continue;
        if (near) {
          const close = await c
            .evaluate((el, src) => {
              const re = new RegExp(src.s, src.f);
              // inside the message itself: a small block of text (not the whole page) that says "already…"
              let p = el.parentElement;
              for (let d = 0; d < 4 && p; d++, p = p.parentElement) {
                const t = (p.textContent || '').replace(/\s+/g, ' ');
                if (t.length > 400) return false;
                if (re.test(t)) return true;
              }
              return false;
            }, { s: near.source, f: near.flags })
            .catch(() => false);
          if (!close) continue;
        }
        return c;
      }
    }
    if (Date.now() > deadline) return null;
    await sleep(300);
  }
}

async function humanClick(ctx: ExecContext, loc: Locator, opts: RecoveryOptions) {
  await ctx.page.waitForTimeout(between(...opts.beforeClick));
  const net = watchNetwork(ctx.page);
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  await loc.click();
  await net.settle();
  await waitForPageReady(ctx.page, ctx.timeoutMs, 3000).catch(() => {});
  await ctx.page.waitForTimeout(between(...opts.afterClick));
}

const EMAIL_STEP: Step = {
  id: 'recovery-email',
  action: 'fill',
  field: 'email',
  selector: { css: 'input[type="email"]', alternates: ['input[name*="email" i]', 'input[id*="email" i]', 'input[autocomplete="username"]', 'input[autocomplete="email"]'] },
};
const PASSWORD_STEP: Step = {
  id: 'recovery-password',
  action: 'fill',
  field: 'password',
  selector: { css: 'input[type="password"]', alternates: ['input[name*="password" i]', 'input[id*="password" i]'] },
};

const CONTINUE_TEXT = /^\s*continue\s*$/i;
const AGREE_ALL = /agree\w*\s+to\s+all|select\s+all|accept\s+all|agree\s+all/i;

interface BoxInfo {
  k: number;
  checked: boolean;
  label: string;
  all: boolean;
  /** the box or its label can be seen */
  shown: boolean;
}

/**
 * Every checkbox of one frame in a single look (no scrolling around): ticked or not, its label, and whether
 * it's the "agree to all" one. Each box is tagged so it can be clicked straight away afterwards.
 */
// plain-JS string: runs in the page as-is (the TS build would add helpers the page doesn't have)
const SCAN_BOXES_JS = `(allSrc) => {
  var all = new RegExp(allSrc, 'i');
  function seen(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect(), st = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none';
  }
  var boxes = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]')).slice(0, 60);
  return boxes.map(function (el, k) {
    el.setAttribute('data-autoreg-box', String(k));
    var isInput = el instanceof HTMLInputElement;
    var checked = isInput ? el.checked : el.getAttribute('aria-checked') === 'true';
    var byId = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean)
      .map(function (id) { var x = document.getElementById(id); return x ? x.textContent : ''; }).join(' ');
    var labelEl = (isInput && el.labels && el.labels[0]) || el.closest('label');
    // no <label>: the text right next to the box (a small container only - never the whole page)
    var near = '';
    for (var p = el.parentElement, d = 0; p && d < 3 && !near; p = p.parentElement, d++) {
      var t = (p.textContent || '').replace(/\\s+/g, ' ').trim();
      if (t && t.length < 300) near = t;
    }
    var label = ((labelEl && labelEl.textContent) || byId || el.getAttribute('aria-label') || near || '').replace(/\\s+/g, ' ').trim();
    return { k: k, checked: checked, label: label.slice(0, 200), all: all.test(label), shown: seen(el) || seen(labelEl) };
  });
}`;

function scanBoxes(scope: ReturnType<typeof scopes>[number]): Promise<BoxInfo[]> {
  return scope.evaluate<BoxInfo[]>(`(${SCAN_BOXES_JS})(${JSON.stringify(AGREE_ALL.source)})`).catch(() => [] as BoxInfo[]);
}

/** Click a box found by scanBoxes (its label when the real input is hidden); true when it's ticked afterwards. */
async function tickBox(scope: ReturnType<typeof scopes>[number], k: number, opts: RecoveryOptions) {
  const b = scope.locator(`[data-autoreg-box="${k}"]`).first();
  await scope.page().waitForTimeout(between(...opts.beforeClick));
  if (await b.isVisible().catch(() => false)) await b.click({ timeout: 5000 }).catch(() => {});
  else await b.evaluate((el) => ((el instanceof HTMLInputElement && el.labels?.[0]) || el.closest('label') || el).dispatchEvent(new MouseEvent('click', { bubbles: true }))).catch(() => {});
  return b
    .evaluate((el) => (el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true'))
    .catch(() => false);
}

/**
 * "Our Terms" page: tick the "Select and agree to all Terms" box (it usually ticks the rest), then any box that's
 * still unticked, then click Continue. The boxes are found in one look at the page, so it goes straight to them.
 * Throws with a plain-language reason when a part can't be done.
 */
export async function acceptTerms(ctx: ExecContext, opts: RecoveryOptions) {
  const { page } = ctx;
  let ticked = 0;
  // 1. the "agree to all" box
  let allDone = false;
  for (const scope of scopes(page)) {
    const box = (await scanBoxes(scope)).find((b) => b.all && b.shown);
    if (!box) continue;
    allDone = true;
    if (box.checked) break;
    opts.say(`ticking "${box.label.slice(0, 60)}"`);
    if (await tickBox(scope, box.k, opts)) ticked++;
    break;
  }
  if (!allDone) {
    // "agree to all" is a styled element without a checkbox inside: click its text
    for (const scope of scopes(page)) {
      const t = scope.getByText(AGREE_ALL).first();
      if (!(await t.isVisible().catch(() => false))) continue;
      opts.say('clicking "agree to all"');
      await page.waitForTimeout(between(...opts.beforeClick));
      await t.click({ timeout: 5000 }).catch(() => {});
      break;
    }
  }
  // 2. anything still unticked (only boxes you can see - not hidden copies elsewhere on the page)
  await page.waitForTimeout(300);
  for (const scope of scopes(page)) {
    for (const box of (await scanBoxes(scope)).filter((b) => !b.checked && b.shown)) {
      // ticking one box can tick others (or a group): look again before each click
      const now = (await scanBoxes(scope)).find((b) => b.k === box.k);
      if (!now || now.checked) continue;
      if (await tickBox(scope, box.k, opts)) {
        ticked++;
        opts.say(`ticked "${box.label.slice(0, 60) || 'checkbox'}"`);
      }
    }
  }
  const button = await findClickable(page, CONTINUE_TEXT, 8000);
  if (!button) throw new Error('Could not find the "Continue" button on the Terms page');
  opts.say(`${ticked ? `ticked ${ticked} box${ticked > 1 ? 'es' : ''}, ` : ''}clicking "Continue"`);
  await humanClick(ctx, button, opts);
}

/** A page whose only job is a "Continue" button (e.g. "Deposit now with no…"). */
export async function clickContinue(ctx: ExecContext, opts: RecoveryOptions) {
  const button = await findClickable(ctx.page, CONTINUE_TEXT, 15000);
  if (!button) throw new Error('Could not find the "Continue" button');
  opts.say('clicking "Continue"');
  await humanClick(ctx, button, opts);
}

const JOB_FIELDS = ['jobStatus', 'jobIndustry', 'jobTitle'] as const;
const JOB_FALLBACK: Record<(typeof JOB_FIELDS)[number], Step> = {
  jobStatus: { id: 'info-jobStatus', action: 'select', field: 'jobStatus', selector: { css: '#jobStatus', alternates: ['select[name*="jobStatus" i]', '[aria-label="Job status" i]'], label: 'Job status' } },
  jobIndustry: { id: 'info-jobIndustry', action: 'select', field: 'jobIndustry', selector: { css: '#jobIndustry', alternates: ['[name*="jobIndustry" i]', '[aria-label="Job industry" i]', 'input[placeholder*="industry" i]'], label: 'Job industry' } },
  jobTitle: { id: 'info-jobTitle', action: 'select', field: 'jobTitle', selector: { css: '#jobTitle', alternates: ['[name*="jobTitle" i]', '[aria-label="Job title" i]', 'input[placeholder*="job title" i]'], label: 'Job title' } },
};

/**
 * "Time for an information update": pick this run's job status, then industry and title (they show up once the
 * status is e.g. "Employed"), click "Continue", then "This information is correct".
 * `flowSteps` = the flow's own job steps (same dropdowns, recorded on sign-up); built-in selectors are the fallback.
 */
export async function updateJobInfo(ctx: ExecContext, opts: RecoveryOptions, flowSteps: Step[], applies: (s: Step) => boolean) {
  const { page } = ctx;
  for (const f of JOB_FIELDS) {
    const recorded = flowSteps.find((s) => s.field === f && (s.action === 'fill' || s.action === 'select'));
    if (recorded && !applies(recorded)) continue; // e.g. industry / title only when Employed
    const tries = [recorded, JOB_FALLBACK[f]].filter((s): s is Step => !!s);
    let done = false;
    let lastErr = '';
    for (const s of tries) {
      try {
        // industry / title appear a moment after the status is picked
        const v = await executeStep({ ...ctx, timeoutMs: f === 'jobStatus' ? ctx.timeoutMs : Math.min(ctx.timeoutMs, 8000) }, s);
        opts.say(`${f === 'jobStatus' ? 'job status' : f === 'jobIndustry' ? 'job industry' : 'job title'}: ${v ?? ''}`);
        done = true;
        break;
      } catch (e) {
        lastErr = (e as Error).message.split('\n')[0];
      }
    }
    if (!done) {
      if (f === 'jobStatus') throw new Error(`Could not pick the job status: ${lastErr}`);
      opts.say(`${f === 'jobIndustry' ? 'job industry' : 'job title'} isn't on the page - left as it is`);
    }
    await page.waitForTimeout(between(...opts.beforeClick));
  }
  const cont = await findClickable(page, CONTINUE_TEXT, 10000);
  if (!cont) throw new Error('Could not find the "Continue" button after the job questions');
  opts.say('clicking "Continue"');
  await humanClick(ctx, cont, opts);
  const correct = await findClickable(page, /this information is correct/i, Math.max(ctx.timeoutMs, 20000));
  if (!correct) throw new Error('The "This information is correct" button did not show up');
  opts.say('clicking "This information is correct"');
  await humanClick(ctx, correct, opts);
}

/** Throws with a plain-language reason when a part can't be done (the run is then handed to you). */
export async function logInInstead(ctx: ExecContext, opts: RecoveryOptions) {
  const { page } = ctx;

  // 1. the "log in" link inside the "already an account" message (not the site header's Log in button)
  const link = await findClickable(page, LOGIN_TEXT, 5000, /already/i);
  if (!link) throw new Error('Could not find the "log in" link in the "already an account" message');
  opts.say('clicking the "log in" link in the message');
  await humanClick(ctx, link, opts);

  // 2. same email + password
  opts.say('entering the same email and password');
  await executeStep(ctx, EMAIL_STEP);
  await page.waitForTimeout(between(...opts.beforeClick));
  await executeStep(ctx, PASSWORD_STEP);

  // 3. the Log In button of that form
  const pw = await resolve(page, PASSWORD_STEP.selector!, ctx.timeoutMs);
  const form = pw.locator('xpath=ancestor::form[1]');
  let button: Locator | null = null;
  if (await form.count().catch(() => 0)) {
    button = await findClickable(page, LOGIN_TEXT, 1000, undefined, form);
    button ??= (await firstVisible(form.locator('button[type="submit"], input[type="submit"]')).catch(() => ({ hit: null }))).hit;
  }
  button ??= await findClickable(page, LOGIN_TEXT, 3000);
  if (!button) throw new Error('Could not find the "Log In" button');
  opts.say('clicking "Log In"');
  await humanClick(ctx, button, opts);

  // 4. the "Yes, I'm fit to …" prompt
  const fit = await findClickable(page, FIT_TEXT, Math.max(ctx.timeoutMs, 20000));
  if (!fit) throw new Error('Logged in, but the "Yes, I\'m fit to…" button did not show up');
  opts.say(`clicking "${((await fit.innerText().catch(() => '')) || 'Yes, I\'m fit…').trim().slice(0, 60)}"`);
  await humanClick(ctx, fit, opts);
}
