/*
 * DemoKit: shared tools of the portfolio demos.
 * Command palette, guided tour, API trace viewer, and a live self-audit that reads the real page.
 * Plain DOM, no dependencies. Every dynamic value is written with textContent, never innerHTML.
 */
export function createKit({ name, storagePrefix, T, isFa, tour = () => [], commands = () => [], robotsNote, layer = 1000 }) {
  /* Kept outside the page: the audit reports it, so it has to start counting before anything else runs. */
  const outgoing = watchNetwork();
  const num = (value, digits = 0) => Number(value).toLocaleString(isFa() ? 'fa-IR' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!document.getElementById('demo-kit-css')) {
    const style = document.createElement('style');
    style.id = 'demo-kit-css';
    style.textContent = CSS_TEXT.replace(/LAYER/g, String(layer));
    document.head.append(style);
  }

  /* ---------- small helpers ---------- */

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
    return node;
  }

  const say = document.createElement('div');
  say.className = 'dk-say';
  say.setAttribute('role', 'status');
  say.setAttribute('aria-live', 'polite');
  let sayTimer = 0;
  function announce(text) {
    (document.querySelector('dialog[open]') || document.body).append(say);
    say.textContent = text;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => { say.textContent = ''; }, 3200);
  }

  function saveFile(file, text, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = el('a', { href: url, download: file });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = el('textarea', { class: 'dk-hidden', 'aria-hidden': 'true' });
      area.value = text;
      (document.querySelector('dialog[open]') || document.body).append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    announce(T('Copied', 'کپی شد'));
  }

  /* ---------- live API trace ---------- */

  const statusTone = status => (status === null ? 'bad' : status < 300 ? 'ok' : status === 409 || status === 419 || status === 422 || status === 429 || status === 202 ? 'warn' : 'bad');

  /*
   * list() returns the newest first: { id, at, method, path, status, ms, requestHeaders, requestBody, responseHeaders, responseBody, note }.
   * at is text that is ready to show.
   */
  function mountTrace(host, { list, clear, file = 'api-trace.json', baseUrl = 'https://api.example.com' }) {
    const rows = el('div', { class: 'dk-rows' });
    const count = el('span', { class: 'dk-muted' });
    const only = el('input', { type: 'checkbox' });
    const open = new Set();
    let shown = '';
    host.replaceChildren(el('div', { class: 'dk-trace' },
      el('div', { class: 'dk-bar' }, count,
        el('label', { class: 'dk-check' }, only, T('Errors only', 'فقط خطاها')),
        el('button', { type: 'button', class: 'dk-btn', onclick: () => saveFile(file, JSON.stringify(list(), null, 2)) }, T('Export JSON', 'خروجی JSON')),
        el('button', { type: 'button', class: 'dk-btn', onclick: () => { open.clear(); clear(); refresh(); announce(T('Trace cleared', 'فهرست پاک شد')); } }, T('Clear', 'پاک کردن'))),
      rows));
    only.addEventListener('change', () => refresh());

    function refresh() {
      const all = list();
      const items = all.filter(item => !only.checked || item.status === null || item.status >= 400);
      const key = `${only.checked}|${all.length}|${items.map(item => `${item.id}:${item.status}`).join()}`;
      if (key === shown) return;
      shown = key;
      count.textContent = T(`${num(items.length)} ${items.length === 1 ? 'request' : 'requests'}, simulated in this browser`, `${num(items.length)} درخواست، شبیه‌سازی‌شده در همین مرورگر`);
      rows.replaceChildren(...(items.length ? items.map(row) : [el('p', { class: 'dk-empty' }, T('No requests yet. Use the demo or run a failure, and they appear here.', 'هنوز درخواستی نیست. با دمو کار کنید یا یک خطا را اجرا کنید تا اینجا دیده شود.'))]));
    }

    function row(item) {
      const id = item.requestHeaders?.['Idempotency-Key'];
      const details = el('details', { class: 'dk-row' },
        el('summary', {},
          el('span', { class: `dk-code dk-${statusTone(item.status)}`, dir: 'ltr' }, item.status === null ? '---' : String(item.status)),
          el('span', { class: 'dk-path', dir: 'ltr' }, `${item.method} ${item.path}`),
          el('span', { class: 'dk-ms', dir: 'ltr' }, `${item.ms} ms`),
          item.note && el('span', { class: 'dk-note' }, item.note)));
      details.open = open.has(item.id);
      const fill = () => {
        if (details.querySelector('.dk-body')) return;
        const block = (title, value) => el('div', {}, el('h4', {}, title), el('pre', { dir: 'ltr', tabindex: '0' }, value === null || value === undefined ? T('(empty)', '(خالی)') : JSON.stringify(value, null, 2)));
        details.append(el('div', { class: 'dk-body' },
          el('p', { class: 'dk-meta' }, el('span', { dir: 'ltr' }, item.at), id && el('span', { dir: 'ltr' }, `Idempotency-Key: ${id}`)),
          el('div', { class: 'dk-pair' },
            block(T('Request', 'درخواست'), { headers: item.requestHeaders || {}, body: item.requestBody ?? null }),
            block(T('Response', 'پاسخ'), item.responseHeaders ? { headers: item.responseHeaders, body: item.responseBody ?? null } : item.responseBody)),
          el('div', { class: 'dk-bar' },
            el('button', { type: 'button', class: 'dk-btn', onclick: () => copy(toCurl(item, baseUrl)) }, T('Copy cURL', 'کپی cURL')),
            el('button', { type: 'button', class: 'dk-btn', onclick: () => copy(JSON.stringify(item, null, 2)) }, T('Copy JSON', 'کپی JSON')))));
      };
      if (details.open) fill();
      details.addEventListener('toggle', () => { if (details.open) { open.add(item.id); fill(); } else open.delete(item.id); });
      return details;
    }

    refresh();
    return { refresh };
  }

  /* ---------- live self-audit ---------- */

  const visible = node => node.checkVisibility ? node.checkVisibility({ checkVisibilityCSS: true }) : node.getClientRects().length > 0;
  function accessibleName(node) {
    const byId = (node.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => id && document.getElementById(id)?.textContent).filter(Boolean).join(' ');
    const label = node.labels ? [...node.labels].map(item => item.textContent).join(' ') : '';
    const picture = [...node.querySelectorAll('img[alt], [aria-label], svg title')].map(item => item.getAttribute('alt') || item.getAttribute('aria-label') || item.textContent).join(' ');
    const value = node.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(node.type) ? node.value : '';
    return (node.getAttribute('aria-label') || byId || label || (node.matches('input, select, textarea') ? '' : node.textContent) || picture || value || node.title || '').trim();
  }
  const describe = node => `<${node.tagName.toLowerCase()}${node.id ? ` id="${node.id}"` : ''}${node.classList.length ? ` class="${[...node.classList].slice(0, 2).join(' ')}"` : ''}>`;
  const PERSIAN = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFC]/;

  function strayPersian() {
    const found = [];
    const skip = node => node.closest('[lang="fa"], script, style, noscript, template');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (PERSIAN.test(node.data) && !skip(node.parentElement)) found.push(node.data.trim().slice(0, 40));
    for (const node of document.querySelectorAll('[aria-label], [title], [placeholder], [alt], [value]'))
      for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'value'])
        if (PERSIAN.test(node.getAttribute(name) || '') && !skip(node)) found.push(`${name}="${node.getAttribute(name).slice(0, 40)}"`);
    if (PERSIAN.test(document.title)) found.push(`title: ${document.title}`);
    return found;
  }

  function runAudit() {
    const checks = [];
    const add = (title, ok, detail, items = []) => checks.push({ title, ok, detail, items: items.slice(0, 5) });

    const controls = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch]')].filter(node => visible(node) && !node.closest('[aria-hidden="true"]'));
    const unnamed = controls.filter(node => !accessibleName(node));
    add(T('Every control has a name', 'همهٔ دکمه‌ها و ورودی‌ها نام دارند'), !unnamed.length,
      T(`${num(controls.length)} visible controls checked, ${num(unnamed.length)} without a name`, `${num(controls.length)} کنترل روی صفحه بررسی شد، ${num(unnamed.length)} بدون نام`), unnamed.map(describe));

    const images = [...document.images];
    const loaded = images.filter(image => image.complete && image.naturalWidth > 0);
    const waiting = images.filter(image => !image.complete);
    const broken = images.filter(image => image.complete && image.naturalWidth === 0);
    const fallback = images.filter(image => image.dataset.fallback === 'on');
    const noAlt = images.filter(image => !image.hasAttribute('alt'));
    add(T('Images load and have alt text', 'تصویرها باز می‌شوند و متن جایگزین دارند'), !broken.length && !noAlt.length,
      T(`${num(loaded.length)} loaded, ${num(waiting.length)} waiting, ${num(fallback.length)} on fallback, ${num(broken.length)} broken, ${num(noAlt.length)} without alt`,
        `${num(loaded.length)} باز شده، ${num(waiting.length)} در انتظار، ${num(fallback.length)} با تصویر جایگزین، ${num(broken.length)} خراب، ${num(noAlt.length)} بدون alt`), [...broken, ...noAlt].map(describe));

    const page = document.documentElement;
    const over = Math.max(0, page.scrollWidth - page.clientWidth, document.body.scrollWidth - page.clientWidth);
    add(T('No sideways scrolling', 'صفحه اسکرول افقی ندارد'), over <= 1,
      T(`Window ${num(page.clientWidth)} px, overflow ${num(over)} px`, `عرض پنجره ${num(page.clientWidth)} پیکسل، بیرون‌زدگی ${num(over)} پیکسل`));

    const fa = isFa();
    const stray = fa ? [] : strayPersian();
    const parity = page.lang === (fa ? 'fa' : 'en') && page.dir === (fa ? 'rtl' : 'ltr');
    add(T('Language and direction match', 'زبان و جهت صفحه هماهنگ‌اند'), parity && !stray.length,
      T(`lang="${page.lang}", dir="${page.dir}", ${num(stray.length)} stray Persian strings`, `زبان ${page.lang === 'fa' ? 'فارسی' : page.lang}، جهت ${page.dir === 'rtl' ? 'راست به چپ' : page.dir}`), stray);

    const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
    const twice = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
    add(T('No duplicate IDs', 'شناسهٔ تکراری در صفحه نیست'), !twice.length, T(`${num(ids.length)} IDs checked, ${num(twice.length)} repeated`, `${num(ids.length)} شناسه بررسی شد، ${num(twice.length)} تکراری`), twice);

    const robots = document.querySelector('meta[name=robots]')?.content || '';
    add(T('Search engine setting is explicit', 'تنظیم موتور جست‌وجو مشخص است'), Boolean(robots), `${robots ? `robots: ${robots}` : T('No robots tag found', 'برچسب robots پیدا نشد')}. ${robotsNote ? robotsNote() : ''}`);

    const foreign = performance.getEntriesByType('resource').filter(entry => /^https?:/.test(entry.name) && new URL(entry.name).origin !== location.origin);
    add(T('Nothing is sent to another server', 'چیزی به سرور دیگری فرستاده نمی‌شود'), !outgoing.length && !foreign.length,
      T(`${num(outgoing.length)} writes and ${num(foreign.length)} downloads from other sites since the page opened`, `از باز شدن صفحه: ${num(outgoing.length)} ارسال و ${num(foreign.length)} دریافت از سایت دیگر`), [...outgoing, ...foreign.map(entry => entry.name)]);

    let bytes = 0, keys = 0, blocked = false;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (![].concat(storagePrefix).some(prefix => key.startsWith(prefix))) continue;
        keys += 1;
        bytes += new Blob([key, localStorage.getItem(key)]).size;
      }
    } catch { blocked = true; }
    add(T('Browser storage stays small', 'فضای ذخیرهٔ مرورگر کم مصرف می‌شود'), !blocked && bytes < 2_000_000,
      blocked ? T('This browser blocks storage. The demo still works, but it forgets your choices.', 'این مرورگر ذخیره‌سازی را بسته است. دمو کار می‌کند ولی انتخاب‌ها یادش نمی‌ماند.')
        : T(`${num(bytes)} bytes in ${num(keys)} ${keys === 1 ? 'key' : 'keys'} of this demo`, `${num(bytes)} بایت در ${num(keys)} کلید این دمو`));
    return checks;
  }

  function mountAudit(host) {
    const body = el('div', {});
    const draw = () => {
      const checks = runAudit();
      const passed = checks.filter(check => check.ok).length;
      body.replaceChildren(
        el('p', { class: 'dk-score' }, T(`${num(passed)} of ${num(checks.length)} checks passed`, `${num(passed)} از ${num(checks.length)} بررسی بدون مشکل بود`)),
        el('ul', { class: 'dk-audit' }, checks.map(check => el('li', {},
          el('span', { class: `dk-code dk-${check.ok ? 'ok' : 'warn'}` }, check.ok ? T('Pass', 'سالم') : T('Warn', 'هشدار')),
          el('div', {}, el('b', {}, check.title), el('p', {}, check.detail),
            check.items.length > 0 && el('ul', { dir: 'ltr', lang: 'fa' }, check.items.map(item => el('li', {}, item))))))));
    };
    host.replaceChildren(el('div', { class: 'dk-auditbox' },
      el('div', { class: 'dk-bar' },
        el('p', { class: 'dk-muted' }, T('These checks read this page as it is right now. They are not a certificate, and they do not replace a full accessibility or security review.', 'این بررسی‌ها همین صفحه را در همین لحظه می‌خوانند. گواهی نیستند و جای بازبینی کامل دسترس‌پذیری یا امنیت را نمی‌گیرند.')),
        el('button', { type: 'button', class: 'dk-btn', onclick: () => { draw(); announce(T('Checked again', 'دوباره بررسی شد')); } }, T('Run again', 'بررسی دوباره'))),
      body));
    draw();
    return { refresh: draw };
  }

  /* ---------- command palette ---------- */

  let palette = null;
  function openPalette() {
    if (palette) return closePalette();
    const back = document.activeElement;
    const all = commands().filter(Boolean);
    let shown = all, active = 0;
    const box = el('ul', { class: 'dk-list', id: 'dk-list', role: 'listbox', 'aria-label': T('Commands', 'فرمان‌ها') });
    const input = el('input', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'dk-list', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', placeholder: T('Type a command', 'فرمان را بنویسید'), 'aria-label': T('Search commands', 'جست‌وجوی فرمان') });
    const dialog = el('dialog', { class: 'dk-palette', 'aria-label': T('Command palette', 'فهرست فرمان‌ها') }, el('div', { class: 'dk-search' }, input, el('button', { type: 'button', class: 'dk-btn', onclick: () => closePalette() }, T('Close', 'بستن'))), box);
    const draw = () => {
      let group = '';
      box.replaceChildren(...shown.flatMap((command, index) => {
        const item = el('li', { role: 'option', id: `dk-${index}`, 'aria-selected': String(index === active), onclick: () => choose(command), onpointermove: () => { if (active !== index) { active = index; mark(); } } }, el('span', {}, command.label), command.hint && el('kbd', { dir: 'ltr' }, command.hint));
        const head = command.group !== group && el('li', { class: 'dk-group', role: 'presentation' }, command.group);
        group = command.group;
        return head ? [head, item] : [item];
      }));
      if (!shown.length) box.append(el('li', { class: 'dk-empty', role: 'presentation' }, T('No command matches.', 'فرمانی با این نام نیست.')));
      mark();
    };
    const mark = () => {
      box.querySelectorAll('[role=option]').forEach((item, index) => {
        item.setAttribute('aria-selected', String(index === active));
        if (index === active) item.scrollIntoView({ block: 'nearest' });
      });
      if (shown.length) input.setAttribute('aria-activedescendant', `dk-${active}`); else input.removeAttribute('aria-activedescendant');
    };
    const choose = command => { closePalette(); command.run(); };
    input.addEventListener('input', () => {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      shown = all.filter(command => words.every(word => `${command.label} ${command.group} ${command.keywords || ''}`.toLowerCase().includes(word)));
      active = 0;
      draw();
    });
    dialog.addEventListener('keydown', event => {
      event.stopPropagation();
      if ((event.key === 'k' || event.key === 'K' || event.key === 'ن') && (event.ctrlKey || event.metaKey)) { event.preventDefault(); return closePalette(); }
      if (event.target !== input) return;
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step && shown.length) { event.preventDefault(); active = (active + step + shown.length) % shown.length; mark(); }
      if (event.key === 'Enter' && shown[active]) { event.preventDefault(); choose(shown[active]); }
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); closePalette(); });
    dialog.addEventListener('pointerdown', event => { if (event.target === dialog) closePalette(); });
    palette = { dialog, back };
    document.body.append(dialog);
    draw();
    dialog.showModal();
    input.focus();
  }
  function closePalette() {
    if (!palette) return;
    const { dialog, back } = palette;
    palette = null;
    dialog.close();
    dialog.remove();
    if (back?.isConnected) back.focus({ preventScroll: true });
  }
  addEventListener('keydown', event => {
    if (event.code !== 'KeyK' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openPalette();
  }, true);

  /* ---------- guided tour: starts only when the visitor asks for it ---------- */

  let guide = null;
  function startTour(index = 0) {
    endTour(false);
    const steps = tour();
    const back = document.activeElement;
    const card = el('div', { class: 'dk-card', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'dk-tour-title', 'aria-describedby': 'dk-tour-text' });
    const ring = el('div', { class: 'dk-ring', 'aria-hidden': 'true' });
    document.body.append(ring, card);
    guide = { card, ring, back, place: () => {}, timer: setInterval(() => guide?.place(), 250) };
    const go = at => {
      const step = steps[at];
      step.before?.();
      const target = () => (typeof step.target === 'function' ? step.target() : document.querySelector(step.target));
      target()?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
      const next = el('button', { type: 'button', class: 'dk-btn dk-main', onclick: () => (at + 1 < steps.length ? go(at + 1) : endTour()) }, at + 1 < steps.length ? T('Next', 'بعدی') : T('Finish', 'پایان'));
      card.replaceChildren(
        el('p', { class: 'dk-muted' }, T(`Step ${num(at + 1)} of ${num(steps.length)}`, `قدم ${num(at + 1)} از ${num(steps.length)}`)),
        el('h2', { id: 'dk-tour-title' }, step.title), el('p', { id: 'dk-tour-text' }, step.text),
        el('div', { class: 'dk-bar' }, next, at > 0 && el('button', { type: 'button', class: 'dk-btn', onclick: () => go(at - 1) }, T('Back', 'قبلی')), el('button', { type: 'button', class: 'dk-btn', onclick: () => endTour() }, T('Close', 'بستن'))));
      guide.place = () => {
        const rect = target()?.getBoundingClientRect();
        const seen = rect && rect.width > 0;
        ring.style.display = seen ? 'block' : 'none';
        if (seen) Object.assign(ring.style, { left: `${Math.max(4, rect.left - 6)}px`, top: `${rect.top - 6}px`, width: `${Math.min(innerWidth - 8, rect.width + 12)}px`, height: `${rect.height + 12}px` });
        const height = card.offsetHeight, width = card.offsetWidth;
        const below = seen ? rect.bottom + 18 : innerHeight / 2 - height / 2;
        const top = below + height < innerHeight - 8 ? below : seen && rect.top - height - 18 > 8 ? rect.top - height - 18 : innerHeight - height - 12;
        card.style.top = `${Math.max(8, top)}px`;
        card.style.left = `${Math.min(innerWidth - width - 8, Math.max(8, seen ? rect.left + rect.width / 2 - width / 2 : innerWidth / 2 - width / 2))}px`;
      };
      guide.place();
      next.focus({ preventScroll: true });
    };
    card.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.stopPropagation(); return endTour(); }
      if (event.key !== 'Tab') return;
      const all = [...card.querySelectorAll('button')], at = all.indexOf(document.activeElement);
      event.preventDefault();
      all[(at + (event.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    });
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    go(index);
  }
  const place = () => guide?.place();
  function endTour(focus = true) {
    if (!guide) return;
    const { card, ring, back, timer } = guide;
    guide = null;
    clearInterval(timer);
    removeEventListener('scroll', place, true);
    removeEventListener('resize', place);
    card.remove();
    ring.remove();
    if (focus && back?.isConnected) back.focus({ preventScroll: true });
  }

  return { name, el, announce, copy, saveFile, mountTrace, mountAudit, runAudit, openPalette, closePalette, startTour, endTour };
}

