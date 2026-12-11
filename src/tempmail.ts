// Temp mail (test tab): disposable inboxes from mail.tm's free public API (no key needed).
// Docs: https://docs.mail.tm - accounts are real inboxes on mail.tm's domains; each one needs a token to read its mail.
// mail.tm allows about 8 requests a second per IP, so every call goes through one throttled queue and 429s are retried.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, tempMails } from './store';
import type { TempMailAccount } from './types';

const API = 'https://api.mail.tm';
const GAP_MS = 150; // between two requests to mail.tm

let chain: Promise<unknown> = Promise.resolve();
let last = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Opts = { method?: string; body?: unknown; token?: string };

/** One request to mail.tm (or a full URL: Guerrilla Mail), queued behind the others; retries "too many requests" and network hiccups. */
function call<T>(path: string, o: Opts = {}): Promise<T> {
  const site = path.startsWith('http') ? 'Guerrilla Mail' : 'mail.tm';
  const run = async (): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const wait = last + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let res: Response;
      try {
        res = await fetch(path.startsWith('http') ? path : API + path, {
          method: o.method ?? 'GET',
          headers: {
            Accept: 'application/json',
            ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}),
          },
          body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
          signal: AbortSignal.timeout(20000),
        });
      } catch (e) {
        if (attempt < 2) {
          await sleep(1000 * (attempt + 1));
          continue;
        }
        throw Object.assign(new Error(`Can't reach ${site}: ${(e as Error).message}`), { status: 502 });
      }
      if (res.status === 429 && attempt < 5) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      if (res.status === 204) return undefined as T;
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        /* not JSON */
      }
      if (!res.ok) {
        const msg = json?.detail || json?.['hydra:description'] || json?.message || text.slice(0, 200) || res.statusText;
        throw Object.assign(new Error(`${site}: ${msg}`), { status: res.status === 401 ? 401 : 502, upstream: res.status });
      }
      return json as T;
    }
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

/** a list answer: a plain array (Accept: application/json) or a hydra collection (ld+json) */
const members = <T>(j: any): T[] => (Array.isArray(j) ? j : (j?.['hydra:member'] ?? [])) as T[];

// ---------- domains ----------

/**
 * Guerrilla Mail (free, no key): one mailbox name gets the mail sent to that name at ANY of these domains.
 * Mail is kept about an hour - plenty for a verification code.
 */
export const GUERRILLA_DOMAINS = [
  'sharklasers.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamail.biz', 'guerrillamail.de',
  'guerrillamail.info', 'guerrillamailblock.com', 'grr.la', 'pokemail.net', 'spam4.me',
];
const GM = 'https://api.guerrillamail.com/ajax.php';
const isGuerrilla = (a: Pick<TempMailAccount, 'provider'>) => a.provider === 'guerrilla';

let domainCache: { at: number; list: string[] } | null = null;
async function mailTmDomains(): Promise<string[]> {
  if (domainCache && Date.now() - domainCache.at < 10 * 60_000) return domainCache.list;
  const list = members<{ domain: string; isActive: boolean }>(await call('/domains?page=1'))
    .filter((d) => d.isActive)
    .map((d) => d.domain);
  domainCache = { at: Date.now(), list };
  return list;
}

export interface DomainOption {
  domain: string;
  provider: 'mailtm' | 'guerrilla';
}
/** every domain a new inbox can get: mail.tm's (when reachable) first, then Guerrilla Mail's */
export async function domains(): Promise<DomainOption[]> {
  const tm = await mailTmDomains().catch(() => [] as string[]);
  return [...tm.map((domain) => ({ domain, provider: 'mailtm' as const })), ...GUERRILLA_DOMAINS.map((domain) => ({ domain, provider: 'guerrilla' as const }))];
}

// ---------- never the same address twice ----------

/**
 * Every address ever made here (also the ones deleted since), so a new inbox never gets an address that was
 * already in the system. Compared the way the mail services do: mail.tm ignores dots in the name, and a
 * Guerrilla Mail name is one mailbox on all of its domains.
 */
