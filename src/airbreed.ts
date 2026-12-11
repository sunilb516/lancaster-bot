// Airbreed portal (app.airbreed.dog): sign in like the website does (NextAuth credentials) and read the
// "New & Updated Breeders" list - Lancaster Puppies breeders and their listings. See docs/airbreed-phone-desk-sync.md.
// Only the session cookies are kept (never the password), encrypted with Windows DPAPI for this Windows user.
import fs from 'node:fs';
import path from 'node:path';
import { dpapiRaw as dpapi } from './secret';
import { DATA_DIR } from './store';

const BASE = () => (process.env.AIRBREED_APP_URL || 'https://app.airbreed.dog').replace(/\/+$/, '');
const UA = 'LancasterHelper/0.1';
const SESSION_FILE = path.join(DATA_DIR, 'airbreed.bin');

export interface AirbreedUser {
  name?: string | null;
  email?: string | null;
  [k: string]: unknown;
}

const jar = new Map<string, string>(); // cookie name → value
let user: AirbreedUser | null = null;
let loaded: Promise<void> | null = null;

const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });

async function saveSession() {
  try {
    if (!user || !jar.size) return void fs.rmSync(SESSION_FILE, { force: true });
    const plain = Buffer.from(JSON.stringify({ cookies: [...jar], user })).toString('base64');
    fs.writeFileSync(SESSION_FILE, await dpapi('protect', plain));
  } catch {
    /* not kept between starts - signing in again is enough */
  }
}

/** the saved session (if any), checked against the portal once */
function ensureLoaded() {
  loaded ??= (async () => {
    try {
      const enc = fs.readFileSync(SESSION_FILE, 'utf8').trim();
      const data = JSON.parse(Buffer.from(await dpapi('unprotect', enc), 'base64').toString('utf8'));
      for (const [k, v] of data.cookies ?? []) jar.set(k, v);
      user = (await checkSession()) ?? null;
      if (!user) clear();
    } catch {
      /* none saved, or it can't be read on this PC */
    }
  })();
  return loaded;
}

function clear() {
  jar.clear();
  user = null;
  fs.rmSync(SESSION_FILE, { force: true });
}

// ---------- HTTP ----------

function keepCookies(res: Response) {
  const list = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const c of list) {
    const [pair, ...attrs] = c.split(';');
    const i = pair.indexOf('=');
    if (i < 1) continue;
    const name = pair.slice(0, i).trim();
    const value = pair.slice(i + 1).trim();
    const expired = attrs.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a) || (/^\s*expires\s*=/i.test(a) && Date.parse(a.split('=').slice(1).join('=')) < Date.now()));
    if (expired || !value) jar.delete(name);
    else jar.set(name, value);
  }
}

async function request(method: string, url: string, o: { form?: Record<string, string>; json?: unknown } = {}) {
  const headers: Record<string, string> = { 'User-Agent': UA, Accept: 'application/json' };
  if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  let body: string | undefined;
  if (o.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(o.form).toString();
  } else if (o.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(o.json);
  }
  let res: Response;
  try {
    res = await fetch(BASE() + url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(40000) });
  } catch (e) {
    throw bad(`Can't reach the Airbreed portal: ${(e as Error).message}`, 502);
  }
  keepCookies(res);
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text };
}

async function checkSession(): Promise<AirbreedUser | null> {
  const r = await request('GET', '/api/auth/session');
  return r.status === 200 && r.json?.user ? (r.json.user as AirbreedUser) : null;
}

// ---------- sign in / out ----------

export async function status() {
  await ensureLoaded();
  return { signedIn: !!user, user: user ? { name: user.name ?? null, email: user.email ?? null } : null, portal: BASE() };
}

export async function login(email: string, password: string) {
  if (!email.trim() || !password) throw bad('Enter your Airbreed email and password');
  jar.clear();
  user = null;
  const csrf = await request('GET', '/api/auth/csrf');
  const token = csrf.json?.csrfToken;
  if (!token) throw bad(`The Airbreed portal didn't answer the sign-in (${csrf.status})`, 502);
  await request('POST', '/api/auth/callback/credentials', {
    form: { csrfToken: token, email: email.trim(), password, callbackUrl: BASE() + '/', json: 'true' },
  });
  user = await checkSession();
  if (!user) {
    clear();
    throw bad('Wrong email or password', 401);
  }
  await saveSession();
  loaded = Promise.resolve();
  return status();
}

export async function logout() {
  await ensureLoaded();
  clear();
  loaded = Promise.resolve();
  return status();
}

