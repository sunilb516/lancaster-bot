// Small copies of the puppy photos for the Breeders screen. The portal's photos are full size (often 1000+ px and
// hundreds of KB); dozens of them shrunk to 38 px thumbnails made the screen heavy to scroll. Each photo is fetched
// once, made as small as it is shown (Electron's image tools, inside the desktop app), and kept on disk.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DATA_DIR } from './store';

const DIR = path.join(DATA_DIR, 'thumbs');
const MAX_FETCH = 6;
const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });

type NativeImage = { isEmpty(): boolean; getSize(): { width: number; height: number }; resize(o: { width?: number; height?: number; quality?: string }): NativeImage; toJPEG(q: number): Buffer };
/** Electron's nativeImage when the server runs inside the desktop app (not with `npm start`) */
const nativeImage: { createFromBuffer(b: Buffer): NativeImage } | null = (() => {
  if (!process.versions.electron) return null;
  try {
    return createRequire(path.join(process.cwd(), 'noop.js'))('electron').nativeImage ?? null;
  } catch {
    return null;
  }
})();

const inFlight = new Map<string, Promise<{ file: string; type: string } | null>>();
/** photos that couldn't be fetched (most of the portal's 403): not asked for again for a while */
const failed = new Map<string, number>();
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_FETCH) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** the small photo for this address and width: { file, type } on disk, or null when it can't be had */
export function thumb(url: string, width: number): Promise<{ file: string; type: string } | null> {
  if (!/^https?:\/\//i.test(url)) throw bad('Not a photo address');
  const w = Math.max(32, Math.min(400, Math.round(width) || 96));
  const key = crypto.createHash('sha1').update(`${w}|${url}`).digest('hex');
  const file = path.join(DIR, `${key}.jpg`);
  const raw = path.join(DIR, `${key}.raw`);
  if (fs.existsSync(file)) return Promise.resolve({ file, type: 'image/jpeg' });
  if (fs.existsSync(raw)) return Promise.resolve({ file: raw, type: 'image/*' });
  if ((failed.get(url) ?? 0) > Date.now()) return Promise.resolve(null);
  let p = inFlight.get(key);
  if (!p) {
    p = slot(async () => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: 'image/*' } });
        if (!res.ok) throw new Error(String(res.status));
        const buf = Buffer.from(await res.arrayBuffer());
        fs.mkdirSync(DIR, { recursive: true });
        const img = nativeImage?.createFromBuffer(buf);
        if (img && !img.isEmpty()) {
          // shortest side = the width shown (the picture is cropped to a square on screen)
          const { width: iw, height: ih } = img.getSize();
          const small = iw <= ih ? img.resize({ width: Math.min(w, iw), quality: 'good' }) : img.resize({ height: Math.min(w, ih), quality: 'good' });
          fs.writeFileSync(file, small.toJPEG(80));
          return { file, type: 'image/jpeg' };
        }
        // can't be made smaller here (outside the desktop app, or a format it doesn't read): kept as it came
        fs.writeFileSync(raw, buf);
        return { file: raw, type: res.headers.get('content-type') || 'image/*' };
      } catch {
        failed.set(url, Date.now() + 30 * 60_000);
        return null;
      }
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, p);
  }
  return p;
}