const HISTORY_FILE = path.join(DATA_DIR, 'tempmail-history.json');
const addressKey = (address: string, provider?: TempMailAccount['provider']) => {
  const [local = '', domain = ''] = address.trim().toLowerCase().split('@');
  return provider === 'guerrilla' || GUERRILLA_DOMAINS.includes(domain) ? `guerrilla:${local}` : `${local.replace(/\./g, '')}@${domain}`;
};
function history(): Set<string> {
  let saved: string[] = [];
  try {
    saved = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    /* none yet */
  }
  return new Set([...saved, ...tempMails.all().map((a) => addressKey(a.address, a.provider))]);
}
const remember = (address: string, provider?: TempMailAccount['provider']) => {
  const h = history();
  h.add(addressKey(address, provider));
  fs.writeFileSync(HISTORY_FILE, JSON.stringify([...h]));
};
/** true when this address (or one the mail service treats as the same) was made here before */
export const seenBefore = (address: string, provider?: TempMailAccount['provider']) => history().has(addressKey(address, provider));

// ---------- accounts ----------

const rand = (n: number, abc = 'abcdefghijklmnopqrstuvwxyz0123456789') => Array.from(crypto.randomBytes(n), (b) => abc[b % abc.length]).join('');
const newPassword = () => `${rand(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ')}${rand(6)}!${rand(2, '23456789')}`;

/** Keep a local part mail.tm accepts: lowercase letters, digits, dots, dashes, underscores. */
const cleanPrefix = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '').replace(/^[._-]+|[._-]+$/g, '').slice(0, 30);

async function login(address: string, password: string) {
  const t = await call<{ token: string; id: string }>('/token', { method: 'POST', body: { address, password } });
  return t.token;
}

/**
 * A new inbox. `domain`: one of domains(), or "random" for any of them; blank = the first one.
 * The address is always new: never one made here before (see history), and never one taken on the mail service.
 */
export async function createOne(opts: { domain?: string; prefix?: string; password?: string } = {}): Promise<TempMailAccount> {
  const list = await domains();
  const pick = opts.domain === 'random' ? list[crypto.randomInt(list.length)] : (list.find((d) => d.domain === opts.domain) ?? list[0]);
  if (pick.provider === 'guerrilla') return createGuerrilla(pick.domain, opts.prefix);
  const domain = pick.domain;
  const prefix = cleanPrefix(opts.prefix ?? '');
  const password = opts.password?.trim() || newPassword();
  for (let tries = 0; ; tries++) {
    const address = `${prefix}${rand(prefix ? 6 : 10)}@${domain}`; // mail.tm drops dots, so none is added
    if (seenBefore(address)) {
      if (tries < 20) continue;
      throw new Error('Could not find an address that was never used here - try another name start');
    }
    try {
      const acc = await call<{ id: string; address: string }>('/accounts', { method: 'POST', body: { address, password } });
      remember(acc.address);
      const token = await login(acc.address, password);
      return tempMails.upsert({ id: acc.id, provider: 'mailtm', address: acc.address, password, token, createdAt: new Date().toISOString() });
    } catch (e) {
      // 422 = address already taken (or rejected): try another random one
      if ((e as { upstream?: number }).upstream === 422 && tries < 5) continue;
      throw e;
    }
  }
}

// ---------- Guerrilla Mail ----------

const gm = <T = any>(params: Record<string, string>) => call<T>(`${GM}?${new URLSearchParams({ lang: 'en', ...params })}`);
const gmUser = (address: string) => address.split('@')[0].toLowerCase();
/** mail Guerrilla Mail itself puts in every new mailbox */
const isGmWelcome = (m: { mail_from?: string; mail_subject?: string }) => /guerrillamail\.com$/i.test(m.mail_from ?? '') && /^welcome/i.test(m.mail_subject ?? '');

/** open a session on this mailbox name; returns its token */
async function gmOpen(name: string, domain: string): Promise<{ token: string; address: string }> {
  // (no "site" setting: the mailbox gets its mail at every Guerrilla domain, and some domains refuse it)
  const s = await gm<{ sid_token: string }>({ f: 'get_email_address' });
  const r = await gm<{ sid_token?: string; email_addr?: string }>({ f: 'set_email_user', email_user: name, sid_token: s.sid_token });
  if (!r.email_addr || gmUser(r.email_addr) !== name) throw new Error(`Guerrilla Mail didn't accept the name "${name}"`);
  return { token: r.sid_token || s.sid_token, address: `${name}@${domain}` };
}

