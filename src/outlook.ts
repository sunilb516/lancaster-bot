// Outlook tab: your own Outlook.com / Hotmail accounts, read through Outlook on the web in a browser.
// Every account has its own saved browser profile (data/outlook-profiles/<id>). Signing in happens once in a
// visible window: the email and password are filled in for you, you finish anything else Microsoft asks (a code,
// a check). After that the app opens outlook.live.com with that profile in the background and reads the inbox and
// Junk folder off the page. The password is kept encrypted (DPAPI) for filling in the next sign-in.
// Note: this reads Outlook's web page, so a change Microsoft makes to that page can break it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { protect, unprotect } from './secret';
import { DATA_DIR, outlookAccounts } from './store';
import { codeFromHtml, codeFromWords, findCodes, findLinks, type MailSummary } from './tempmail';
import type { OutlookAccount } from './types';

const OWA = 'https://outlook.live.com/mail/0/';
const FOLDER_URL = { inbox: OWA, junk: `${OWA}junkemail` } as const;
type Folder = keyof typeof FOLDER_URL;
const SIGN_IN_URL = 'https://outlook.live.com/owa/?nlp=1';
const SIGN_IN_TIMEOUT_MS = 6 * 60_000;
const IDLE_CLOSE_MS = 4 * 60_000;
const MAX_OPEN = 3;
const PROFILES_DIR = path.join(DATA_DIR, 'outlook-profiles');

const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const profileDir = (id: string) => path.join(PROFILES_DIR, id.replace(/[^a-z0-9_-]/gi, ''));
const cookieFile = (id: string) => path.join(PROFILES_DIR, `${id.replace(/[^a-z0-9_-]/gi, '')}.cookies`);

// ---------- the sign-in cookies ----------
// Microsoft's sign-in cookies are often session cookies (gone when the browser closes, unless "Stay signed in?"
// was answered Yes), so the profile alone doesn't keep the sign-in. Every cookie of the account is saved here
// (encrypted) when the sign-in finishes and after each read, and put back whenever its browser opens again.

const cookieSavedAt = new Map<string, number>();
async function saveCookies(id: string, ctx: BrowserContext) {
  const cookies = await ctx.cookies().catch(() => []);
  if (!cookies.length) return;
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  fs.writeFileSync(cookieFile(id), await protect(JSON.stringify(cookies)));
  cookieSavedAt.set(id, Date.now());
}
async function restoreCookies(id: string, ctx: BrowserContext) {
  try {
    const cookies = JSON.parse(await unprotect(fs.readFileSync(cookieFile(id), 'utf8').trim()));
    if (Array.isArray(cookies) && cookies.length) await ctx.addCookies(cookies);
  } catch {
    /* none saved yet (signed in before this existed) or not readable on this PC */
  }
}

// ---------- passwords (encrypted on disk, kept in memory once read) ----------

const passwords = new Map<string, string>();
async function passwordOf(a: OutlookAccount): Promise<string> {
  if (passwords.has(a.id)) return passwords.get(a.id)!;
  let p = '';
  try {
    if (a.secret) p = JSON.parse(await unprotect(a.secret)).password ?? '';
  } catch {
    /* can't be read on this PC / Windows user: add the account again with its password */
  }
  passwords.set(a.id, p);
  return p;
}

// ---------- accounts ----------

// (taken off the queue but not "signing in" yet: still shown as waiting, so the screen keeps watching it)
export const publicAccount = ({ secret, ...a }: OutlookAccount) => ({ ...a, signingIn: signingIn === a.id, queued: queue.includes(a.id) || (starting === a.id && signingIn !== a.id) });
export const list = () => outlookAccounts.all().map(publicAccount).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const getAcc = (id: string) => {
  const a = outlookAccounts.get(id);
  if (!a) throw bad('That Outlook account is not in the list any more', 404);
  return a;
};
export const findAccount = (email: string) => {
  const e = String(email ?? '').trim().toLowerCase();
  return e ? outlookAccounts.all().find((a) => a.address.toLowerCase() === e) : undefined;
};
const patch = (id: string, p: Partial<OutlookAccount>) => {
  const a = outlookAccounts.get(id);
  return a ? outlookAccounts.upsert({ ...a, ...p }) : undefined;
};

