// A local stand-in for the real signup page, used by the self-test (npm run selftest).
// Mirrors the real form: job status <select> with hashed classes, industry/title only for Employed,
// DOB as MM / DD / YYYY, an "email already registered" error, and a per-device fingerprint check.
import express from 'express';
import type { Server } from 'node:http';
import { JOB_INDUSTRIES, JOB_STATUSES, JOB_TITLES, PROVINCES } from '../src/catalog';

export interface Registration {
  email: string;
  fingerprint: string;
  [k: string]: string;
}

export function startMockSite(port = 4501) {
  const registered: Registration[] = [];
  const fingerprints = new Set<string>();
  let collideNext = 0;
  const app = express();
  app.use(express.json());

  const page = `<!doctype html><html><head><meta charset="utf-8"><title>Staging signup</title>
<style>body{font-family:sans-serif;max-width:640px;margin:30px auto}label{display:block;margin:8px 0}.err{color:#b00}.hide{display:none}</style></head><body>
<button type="button" id="hdrlogin" onclick="window.wrongLogin = true">Log in</button>
<h1>Create your account</h1>
<form id="lf" class="hide"><label for="le">Email address</label><input id="le" type="email"><label for="lp">Password</label><input id="lp" type="password"><p id="lmsg" class="err"></p><button type="submit">Log In</button></form>
<div id="fit" class="hide" role="dialog"><p>Before you continue…</p><button type="button" id="fitbtn">Yes, I’m fit to play</button></div>
<form id="f" novalidate>
  <label for="email">Email address</label><input id="email" name="email" type="email">
  <label for="pw">Password</label><input id="pw" name="password" type="password">
  <label for="pw2">Confirm password</label><input id="pw2" name="confirmPassword" type="password">
  <label for="fn">First name</label><input id="fn" name="firstName">
  <label for="mn">Middle name (optional)</label><input id="mn" name="middleName">
  <label for="ln">Last name</label><input id="ln" name="lastName">
  <fieldset><legend>Date of birth</legend>
    <input name="dobMonth" placeholder="MM" aria-label="Birth month" maxlength="2">
    <input name="dobDay" placeholder="DD" aria-label="Birth day" maxlength="2">
    <input name="dobYear" placeholder="YYYY" aria-label="Birth year" maxlength="4">
  </fieldset>
  <label for="mobile">Mobile number</label><input id="mobile" name="mobile" type="tel">
  <label for="a1">Address line 1</label><input id="a1" name="address1">
  <label for="a2">Address line 2 (optional)</label><input id="a2" name="address2">
  <label for="city">City</label><input id="city" name="city">
  <label for="prov">Province</label><select id="prov" name="province"><option value="">Select</option>${PROVINCES.map((p) => `<option value="${p.code}">${p.name}</option>`).join('')}</select>
  <label for="postal">Postal code</label><input id="postal" name="postalCode">
  <label>Job status</label>
  <select id="jobStatus" tabindex="0" class="_b _m _bc _t _bd _be _av _bf _au _bg _bh _bi _ey _y _gg _dt _dv" label="Job status"><option value="" hidden="">Select your job status</option><option value="Student" class="_bh">Student</option><option value="Retired" class="_bh">Retired</option><option value="Unemployed" class="_bh">Unemployed</option><option value="Employed" class="_bh">Employed</option></select>
  <div id="emp" class="hide">
    <label>Job industry</label><select id="jobIndustry" class="_b _m" label="Job industry"><option value="" hidden>Select your industry</option>${JOB_INDUSTRIES.map((s) => `<option value="${s.replace(/"/g, '&quot;')}">${s.replace(/&/g, '&amp;')}</option>`).join('')}</select>
    <label>Job title</label><select id="jobTitle" class="_b _m" label="Job title"><option value="" hidden>Select your job title</option>${JOB_TITLES.map((s) => `<option value="${s.replace(/"/g, '&quot;')}">${s.replace(/&/g, '&amp;')}</option>`).join('')}</select>
  </div>
  <label><input type="checkbox" id="terms" name="terms"> I accept the terms</label>
  <p id="msg" class="err"></p>
  <button type="submit">Create account</button>