/* The header block of a request, ready to paste in a terminal. */
export function toCurl({ method, path, requestHeaders = {}, requestBody }, baseUrl = 'https://api.example.com') {
  const quote = text => `'${String(text).replace(/'/g, `'\\''`)}'`;
  const parts = [`curl -X ${method} ${quote(baseUrl + path)}`, ...Object.entries(requestHeaders).map(([key, value]) => `-H ${quote(`${key}: ${value}`)}`)];
  if (requestBody !== undefined && requestBody !== null) parts.push(`--data ${quote(JSON.stringify(requestBody))}`);
  return parts.join(' \\\n  ');
}

/* A cell that starts like a formula would run in Excel, so it gets a quote mark in front. Plain numbers stay numbers. */
export function csvCell(value) {
  const text = String(value ?? '');
  const risky = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text);
  return `"${(risky ? `'${text}` : text).replace(/"/g, '""')}"`;
}

/* Counts requests that write to another server. It only watches; it does not block anything. */
function watchNetwork() {
  if (window.__dkOutgoing) return window.__dkOutgoing;
  const seen = (window.__dkOutgoing = []);
  const note = (method, url) => {
    try {
      const target = new URL(url, location.href);
      if (/^https?:/.test(target.protocol) && target.origin !== location.origin && !/^(GET|HEAD)$/i.test(method)) seen.push(`${method} ${target.origin}`);
    } catch { /* not a URL */ }
  };
  const realFetch = window.fetch, realOpen = XMLHttpRequest.prototype.open, realBeacon = navigator.sendBeacon;
  window.fetch = function (input, init) { note(init?.method || input?.method || 'GET', input?.url || input); return realFetch.apply(this, arguments); };
  XMLHttpRequest.prototype.open = function (method, url) { note(method, url); return realOpen.apply(this, arguments); };
  if (realBeacon) navigator.sendBeacon = function (url) { note('POST', url); return realBeacon.apply(navigator, arguments); };
  addEventListener('submit', event => { if (!event.defaultPrevented) note(event.target.method || 'GET', event.target.action); });
  return seen;
}