/**
 * Lines of "email password" (also "email:password", "email,password", tab-separated, or an Excel copy).
 * An address that is already in the list gets the new password.
 */
export async function addMany(text: string) {
  const added: string[] = [];
  const updated: string[] = [];
  const skipped: string[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    // provider lists: "Account: name@hotmail.com:password" with "-----" lines in between
    const line = raw.trim().replace(/^(?:account|acc|login|email|mail|user(?:name)?)\s*[:=-]\s*(?=\S+@)/i, '');
    if (!line || /^email\b/i.test(line) || /^[-=_*#\s]+$/.test(line)) continue;
    const m = /^([^\s:,;|]+@[^\s:,;|]+)\s*[\s:,;|]\s*(.+)$/.exec(line);
    const email = (m?.[1] ?? line).trim();
    const password = (m?.[2] ?? '').trim();
    if (!EMAIL_RE.test(email) || !password) {
      skipped.push(line.length > 60 ? `${line.slice(0, 60)}…` : line);
      continue;
    }
    const have = findAccount(email);
    const base: OutlookAccount = have ?? { id: `ol-${crypto.randomBytes(6).toString('hex')}`, address: email.toLowerCase(), secret: '', status: 'new', createdAt: new Date().toISOString() };
    passwords.set(base.id, password);
    outlookAccounts.upsert({ ...base, secret: await protect(JSON.stringify({ password })) });
    (have ? updated : added).push(email);
  }
  return { added, updated, skipped };
}

export async function remove(id: string) {
  const a = getAcc(id);
  releaseInbox(a.address);
  await closeSession(id);
  outlookAccounts.remove(id);
  passwords.delete(id);
  fs.rmSync(profileDir(id), { recursive: true, force: true });
  fs.rmSync(cookieFile(id), { force: true });
}

/** the password, for "Copy password" */
export const password = async (id: string) => passwordOf(getAcc(id));

// ---------- the browser ----------

/** headless Edge / Chrome says "HeadlessChrome" in its user agent: the real one is used instead (found once) */
let fixedUa: string | undefined;

async function openProfile(id: string, headless: boolean): Promise<BrowserContext> {
  fs.mkdirSync(profileDir(id), { recursive: true });
  const base = {
    headless,
    locale: 'en-US',
    viewport: headless ? { width: 1366, height: 900 } : null,
    ignoreDefaultArgs: ['--enable-automation'],
    chromiumSandbox: true, // no "--no-sandbox" warning bar in the window
    args: ['--deny-permission-prompts', '--disable-notifications'],
  };
  let last: unknown;
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      let ctx = await chromium.launchPersistentContext(profileDir(id), { ...base, channel, ...(headless && fixedUa ? { userAgent: fixedUa } : {}) });
      if (headless && !fixedUa) {
        const ua = await (ctx.pages()[0] ?? (await ctx.newPage())).evaluate(() => navigator.userAgent).catch(() => '');
        if (/HeadlessChrome/.test(ua)) {
          fixedUa = ua.replace(/HeadlessChrome/g, 'Chrome');
          await ctx.close().catch(() => {});
          ctx = await chromium.launchPersistentContext(profileDir(id), { ...base, channel, userAgent: fixedUa });
        }
      }
      await ctx.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => undefined, configurable: true });
      });
      return ctx;
    } catch (e) {
      last = e;
      if (/ProcessSingleton|in use|lock/i.test((e as Error).message)) throw bad('This account\'s browser profile is open somewhere else - close that window and try again', 409);
      if (!/Executable doesn't exist|is not found|not found at|install/i.test((e as Error).message)) throw e;
    }
  }
  throw last;
}