</form>
<script>
const js = document.getElementById('jobStatus');
js.addEventListener('change', () => document.getElementById('emp').classList.toggle('hide', js.value !== 'Employed'));
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target));
  fd.jobStatus = js.value; fd.jobIndustry = document.getElementById('jobIndustry').value; fd.jobTitle = document.getElementById('jobTitle').value;
  fd.terms = document.getElementById('terms').checked ? 'yes' : '';
  fd.fingerprint = [screen.width + 'x' + screen.height, devicePixelRatio, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language, matchMedia('(prefers-color-scheme: dark)').matches].join('|');
  const r = await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fd) });
  const j = await r.json();
  const msg = document.getElementById('msg');
  if (j.ok) location.href = '/welcome';
  else if (j.loginLink) {
    msg.innerHTML = 'There’s already an account registered to that email address. Please <a href="#" id="loginlink">log in</a> or <a href="#">reset your password</a>.';
    document.getElementById('loginlink').addEventListener('click', (ev) => { ev.preventDefault(); document.getElementById('f').classList.add('hide'); document.getElementById('lf').classList.remove('hide'); });
  } else msg.textContent = j.error;
});
document.getElementById('lf').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: document.getElementById('le').value, password: document.getElementById('lp').value }) });
  const j = await r.json();
  if (!j.ok) return void (document.getElementById('lmsg').textContent = 'Wrong email or password');
  setTimeout(() => document.getElementById('fit').classList.remove('hide'), 700);
});
document.getElementById('fitbtn').addEventListener('click', () => (location.href = '/welcome'));
</script></body></html>`;

  // /__challenge-next: the next signup page load shows a "Press & Hold" human check instead;
  // clicking it ("solved by the person") reloads the real page
  let challengeNext = 0;
  app.post('/__challenge-next', (_req, res) => {
    challengeNext = 1;
    res.json({ ok: true });
  });
  // /__challenge-frame-next: like a "Join" pop-up - the form vanishes, and a moment later (while the
  // bot is already waiting for the email field) a Press & Hold check shows up inside an iframe
  let frameChallengeNext = 0;
  app.post('/__challenge-frame-next', (_req, res) => {
    frameChallengeNext = 1;
    res.json({ ok: true });
  });
  app.get('/__pxframe', (_req, res) =>
    res.type('html').send('<h2>Before we continue...</h2><p>Press &amp; Hold to confirm you are a human (and not a bot).</p><button id="hold" onclick="top.location.reload()">Press &amp; Hold</button>'),
  );
  app.get('/signup', (_req, res) => {
    if (frameChallengeNext > 0) {
      frameChallengeNext--;
      return void res
        .type('html')
        .send('<body><script>setTimeout(()=>{const f=document.createElement("iframe");f.src="/__pxframe";f.style.cssText="width:600px;height:300px";document.body.appendChild(f)},2500)</script></body>');
    }
    if (challengeNext > 0) {
      challengeNext--;
      return void res
        .type('html')
        .send('<h1>Before we continue...</h1><p>Press &amp; Hold to confirm you are a human (and not a bot).</p><div id="px-captcha" style="width:300px;height:60px;border:1px solid" onclick="location.reload()">Press &amp; Hold</div>');
    }
    res.type('html').send(page);
  });
  // /combo: custom (non-<select>) dropdowns like many sign-up forms use. Picked values land in window.picked.
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  app.get('/combo', (_req, res) =>
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>Combo</title>
<style>body{font-family:sans-serif;max-width:640px;margin:30px auto}.hide{display:none}.pop{border:1px solid #888;max-height:160px;overflow:auto}.pop li,.pop [role=option]{padding:4px;cursor:pointer;list-style:none}.box{border:1px solid #aaa;padding:6px;margin:10px 0}</style></head><body>
<div class="box"><label class="cap">JOB STATUS</label><input id="status" readonly placeholder="Select">
  <div id="status-pop" class="pop hide"><input id="status-search" placeholder="Search"><ul>${JOB_STATUSES.map((s) => `<li class="opt">${s}</li>`).join('')}</ul></div></div>
<div class="box"><span id="lbl-ind">Job industry</span><div id="industry" role="combobox" aria-labelledby="lbl-ind" aria-haspopup="listbox" aria-expanded="false" tabindex="0">Select</div>
  <div id="ind-list" role="listbox" class="pop hide">${JOB_INDUSTRIES.map((s) => `<div role="option" data-v="${esc(s)}">${esc(s)}</div>`).join('')}</div></div>
<div class="box"><label for="title">Job title</label><input id="title" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off">
  <ul id="title-list" role="listbox" class="pop hide"></ul></div>
<button id="agree" type="button" role="checkbox" aria-checked="false" aria-label="I confirm the information is accurate">☐</button>
<script>
const agreeBtn = document.getElementById('agree');
agreeBtn.addEventListener('click', () => { const on = agreeBtn.getAttribute('aria-checked') !== 'true'; agreeBtn.setAttribute('aria-checked', String(on)); agreeBtn.textContent = on ? '☑' : '☐'; window.picked.agree = on; });
const TITLES = ${JSON.stringify(JOB_TITLES)};
window.picked = {};
const $ = (id) => document.getElementById(id);
// 1) read-only box → list with a search box
// (like a long / lazy list: only the first 2 entries show until you search)
const filterStatus = () => { const q = $('status-search').value.toLowerCase(); document.querySelectorAll('#status-pop li').forEach((li, i) => li.classList.toggle('hide', q ? !li.textContent.toLowerCase().includes(q) : i > 1)); };
$('status').addEventListener('click', () => { $('status-pop').classList.remove('hide'); $('status-search').value = ''; filterStatus(); $('status-search').focus(); });
$('status-search').addEventListener('input', filterStatus);
document.querySelectorAll('#status-pop li').forEach((li) => li.addEventListener('click', () => { $('status').value = li.textContent; picked.status = li.textContent; $('status-pop').classList.add('hide'); }));
// 2) div combobox → listbox of role=option
$('industry').addEventListener('click', () => { $('ind-list').classList.toggle('hide'); $('industry').setAttribute('aria-expanded', 'true'); });
document.querySelectorAll('#ind-list [role=option]').forEach((o) => o.addEventListener('click', () => { $('industry').textContent = o.dataset.v; picked.industry = o.dataset.v; $('ind-list').classList.add('hide'); }));
// 3) type-to-search input; only clicking a suggestion counts (focus stays in the box)
$('title').addEventListener('input', () => {
  const q = $('title').value.toLowerCase(); const ul = $('title-list');
  ul.innerHTML = ''; picked.title = undefined;
  if (!q) return ul.classList.add('hide');
  TITLES.filter((t) => t.toLowerCase().includes(q)).slice(0, 8).forEach((t) => { const li = document.createElement('li'); li.setAttribute('role', 'option'); li.textContent = t;
    li.addEventListener('mousedown', (e) => e.preventDefault());
    li.addEventListener('click', () => { $('title').value = t; picked.title = t; ul.classList.add('hide'); }); ul.appendChild(li); });
  ul.classList.remove('hide');
});
</script></body></html>`),
  );
  // /__result?mode=terms|unverified|another: what comes after the last click, a moment later
  //   terms: "Our Terms" (tick all → Continue) → "Choose a deposit";  unverified / another: an error
  let resultMode = '';
  app.post('/__result', (req, res) => {
    resultMode = String(req.query.mode ?? '');
    res.json({ ok: true });
  });
  // /join-home: the header's "Join Now" isn't where the recording says (a "Log in" button is there now),
  // and it ignores its first click (site scripts not ready). "Create account" reports how much the mouse moved.
  let joinState: { moves: number; joinClicks: number } | null = null;
  app.post('/__join-done', express.json(), (req, res) => {
    joinState = req.body;
    res.json({ ok: true });
  });
  app.get('/__join-state', (_req, res) => res.json(joinState));
  // /join-slow?ms=: "Join Now" works first time, but the email box takes `ms` to show up
  app.get('/join-slow', (req, res) =>
    res.type('html').send(`<header><button id="jn">Join Now</button></header><main id="m"></main><script>
document.getElementById('jn').onclick = () => {
  document.getElementById('m').innerHTML = '<h2>Join</h2><p>Loading…</p>';
  setTimeout(() => {
    document.getElementById('m').innerHTML = '<input id="join-email" type="email"><button id="ca">Create account</button>';
    document.getElementById('ca').onclick = () => fetch('/__join-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moves: 0, joinClicks: -1 }) });
  }, ${Number(req.query.ms) || 12000});
};
</script>`),
  );
  // /join-consent: a cookie / consent banner pops up just after load with a see-through layer over the whole page,
  // so "Join Now" can't be clicked until the banner is closed. "Create account" reports how the banner was closed.
  app.get('/join-consent', (_req, res) =>
    res.type('html').send(`<header><button onclick="location.href='/login-page'">Log in</button><button id="jn">Join Now</button></header>
<main id="m"></main>
<script>
let consent = 'open';
setTimeout(() => {
  const b = document.createElement('div');
  b.innerHTML = '<div id="cb-veil" style="position:fixed;inset:0;z-index:9"></div><div id="cb" style="position:fixed;left:0;right:0;bottom:0;z-index:10;background:#1e3a5f;color:#fff;padding:16px">' +
    '<p>We use cookies to serve targeted advertising on and off this site. You may change your settings at any time.</p>' +
    '<button id="cb-x" title="Close this consent banner">✕</button><button>Save</button><button>Accept All</button><button>Reject Non-Essential</button></div>';
  document.body.appendChild(b);
  b.querySelectorAll('button').forEach((btn) => (btn.onclick = () => { consent = btn.id === 'cb-x' ? 'closed' : btn.innerText; b.remove(); }));
}, 300);
document.getElementById('jn').onclick = () => {
  document.getElementById('m').innerHTML = '<input id="join-email" type="email"><button id="ca">Create account</button>';
  document.getElementById('ca').onclick = () => fetch('/__join-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moves: 0, joinClicks: 1, consent }) });
};
</script>`),
  );
  // /join-province?gate=1: after "Join Now" a "Select a province" pop-up (Ontario / Alberta) shows up first,
  // a moment later; only after a choice does the email box appear. gate=0: straight to the email box.
  app.get('/join-province', (req, res) =>
    res.type('html').send(`<header><button id="jn">Join Now</button></header><main id="m"></main><div id="modal"></div>
<script>
let province = '';
const form = () => {
  document.getElementById('m').innerHTML = '<input id="join-email" type="email"><button id="ca">Create account</button>';
  document.getElementById('ca').onclick = () => fetch('/__join-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moves: 0, joinClicks: 1, province }) });
};
document.getElementById('jn').onclick = () => {
  if (${req.query.gate === '0' ? 'true' : 'false'}) return form();
  setTimeout(() => {
    const m = document.getElementById('modal');
    m.innerHTML = '<div style="position:fixed;inset:0;background:rgba(0,0,0,.5)"><div style="background:#fff;margin:60px auto;width:400px;padding:16px"><div class="head"><button aria-label="Close">✕</button></div><h2>Select a province</h2><ul style="list-style:none;padding:0"><li><a href="#" data-p="ON"><span>Ontario</span><span>›</span></a></li><li><a href="#" data-p="AB"><span>Alberta</span><span>›</span></a></li></ul></div></div>';
    m.querySelectorAll('a').forEach((a) => (a.onclick = (e) => { e.preventDefault(); province = a.dataset.p; m.innerHTML = ''; setTimeout(form, 400); }));
  }, 700);
};
</script>`),
  );
  // /join-dead?dead=N: on the first N loads of this page "Join Now" does nothing at all (the "Join" pop-up never
  // opens); from load N+1 on it opens the "Join" pop-up and then the form. /__join-dead-reset starts the count over.
  let deadLoads = 0;
  app.post('/__join-dead-reset', (_req, res) => {
    deadLoads = 0;
    res.json({ ok: true });
  });
  app.get('/join-dead', (req, res) => {
    const dead = ++deadLoads <= (Number(req.query.dead) || 0);
    res.type('html').send(`<header><button id="jn">Join Now</button></header><main id="m"></main><script>
document.getElementById('jn').onclick = () => {
  if (${dead}) return;
  document.getElementById('m').innerHTML = '<h2>Join</h2><p>Loading…</p>';
  setTimeout(() => {
    document.getElementById('m').innerHTML = '<input id="join-email" type="email"><button id="ca">Create account</button>';
    document.getElementById('ca').onclick = () => fetch('/__join-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moves: 0, joinClicks: 1, loads: ${deadLoads} }) });
  }, 1500);
};
</script>`);
  });
  app.get('/join-home', (_req, res) =>
    res.type('html').send(`<header><button>Search</button><button onclick="location.href='/login-page'">Log in</button><button id="jn">Join Now</button></header>
<main id="m"></main>
<script>
let joinClicks = 0, moves = 0;
document.addEventListener('mousemove', () => moves++);
document.getElementById('jn').onclick = () => {
  if (++joinClicks < 2) return; // first click does nothing
  document.getElementById('m').innerHTML = '<input id="join-email" type="email"><button id="ca">Create account</button>';
  document.getElementById('ca').onclick = () => fetch('/__join-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moves, joinClicks }) }).then(() => (document.getElementById('m').innerHTML = '<h1>Welcome! Your account is ready.</h1>'));
};
</script>`),
  );
  // /verify-page?delay=ms: the first "Verify my identity" click → "We've got an issue on our end…" (after `delay`),
  // the next click → "Choose a deposit"
  app.get('/verify-page', (req, res) =>
    res.type('html').send(`<!doctype html><body><div id="note"></div><h1>What's your current job status?</h1><button id="v">Verify my identity</button><script>
let clicks = 0;
document.getElementById('v').onclick = () => {
  const n = ++clicks;
  document.getElementById('note').textContent = '';
  setTimeout(() => {
    if (n === 1) document.getElementById('note').innerHTML = '<div role="alert">We’ve got an issue on our end so we couldn’t complete verification. Try again later.</div>';
    else document.body.innerHTML = '<h1>Choose a deposit</h1><p>clicks: ' + n + '</p>';
  }, ${Number(req.query.delay) || 600});
};
</script></body>`),
  );
  let infoState: { status: string; industry: string; title: string } | null = null;
  app.post('/__info', (req, res) => {
    infoState = req.body;
    res.json({ ok: true });
  });
  app.get('/__info', (_req, res) => res.json(infoState));
  app.get('/login-page',(_req, res) => res.type('html').send('<h1>Log in</h1><input type="email"><input type="password">'));
  app.get('/welcome', (_req, res) => {
    if (!resultMode) return void res.type('html').send('<h1>Welcome! Your account is ready.</h1>');
    if (resultMode === 'toast')
      // a toast for under a second, then off to the log-in page
      return void res.type('html').send(`<!doctype html><body><p>Checking…</p><script>
setTimeout(() => { document.body.innerHTML = '<div role="status"><b>We found an account with that email.</b> If you forgot your password, you can reset it.</div>';
  setTimeout(() => (location.href = '/login-page'), 700); }, 400);
</script></body>`);
    const opt = (s: string) => `<option value="${s.replace(/"/g, '&quot;')}">${s.replace(/&/g, '&amp;')}</option>`;
    const later =
      resultMode === 'terms'
        ? `<h1>Our Terms</h1><p>Please select and agree to all Terms to continue.</p>
           <div style="height:1600px">${'<p>Terms text… </p>'.repeat(30)}</div>
           <label><input type="checkbox" id="all"> Select and agree to all Terms</label>
           <label><input type="checkbox" class="t"> Terms of use</label>
           <label style="position:relative"><input type="checkbox" class="t" style="opacity:0;position:absolute;width:1px;height:1px"> <span>Privacy policy</span></label>
           <button id="cont" disabled>Continue</button>`
        : resultMode === 'info'
          ? `<h1>Time for an information update</h1>
             <label>Job status</label><select id="jobStatus" label="Job status"><option value="" hidden>Select</option>${JOB_STATUSES.map(opt).join('')}</select>
             <div id="emp" style="display:none"><label>Job industry</label><select id="jobIndustry" label="Job industry"><option value="" hidden>Select</option>${JOB_INDUSTRIES.map(opt).join('')}</select>
             <label>Job title</label><select id="jobTitle" label="Job title"><option value="" hidden>Select</option>${JOB_TITLES.map(opt).join('')}</select></div>
             <button id="icont">Continue</button>`
          : resultMode === 'depositnow'
            ? '<h1>Deposit now with no fees</h1><p>You can always choose a deposit later.</p><button id="dcont">Continue</button>'
            : resultMode === 'unverified'
              ? '<h1>We couldn’t verify you</h1>'
              : '<h1>We found another account</h1>';
    res.type('html').send(`<!doctype html><body><p id="wait">Verifying your identity…</p><script>
const deposit = () => { document.body.innerHTML = '<p>Saving…</p>'; setTimeout(() => (document.body.innerHTML = '<h1>Choose a deposit</h1>'), 800); };
setTimeout(() => {
  document.body.innerHTML = ${JSON.stringify(later)};
  const dc = document.getElementById('dcont'); if (dc) dc.onclick = deposit;
  const js = document.getElementById('jobStatus');
  if (js) {
    js.onchange = () => (document.getElementById('emp').style.display = js.value === 'Employed' ? '' : 'none');
    document.getElementById('icont').onclick = () => {
      const v = { status: js.value, industry: document.getElementById('jobIndustry').value, title: document.getElementById('jobTitle').value };
      fetch('/__info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) });
      document.body.innerHTML = '<p>Please check:</p><p>' + v.status + '</p><button id="ok">This information is correct</button>';
      document.getElementById('ok').onclick = deposit;
    };
  }
  const all = document.getElementById('all'); if (!all) return;
  const boxes = [...document.querySelectorAll('.t')], cont = document.getElementById('cont');
  const sync = () => (cont.disabled = !(all.checked && boxes.every((b) => b.checked)));
  all.addEventListener('change', () => { boxes.forEach((b) => (b.checked = all.checked)); sync(); });
  boxes.forEach((b) => b.addEventListener('change', sync));
  cont.addEventListener('click', deposit);
}, 1500);
</script></body>`);
  });
  app.post('/__collide-next', (req, res) => {
    collideNext = Number(req.query.n ?? 1);
    res.json({ ok: true });
  });
  app.post('/api/register', (req, res) => {
    const b = req.body as Registration;
    const missing = ['email', 'password', 'firstName', 'lastName', 'dobMonth', 'dobDay', 'dobYear', 'mobile', 'address1', 'city', 'province', 'postalCode', 'jobStatus'].filter((k) => !b[k]);
    if (b.jobStatus === 'Employed' && (!b.jobIndustry || !b.jobTitle)) missing.push('job industry/title');
    if (missing.length) return void res.json({ ok: false, error: `Missing: ${missing.join(', ')}` });
    if (b.password !== b.confirmPassword) return void res.json({ ok: false, error: 'Passwords do not match' });
    if (!/^\d{2}$/.test(b.dobMonth) || !/^\d{2}$/.test(b.dobDay) || !/^\d{4}$/.test(b.dobYear)) return void res.json({ ok: false, error: 'Date of birth must be MM DD YYYY' });
    if (!/^[A-Z]\d[A-Z] ?\d[A-Z]\d$/.test(b.postalCode)) return void res.json({ ok: false, error: 'Invalid postal code' });
    if (createdBehind.has(b.email)) return void res.json({ ok: false, loginLink: true }); // made during the "unavailable" answer
    if (collideNext > 0 || registered.some((r) => r.email === b.email)) {
      collideNext = Math.max(0, collideNext - 1);
      return void res.json({ ok: false, error: 'This email is already registered.' });
    }
    if (fingerprints.has(b.fingerprint)) return void res.json({ ok: false, error: 'This device has already been used to register.' });
    fingerprints.add(b.fingerprint);
    registered.push(b);
    if (unavailableNext > 0) {
      // the account IS created, but the site answers with an error
      unavailableNext--;
      createdBehind.add(b.email);
      return void res.json({ ok: false, error: 'Service unavailable, please try again later.' });
    }
    res.json({ ok: true });
  });
  // /__unavailable-next: the next sign-up creates the account but answers "Service unavailable"
  let unavailableNext = 0;
  const createdBehind = new Set<string>();
  const logins: string[] = [];
  app.post('/__unavailable-next', (_req, res) => {
    unavailableNext = 1;
    res.json({ ok: true });
  });
  app.post('/api/login', (req, res) => {
    const { email, password } = req.body as { email: string; password: string };
    const acc = registered.find((r) => r.email === email && r.password === password);
    if (acc) logins.push(email);
    res.json({ ok: !!acc });
  });

  return new Promise<{ url: string; registered: Registration[]; logins: string[]; close: () => void }>((resolve) => {
    const server: Server = app.listen(port, '127.0.0.1', () =>
      resolve({ url: `http://127.0.0.1:${port}/signup`, registered, logins, close: () => server.close() }),
    );
  });
}