async function createGuerrilla(domain: string, prefix = ''): Promise<TempMailAccount> {
  const start = cleanPrefix(prefix).replace(/[^a-z0-9]/g, '');
  for (let tries = 0; tries < 6; tries++) {
    const name = `${start}${rand(start ? 8 : 12, 'abcdefghijklmnopqrstuvwxyz0123456789')}`;
    if (seenBefore(`${name}@${domain}`, 'guerrilla')) continue;
    const { token, address } = await gmOpen(name, domain);
    // a name somebody else used already has mail in it: never take it
    const got = await gm<{ list?: { mail_from?: string; mail_subject?: string }[] }>({ f: 'get_email_list', offset: '0', sid_token: token });
    if ((got.list ?? []).some((m) => !isGmWelcome(m))) continue;
    remember(address, 'guerrilla');
    const now = new Date().toISOString();
    return tempMails.upsert({ id: `gm-${name}`, provider: 'guerrilla', address, password: '', token, createdAt: now, sessionAt: now });
  }
  throw new Error('Could not find a new Guerrilla Mail name - try again');
}

/** a working session for a Guerrilla Mail inbox (they expire after some minutes without use) */
async function gmToken(a: TempMailAccount, fresh = false): Promise<string> {
  if (!fresh && a.token && Date.now() - Date.parse(a.sessionAt ?? a.createdAt) < 10 * 60_000) return a.token;
  const { token } = await gmOpen(gmUser(a.address), a.address.split('@')[1]);
  tempMails.upsert({ ...(tempMails.get(a.id) ?? a), token, sessionAt: new Date().toISOString() });
  return token;
}

/** a Guerrilla Mail call made as this inbox; a session that ran out (other mailbox / no list) is opened again once */
async function asGm<T extends { email?: string }>(a: TempMailAccount, params: Record<string, string>, ok: (j: T) => boolean): Promise<T> {
  let j = await gm<T>({ ...params, sid_token: await gmToken(a) });
  if (!ok(j) || (j.email && gmUser(j.email) !== gmUser(a.address))) j = await gm<T>({ ...params, sid_token: await gmToken(a, true) });
  tempMails.upsert({ ...(tempMails.get(a.id) ?? a), sessionAt: new Date().toISOString() });
  return j;
}

/** Make `count` inboxes one after another. Stops at the first hard error but keeps the ones already made. */
export async function createMany(count: number, opts: { domain?: string; prefix?: string; password?: string }) {
  const made: TempMailAccount[] = [];
  let error: string | undefined;
  for (let i = 0; i < count; i++) {
    try {
      made.push(await createOne(opts));
    } catch (e) {
      error = (e as Error).message;
      break;
    }
  }
  return { made, error };
}

const getAcc = (id: string) => {
  const a = tempMails.get(id);
  if (!a) throw Object.assign(new Error('That inbox is not in the list any more'), { status: 404 });
  return a;
};

/** A call made as this inbox; a token that expired is renewed once with the saved password. */
async function asAccount<T>(a: TempMailAccount, path: string, o: Opts = {}): Promise<T> {
  try {
    return await call<T>(path, { ...o, token: a.token });
  } catch (e) {
    if ((e as { upstream?: number }).upstream !== 401) throw e;
    const token = await login(a.address, a.password);
    tempMails.upsert({ ...a, token });
    return call<T>(path, { ...o, token });
  }
}

// ---------- messages ----------

export interface MailSummary {
  id: string;
  from: { address: string; name: string };
  subject: string;
  intro: string;
  seen: boolean;
  hasAttachments: boolean;
  createdAt: string;
}

type GmMail = { mail_id: string | number; mail_from: string; mail_subject: string; mail_excerpt: string; mail_read: string | number; att: string | number; mail_timestamp: string | number; mail_body?: string; content_type?: string };