/** an account's background browser: kept open while used, closed after a few idle minutes */
interface Session {
  ctx: BrowserContext;
  pages: Partial<Record<Folder, Page>>;
  lastUsed: number;
  /** what the last list showed (id → summary), to open a mail by its id */
  seen: Map<string, OutlookMail>;
}
const sessions = new Map<string, Session>();
const opening = new Map<string, Promise<Session>>();
/** one thing at a time per account (the same page is clicked) */
const chains = new Map<string, Promise<unknown>>();
function serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const p = (chains.get(id) ?? Promise.resolve()).then(fn, fn);
  chains.set(id, p.catch(() => {}));
  return p;
}

async function closeSession(id: string) {
  const s = sessions.get(id);
  sessions.delete(id);
  await s?.ctx.close().catch(() => {});
}
setInterval(() => {
  for (const [id, s] of sessions) if (Date.now() - s.lastUsed > IDLE_CLOSE_MS) void closeSession(id);
}, 30_000).unref();

async function session(id: string): Promise<Session> {
  const have = sessions.get(id);
  if (have) return (have.lastUsed = Date.now()), have;
  if (signingIn === id) throw bad('This account is signing in right now - finish that window first', 409);
  let p = opening.get(id);
  if (!p) {
    p = (async () => {
      // not too many browsers at once: the one used longest ago goes
      if (sessions.size >= MAX_OPEN) {
        const oldest = [...sessions.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
        if (oldest) await closeSession(oldest[0]);
      }
      const ctx = await openProfile(id, true);
      await restoreCookies(id, ctx);
      const s: Session = { ctx, pages: {}, lastUsed: Date.now(), seen: new Map() };
      sessions.set(id, s);
      ctx.on('close', () => sessions.get(id) === s && sessions.delete(id));
      return s;
    })().finally(() => opening.delete(id));
    opening.set(id, p);
  }
  return p;
}

/** Outlook's pop-ups ("Try the new…", notifications, offers) sit over the page and catch clicks: close them */
async function dismissDialogs(p: Page) {
  for (let i = 0; i < 3; i++) {
    const dlg = p.locator('[role="alertdialog"]:visible, [role="dialog"][aria-modal="true"]:visible').first();
    if (!(await dlg.isVisible().catch(() => false))) return;
    const close = dlg.getByRole('button', { name: /^(close|dismiss|not now|no thanks|maybe later|got it|ok|cancel|skip|skip for now)$/i }).first();
    if (await close.isVisible().catch(() => false)) await close.click({ timeout: 3000 }).catch(() => {});
    else await p.keyboard.press('Escape').catch(() => {});
    await sleep(400);
  }
}

const onSignInPage = (url: string) => /login\.(live|microsoftonline)\.com|account\.live\.com|signup\.live\.com|\/owa\/\?nlp|microsoft\.com\/.*outlook/i.test(url);

/** the folder's page, open on Outlook on the web (opened and loaded the first time) */
async function folderPage(id: string, s: Session, folder: Folder): Promise<Page> {
  let p = s.pages[folder];
  if (p && !p.isClosed()) return p;
  p = s.ctx.pages().find((x) => !Object.values(s.pages).includes(x) && x.url() === 'about:blank') ?? (await s.ctx.newPage());
  s.pages[folder] = p;
  await p.goto(FOLDER_URL[folder], { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {});
  // the message list, the empty-folder note, or Microsoft's sign-in (the saved sign-in ran out)
  const end = Date.now() + 40_000;
  for (;;) {
    if (onSignInPage(p.url()) || (await p.locator('input[type=email], input[type=password]').first().isVisible().catch(() => false))) {
      patch(id, { status: 'error', error: 'The saved sign-in ran out: press "Sign in" again' });
      await closeSession(id);
      throw bad(`${getAcc(id).address} needs signing in again (Outlook tab)`, 409);
    }
    if (await p.locator('div[role="option"], [role="listbox"], [aria-label="Message list" i]').first().isVisible().catch(() => false)) {
      // Microsoft renews its cookies now and then: keep the newest
      if (Date.now() - (cookieSavedAt.get(id) ?? 0) > 5 * 60_000) await saveCookies(id, s.ctx).catch(() => {});
      break;
    }
    if (/nothing in|folder is empty|all done|no items|nothing here|inbox is empty/i.test(await p.locator('[role="main"]').first().innerText({ timeout: 500 }).catch(() => ''))) break;
    if (Date.now() > end) throw bad('Outlook on the web did not load the mail list (slow connection, or Microsoft changed the page)', 502);
    await sleep(500);
  }
  return p;
}

// ---------- reading the page ----------

type Row = { convid: string; label: string; lines: string[]; fromAddr: string; time: string; unread: boolean };

/** a date from Outlook's list: "Thu 12/11/2026 10:42 AM", "12/11/2026", "Mon 3:12 PM", "10:42 AM" */
export function owaTime(s: string, now = new Date()): string {
  const t = String(s ?? '').trim();
  const full = Date.parse(t.replace(/^[A-Za-z]{3,9},?\s+/, ''));
  if (!Number.isNaN(full) && /\d{4}/.test(t)) return new Date(full).toISOString();
  const hm = /(\d{1,2}):(\d{2})\s*([AP]M)?/i.exec(t);
  const day = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/i.exec(t);
  const d = new Date(now);
  if (day) {
    const want = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(day[1].toLowerCase());
    const back = (d.getDay() - want + 7) % 7 || (hm ? 0 : 7);
    d.setDate(d.getDate() - back);
  } else if (/yesterday/i.test(t)) d.setDate(d.getDate() - 1);
  if (hm) {
    let h = Number(hm[1]) % 12;
    if (hm[3] ? /pm/i.test(hm[3]) : Number(hm[1]) >= 12) h += 12;
    d.setHours(hm[3] ? h : Number(hm[1]), Number(hm[2]), 0, 0);
    if (d.getTime() > now.getTime() + 60_000) d.setDate(d.getDate() - 7); // "Mon 3:12 PM" from last week
  } else d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

const readRows = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll('div[role="option"]')].slice(0, 40).map((el) => {
      const label = el.getAttribute('aria-label') || '';
      const lines = ((el as HTMLElement).innerText || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const fromEl = el.querySelector('[title*="@"]');
      const timeEl = [...el.querySelectorAll('[title]')].find((t) => /\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}:\d{2}/.test(t.getAttribute('title') || ''));
      return {
        convid: el.getAttribute('data-convid') || el.getAttribute('data-item-id') || el.id || '',
        label,
        lines,
        fromAddr: fromEl?.getAttribute('title') || '',
        time: timeEl?.getAttribute('title') || lines.find((l) => /^(\w{3} )?\d{1,2}:\d{2}(\s*[AP]M)?$|^\d{1,2}\/\d{1,2}\/\d{2,4}$|^\d{4}-\d{1,2}-\d{1,2}$|^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) /i.test(l)) || '',
        unread: /^unread\b|\bunread\b/i.test(label) || !!el.querySelector('[aria-label*="Mark as read" i]'),
      };
    }),
  ) as Promise<Row[]>;