/* Each demo sets the --dk-* colors to its own palette. */
const CSS_TEXT = `
.dk-trace, .dk-auditbox, .dk-palette, .dk-card, .dk-say { color: var(--dk-ink, #17272b); font-size: 14px; line-height: 1.6; text-align: start; }
.dk-trace *, .dk-auditbox *, .dk-palette *, .dk-card * { box-sizing: border-box; }
.dk-trace :is(p, h4, pre, ul), .dk-auditbox :is(p, ul), .dk-palette ul, .dk-card :is(p, h2) { margin: 0; padding: 0; }
.dk-hidden { position: fixed; opacity: 0; }
.dk-muted { color: var(--dk-soft, #586a6e); font-size: 13px; }
.dk-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block: 0 10px; }
.dk-bar > :first-child { flex: 1 1 200px; }
.dk-body .dk-bar > :first-child, .dk-card .dk-bar > :first-child { flex: none; }
.dk-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 4px 12px; border: 1px solid var(--dk-line, #dfe7e5); border-radius: 8px; background: var(--dk-raise, #fff); color: inherit; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; transition: border-color .15s, background .15s; }
.dk-btn:hover { border-color: var(--dk-accent, #1b5a4e); }
.dk-main { background: var(--dk-accent, #1b5a4e); border-color: var(--dk-accent, #1b5a4e); color: var(--dk-on, #fff); }
.dk-btn:focus-visible, .dk-row summary:focus-visible, .dk-body pre:focus-visible { outline: 2px solid var(--dk-accent, #1b5a4e); outline-offset: 2px; }
.dk-check { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; font-size: 13px; cursor: pointer; }
.dk-check input { width: 16px; height: 16px; accent-color: var(--dk-accent, #1b5a4e); }
.dk-row { border-block-start: 1px solid var(--dk-line, #dfe7e5); }
.dk-row summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 44px; padding: 6px 2px; cursor: pointer; list-style: none; }
.dk-row summary::-webkit-details-marker { display: none; }
.dk-row summary:hover { background: var(--dk-hover, rgb(127 127 127 / .08)); }
.dk-code, .dk-path, .dk-ms, .dk-meta, .dk-body pre { font-family: var(--dk-mono, "JetBrains Mono", ui-monospace, Consolas, monospace); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.dk-code { flex: none; min-width: 46px; padding: 1px 7px; border-radius: 6px; text-align: center; font-weight: 700; }
.dk-auditbox .dk-code { font-family: inherit; min-width: 56px; }
.dk-ok { background: var(--dk-ok-bg, #e2f3ea); color: var(--dk-ok, #14613f); }
.dk-warn { background: var(--dk-warn-bg, #fbeed7); color: var(--dk-warn, #7a4a00); }
.dk-bad { background: var(--dk-bad-bg, #fde8e6); color: var(--dk-bad, #a11d16); }
.dk-path { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; text-align: left; }
.dk-ms, .dk-note { color: var(--dk-soft, #586a6e); }
.dk-note { font-size: 12.5px; }
.dk-meta { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--dk-soft, #586a6e); overflow-wrap: anywhere; }
.dk-body { padding: 2px 2px 14px; }
.dk-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 10px; margin-block: 8px; }
.dk-pair > div { min-width: 0; }
.dk-pair h4 { font-size: 12.5px; }
.dk-body pre { max-height: 260px; overflow: auto; padding: 10px; border-radius: 8px; background: var(--dk-code-bg, #0f1b1e); color: var(--dk-code-ink, #d9e6e3); white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; line-height: 1.55; }
.dk-empty { padding: 20px 4px !important; color: var(--dk-soft, #586a6e); }
.dk-score { font-size: 17px; font-weight: 800; }
.dk-audit { list-style: none; }
.dk-audit > li { display: flex; gap: 12px; align-items: flex-start; padding: 10px 2px; border-block-start: 1px solid var(--dk-line, #dfe7e5); }
.dk-score + .dk-audit { margin-top: 8px; }
.dk-audit p { color: var(--dk-soft, #586a6e); font-size: 13px; overflow-wrap: anywhere; }
.dk-audit ul { list-style: none; font: 12px/1.6 var(--dk-mono, ui-monospace, Consolas, monospace); overflow-wrap: anywhere; }
.dk-palette { width: min(560px, calc(100vw - 24px)); max-width: none; max-height: min(520px, 76dvh); margin: 12dvh auto auto; padding: 0; border: 1px solid var(--dk-line, #dfe7e5); border-radius: 14px; background: var(--dk-panel, #fff); box-shadow: 0 24px 60px rgb(0 0 0 / .35); overflow: hidden; }
.dk-palette[open] { display: flex; flex-direction: column; }
.dk-palette::backdrop { background: rgb(8 14 18 / .55); }
.dk-search { display: flex; gap: 8px; align-items: center; padding: 10px; border-block-end: 1px solid var(--dk-line, #dfe7e5); }
.dk-search input { flex: 1; min-width: 0; height: 44px; padding: 0 10px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 16px; outline: none; }
.dk-search:focus-within { box-shadow: inset 0 -2px 0 var(--dk-accent, #1b5a4e); }
.dk-search .dk-btn { min-height: 44px; }
.dk-list { list-style: none; overflow-y: auto; padding: 6px !important; }
.dk-list [role=option] { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; padding: 6px 12px; border-radius: 8px; cursor: pointer; }
.dk-list [aria-selected=true] { background: var(--dk-hover, rgb(127 127 127 / .14)); box-shadow: inset 0 0 0 1px var(--dk-accent, #1b5a4e); }
.dk-list kbd { font: 12px var(--dk-mono, ui-monospace, Consolas, monospace); color: var(--dk-soft, #586a6e); }
.dk-group { padding: 10px 12px 2px; font-size: 12.5px; font-weight: 700; color: var(--dk-soft, #586a6e); }
.dk-card { position: fixed; z-index: calc(LAYER + 2); width: min(350px, calc(100vw - 16px)); padding: 16px 18px; border: 1px solid var(--dk-line, #dfe7e5); border-radius: 14px; background: var(--dk-panel, #fff); box-shadow: 0 18px 50px rgb(0 0 0 / .35); }
.dk-card h2 { font-size: 17px; line-height: 1.4; font-weight: 800; margin-block: 2px 6px; }
.dk-card .dk-bar { margin: 14px 0 0; }
.dk-card .dk-btn { min-height: 44px; }
.dk-ring { position: fixed; z-index: calc(LAYER + 1); pointer-events: none; border: 2px solid var(--dk-accent, #1b5a4e); border-radius: 12px; box-shadow: 0 0 0 200vmax rgb(8 14 18 / .5); }
.dk-say:empty { display: none; }
.dk-say { position: fixed; z-index: calc(LAYER + 3); inset-block-end: 24px; left: 50%; transform: translateX(-50%); padding: 9px 16px; border-radius: 10px; background: var(--dk-ink, #17272b); color: var(--dk-panel, #fff); font-size: 13.5px; font-weight: 600; }
@media (max-width: 767px), (pointer: coarse) { .dk-btn, .dk-check { min-height: 44px; min-width: 44px; } }
@media print { .dk-card, .dk-ring, .dk-say, .dk-palette { display: none !important; } }
@media (prefers-reduced-motion: reduce) { .dk-btn { transition: none; } }
`;