export async function messages(id: string): Promise<MailSummary[]> {
  const a = getAcc(id);
  if (isGuerrilla(a)) {
    const j = await asGm<{ list?: GmMail[]; email?: string }>(a, { f: 'get_email_list', offset: '0' }, (x) => Array.isArray(x.list));
    const list: MailSummary[] = (j.list ?? [])
      .filter((m) => !isGmWelcome(m))
      .map((m) => ({
        id: String(m.mail_id),
        from: { address: m.mail_from, name: '' },
        subject: m.mail_subject,
        intro: m.mail_excerpt,
        seen: Number(m.mail_read) === 1,
        hasAttachments: Number(m.att) > 0,
        createdAt: new Date(Number(m.mail_timestamp) * 1000).toISOString(),
      }));
    tempMails.upsert({ ...getAcc(id), lastChecked: new Date().toISOString(), count: list.length, unseen: list.filter((m) => !m.seen).length });
    return list;
  }
  const list = members<MailSummary>(await asAccount(a, '/messages?page=1')).map((m) => ({
    id: m.id,
    from: m.from,
    subject: m.subject,
    intro: m.intro,
    seen: m.seen,
    hasAttachments: m.hasAttachments,
    createdAt: m.createdAt,
  }));
  tempMails.upsert({ ...getAcc(id), lastChecked: new Date().toISOString(), count: list.length, unseen: list.filter((m) => !m.seen).length });
  return list;
}

export async function message(id: string, msgId: string) {
  if (!/^[a-z0-9]+$/i.test(msgId)) throw Object.assign(new Error('Invalid message id'), { status: 400 });
  const a = getAcc(id);
  if (isGuerrilla(a)) {
    const g = await asGm<GmMail & { email?: string }>(a, { f: 'fetch_email', email_id: msgId }, (x) => !!x && x.mail_id !== undefined);
    if (!g || g.mail_id === undefined) throw Object.assign(new Error('That mail is gone (Guerrilla Mail keeps mail about an hour)'), { status: 404 });
    const body = String(g.mail_body ?? '');
    const isHtml = /html/i.test(g.content_type ?? '') || /<[a-z][^>]*>/i.test(body);
    const html = isHtml ? body : '';
    const text = isHtml ? body.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ') : body;
    return {
      id: String(g.mail_id),
      from: { address: g.mail_from, name: '' },
      to: [{ address: a.address, name: '' }],
      subject: g.mail_subject,
      createdAt: new Date(Number(g.mail_timestamp) * 1000).toISOString(),
      text,
      html,
      attachments: [] as { filename: string; size: number; contentType: string }[],
      codes: [...new Set([codeFromHtml(html), codeFromWords(g.mail_subject ?? '', text, html), ...findCodes(`${g.mail_subject ?? ''}\n${text}`)].filter((c): c is string => !!c))].slice(0, 5),
      links: findLinks(text, html),
    };
  }
  const m = await asAccount<any>(a, `/messages/${msgId}`);
  if (!m.seen) await asAccount(a, `/messages/${msgId}`, { method: 'PATCH', body: { seen: true } }).catch(() => {});
  const html = Array.isArray(m.html) ? m.html.join('') : String(m.html ?? '');
  const text = String(m.text ?? '');
  return {
    id: m.id,
    from: m.from,
    to: m.to,
    subject: m.subject,
    createdAt: m.createdAt,
    text,
    html,
    attachments: (m.attachments ?? []).map((x: any) => ({ filename: x.filename, size: x.size, contentType: x.contentType })),
    codes: [...new Set([codeFromHtml(html), codeFromWords(m.subject ?? '', text, html), ...findCodes(`${m.subject ?? ''}\n${text}`)].filter((c): c is string => !!c))].slice(0, 5),
    links: findLinks(text, html),
  };
}

/**
 * The code in the mail's own "code" element, e.g. <p class="otp-code" …>RWKXF6</p> (letters and digits).
 * null when the mail has no such element.
 */