export type OutlookMail = MailSummary & { junk?: boolean; /** what tells this mail apart in the list (its id and the time Outlook shows) */ stamp: string };

function toSummary(r: Row, i: number, folder: Folder, key: string): OutlookMail {
  const isTime = (l: string) => /^(\w{3,9},? )?(\d{4}-\d{1,2}-\d{1,2} ?|\d{1,2}\/\d{1,2}\/\d{2,4} ?)?(\d{1,2}:\d{2}(\s*[AP]M)?)?$/i.test(l) || /^yesterday/i.test(l);
  const text = r.lines.filter((l) => !isTime(l) && !/^(unread|flagged|pinned|has attachments?)$/i.test(l));
  const [fromName = '', subject = '', ...rest] = text;
  return {
    id: `${folder}~${key}`,
    stamp: `${folder}~${r.convid}|${r.time}|${r.lines.slice(0, 2).join('|')}`,
    from: { address: r.fromAddr, name: fromName },
    subject,
    intro: rest.join(' ').slice(0, 300),
    seen: !r.unread,
    hasAttachments: /attachment/i.test(r.label),
    createdAt: owaTime(r.time),
    ...(folder === 'junk' ? { junk: true } : {}),
  };
}

async function listFolder(id: string, s: Session, folder: Folder) {
  const p = await folderPage(id, s, folder);
  const rows = await readRows(p).catch(() => [] as Row[]);
  // a row is opened by its conversation id; rows that share one (or have none) by their place in the list
  const count = new Map<string, number>();
  for (const r of rows) count.set(r.convid, (count.get(r.convid) ?? 0) + 1);
  return rows.map((r, i) => toSummary(r, i, folder, r.convid && count.get(r.convid) === 1 ? r.convid : `#${i}`));
}

