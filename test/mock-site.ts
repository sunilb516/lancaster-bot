// A local stand-in for the real sign-up, used by the self-test (npm test). Same four screens as the site:
//   1. "Log in or Register": Email + Continue (sends a 6-digit code to that address)
//   2. "Check your email": one box per digit (jumps to the next box as you type) + Continue
//   3. "What are you looking for?": Find a pet / Advertise a pet / Stud Service + Continue
//   4. "Account details": First name, Last name, "Receive our newsletter" + Create my account
import express from 'express';
import type { Server } from 'node:http';

export interface Registration {
  email: string;
  firstName: string;
  lastName: string;
  lookingFor: string;
  newsletter: boolean;
}

export function startMockSite(port = 4501) {
  const registered: Registration[] = [];
  /** the code mailed to each address (newest), and when */
  const codes = new Map<string, { code: string; at: number }>();
  const verified = new Set<string>();
  /** furthest screen each address reached, and the choice on screen 3 */
  const progress = new Map<string, { screen: number; lookingFor?: string }>();
  let codeDelayMs = 0; // how long "the mail" takes to arrive
  let advance = true; // code boxes jump to the next box by themselves
  let wipeEmail = 0; // the email box empties itself this many times after something is typed (a page still starting up)
  let emailMissing = false; // the email box is not on the page (another kind of box is)
  let problemEmail = ''; // this address gets the short "problem with your registration (BL)" toast and stays on the email page
  let onHold = false; // after the code: a short "account has been put on hold" toast (the sign-up otherwise goes on)

  const app = express();
  app.use(express.json());

  const page = () => `<!doctype html><html><head><meta charset="utf-8"><title>Log in or Register</title>
<style>
body{font-family:sans-serif;background:#f3f1ec;margin:0}.card{background:#fff;max-width:420px;margin:40px auto;padding:28px;border-radius:14px}
.hide{display:none}.err{color:#b00}.social{display:flex;gap:14px;justify-content:center}.otp{display:flex;gap:8px}.otp input{width:36px;height:40px;text-align:center;font-size:18px}
.opt{display:block;width:100%;text-align:left;margin:8px 0;padding:14px;border:1px solid #ccc;border-radius:8px;background:#fff}.opt.sel{border-color:#0a6}
button.primary{width:100%;padding:12px;border-radius:20px;background:#0a6;color:#fff;border:0}button.primary:disabled{background:#ddd;color:#999}
</style></head><body>
<section id="s1" class="card">
  <h1>Log in or Register</h1>
  <div class="social"><button type="button">Google</button><button type="button">Apple</button><button type="button">Facebook</button></div>
  <p>or continue with</p>
  <form id="f1" novalidate>
    ${emailMissing ? '<label for="zz">Promo code</label><input id="zz" name="zz">' : '<label for="email">Email</label><input id="email" name="email" type="email">'}
    <p><small>We'll send a verification code to your email address.</small></p>
    <p id="e1" class="err"></p>
    <button class="primary" type="submit">Continue</button>
  </form>
</section>
<section id="s2" class="card hide">
  <h1>Check your email</h1>
  <p>We sent a verification code to your email address <b id="sentTo"></b></p>
  <div class="otp">${[1, 2, 3, 4, 5, 6].map((n) => `<input maxlength="1" inputmode="numeric" autocomplete="off" aria-label="Code character ${n}">`).join('')}</div>
  <p>Resend code in 0:57</p>
  <p id="e2" class="err"></p>
  <button id="c2" class="primary" type="button" disabled>Continue</button>
  <p><small>This is a secure connection.</small></p>
</section>
<section id="s3" class="card hide">
  <h1>What are you looking for?</h1>
  <button type="button" class="opt" data-v="find"><b>Find a pet</b><br><span>I am looking for a new pet</span></button>
  <button type="button" class="opt" data-v="advertise"><b>Advertise a pet, your first listing is free!</b><br><span>I am looking to sell or give a pet for adoption</span></button>
  <button type="button" class="opt" data-v="stud"><b>Stud Service</b><br><span>I am advertising or interested in stud services</span></button>
  <button id="c3" class="primary" type="button" disabled>Continue</button>
</section>
<section id="s4" class="card hide">
  <h1>Account details</h1>
  <p>Please fill in your details below.</p>
  <p>Account type: <b>Individual</b> <a href="#">(change)</a></p>
  <input id="firstName" placeholder="First name"><p><small>* Required</small></p>
  <input id="lastName" placeholder="Last name"><p><small>* Required</small></p>
  <label><input type="checkbox" id="news"> Receive our newsletter</label>
  <p>By creating an account, you accept Lancaster Puppies' <a href="#">terms and conditions</a>.</p>
  <p id="e4" class="err"></p>
  <button id="c4" class="primary" type="button">Create my account</button>
</section>
<div id="toasts" style="position:fixed;top:20px;left:50%;transform:translateX(-50%)"></div>
<script>
const $ = (id) => document.getElementById(id);
// a toast that is there for a moment only, like the real site's
const toast = (text, ms) => new Promise((done) => {
  const t = document.createElement('div');
  t.className = 'toast';
  t.style.cssText = 'background:#fff;border:1px solid #0a6;padding:14px 20px;border-radius:8px';
  t.textContent = text;
  $('toasts').appendChild(t);
  setTimeout(() => { t.remove(); done(); }, ms);
});
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const show = (n) => { ['s1', 's2', 's3', 's4'].forEach((id, k) => $(id).classList.toggle('hide', k !== n - 1)); post('/api/progress', { email, screen: n, lookingFor }); };
let email = '', lookingFor = '';
let wipes = ${wipeEmail};
$('email')?.addEventListener('input', (e) => { if (wipes > 0) { wipes--; setTimeout(() => (e.target.value = ''), 120); } });
$('f1').addEventListener('submit', async (e) => {
  e.preventDefault();
  email = ($('email') ?? $('zz')).value.trim();
  const j = await post('/api/send-code', { email });
  if (j.problem) return void toast('Unfortunately there was a problem with your registration (BL) Error code: 915b1515d5f9f4d7809d87881fcf9495', 900);
  if (!j.ok) return void ($('e1').textContent = j.error);
  $('sentTo').textContent = email;
  setTimeout(() => { show(2); boxes[0].focus(); }, 300);
});
const boxes = [...document.querySelectorAll('.otp input')];
const code = () => boxes.map((b) => b.value).join('');
boxes.forEach((b, k) => b.addEventListener('input', () => {
  b.value = b.value.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(-1);
  if (b.value && ${advance ? 'true' : 'false'} && boxes[k + 1]) boxes[k + 1].focus();
  $('c2').disabled = code().length !== 6;
}));
$('c2').addEventListener('click', async () => {
  const j = await post('/api/verify', { email, code: code() });
  if (!j.ok) return void ($('e2').textContent = 'That code is not right');
  if (${onHold ? 'true' : 'false'}) await toast('Your account has been put on hold as we have asked you to verify your identity. Please follow the link sent to your email. Error code: ecf87cbdded1acb222d708215114a66d', 700);
  show(3);
});
document.querySelectorAll('.opt').forEach((o) => o.addEventListener('click', () => {
  document.querySelectorAll('.opt').forEach((x) => x.classList.toggle('sel', x === o));
  lookingFor = o.dataset.v;
  $('c3').disabled = false;
}));
$('c3').addEventListener('click', () => show(4));
$('c4').addEventListener('click', async () => {
  const j = await post('/api/register', { email, firstName: $('firstName').value, lastName: $('lastName').value, lookingFor, newsletter: $('news').checked });
  if (!j.ok) return void ($('e4').textContent = j.error);
  await toast('✓ Welcome back', 600); // gone again before the next page
  location.href = '/welcome';
});
</script></body></html>`;

  app.get('/signup', (_req, res) => res.type('html').send(page()));
  app.get('/welcome', (_req, res) => res.type('html').send('<h1>Welcome! Your account is ready.</h1>'));
  // a breeder's profile page (breeder runs look at it before signing up, and open it again after):
  // a "Call" button with the number in a pop-up - except "quiet", which has none
  const profileHits: { slug: string; at: number }[] = [];
  app.get('/breeder/:slug', (req, res) => {
    profileHits.push({ slug: req.params.slug, at: Date.now() });
    const call = req.params.slug === 'quiet' ? '' : `<button onclick="document.getElementById('pd').hidden=false">Call</button>
      <div id="pd" role="dialog" hidden><h2>Phone details</h2><a href="tel:+17175550123">(717) 555-0123</a></div>`;
    res.type('html').send(`<h1>Breeder ${req.params.slug}</h1>${call}`);
  });

  app.post('/api/send-code', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void res.json({ ok: false, error: 'Enter a valid email address' });
    if (problemEmail && email === problemEmail) return void res.json({ ok: false, problem: true });
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 6 }, () => abc[Math.floor(Math.random() * abc.length)]).join(''); // like RWKXF6
    const send = () => codes.set(email, { code, at: Date.now() });
    if (codeDelayMs) setTimeout(send, codeDelayMs);
    else send();
    res.json({ ok: true });
  });
  app.post('/api/verify', (req, res) => {
    const email = String(req.body?.email ?? '').toLowerCase();
    const ok = !!codes.get(email) && codes.get(email)!.code === String(req.body?.code ?? '');
    if (ok) verified.add(email);
    res.json({ ok });
  });
  app.post('/api/progress', (req, res) => {
    const email = String(req.body?.email ?? '').toLowerCase();
    progress.set(email, { screen: Number(req.body?.screen) || 0, lookingFor: req.body?.lookingFor || undefined });
    res.json({ ok: true });
  });
  app.post('/api/register', (req, res) => {
    const b = req.body as Registration;
    const email = String(b.email ?? '').toLowerCase();
    if (!verified.has(email)) return void res.json({ ok: false, error: 'Verify your email first' });
    if (!b.firstName?.trim() || !b.lastName?.trim()) return void res.json({ ok: false, error: 'First and last name are required' });
    if (b.lookingFor !== 'find' && b.lookingFor !== 'advertise' && b.lookingFor !== 'stud') return void res.json({ ok: false, error: 'Pick what you are looking for' });
    if (registered.some((r) => r.email === email)) return void res.json({ ok: false, error: 'An account with this email already exists' });
    registered.push({ ...b, email });
    res.json({ ok: true });
  });

  return new Promise<{
    url: string;
    registered: Registration[];
    verified: Set<string>;
    progress: Map<string, { screen: number; lookingFor?: string }>;
    /** the code "mailed" to `email` at or after `since` (what a Temp mail inbox would show) */
    codeFor: (email: string, since: number) => string | null;
    setCodeDelay: (ms: number) => void;
    setAdvance: (on: boolean) => void;
    setWipeEmail: (times: number) => void;
    setEmailMissing: (on: boolean) => void;
    setOnHold: (on: boolean) => void;
    setProblemEmail: (email: string) => void;
    profileHits: { slug: string; at: number }[];
    close: () => void;
  }>((resolve) => {
    const server: Server = app.listen(port, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${port}/signup`,
        registered,
        verified,
        progress,
        codeFor: (email, since) => {
          const c = codes.get(email.toLowerCase());
          return c && c.at >= since - 1000 ? c.code : null;
        },
        setCodeDelay: (ms) => void (codeDelayMs = ms),
        setAdvance: (on) => void (advance = on),
        setWipeEmail: (n) => void (wipeEmail = n),
        setEmailMissing: (on) => void (emailMissing = on),
        setOnHold: (on) => void (onHold = on),
        setProblemEmail: (e) => void (problemEmail = e.toLowerCase()),
        profileHits,
        close: () => server.close(),
      }),
    );
  });
}