// ---------- breeders ----------

export type Source = 'lancaster' | 'puppies' | 'all';

/** New & updated breeders (with their listings of that day) for one UTC day; Lancaster Puppies by default. */
export async function newBreeders(o: { date?: string; source?: Source } = {}) {
  await ensureLoaded();
  if (!user) throw bad('Sign in to Airbreed first', 401);
  const source: Source = o.source === 'puppies' || o.source === 'all' ? o.source : 'lancaster';
  if (o.date && !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw bad('Day must be YYYY-MM-DD');
  const q = new URLSearchParams({ source, ...(o.date ? { date: o.date } : {}) });
  const r = await request('GET', `/api/new-breeders?${q}`);
  if (r.status === 401) {
    clear();
    throw bad('Airbreed login expired - sign in again', 401);
  }
  if (r.status !== 200 || !r.json) throw bad(`Airbreed portal: ${r.json?.error ?? `error ${r.status}`}`, 502);
  void saveSession(); // a refreshed session token is kept
  return r.json;
}

// ---------- phone sync: a number read from the breeder's profile goes back to the portal ----------

export type PhoneSync = { result: 'saved' | 'already_had_phone'; phone_number: string | null };

/** POST /api/new-breeders/phone - the portal fills the breeder's phone only when it's still empty.
 *  Throws (with the portal's message) when it can't be saved. */
export async function savePhone(breederId: number, phone: string, profileUrl: string): Promise<PhoneSync> {
  await ensureLoaded();
  if (!user) throw bad('Sign in to Airbreed first', 401);
  const r = await request('POST', '/api/new-breeders/phone', { json: { breeder_id: breederId, phone, profile_url: profileUrl } });
  if (r.status === 401) {
    clear();
    throw bad('Airbreed login expired - sign in again', 401);
  }
  if (r.status !== 200 || !r.json?.result) throw bad(`Airbreed portal: ${r.json?.error ?? `error ${r.status}`}`, 502);
  void saveSession();
  return { result: r.json.result === 'saved' ? 'saved' : 'already_had_phone', phone_number: r.json.phone_number ?? null };
}

// ---------- one breeder's listings, in full (for the puppy hover card) ----------

export interface ListingDetail {
  source_id: string;
  title: string | null;
  sex: string | null;
  birthdate: string | null;
  vaccinated: boolean | null;
  health_guarantee: boolean | null;
  pedigree: boolean | null;
  pickup: boolean | null;
  delivery: boolean | null;
  views: number | null;
  likes: number | null;
  premium: boolean | null;
  photos: number | null;
  published_at: string | null;
}

const detailCache = new Map<string, { at: number; list: ListingDetail[] }>();

/** The breeder's active listings with their details (sex, birthdate, vaccinated...), from the portal's
 *  listings search (GET /api/breeds) by breeder name, keeping only that breeder's. Cached 10 minutes. */
export async function breederListings(breederId: number, name: string): Promise<ListingDetail[]> {
  await ensureLoaded();
  if (!user) throw bad('Sign in to Airbreed first', 401);
  if (!Number.isFinite(breederId) || !name.trim()) throw bad('Breeder id and name are needed');
  const key = `${breederId}`;
  const hit = detailCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list;
  const q = new URLSearchParams({ search: name.trim(), limit: '100', sortBy: 'published' });
  const r = await request('GET', `/api/breeds?${q}`);
  if (r.status === 401) {
    clear();
    throw bad('Airbreed login expired - sign in again', 401);
  }
  if (r.status !== 200 || !Array.isArray(r.json?.breeds)) throw bad(`Airbreed portal: ${r.json?.error ?? `error ${r.status}`}`, 502);
  const list: ListingDetail[] = r.json.breeds
    .filter((x: any) => x?.breeders?.id === breederId)
    .map((x: any) => ({
      source_id: String(x.source_id ?? ''),
      title: x.listing_title ?? null,
      sex: x.pet_sex ?? null,
      birthdate: x.birthdate ?? null,
      vaccinated: x.vaccinated ?? null,
      health_guarantee: x.health_guarantee ?? null,
      pedigree: x.pedigree ?? null,
      pickup: x.pickup_available ?? null,
      delivery: x.local_delivery_available ?? null,
      views: x.view_count ?? null,
      likes: x.like_count ?? null,
      premium: x.is_premium ?? null,
      photos: x.image_count ?? null,
      published_at: x.published_at ?? null,
    }));
  detailCache.set(key, { at: Date.now(), list });
  return list;
}