/** the newest mail of the inbox and of Junk (verification mails often land there) */
export function messages(id: string): Promise<OutlookMail[]> {
  return serial(id, async () => {
    const a = getAcc(id);
    if (a.status !== 'ready') throw bad(`${a.address} isn't signed in yet: press "Sign in" on the Outlook tab`, 409);
    const s = await session(id);
    const inbox = await listFolder(id, s, 'inbox');
    const junk = await listFolder(id, s, 'junk').catch(() => []);
    const out = [...inbox, ...junk].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    s.seen = new Map(out.map((m) => [m.id, m]));
    s.lastUsed = Date.now();
    patch(id, { lastChecked: new Date().toISOString(), count: out.length, unseen: out.filter((m) => !m.seen).length });
    return out;
  });
}

/** one mail in full: opened in the reading pane (Outlook marks it read) */
export function message(id: string, msgId: string) {
  return serial(id, async () => {
    const [folder, key] = String(msgId).split('~') as [Folder, string];
    if (!(folder in FOLDER_URL) || !key) throw bad('Invalid message id');
    const s = await session(id);
    const p = await folderPage(id, s, folder);
    const item = key.startsWith('#')
      ? p.locator('div[role="option"]').nth(Number(key.slice(1)))
      : p.locator(`div[role="option"][data-convid="${key.replace(/["\\]/g, '')}"], div[role="option"][data-item-id="${key.replace(/["\\]/g, '')}"]`).first();
    if (!(await item.isVisible().catch(() => false))) throw bad('That mail is not in the list any more - refresh', 404);
    await dismissDialogs(p);
    // a pop-up that is still in the way: the row's own click (what Outlook listens to) instead of the mouse
    await item.click({ timeout: 6000 }).catch(() => item.evaluate((el) => (el as HTMLElement).click()));
    const body = p.locator('[aria-label="Message body"], [role="document"]').first();
    await body.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {
      throw bad('The mail did not open in Outlook on the web - try again', 502);
    });
    await sleep(300);
    const html = await body.innerHTML().catch(() => '');
    const text = await body.innerText().catch(() => '');
    const heading = await p.locator('[role="main"] [role="heading"]').first().innerText({ timeout: 1000 }).catch(() => '');
    s.lastUsed = Date.now();
    const sum = s.seen.get(msgId);
    if (sum) sum.seen = true;
    const subject = sum?.subject || heading;
    return {
      id: msgId,
      from: sum?.from ?? { address: '', name: '' },
      to: [{ address: getAcc(id).address, name: '' }],
      subject,
      createdAt: sum?.createdAt ?? new Date().toISOString(),
      text,
      html,
      attachments: [] as { filename: string; size: number; contentType: string }[],
      codes: [...new Set([codeFromHtml(html), codeFromWords(subject, text, html), ...findCodes(`${subject}\n${text}`)].filter((c): c is string => !!c))].slice(0, 5),
      links: findLinks(text, html),
    };
  });
}