export function codeFromHtml(html: string): string | null {
  const m = /<([a-z0-9]+)[^>]*\bclass\s*=\s*["'][^"']*\b(?:otp-code|otp|verification-code|code)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i.exec(html);
  if (!m) return null;
  const text = m[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, '').trim();
  return /^[A-Za-z0-9]{4,12}$/.test(text) ? text : null;
}

/**
 * The code when the mail lost its otp-code class (Guerrilla Mail strips classes): the element right after a
 * "Your verification code" label, else "Your code is MCCJUZ" in the subject or text. Capitals and digits only.
 */
export function codeFromWords(subject: string, text: string, html: string): string | null {
  const ok = (c: string | undefined) => (c && /^[A-Z0-9]{4,12}$/.test(c) && /[A-Z]{2}|\d/.test(c) ? c : null);
  const label = /code\s*:?\s*<\/([a-z0-9]+)>\s*(?:<br\s*\/?>\s*)*<([a-z0-9]+)\b[^>]*>\s*([A-Za-z0-9]{4,12})\s*<\/\2>/i.exec(html);
  const said = (s: string) => /\b(?:[Cc]ode|[Pp]asscode|OTP)\s*(?:is\b|:)\s*([A-Z0-9]{4,12})\b/.exec(s)?.[1];
  return ok(label?.[3]) ?? ok(said(subject)) ?? ok(said(text)) ?? ok(said(html.replace(/<[^>]+>/g, ' ')));
}

/** Likely verification codes: 4-8 digit numbers (not years / phone-number fragments when avoidable). */
export function findCodes(s: string) {
  const out = new Set<string>();
  for (const m of s.matchAll(/(?<![\d#+-])(\d{4,8})(?![\d-])/g)) if (!/^(19|20)\d\d$/.test(m[1])) out.add(m[1]);
  return [...out].slice(0, 5);
}

/** Links in the mail (verification / confirm links are usually among the first few). */
export function findLinks(text: string, html: string) {
  const out = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) if (/^https?:/i.test(m[1])) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) out.add(m[0]);
  return [...out].slice(0, 15);
}

/** Every inbox's count of messages, one after another (for "Check all"). */
export async function checkAll() {
  const res: { id: string; count?: number; unseen?: number; error?: string }[] = [];
  for (const a of tempMails.all()) {
    try {
      const list = await messages(a.id);
      res.push({ id: a.id, count: list.length, unseen: list.filter((m) => !m.seen).length });
    } catch (e) {
      res.push({ id: a.id, error: (e as Error).message });
    }
  }
  return res;
}

/** Remove from the list; with `remote`, also delete the inbox on mail.tm. */
export async function remove(id: string, remote: boolean) {
  const a = tempMails.get(id);
  if (!a) return;
  // (a Guerrilla Mail inbox has no account to delete: its mail runs out by itself)
  if (remote && !isGuerrilla(a)) await asAccount(a, `/accounts/${a.id}`, { method: 'DELETE' }).catch(() => {});
  remember(a.address, a.provider); // never made again
  tempMails.remove(id);
}

// ---------- used / free inboxes (runs take their email from here) ----------

/** the saved inbox with this address, if any */
export const findInbox = (email: string) => {
  const e = String(email ?? '').trim().toLowerCase();
  return e ? tempMails.all().find((a) => a.address.toLowerCase() === e) : undefined;
};

/** inboxes a running run holds right now (so two runs never share one) */
const claimed = new Set<string>();

/**
 * An unused inbox for a run: the oldest one that no successful run has used and no other run holds;
 * a new one is made on mail.tm only when every saved inbox is used or taken.
 */
export async function claimInbox(): Promise<TempMailAccount> {
  const free = tempMails
    .all()
    .filter((a) => !a.usedAt && !claimed.has(a.address.toLowerCase()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  const acc = free ?? (await createOne());
  claimed.add(acc.address.toLowerCase());
  return acc;
}

/** hold an address a run brings with it (test data / typed in), so a generated run doesn't pick it meanwhile */
export const holdInbox = (email: string) => void (findInbox(email) && claimed.add(email.trim().toLowerCase()));
export const isClaimed = (email: string) => claimed.has(String(email ?? '').trim().toLowerCase());
export const releaseInbox = (email: string) => void claimed.delete(String(email ?? '').trim().toLowerCase());

/** a run with this email succeeded: its inbox is used from now on. false when the email is no Temp mail inbox. */
export function markInboxUsed(email: string, usedBy: string): boolean {
  releaseInbox(email);
  const a = findInbox(email);
  if (!a) return false;
  tempMails.upsert({ ...a, usedAt: new Date().toISOString(), usedBy });
  return true;
}

/** "Mark unused" on the Temp mail tab */
export function setInboxUsed(id: string, used: boolean) {
  const a = getAcc(id);
  const { usedAt, usedBy, ...rest } = a;
  void usedAt, void usedBy;
  return tempMails.upsert(used ? { ...rest, usedAt: new Date().toISOString(), usedBy: 'marked by you' } : rest);
}

/** What the screen sees: no token. */
export const publicAccount = ({ token, ...a }: TempMailAccount) => a;
export const publicList = () => tempMails.all().map(publicAccount).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
