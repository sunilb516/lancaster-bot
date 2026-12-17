import crypto from 'node:crypto';
import { request, type BrowserContext } from 'playwright';
import { proxyStore } from './store';
import type { ProxySettings } from './types';

/** Proxy in the shape Playwright expects. */
export interface PwProxy {
  server: string;
  username?: string;
  password?: string;
}

export interface PickedProxy {
  proxy: PwProxy;
  index: number;
  label: string;
}

export interface ExitInfo {
  ip: string;
  country: string;
  city?: string;
  region?: string;
  org?: string;
  timezone?: string; // e.g. America/Toronto - the run's clock is set to it
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * Accepts the common provider export formats:
 *   host:port
 *   host:port:user:pass
 *   user:pass@host:port
 *   http://user:pass@host:port   (also https:// socks5://)
 * Lines starting with # are ignored.
 */
export function parseProxyLine(line: string, defaultProtocol: string): PwProxy | null {
  let s = line.trim();
  if (!s || s.startsWith('#')) return null;
  let proto = defaultProtocol;
  const scheme = s.match(/^([a-z0-9]+):\/\//i);
  if (scheme) {
    proto = scheme[1].toLowerCase();
    s = s.slice(scheme[0].length);
  }
  s = s.replace(/\/+$/, '');
  let user: string | undefined;
  let pass: string | undefined;
  let hostport: string;
  const at = s.lastIndexOf('@');
  if (at >= 0) {
    const cred = s.slice(0, at);
    hostport = s.slice(at + 1);
    const c = cred.indexOf(':');
    user = c >= 0 ? cred.slice(0, c) : cred;
    pass = c >= 0 ? cred.slice(c + 1) : undefined;
  } else {
    const parts = s.split(':');
    if (parts.length < 2) return null;
    hostport = `${parts[0]}:${parts[1]}`;
    if (parts.length >= 3) {
      user = parts[2];
      pass = parts.slice(3).join(':') || undefined;
    }
  }
  if (!/^[^:\s/]+:\d{1,5}$/.test(hostport)) return null;
  return {
    server: `${proto}://${hostport}`,
    username: user ? decode(user) : undefined,
    password: pass ? decode(pass) : undefined,
  };
}

export function parseProxyList(s: Pick<ProxySettings, 'list' | 'protocol'>) {
  const ok: PwProxy[] = [];
  const bad: string[] = [];
  for (const line of s.list.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const p = parseProxyLine(line, s.protocol);
    if (p) ok.push(p);
    else bad.push(line.trim());
  }
  return { ok, bad };
}

/**
 * The sticky-session id in a proxy's username or password:
 *   IPRoyal  password  …_country-ca_city-brampton_session-BAxxxHIx_lifetime-24h
 *   hproxy   username  USER-country-ca-session-a1b2c3d4
 */
const SESSION_RE = /([-_]session[-_])([A-Za-z0-9]+)/i;
const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** A new random id shaped like the old one (same length; digits+letters, or hex/lowercase when the old one was). */
function freshId(old: string) {
  const chars = /^[0-9a-f]+$/.test(old) ? '0123456789abcdef' : /^[0-9a-z]+$/.test(old) ? ALNUM.slice(0, 26) + '0123456789' : ALNUM;
  return Array.from({ length: Math.max(old.length, 8) }, () => chars[crypto.randomInt(chars.length)]).join('');
}

/**
 * Give the proxy a brand-new session id so sticky-session gateways hand out a new IP:
 *  - {session} anywhere is replaced, or
 *  - with freshSession on, an existing "_session-XXXX" / "-session-XXXX" in the username or password is swapped
 *    (IPRoyal sticky lines carry it in the password, hproxy "Keep the IP" lines in the username).
 */
export function withSession(p: PwProxy, freshSession = true): PwProxy {
  const sid = freshId('aaaaaaaa');
  const r = (v?: string) => v?.split('{session}').join(sid);
  const templated = [p.server, p.username, p.password].some((v) => v?.includes('{session}'));
  const swap = (v?: string) => (freshSession && !templated && v ? v.replace(SESSION_RE, (_m, pre: string, id: string) => pre + freshId(id)) : v);
  return { server: r(p.server)!, username: swap(r(p.username)), password: swap(r(p.password)) };
}

/** True when a proxy line has no session id → the provider rotates the IP on every request. */
export const isPerRequestRotation = (p: PwProxy) =>
  !!p.username && ![p.username, p.password].some((v) => v && (SESSION_RE.test(v) || v.includes('{session}')));

/** Exit IPs of the latest runs: a new run never gets the same IP as the run just before it (or one still running). */
const recentIps: string[] = [];
export const recentExitIps = {
  has: (ip: string) => recentIps.includes(ip),
  remember(ip: string, keep: number) {
    const i = recentIps.indexOf(ip);
    if (i >= 0) recentIps.splice(i, 1);
    recentIps.push(ip);
    while (recentIps.length > Math.max(1, keep)) recentIps.shift();
  },
};

/** server (username) - plus the session id when it sits in the password (IPRoyal), never the password itself */
export const describeProxy = (p: PwProxy) => {
  const sid = !p.username?.match(SESSION_RE) && p.password?.match(SESSION_RE)?.[2];
  return `${p.server}${p.username ? ` (${p.username})` : ''}${sid ? ` · session ${sid}` : ''}`;
};

let lastRandom = -1;

/** Next proxy for a run. Round-robin position survives restarts, so every run gets the next one in the list. */
export function pickProxy(settings: ProxySettings): PickedProxy {
  const list = parseProxyList(settings).ok;
  if (!list.length) throw new Error('Proxy mode is on but no valid proxies are configured (Proxy tab)');
  let index: number;
  if (settings.rotation === 'random') {
    do index = crypto.randomInt(list.length);
    while (list.length > 1 && index === lastRandom);
    lastRandom = index;
  } else {
    const c = proxyStore.cursor();
    index = c % list.length;
    proxyStore.setCursor(c + 1);
  }
  const proxy = withSession(list[index], settings.freshSession);
  return { proxy, index, label: `#${index + 1} ${describeProxy(proxy)}` };
}

/** Call the provider's "change IP" link (if configured), then wait for the new IP to come up. */
export async function hitRotateUrl(settings: ProxySettings): Promise<string | null> {
  const url = settings.rotateUrl.trim();
  if (!url) return null;
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const body = (await r.text()).replace(/\s+/g, ' ').slice(0, 160);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${body}`);
  if (settings.rotateWaitMs > 0) await new Promise((res) => setTimeout(res, settings.rotateWaitMs));
  return body;
}

// ---------- save proxy data ----------

const HEAVY_TYPES = new Set(['image', 'media', 'font']);
// CAPTCHA / bot-check providers need their images - never block these
const NEVER_BLOCK = /(^|\.)(recaptcha\.net|hcaptcha\.com|arkoselabs\.com|funcaptcha\.com|geetest\.com)$|^challenges\.cloudflare\.com$/i;
const NEVER_BLOCK_PATH = /^(www\.)?(google|gstatic)\.com$/i; // only their /recaptcha/ paths

export function isBlockable(resourceType: string, url: string) {
  if (!HEAVY_TYPES.has(resourceType)) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return false; // already in memory, costs no data
  if (NEVER_BLOCK.test(u.hostname)) return false;
  if (NEVER_BLOCK_PATH.test(u.hostname) && u.pathname.includes('/recaptcha')) return false;
  return true;
}

/**
 * Side services a sign-up doesn't need - ads, tracking, analytics, surveys, chat widgets, payment widgets,
 * "Sign in with Google" - each page pulls megabytes from them through the paid proxy. Never blocked: the site
 * itself and CAPTCHA / bot checks (Google's /recaptcha/ paths, hCaptcha, Cloudflare...).
 */
const SIDE_HOSTS = new RegExp(
  '(^|\\.)(' +
    [
      // Google: ads, analytics, tag manager, One Tap sign-in (google.com itself only outside /recaptcha/)
      'google\\.com', 'googletagmanager\\.com', 'google-analytics\\.com', 'analytics\\.google\\.com', 'doubleclick\\.net',
      'googleadservices\\.com', 'googlesyndication\\.com', 'googleoptimize\\.com', 'youtube\\.com', 'ytimg\\.com',
      // Meta, TikTok, Bing, Pinterest, Snap, Reddit, X/Twitter, LinkedIn
      'facebook\\.net', 'facebook\\.com', 'fbcdn\\.net', 'instagram\\.com', 'tiktok\\.com', 'tiktokcdn\\.com', 'bing\\.com', 'clarity\\.ms',
      'pinterest\\.com', 'pinimg\\.com', 'snapchat\\.com', 'sc-static\\.net', 'redditstatic\\.com', 'reddit\\.com', 'twitter\\.com', 'ads-twitter\\.com', 'licdn\\.com', 'linkedin\\.com',
      // analytics / session replay / surveys / chat / marketing
      'amplitude\\.com', 'segment\\.com', 'segment\\.io', 'mixpanel\\.com', 'hotjar\\.com', 'hotjar\\.io', 'fullstory\\.com', 'heap\\.io', 'heapanalytics\\.com',
      'survicate\\.com', 'survicate-cdn\\.com', 'intercom\\.io', 'intercomcdn\\.com', 'zendesk\\.com', 'zdassets\\.com', 'hubspot\\.com', 'hs-scripts\\.com', 'hs-analytics\\.net',
      'klaviyo\\.com', 'braze\\.com', 'onesignal\\.com', 'newrelic\\.com', 'nr-data\\.net', 'quantserve\\.com', 'criteo\\.com', 'criteo\\.net', 'taboola\\.com', 'outbrain\\.com',
      // payments (not part of signing up) and the Firefox video codec download
      'stripe\\.com', 'stripe\\.network', 'openh264\\.org',
    ].join('|') +
    ')$',
  'i',
);

/** a side service (see SIDE_HOSTS) - never a CAPTCHA */
export function isSideService(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol) || NEVER_BLOCK.test(u.hostname)) return false;
  if (/(^|\.)(google|gstatic|recaptcha)\.(com|net)$/i.test(u.hostname) && u.pathname.includes('/recaptcha')) return false;
  return SIDE_HOSTS.test(u.hostname);
}

// a transparent 1×1 picture made here (nothing through the proxy): the page sees its photo "load" as normal -
// some sites keep buttons or forms hidden while a photo is loading or after one fails
const BLANK_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const BLANK_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');

/**
 * Proxy runs: what isn't loaded through the paid proxy.
 * - side services (ads, Facebook, Google, analytics...): never
 * - photos: a blank stand-in, while `trim.heavy` ("Save data", and always once the account is made)
 * - video / audio: not loaded, while `trim.heavy`
 * - fonts: still loaded during the sign-up (button text must show); not loaded once `trim.signedIn`
 */
export async function trimTraffic(ctx: BrowserContext, trim: { heavy: boolean; signedIn?: boolean }, onBlocked: () => void) {
  await ctx.route('**/*', (route) => {
    const req = route.request();
    const url = req.url();
    if (isSideService(url)) {
      onBlocked();
      return route.abort('blockedbyclient');
    }
    const type = req.resourceType();
    if (trim.heavy && isBlockable(type, url) && (type !== 'font' || trim.signedIn)) {
      onBlocked();
      if (type === 'image') {
        const svg = /\.svg(\?|#|$)/i.test(url);
        return route.fulfill({ status: 200, contentType: svg ? 'image/svg+xml' : 'image/gif', body: svg ? BLANK_SVG : BLANK_GIF, headers: { 'cache-control': 'max-age=3600', 'access-control-allow-origin': '*' } });
      }
      return route.abort('blockedbyclient');
    }
    return route.fallback();
  });
}

/** Skip images, video/audio and fonts in this context. Scripts, styles, pages and form submits still load. */
export async function blockHeavyResources(ctx: BrowserContext, onBlocked: () => void) {
  await ctx.route('**/*', (route) => {
    const req = route.request();
    if (isBlockable(req.resourceType(), req.url())) {
      onBlocked();
      return route.abort('blockedbyclient');
    }
    return route.fallback();
  });
}

type JsonGet = (url: string) => Promise<any>;

/** Ask an IP-info service what the outside world sees. */
export async function lookupExit(get: JsonGet): Promise<ExitInfo> {
  let firstErr: unknown;
  try {
    const j = await get('https://ipinfo.io/json');
    if (j?.ip) return { ip: j.ip, country: String(j.country ?? '').toUpperCase(), city: j.city, region: j.region, org: j.org, timezone: j.timezone || undefined };
  } catch (e) {
    firstErr = e;
  }
  try {
    const j = await get('http://ip-api.com/json');
    if (j?.query) return { ip: j.query, country: String(j.countryCode ?? '').toUpperCase(), city: j.city, region: j.regionName, org: j.org, timezone: j.timezone || undefined };
  } catch (e) {
    firstErr ??= e;
  }
  throw new Error(`Could not detect exit IP${firstErr ? `: ${(firstErr as Error).message.split('\n')[0]}` : ''}`);
}

/** Test one proxy outside a browser (used by the Proxy tab's Test button). */
export async function testProxy(proxy: PwProxy, timeoutMs = 20000) {
  const t0 = Date.now();
  const ctx = await request.newContext({ proxy, timeout: timeoutMs });
  try {
    const info = await lookupExit(async (u) => (await ctx.get(u, { timeout: timeoutMs })).json());
    return { ok: true as const, ...info, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.split('\n')[0], ms: Date.now() - t0 };
  } finally {
    await ctx.dispose().catch(() => {});
  }
}
