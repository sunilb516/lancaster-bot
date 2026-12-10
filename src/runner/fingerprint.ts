import crypto from 'node:crypto';
import type { FingerprintProfile } from '../types';

// Each run gets its own isolated browser context with a distinct combination of
// these standard context options. Combinations are never reused (tracked on disk).
const VIEWPORTS: [number, number][] = [
  [1920, 1080], [1366, 768], [1536, 864], [1440, 900], [1280, 720],
  [1600, 900], [2560, 1440], [1680, 1050], [1280, 800], [1920, 1200],
];
const SCALES = [1, 1.25, 1.5, 2];
const LOCALES = ['en-CA', 'en-US', 'fr-CA', 'en-GB'];
const TIMEZONES = [
  'America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg',
  'America/Halifax', 'America/St_Johns', 'America/Regina',
];
const SCHEMES: ('light' | 'dark')[] = ['light', 'dark'];

export const FINGERPRINT_POOL_SIZE = VIEWPORTS.length * SCALES.length * LOCALES.length * TIMEZONES.length * SCHEMES.length;

const pick = <T>(a: T[]): T => a[crypto.randomInt(a.length)];

// A visible browser window can't fake a pixel ratio: Chromium then renders the page enlarged
// ("zoomed in") and big viewports spill off a laptop screen. Visible runs use scale 1 and sizes that fit.
const HEADED_VIEWPORTS = VIEWPORTS.filter(([w, h]) => w <= 1440 && h <= 900);

export function nextFingerprint(used: Set<string>, opts: { headed?: boolean } = {}): FingerprintProfile {
  const viewports = opts.headed ? HEADED_VIEWPORTS : VIEWPORTS;
  const scales = opts.headed ? [1] : SCALES;
  for (let attempt = 0; attempt < 5000; attempt++) {
    const [w, h] = pick(viewports);
    const p: Omit<FingerprintProfile, 'key'> = {
      viewport: { width: w, height: h },
      deviceScaleFactor: pick(scales),
      locale: pick(LOCALES),
      timezoneId: pick(TIMEZONES),
      colorScheme: pick(SCHEMES),
    };
    const key = `${w}x${h}@${p.deviceScaleFactor}|${p.locale}|${p.timezoneId}|${p.colorScheme}`;
    if (!used.has(key)) {
      used.add(key);
      return { key, ...p };
    }
  }
  throw new Error(
    opts.headed
      ? 'All browser profiles available to a visible window have been used. Turn on "Run in the background" in the bot setup for more, or reset them on the Runs tab.'
      : `All ${FINGERPRINT_POOL_SIZE} browser profiles have been used. Reset them on the Runs tab.`,
  );
}
