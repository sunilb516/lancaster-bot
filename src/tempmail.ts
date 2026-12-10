// Temp mail (test tab): disposable inboxes from mail.tm's free public API (no key needed).
// Docs: https://docs.mail.tm - accounts are real inboxes on mail.tm's domains; each one needs a token to read its mail.
// mail.tm allows about 8 requests a second per IP, so every call goes through one throttled queue and 429s are retried.
import crypto from 'node:crypto';
import { tempMails } from './store';
import type { TempMailAccount } from './types';

const API = 'https://api.mail.tm';
const GAP_MS = 150; // between two requests to mail.tm

let chain: Promise<unknown> = Promise.resolve();
let last = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Opts = { method?: string; body?: unknown; token?: string };

/** One request to mail.tm, queued behind the others; retries "too many requests" and network hiccups. */
function call<T>(path: string, o: Opts = {}): Promise<T> {
  const run = async (): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const wait = last + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let res: Response;
      try {
        res = await fetch(API + path, {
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
        throw Object.assign(new Error(`Can't reach mail.tm: ${(e as Error).message}`), { status: 502 });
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
        throw Object.assign(new Error(`mail.tm: ${msg}`), { status: res.status === 401 ? 401 : 502, upstream: res.status });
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

let domainCache: { at: number; list: string[] } | null = null;
export async function domains(): Promise<string[]> {
  if (domainCache && Date.now() - domainCache.at < 10 * 60_000) return domainCache.list;
  const list = members<{ domain: string; isActive: boolean }>(await call('/domains?page=1'))
    .filter((d) => d.isActive)
    .map((d) => d.domain);
  if (!list.length) throw new Error('mail.tm has no active domains right now - try again later');
  domainCache = { at: Date.now(), list };
  return list;
}

// ---------- accounts ----------

const rand = (n: number, abc = 'abcdefghijklmnopqrstuvwxyz0123456789') => Array.from(crypto.randomBytes(n), (b) => abc[b % abc.length]).join('');
const newPassword = () => `${rand(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ')}${rand(6)}!${rand(2, '23456789')}`;

/** Keep a local part mail.tm accepts: lowercase letters, digits, dots, dashes, underscores. */
const cleanPrefix = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '').replace(/^[._-]+|[._-]+$/g, '').slice(0, 30);

async function login(address: string, password: string) {
  const t = await call<{ token: string; id: string }>('/token', { method: 'POST', body: { address, password } });
  return t.token;
}

export async function createOne(opts: { domain?: string; prefix?: string; password?: string } = {}): Promise<TempMailAccount> {
  const list = await domains();
  const domain = opts.domain && list.includes(opts.domain) ? opts.domain : list[0];
  const prefix = cleanPrefix(opts.prefix ?? '');
  const password = opts.password?.trim() || newPassword();
  for (let tries = 0; ; tries++) {
    const address = `${prefix}${rand(prefix ? 6 : 10)}@${domain}`; // mail.tm drops dots, so none is added
    try {
      const acc = await call<{ id: string; address: string }>('/accounts', { method: 'POST', body: { address, password } });
      const token = await login(acc.address, password);
      return tempMails.upsert({ id: acc.id, address: acc.address, password, token, createdAt: new Date().toISOString() });
    } catch (e) {
      // 422 = address already taken (or rejected): try another random one
      if ((e as { upstream?: number }).upstream === 422 && tries < 3) continue;
      throw e;
    }
  }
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

export async function messages(id: string): Promise<MailSummary[]> {
  const a = getAcc(id);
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
    codes: [...new Set([codeFromHtml(html), ...findCodes(`${m.subject ?? ''}\n${text}`)].filter((c): c is string => !!c))].slice(0, 5),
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

/** Likely verification codes: 4-8 digit numbers (not years / phone-number fragments when avoidable). */
function findCodes(s: string) {
  const out = new Set<string>();
  for (const m of s.matchAll(/(?<![\d#+-])(\d{4,8})(?![\d-])/g)) if (!/^(19|20)\d\d$/.test(m[1])) out.add(m[1]);
  return [...out].slice(0, 5);
}

/** Links in the mail (verification / confirm links are usually among the first few). */
function findLinks(text: string, html: string) {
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
  if (remote) await asAccount(a, `/accounts/${a.id}`, { method: 'DELETE' }).catch(() => {});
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