/** "Check all": every signed-in account's mail count, one after another */
export async function checkAll() {
  const res: { id: string; count?: number; unseen?: number; error?: string }[] = [];
  for (const a of outlookAccounts.all()) {
    if (a.status !== 'ready') continue;
    try {
      const l = await messages(a.id);
      res.push({ id: a.id, count: l.length, unseen: l.filter((m) => !m.seen).length });
    } catch (e) {
      res.push({ id: a.id, error: (e as Error).message });
    }
  }
  return res;
}

// ---------- "which mail is new": no clock needed ----------
// Outlook shows times in the account's own time zone (often not this PC's), so a mail's time can't be compared with
// the moment the code was asked for. Instead the mail already in the account when a run takes it is noted
// (baseline): any mail that isn't in that list is new.

const baselines = new Map<string, { at: number; stamps: Set<string> | null; ready: Promise<void> }>();

/** note the mail in the account now (a run just took it); also opens its Outlook in the background early */
export function takeBaseline(id: string) {
  const b: { at: number; stamps: Set<string> | null; ready: Promise<void> } = { at: Date.now(), stamps: null, ready: Promise.resolve() };
  b.ready = messages(id)
    .then((l) => {
      b.stamps = new Set(l.map((m) => m.stamp));
      b.at = Date.now();
    })
    .catch(() => {});
  baselines.set(id, b);
}

/**
 * The mail that came after the code was asked for (at `since`), newest first. With a baseline taken before that:
 * everything not in it. Without one (or one that finished only after the code was asked for): unread mail of the
 * last 14 hours by Outlook's clock, which is as far as time zones can be apart.
 */
export async function newMail(id: string, since: number): Promise<OutlookMail[]> {
  const b = baselines.get(id);
  if (b) await b.ready;
  const list = await messages(id);
  if (b?.stamps && b.at <= since) return list.filter((m) => !b.stamps!.has(m.stamp));
  return list.filter((m) => !m.seen && Date.parse(m.createdAt) >= since - 14 * 3600_000);
}

// ---------- signing in (a visible window, once per account) ----------

let signingIn: string | null = null;
let cancelSignIn: (() => void) | null = null;
export const signingInId = () => signingIn;

