// Injected into every page/frame while recording. Sends user actions to the bot via window.__autoregRecord.
(() => {
  if (window.__autoregInstalled) return;
  window.__autoregInstalled = true;

  const send = (ev) => {
    try {
      if (window.__autoregRecord) window.__autoregRecord(ev);
    } catch (e) {
      /* recorder gone */
    }
  };

  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));
  const q = (s) => String(s).replace(/"/g, '\\"');
  const clean = (s, n = 80) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

  // ids that look auto-generated are unstable between page loads
  const goodId = (id) => id && !/^\d|^:|\d{4,}|[a-f0-9]{8,}|^(react|ember|mui|radix|headlessui|base-ui)[-_:]|__|_r_[0-9a-z]*_|:r[0-9a-z]+:|«r/.test(id);

  const unique = (sel, root = document) => {
    try {
      return root.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  };

  function labelOf(el) {
    if (el.labels && el.labels[0]) return clean(el.labels[0].innerText);
    const al = el.getAttribute('aria-label');
    if (al) return clean(al);
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const t = lb.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
      if (clean(t)) return clean(t);
    }
    return clean(el.getAttribute('label') || el.getAttribute('placeholder') || el.getAttribute('title') || '');
  }

  function roleOf(el) {
    const r = el.getAttribute('role');
    if (r) return r;
    const t = el.tagName.toLowerCase();
    if (t === 'button' || (t === 'input' && /^(submit|button|reset)$/.test(el.type))) return 'button';
    if (t === 'a' && el.hasAttribute('href')) return 'link';
    return undefined;
  }

  function textOf(el) {
    if (el.tagName === 'INPUT') return clean(el.value, 60);
    return clean(el.innerText || el.textContent, 60);
  }

  function cssPath(el) {
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement && parts.length < 7) {
      if (el.id && goodId(el.id)) {
        parts.unshift('#' + esc(el.id));
        break;
      }
      let p = el.tagName.toLowerCase();
      const parent = el.parentElement;
      if (parent) {
        const sibs = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
        if (sibs.length > 1) p += `:nth-of-type(${sibs.indexOf(el) + 1})`;
      }
      parts.unshift(p);
      el = parent;
    }
    return parts.join(' > ');
  }

  function selectorsFor(el) {
    const tag = el.tagName.toLowerCase();
    const list = [];
    if (el.id && goodId(el.id)) list.push('#' + esc(el.id));
    for (const a of ['data-testid', 'data-test', 'data-cy', 'data-qa']) {
      const v = el.getAttribute(a);
      if (v) list.push(`[${a}="${q(v)}"]`);
    }
    const name = el.getAttribute('name');
    if (name) list.push(`${tag}[name="${q(name)}"]`);
    const al = el.getAttribute('aria-label');
    if (al) list.push(`${tag}[aria-label="${q(al)}"]`);
    const ph = el.getAttribute('placeholder');
    if (ph) list.push(`${tag}[placeholder="${q(ph)}"]`);
    const lab = el.getAttribute('label');
    if (lab) list.push(`${tag}[label="${q(lab)}"]`);
    if (tag === 'input' && el.type && !['text'].includes(el.type)) list.push(`input[type="${el.type}"]`);
    list.push(cssPath(el));

    const uniq = [...new Set(list)];
    const root = el.getRootNode && el.getRootNode().querySelectorAll ? el.getRootNode() : document; // shadow root or document
    const good = uniq.filter((s) => unique(s, root));
    const ordered = good.length ? [...good, ...uniq.filter((s) => !good.includes(s))] : uniq;
    return {
      css: ordered[0],
      alternates: ordered.slice(1),
      text: ['button', 'link', 'option', 'menuitem', 'tab', 'radio'].includes(roleOf(el) || '') || tag === 'a' || tag === 'button' ? textOf(el) || undefined : undefined,
      role: roleOf(el),
      label: labelOf(el) || undefined,
      tag,
      inputType: tag === 'input' ? el.type : undefined,
    };
  }

  // the caption of a field that has no <label for> / aria-label (e.g. a floating "JOB STATUS" caption in the same box)
  // (the nearest caption BEFORE the field, looking only a few levels up)
  function nearbyCaption(el) {
    let box = el.parentElement;
    for (let i = 0; box && i < 3; i++, box = box.parentElement) {
      const caps = Array.from(box.querySelectorAll('label, legend, [class*="label" i]')).filter(
        (c) => !c.contains(el) && c.getClientRects().length > 0 && clean(c.innerText).length > 0 && c.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      if (caps.length) return clean(caps[caps.length - 1].innerText);
    }
    return '';
  }

  const hasRealLabel = (el) => !!((el.labels && el.labels[0]) || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));

  // the field's own name / id / label / placeholder decide first; a caption near it only when those say nothing
  function guessField(el) {
    const own = [el.name, el.id, el.getAttribute('autocomplete'), el.getAttribute('aria-label'), el.getAttribute('label'), el.getAttribute('placeholder'), labelOf(el)];
    const first = guessFrom(el, own.filter(Boolean).join(' ').toLowerCase());
    if (first !== 'none' || hasRealLabel(el)) return first;
    return guessFrom(el, [...own, nearbyCaption(el)].filter(Boolean).join(' ').toLowerCase());
  }

  function guessFrom(el, h) {
    const type = (el.type || '').toLowerCase();
    // verification code: one box (autocomplete="one-time-code", "Code", "OTP"…) or one box per digit
    if (type !== 'email' && type !== 'password') {
      const oneDigit = el.maxLength === 1 && /^(text|tel|number|)$/.test(type);
      if (/one-time-code/.test(h) || /\botp\b|one.?time|verification|security.?code|\bcode\b|\bdigit/.test(h) || oneDigit) return 'otp';
    }
    if (type === 'password' || /password|passcode/.test(h)) return /confirm|repeat|re-?enter|again|verify/.test(h) ? 'confirmPassword' : 'password';
    if (type === 'email' || /e-?mail/.test(h)) return /confirm|repeat|re-?enter|again|verify/.test(h) ? 'confirmEmail' : 'email';
    if (/signature|e-?sign/.test(h)) return 'eSignature'; // before the name checks ("Signature (full name)")
    if (/first.?name|given.?name|fname/.test(h)) return 'firstName';
    if (/middle/.test(h)) return 'middleName';
    if (/last.?name|surname|family.?name|lname/.test(h)) return 'lastName';
    if (/job.?status|employment.?status|employment/.test(h)) return 'jobStatus';
    if (/industry|sector/.test(h)) return 'jobIndustry';
    if (/job.?title|occupation|position|profession/.test(h)) return 'jobTitle';
    if (/birth|dob|bday/.test(h) || type === 'date') {
      if (/month|\bmm\b/.test(h)) return 'dobMonth';
      if (/day|\bdd\b/.test(h)) return 'dobDay';
      if (/year|yyyy/.test(h)) return 'dobYear';
      return 'dob';
    }
    if (/\bmonth\b|^mm$/.test(h)) return 'dobMonth';
    if (/\bday\b|^dd$/.test(h)) return 'dobDay';
    if (/\byear\b|^yyyy$/.test(h)) return 'dobYear';
    if (type === 'tel' || /phone|mobile|cell|\btel\b/.test(h)) return 'mobile';
    if (/address.?(line)?.?2|apt|suite|unit|address2/.test(h)) return 'address2';
    if (/address|street/.test(h)) return 'address1';
    if (/city|town|municipality/.test(h)) return 'city';
    if (/province|state|region|territory/.test(h)) return 'province';
    if (/postal|zip|postcode/.test(h)) return 'postalCode';
    return 'none';
  }

  const SUBMIT_TEXT = /^(submit|sign ?up|register|create( my)? account|finish|complete( registration)?|get started|join)\b/i;
  const NEXT_TEXT = /^(next|continue|proceed|save|confirm|verify)\b/i;
  const TEXT_INPUT = /^(text|email|password|tel|number|search|url|date|datetime-local|month|week|time)$/;

  // ---- custom dropdowns ----
  // Remember the last dropdown box the user opened; when they then click an option in a list, record
  // ONE "select" step on that box (with the option's text) instead of "click box / type search / click option".
  const COMBO = '[role=combobox], [aria-haspopup=listbox], [aria-haspopup=true], [aria-haspopup=menu], input[readonly], input[aria-autocomplete], input[aria-expanded], button[aria-expanded]';
  const OPTION = '[role=option], [role=menuitem], [role=menuitemradio], [role=treeitem]';
  let opened = null; // { el, at }
  // search boxes of opened dropdowns (focused right after opening, or inside the popup, and not a labelled form field)
  const searchBoxes = new WeakSet();
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.composedPath ? e.composedPath()[0] : e.target;
      if (!opened || !(el instanceof HTMLInputElement) || el === opened.el || opened.el.contains(el)) return;
      const soon = Date.now() - opened.at < 1500;
      if ((soon || inPopup(el)) && !hasRealLabel(el)) searchBoxes.add(el);
    },
    true,
  );
  const inPopup = (el) => !!el.closest('[role=listbox], [role=menu], [role=dialog], [class*="popover" i], [class*="dropdown-menu" i]');
  function optionOf(el) {
    const o = el.closest(OPTION);
    if (o) return o;
    const c = el.closest('li, [class*="option" i]');
    if (!c || c.matches('select, option')) return null;
    if (clean(c.innerText || c.textContent, 200).length > 100) return null; // a whole list, not one entry
    return c.closest('[role=listbox], [role=menu], ul, [class*="menu" i], [class*="list" i], [class*="dropdown" i], [class*="popover" i], [class*="options" i]') ? c : null;
  }

  // ---- clicks ----
  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return;
      const target = e.composedPath ? e.composedPath()[0] : e.target;
      if (!(target instanceof Element)) return;
      if (target.closest('#__autoreg_badge')) return;

      if (opened && Date.now() - opened.at < 60000 && opened.el.isConnected && (!opened.el.contains(target) || target.closest(OPTION))) {
        const opt = optionOf(target);
        const value = opt && clean(opt.innerText || opt.textContent, 100);
        if (value) {
          send({ kind: 'select', selector: selectorsFor(opened.el), value, field: guessField(opened.el), viaOption: true, t: Date.now() });
          opened = null;
          return;
        }
      }
      const combo = target.closest(COMBO);
      // a search box inside the open list is not a new dropdown
      if (combo && !(opened && inPopup(combo) && Date.now() - opened.at < 60000)) opened = { el: combo, at: Date.now() };

      const el =
        target.closest('button, a, [role=button], [role=option], [role=menuitem], [role=tab], [role=checkbox], [role=radio], [role=combobox], input, select, textarea, label, summary') ||
        target;
      const tag = el.tagName.toLowerCase();
      // typing targets are recorded on change, not on click
      if (tag === 'select' || tag === 'textarea') return;
      if (tag === 'input' && (TEXT_INPUT.test(el.type) || el.type === 'checkbox' || el.type === 'radio')) return;
      // clicking a label that toggles a checkbox/radio is recorded through the input's change event
      if (tag === 'label' && el.control && /^(checkbox|radio)$/.test(el.control.type)) return;

      const sel = selectorsFor(el);
      // a styled checkbox / switch (<button role="checkbox" aria-checked>): record the state the click leaves it in
      if (/^(checkbox|switch)$/.test(el.getAttribute('role') || '') && tag !== 'input') {
        send({ kind: el.getAttribute('aria-checked') === 'true' ? 'uncheck' : 'check', selector: sel, field: 'none', t: Date.now() });
        return;
      }
      const text = sel.text || '';
      const formSubmit = (tag === 'button' && el.type === 'submit' && !!el.form) || (tag === 'input' && el.type === 'submit');
      const isNext = NEXT_TEXT.test(text);
      const isSubmit = SUBMIT_TEXT.test(text) || (formSubmit && !isNext);
      send({ kind: 'click', selector: sel, isSubmit, checkRules: isSubmit || isNext || formSubmit, field: 'none', t: Date.now() });
    },
    true,
  );

  // ---- value changes ----
  const onChange = (e) => {
      const el = e.composedPath ? e.composedPath()[0] : e.target;
      if (!(el instanceof Element)) return;
      if (searchBoxes.has(el)) return; // typing in a dropdown's search box: part of picking the option
      const tag = el.tagName.toLowerCase();
      // native dropdowns may be changed by keyboard/automation helpers too; other inputs must be real user input
      if (!e.isTrusted && tag !== 'select') return;
      const sel = selectorsFor(el);
      if (tag === 'select') {
        const opt = el.options[el.selectedIndex];
        send({ kind: 'select', selector: sel, value: clean(opt ? opt.textContent : el.value), field: guessField(el), t: Date.now() });
      } else if (tag === 'input' && (el.type === 'checkbox' || el.type === 'radio')) {
        if (el.type === 'radio') sel.text = labelOf(el) || el.value;
        send({ kind: el.checked ? 'check' : 'uncheck', selector: sel, field: 'none', t: Date.now() });
      } else if (tag === 'input' || tag === 'textarea') {
        send({ kind: 'fill', selector: sel, value: el.value, field: guessField(el), t: Date.now() });
      }
  };
  document.addEventListener('change', onChange, true);

  // "change" doesn't leave a shadow DOM component (web-component forms), so it never reaches the
  // document listener above. When focus enters a field inside a shadow root, listen on the field itself.
  const watched = new WeakSet();
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.composedPath ? e.composedPath()[0] : e.target;
      if (!(el instanceof Element) || watched.has(el)) return;
      if (!(el.getRootNode() instanceof ShadowRoot)) return;
      watched.add(el);
      el.addEventListener('change', onChange);
    },
    true,
  );

  // ---- small on-page badge so it's obvious recording is on ----
  const badge = () => {
    if (window.top !== window || document.getElementById('__autoreg_badge')) return;
    const b = document.createElement('div');
    b.id = '__autoreg_badge';
    b.textContent = '● REC - Lancaster Helper';
    b.style.cssText =
      'position:fixed;z-index:2147483647;right:12px;bottom:12px;background:#b91c1c;color:#fff;font:600 12px system-ui;padding:6px 10px;border-radius:999px;box-shadow:0 2px 8px rgba(0,0,0,.3);pointer-events:none;opacity:.9';
    document.documentElement.appendChild(b);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', badge);
  else badge();
})();
