import crypto from 'node:crypto';
import type { FingerprintProfile } from '../types';

// Each run gets its own isolated browser context with a random fingerprint: the context options below
// (window, pixel ratio, language, time zone, theme) plus what a fingerprinting script reads from the page
// itself - CPU cores, memory, screen, graphics card, and seeded noise on canvas / WebGL / audio read-outs
// (applied by stealth.ts). The seed makes every profile unique; used keys are kept on disk.
const VIEWPORTS: [number, number][] = [
  [1920, 1080], [1366, 768], [1536, 864], [1440, 900], [1280, 720],
  [1600, 900], [2560, 1440], [1680, 1050], [1280, 800], [1920, 1200],
];
/** monitors a window can sit on (the screen is never smaller than the window) */
const SCREENS: [number, number][] = [
  [1366, 768], [1440, 900], [1536, 864], [1600, 900], [1680, 1050], [1920, 1080], [1920, 1200], [2560, 1440], [2560, 1080],
];
const SCALES = [1, 1.25, 1.5, 2];
/**
 * Languages and time zones per country (repeats = more likely). A run starts in the proxy's expected country
 * (Proxy tab), else the US; once the proxy's exit IP is known, the time zone and language follow that IP.
 */
const REGIONS: Record<string, { locales: string[]; timezones: string[] }> = {
  US: {
    locales: ['en-US', 'en-US', 'en-US', 'en-US', 'es-US'],
    timezones: ['America/New_York', 'America/New_York', 'America/New_York', 'America/Detroit', 'America/Chicago', 'America/Chicago', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Los_Angeles'],
  },
  CA: {
    locales: ['en-CA', 'en-CA', 'en-US', 'fr-CA'],
    timezones: ['America/Toronto', 'America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Halifax', 'America/Regina', 'America/St_Johns'],
  },
  GB: { locales: ['en-GB'], timezones: ['Europe/London'] },
  IE: { locales: ['en-IE', 'en-GB'], timezones: ['Europe/Dublin'] },
  AU: { locales: ['en-AU'], timezones: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Perth', 'Australia/Adelaide'] },
  NZ: { locales: ['en-NZ'], timezones: ['Pacific/Auckland'] },
  IN: { locales: ['en-IN', 'en-US'], timezones: ['Asia/Kolkata'] },
  DE: { locales: ['de-DE'], timezones: ['Europe/Berlin'] },
  FR: { locales: ['fr-FR'], timezones: ['Europe/Paris'] },
  MX: { locales: ['es-MX'], timezones: ['America/Mexico_City'] },
};
const regionOf = (country?: string) => REGIONS[String(country ?? '').toUpperCase()] ?? REGIONS.US;
const SCHEMES: ('light' | 'dark')[] = ['light', 'dark'];
const CORES = [4, 6, 8, 8, 12, 16];
const MEMORY = [4, 8, 8]; // Chrome never reports more than 8 (GB)
const TASKBARS = [40, 48]; // Windows taskbar height: availHeight = height - taskbar
/** Windows graphics cards, as Chrome reports them (WEBGL_debug_renderer_info) */
const GPUS: [string, string][] = [
  ['NVIDIA', 'NVIDIA GeForce GTX 1050 Ti'],
  ['NVIDIA', 'NVIDIA GeForce GTX 1060 6GB'],
  ['NVIDIA', 'NVIDIA GeForce GTX 1650'],
  ['NVIDIA', 'NVIDIA GeForce RTX 2060'],
  ['NVIDIA', 'NVIDIA GeForce RTX 3050'],
  ['NVIDIA', 'NVIDIA GeForce RTX 3060'],
  ['NVIDIA', 'NVIDIA GeForce RTX 4060'],
  ['Intel', 'Intel(R) UHD Graphics 620'],
  ['Intel', 'Intel(R) UHD Graphics 630'],
  ['Intel', 'Intel(R) Iris(R) Xe Graphics'],
  ['Intel', 'Intel(R) HD Graphics 520'],
  ['AMD', 'AMD Radeon RX 580 2048SP'],
  ['AMD', 'AMD Radeon(TM) Graphics'],
  ['AMD', 'AMD Radeon RX 6600'],
];

/** the window / pixel-ratio / language / time-zone / theme combinations of one country (the rest is random on top) */
export const FINGERPRINT_POOL_SIZE = VIEWPORTS.length * SCALES.length * new Set(REGIONS.US.locales).size * new Set(REGIONS.US.timezones).size * SCHEMES.length;

const pick = <T>(a: T[]): T => a[crypto.randomInt(a.length)];

// A visible browser window can't fake a pixel ratio: Chromium then renders the page enlarged
// ("zoomed in") and big viewports spill off a laptop screen. Visible runs use scale 1 and sizes that fit.
const HEADED_VIEWPORTS = VIEWPORTS.filter(([w, h]) => w <= 1440 && h <= 900);

/** this PC's own time zone - a direct connection shows this PC's IP, so the page's clock should match it */
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';

export function nextFingerprint(used: Set<string>, opts: { headed?: boolean; engine?: 'chromium' | 'firefox'; timezoneId?: string; country?: string } = {}): FingerprintProfile {
  const region = regionOf(opts.country);
  const viewports = opts.headed ? HEADED_VIEWPORTS : VIEWPORTS;
  const scales = opts.headed ? [1] : SCALES;
  for (let attempt = 0; attempt < 50; attempt++) {
    const [w, h] = pick(viewports);
    const [sw, sh] = pick(SCREENS.filter(([a, b]) => a >= w && b >= h).concat(SCREENS.some(([a, b]) => a >= w && b >= h) ? [] : [[w, h]]));
    const [gpuVendor, gpuName] = pick(GPUS);
    const firefox = opts.engine === 'firefox';
    const seed = crypto.randomInt(1, 2 ** 31 - 1);
    const locale = pick(region.locales);
    const p: Omit<FingerprintProfile, 'key'> = {
      viewport: { width: w, height: h },
      deviceScaleFactor: pick(scales),
      locale,
      timezoneId: opts.timezoneId ?? pick(region.timezones),
      colorScheme: pick(SCHEMES),
      seed,
      cores: pick(CORES),
      memory: pick(MEMORY),
      screen: { width: sw, height: sh, availWidth: sw, availHeight: sh - pick(TASKBARS), colorDepth: 24 },
      gpu: {
        vendor: `Google Inc. (${gpuVendor})`,
        renderer: firefox ? `ANGLE (${gpuVendor}, ${gpuName} Direct3D11 vs_5_0 ps_5_0), or similar` : `ANGLE (${gpuVendor}, ${gpuName} Direct3D11 vs_5_0 ps_5_0, D3D11)`,
      },
      languages: languagesFor(locale),
    };
    const key = fingerprintKey(p);
    if (!used.has(key)) {
      used.add(key);
      return { key, ...p };
    }
  }
  throw new Error('Could not make a new browser fingerprint - try again');
}

const languagesFor = (locale: string) => [locale, locale.split('-')[0]];

export function fingerprintKey(p: Omit<FingerprintProfile, 'key'>) {
  const { viewport: v } = p;
  return `${v.width}x${v.height}@${p.deviceScaleFactor}|${p.locale}|${p.timezoneId}|${p.colorScheme}|${p.cores}c|${p.screen?.width}x${p.screen?.height}|${(p.seed ?? 0).toString(36)}`;
}

/**
 * The proxy's exit IP is known: the page's clock (and language) should match where that IP is.
 * Returns true when the profile changed (the browser context must then be opened again).
 */
export function fitToExit(fp: FingerprintProfile, exit: { country?: string; timezone?: string }): boolean {
  let changed = false;
  if (exit.timezone && exit.timezone !== fp.timezoneId) {
    fp.timezoneId = exit.timezone;
    changed = true;
  }
  const country = String(exit.country ?? '').toUpperCase();
  const region = REGIONS[country];
  // no time zone from the lookup: one of that country's
  if (!exit.timezone && region && !region.timezones.includes(fp.timezoneId)) {
    fp.timezoneId = pick(region.timezones);
    changed = true;
  }
  if (region && !region.locales.includes(fp.locale)) {
    fp.locale = pick(region.locales);
    fp.languages = languagesFor(fp.locale);
    changed = true;
  }
  if (changed) fp.key = fingerprintKey(fp);
  return changed;
}