/** Fill in Microsoft's sign-in pages as far as they go on their own; the rest is up to you in the window. */
async function autoFill(page: Page, email: string, pass: string, st: { pwTries: number; skips: number; note: (s: string) => void }) {
  // "Help protect your account" (add a recovery email / phone) and other optional security nags: the sign-in is
  // already done there, so go straight to the mailbox instead (nothing is added to the account)
  if (/account\.live\.com\/(interrupt\/(?!.*tou)|proofs\/)/i.test(page.url()) && !/account\.live\.com\/tou/i.test(page.url())) {
    if (st.skips < 3) {
      st.skips++;
      await page.goto(OWA, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {});
      await sleep(2500);
      return;
    }
    return st.note('Microsoft keeps asking to protect the account - answer it in the window (or open outlook.live.com/mail there)');
  }
  const visible = async (sel: string) => {
    const l = page.locator(sel).first();
    return (await l.isVisible().catch(() => false)) ? l : null;
  };
  const emailBox = await visible('input[type=email]:not([disabled]), input[name=loginfmt]:not([disabled])');
  if (emailBox && !(await emailBox.inputValue().catch(() => 'x'))) {
    await emailBox.fill(email);
    await emailBox.press('Enter');
    return;
  }
  const pwBox = await visible('input[type=password]:not([disabled])');
  if (pwBox) {
    if (await pwBox.inputValue().catch(() => 'x')) return;
    if (!pass) return st.note('No saved password - type it in the window');
    if (st.pwTries >= 2) return st.note('Microsoft didn\'t take the saved password - type it in the window (and add the account again with the right one)');
    st.pwTries++;
    await pwBox.fill(pass);
    await pwBox.press('Enter');
    return;
  }
  // Microsoft's account notices after the password ("We're updating our terms" → Next → Accept, and the like):
  // account.live.com pages that only need a click forward
  if (/account\.live\.com\/(tou|privacynotice)/i.test(page.url()) || /We're updating our terms|Microsoft Services Agreement/i.test(await page.locator('body').innerText({ timeout: 500 }).catch(() => ''))) {
    for (const name of [/^Next$/i, /^Accept$/i, /^Continue$/i, /^OK$/i, /^Got it$/i]) {
      const el = page.getByRole('button', { name }).first();
      if (await el.isVisible().catch(() => false)) {
        await el.click().catch(() => {});
        return;
      }
    }
  }
  // "Sign in" on Outlook's start page, "Use your password" instead of a code, "Stay signed in?" → Yes (keeps
  // the sign-in in the profile), and the nags after it
  for (const name of [/^Sign in$/i, /^Use your password$/i, /^Yes$/i, /^Skip for now$/i, /^Not now$/i, /^Maybe later$/i, /^No thanks$/i]) {
    const el = page.getByRole('button', { name }).or(page.getByRole('link', { name })).first();
    if (await el.isVisible().catch(() => false)) {
      if (String(name) === String(/^Sign in$/i) && !/outlook\.live\.com|microsoft\.com/i.test(page.url())) continue;
      await el.click().catch(() => {});
      return;
    }
  }
}

/** the window shows the mailbox: signed in */
const atMailbox = (url: string) => /^https:\/\/outlook\.live\.com\/mail\//i.test(url);
/** the window shows the mailbox: its address, and the mail list / folders / "New mail" (or 6 s on that address) */
async function inMailbox(page: Page, since: Map<Page, number>) {
  if (!atMailbox(page.url())) return since.delete(page), false;
  if (!since.has(page)) since.set(page, Date.now());
  const shown = await page
    .locator('div[role="option"], [role="listbox"], [role="tree"], [aria-label="Message list" i], button[aria-label*="New mail" i], button:has-text("New mail")')
    .first()
    .isVisible()
    .catch(() => false);
  return shown || Date.now() - since.get(page)! > 6000;
}

/**
 * Sign one account in: a visible window with its own profile opens Outlook's sign-in, fills in the email and
 * password, and waits (up to 6 minutes) while you finish whatever else Microsoft asks. One sign-in at a time.
 */
