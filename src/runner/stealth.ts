import type { FingerprintProfile } from '../types';

/**
 * The page side of a run's fingerprint: a script that runs first in every page and frame of the run's
 * browser context, before the site's own scripts. It makes the browser report this run's hardware, screen
 * and graphics card, adds this run's (seeded, so stable within the run) noise to canvas / WebGL / audio
 * read-outs, hides the automation flag, and makes every patched function look native.
 *
 * Plain text on purpose: build tools must not rewrite what runs inside the page.
 */
export function stealthScript(fp: FingerprintProfile, o: { headlessChrome?: boolean } = {}): string {
  const cfg = {
    seed: fp.seed ?? 1,
    cores: fp.cores,
    memory: fp.memory,
    screen: fp.screen,
    gpu: fp.gpu,
    languages: fp.languages,
    outer: { w: fp.viewport.width, h: fp.viewport.height + 85 }, // window frame around the page
    headlessChrome: !!o.headlessChrome,
  };
  return `(() => {
  if (window.__lhFp) return;
  Object.defineProperty(window, '__lhFp', { value: true, enumerable: false });
  const C = ${JSON.stringify(cfg)};
  const seed = C.seed >>> 0;
  // the same position always gets the same noise in this run (repeated read-outs agree with each other)
  const hash = (n) => { let t = (Math.imul((n ^ seed) >>> 0, 2654435761) ^ (seed << 7)) >>> 0; t = Math.imul(t ^ (t >>> 15), 2246822507) >>> 0; return (t ^ (t >>> 13)) >>> 0; };

  // patched functions print like built-ins ("function x() { [native code] }")
  const shown = new WeakMap();
  const fnToString = Function.prototype.toString;
  const toString = function toString() { return shown.has(this) ? shown.get(this) : fnToString.call(this); };
  shown.set(toString, fnToString.call(fnToString));
  try { Object.defineProperty(Function.prototype, 'toString', { value: toString, writable: true, configurable: true }); } catch (e) {}
  const native = (fn, name) => { shown.set(fn, 'function ' + name + '() { [native code] }'); return fn; };
  const getter = (proto, prop, value) => {
    const d = proto && Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.get) return;
    Object.defineProperty(proto, prop, { configurable: d.configurable, enumerable: d.enumerable, get: native(function () { return value; }, 'get ' + prop) });
  };
  const wrap = (proto, name, make) => {
    const orig = proto && proto[name];
    if (typeof orig !== 'function') return;
    const fn = make(orig);
    Object.defineProperty(proto, name, { value: native(fn, name), writable: true, configurable: true, enumerable: false });
  };

  // ---- navigator / screen ----
  getter(Navigator.prototype, 'webdriver', false);
  if (C.cores) getter(Navigator.prototype, 'hardwareConcurrency', C.cores);
  if (C.memory && 'deviceMemory' in Navigator.prototype) getter(Navigator.prototype, 'deviceMemory', C.memory);
  if (C.languages) getter(Navigator.prototype, 'languages', Object.freeze(C.languages.slice()));
  if (C.screen) {
    const s = C.screen;
    for (const [k, v] of [['width', s.width], ['height', s.height], ['availWidth', s.availWidth], ['availHeight', s.availHeight], ['colorDepth', s.colorDepth], ['pixelDepth', s.colorDepth], ['availLeft', 0], ['availTop', 0]]) getter(Screen.prototype, k, v);
  }
  if (C.headlessChrome) {
    // a headless window has no frame (outer size = page size): give it one like a normal window
    try {
      Object.defineProperty(window, 'outerWidth', { get: native(function () { return C.outer.w; }, 'get outerWidth'), configurable: true });
      Object.defineProperty(window, 'outerHeight', { get: native(function () { return C.outer.h; }, 'get outerHeight'), configurable: true });
    } catch (e) {}
    // "HeadlessChrome" in the client hints
    if (self.NavigatorUAData) {
      const fix = (list) => (list || []).map((b) => ({ brand: String(b.brand).replace('HeadlessChrome', 'Google Chrome'), version: b.version }));
      const d = Object.getOwnPropertyDescriptor(NavigatorUAData.prototype, 'brands');
      if (d && d.get) { const g = d.get; Object.defineProperty(NavigatorUAData.prototype, 'brands', { configurable: true, enumerable: d.enumerable, get: native(function () { return fix(g.call(this)); }, 'get brands') }); }
      wrap(NavigatorUAData.prototype, 'getHighEntropyValues', (orig) => function getHighEntropyValues(h) {
        return orig.call(this, h).then((v) => Object.assign({}, v, v.brands ? { brands: fix(v.brands) } : {}, v.fullVersionList ? { fullVersionList: fix(v.fullVersionList) } : {}));
      });
    }
  }

  // ---- canvas: set the lowest bit of a few pixels (invisible; the same pixels every time in this run) ----
  const MAX = 4096 * 4096;
  const noisePixels = (data, w, h) => {
    if (!data || w * h > MAX) return;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255) continue; // only solid pixels: see-through ones get rounded by the GPU
      const p = i >> 2;
      const r = hash(p);
      if (r % 13 !== 0) continue;
      const ch = r % 3;
      data[i + ch] = (data[i + ch] & 0xfe) | ((r >>> 5) & 1);
    }
  };
  // the page's own canvas is never changed: the noise goes into a fresh copy, which is what gets exported
  // (so reading the same drawing twice gives the same answer)
  const noisyCopy = (canvas) => {
    try {
      const w = canvas.width, h = canvas.height;
      if (!w || !h || w * h > MAX) return null;
      if (!ctxOf.has(canvas)) return null; // WebGL canvases: readPixels is noised instead
      const copy = origCreate.call(document, 'canvas');
      copy.width = w;
      copy.height = h;
      const cx = origGetContext.call(copy, '2d');
      cx.drawImage(canvas, 0, 0);
      const img = origGetImageData.call(cx, 0, 0, w, h);
      noisePixels(img.data, w, h);
      cx.putImageData(img, 0, 0);
      return copy;
    } catch (e) { return null; }
  };
  const origCreate = Document.prototype.createElement;
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
  const ctxOf = new WeakMap(); // canvas → its 2d context
  wrap(HTMLCanvasElement.prototype, 'getContext', (orig) => function getContext(type, opts) {
    const ctx = orig.call(this, type, opts);
    if (ctx && type === '2d' && !ctxOf.has(this)) ctxOf.set(this, ctx);
    return ctx;
  });
  wrap(CanvasRenderingContext2D.prototype, 'getImageData', (orig) => function getImageData(x, y, w, h, s) {
    const img = orig.call(this, x, y, w, h, s);
    noisePixels(img.data, img.width, img.height);
    return img;
  });
  wrap(HTMLCanvasElement.prototype, 'toDataURL', (orig) => function toDataURL(a, b) { return orig.call(noisyCopy(this) || this, a, b); });
  wrap(HTMLCanvasElement.prototype, 'toBlob', (orig) => function toBlob(cb, a, b) { return orig.call(noisyCopy(this) || this, cb, a, b); });
  if (self.OffscreenCanvasRenderingContext2D) wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData', (orig) => function getImageData(x, y, w, h, s) {
    const img = orig.call(this, x, y, w, h, s);
    noisePixels(img.data, img.width, img.height);
    return img;
  });

  // ---- WebGL: this run's graphics card, and noise on pixels read back ----
  for (const G of [self.WebGLRenderingContext, self.WebGL2RenderingContext]) {
    if (!G) continue;
    wrap(G.prototype, 'getParameter', (orig) => function getParameter(p) {
      if (C.gpu && p === 37445) return C.gpu.vendor; // UNMASKED_VENDOR_WEBGL
      if (C.gpu && p === 37446) return C.gpu.renderer; // UNMASKED_RENDERER_WEBGL
      return orig.call(this, p);
    });
    wrap(G.prototype, 'readPixels', (orig) => function readPixels(x, y, w, h, f, t, px, off) {
      const r = orig.apply(this, arguments);
      try { if (px && px.length >= w * h * 4) noisePixels(px, w, h); } catch (e) {}
      return r;
    });
  }

  // ---- audio: a tiny, inaudible offset on a few samples ----
  if (self.AudioBuffer) {
    const done = new WeakSet();
    wrap(AudioBuffer.prototype, 'getChannelData', (orig) => function getChannelData(ch) {
      const data = orig.call(this, ch);
      if (!done.has(data)) {
        done.add(data);
        for (let i = 0; i < data.length; i += 97) data[i] += ((hash(i + ch * 7919) % 1000) - 500) * 1e-10;
      }
      return data;
    });
  }
  if (self.AnalyserNode) wrap(AnalyserNode.prototype, 'getFloatFrequencyData', (orig) => function getFloatFrequencyData(arr) {
    const r = orig.call(this, arr);
    for (let i = 0; i < arr.length; i += 7) arr[i] += ((hash(i) % 1000) - 500) * 1e-7;
    return r;
  });
})();`;
}