export async function signIn(id: string) {
  if (signingIn) throw bad('Another account is signing in right now - finish that window first');
  const a = getAcc(id);
  const pass = await passwordOf(a);
  signingIn = id;
  patch(id, { status: 'signing-in', error: undefined });
  const fail = (msg: string) => {
    patch(id, { status: 'error', error: msg });
    return bad(msg);
  };
  let ctx: BrowserContext | null = null;
  try {
    await serial(id, () => closeSession(id)); // the profile can be open in one browser only
    ctx = await openProfile(id, false);
    await restoreCookies(id, ctx);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    let closed = false;
    let cancelled = false;
    let sawMailbox = false; // the window got to the mailbox at some point (closed right after: still signed in)
    const since = new Map<Page, number>();
    ctx.on('close', () => void (closed = true));
    cancelSignIn = () => void (cancelled = true);
    await page.goto(OWA, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {});
    await sleep(2500);
    if (!atMailbox(page.url())) await page.goto(SIGN_IN_URL, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {});
    const st = { pwTries: 0, skips: 0, note: (m: string) => void patch(id, { error: m }) };
    const until = Date.now() + SIGN_IN_TIMEOUT_MS;
    // every tab of the window counts (Microsoft may open the mailbox in another one)
    for (;;) {
      const open = ctx.pages().filter((p) => !p.isClosed());
      if (open.some((p) => atMailbox(p.url()))) {
        sawMailbox = true;
        // the window may still be closed by hand right after
        if (Date.now() - (cookieSavedAt.get(id) ?? 0) > 3000) await saveCookies(id, ctx).catch(() => {});
      }
      let done = false;
      for (const p of open) if (await inMailbox(p, since)) done = true;
      if (done) break;
      if (!open.length || closed) {
        if (sawMailbox) break;
        throw fail('The sign-in window was closed before the mailbox opened');
      }
      if (cancelled) throw fail('Sign-in cancelled');
      if (Date.now() > until) throw fail('Sign-in took too long (6 minutes) - try again');
      await autoFill(open.at(-1)!, a.address, pass, st).catch(() => {});
      await sleep(900);
    }
    await sleep(2500); // let Outlook finish signing in (it sets more cookies)
    await saveCookies(id, ctx).catch(() => {});
    if (!fs.existsSync(cookieFile(id))) throw fail('The sign-in could not be saved - leave the window open until it closes by itself, then try again');
    return publicAccount(patch(id, { status: 'ready', error: undefined, signedInAt: new Date().toISOString() })!);
  } catch (e) {
    const cur = outlookAccounts.get(id);
    if (cur?.status === 'signing-in') patch(id, { status: 'error', error: (e as Error).message });
    throw e;
  } finally {
    signingIn = null;
    cancelSignIn = null;
    await ctx?.close().catch(() => {});
  }
}

/** sign-ins waiting their turn ("Sign in all"): one window after another */
let queue: string[] = [];
let pumping = false;
let starting: string | null = null; // the account the queue just handed to signIn()
export function startSignIn(ids: string[]) {
  for (const id of ids) if (outlookAccounts.get(id) && id !== signingIn && !queue.includes(id)) queue.push(id);
  if (!pumping) void pump();
  return { queued: queue.length + (signingIn ? 1 : 0) };
}
async function pump() {
  pumping = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      if (!outlookAccounts.get(id)) continue;
      starting = id;
      await signIn(id)
        .catch(() => {}) // the error is saved on the account
        .finally(() => void (starting = null));
    }
  } finally {
    pumping = false;
  }
}
/** stop the sign-in going on and the ones waiting */
export function cancelAll() {
  queue = [];
  cancelSignIn?.();
}

// ---------- used / free accounts (runs take their email from here) ----------

const claimed = new Set<string>();

/** an unused, signed-in account for a run: the oldest one no successful run used and no other run holds */
export function claimInbox(): OutlookAccount {
  const free = outlookAccounts
    .all()
    .filter((a) => a.status === 'ready' && !a.usedAt && !claimed.has(a.address.toLowerCase()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!free) throw new Error('No unused, signed-in Outlook account left - add or sign in more on the Outlook tab');
  claimed.add(free.address.toLowerCase());
  return free;
}
export const holdInbox = (email: string) => void (findAccount(email) && claimed.add(email.trim().toLowerCase()));
export const isClaimed = (email: string) => claimed.has(String(email ?? '').trim().toLowerCase());
export const releaseInbox = (email: string) => void claimed.delete(String(email ?? '').trim().toLowerCase());

export function markInboxUsed(email: string, usedBy: string): boolean {
  releaseInbox(email);
  const a = findAccount(email);
  if (!a) return false;
  outlookAccounts.upsert({ ...a, usedAt: new Date().toISOString(), usedBy });
  return true;
}

export function setInboxUsed(id: string, used: boolean) {
  const { usedAt, usedBy, ...rest } = getAcc(id);
  void usedAt, void usedBy;
  return publicAccount(outlookAccounts.upsert(used ? { ...rest, usedAt: new Date().toISOString(), usedBy: 'marked by you' } : rest));
}
