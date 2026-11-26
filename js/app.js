import { CONFIG } from './config.js';
import { LANGS, T, makeT } from './i18n.js';
import { createStore } from './store.js';
import { drawSample, sampleCount } from './samples.js';
import { makeZip, dataUrlToBytes } from './zip.js';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const money = (x) => `${Number(x).toFixed(2)} ${CONFIG.currency}`;
const fmtById = (id) => CONFIG.formats.find((f) => f.id === id);
const fmtLabel = (id) => `${id.replace('x', '×')} ${t('cm')}`;
const p2 = (n) => String(n).padStart(2, '0');
const time = (ts) => { const d = new Date(ts); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

/* ---------- room / storage ---------- */
const params = new URLSearchParams(location.search);
let room = params.get('room');
if (CONFIG.dbUrl && !room) {
  room = ls.get('ppRoom') || `${rand(4)}-${rand(4)}-${rand(4)}`;
  params.set('room', room);
  history.replaceState(null, '', `?${params}${location.hash}`);
}
if (CONFIG.dbUrl && room) ls.set('ppRoom', room);
const store = createStore(CONFIG, room);

/* ---------- state ---------- */
const newDraft = () => ({ format: null, paper: null, photos: [], allCopies: 1, customer: { name: '', email: '', phone: '' } });
const S = {
  lang: LANGS[params.get('lang')] ? params.get('lang') : ls.get('ppLang', 'ka'),
  orders: [], mail: [], loaded: false,
  draft: newDraft(), step: 0, errors: {},
  open: new Set(), photoCache: {}, filter: 'all',
  busy: null, payError: false, known: null, readySeen: new Set(), flash: new Set(), modal: null,
};
const t = makeT(() => S.lang);
const tl = (lang, key, vars) => makeT(() => lang)(key, vars);
const route = () => (location.hash.replace(/^#/, '') || '/').split('/').filter(Boolean);
const go = (h) => { if (location.hash === `#${h}`) render(); else location.hash = h; };
const myIds = () => ls.get('ppMy', []);
const byId = (id) => S.orders.find((o) => o.id === id);
const draftPrints = () => S.draft.photos.reduce((s, p) => s + p.copies, 0);
const draftTotal = () => (S.draft.format ? draftPrints() * fmtById(S.draft.format).price : 0);

function statusOf(o) {
  if (o.payment?.status !== 'paid') return { key: o.payment?.status === 'failed' ? 'payFail' : 'stPending', cls: 'wait' };
  return { new: { key: 'stNew', cls: 'new' }, printing: { key: 'stPrinting', cls: 'work' }, ready: { key: 'stReady', cls: 'ready' }, issued: { key: 'stIssued', cls: 'done' } }[o.status] || { key: 'stNew', cls: 'new' };
}

/* ---------- photos ---------- */
function scaled(src, w, h, max, q) {
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
function toPhoto(src, w, h, name) {
  return { name, copies: S.draft.allCopies, w, h, data: scaled(src, w, h, CONFIG.photoMaxSide, 0.86), thumb: scaled(src, w, h, CONFIG.thumbSide, 0.72) };
}
async function fileToPhoto(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); });
  }
  return toPhoto(src, src.width, src.height, file.name.replace(/\.[^.]+$/, '') + '.jpg');
}
async function addFiles(files) {
  const left = CONFIG.maxPhotos - S.draft.photos.length;
  for (const f of [...files].filter((x) => x.type.startsWith('image/')).slice(0, left)) {
    try { S.draft.photos.push(await fileToPhoto(f)); } catch { /* unreadable image: skip */ }
    render();
  }
}
function addSamples() {
  const start = S.draft.photos.filter((p) => p.sample).length;
  for (let i = 0; i < 3 && S.draft.photos.length < CONFIG.maxPhotos; i++) {
    const { canvas, name } = drawSample(start + i);
    const n = Math.floor((start + i) / sampleCount());
    S.draft.photos.push({ ...toPhoto(canvas, canvas.width, canvas.height, n ? name.replace('.jpg', `-${n + 1}.jpg`) : name), sample: true });
  }
  render();
}

/* ---------- order actions ---------- */
function genNumber() {
  for (;;) { const n = `KE-${1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000)}`; if (!S.orders.some((o) => o.number === n)) return n; }
}
async function submitOrder() {
  const d = S.draft, c = d.customer;
  S.errors = {};
  if (!c.name.trim()) S.errors.name = t('nameBad');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email.trim())) S.errors.email = t('emailBad');
  if (Object.keys(S.errors).length) return render();
  const id = `o${Date.now().toString(36)}${rand(5)}`;
  const order = {
    id, number: genNumber(), createdAt: Date.now(), lang: S.lang, format: d.format, paper: d.paper,
    items: d.photos.map((p, i) => ({ name: `${String(i + 1).padStart(2, '0')}_${p.name}`, copies: p.copies })),
    prints: draftPrints(), total: Math.round(draftTotal() * 100) / 100,
    customer: { name: c.name.trim(), email: c.email.trim(), phone: c.phone.trim() },
    payment: { status: 'pending', method: 'bog-test' }, status: 'new',
  };
  try {
    S.busy = { done: 0, of: d.photos.length }; render();
    await store.saveOrder(order);
    for (let i = 0; i < d.photos.length; i++) {
      const p = d.photos[i];
      await store.savePhoto(id, i, { name: order.items[i].name, copies: p.copies, thumb: p.thumb, data: p.data });
      S.busy.done = i + 1; render();
    }
    ls.set('ppMy', [...myIds(), id]);
    S.busy = null; S.payError = false;
    go(`/pay/${id}`);
  } catch (e) {
    S.busy = null; toast(`${t('offline')} (${e.message})`); render();
  }
}
async function pay(id, ok) {
  const o = byId(id); if (!o || S.busy) return;
  S.busy = { pay: true }; S.payError = false; render();
  await new Promise((r) => setTimeout(r, 1500));
  try {
    if (ok) {
      const now = Date.now();
      await store.updateOrder(id, { 'payment/status': 'paid', 'payment/paidAt': now, 'payment/txn': `TEST-${rand(8).toUpperCase()}` });
      await store.addMail({ id: `m${now.toString(36)}${rand(4)}`, type: 'confirm', orderId: id, to: o.customer.email, at: now });
      S.draft = newDraft(); S.step = 0; S.busy = null;
      go(`/done/${id}`);
    } else {
      await store.updateOrder(id, { 'payment/status': 'failed' });
      S.busy = null; S.payError = true; render();
    }
  } catch (e) { S.busy = null; toast(`${t('offline')} (${e.message})`); render(); }
}
async function setStatus(id, status) {
  const o = byId(id); if (!o) return;
  const now = Date.now();
  try {
    if (status === 'printing') await store.updateOrder(id, { status, printingAt: now });
    if (status === 'issued') await store.updateOrder(id, { status, issuedAt: now });
    if (status === 'ready') {
      await store.updateOrder(id, { status, readyAt: now, notifiedAt: now });
      await store.addMail({ id: `m${now.toString(36)}${rand(4)}`, type: 'ready', orderId: id, to: o.customer.email, at: now });
      toast(`✉️ ${t('notified')}: ${o.number}`);
    }
  } catch (e) { toast(`${t('offline')} (${e.message})`); }
}
async function toggleOrder(id) {
  if (S.open.has(id)) S.open.delete(id); else {
    S.open.add(id);
    if (!S.photoCache[id]) { render(); try { S.photoCache[id] = await store.loadPhotos(id); } catch { S.photoCache[id] = []; } }
  }
  render();
}
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function downloadOne(id, i) {
  const p = S.photoCache[id]?.[i]; if (!p) return;
  saveBlob(new Blob([dataUrlToBytes(p.data)], { type: 'image/jpeg' }), p.name);
}
function downloadAll(id) {
  const o = byId(id), ph = S.photoCache[id]; if (!o || !ph?.length) return;
  const files = ph.map((p) => ({ name: `${o.number}_${o.format}_${o.paper}/x${p.copies}_${p.name}`, bytes: dataUrlToBytes(p.data) }));
  saveBlob(makeZip(files), `${o.number}.zip`);
}

/* ---------- ui bits ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}
function beep() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.08, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.35);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.36);
  } catch { /* no audio */ }
}
const badge = (o) => { const s = statusOf(o); return `<span class="badge ${s.cls}">${t(s.key)}</span>`; };
function linkFor(hash) {
  const p = new URLSearchParams(); if (room) p.set('room', room); p.set('lang', S.lang);
  return `${location.origin}${location.pathname}?${p}#${hash}`;
}
function qrSvg(text) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

/* ---------- views ---------- */
function vHeader(r) {
  const staff = r[0] === 'staff';
  return `
  <div class="demobar">${t('demoBar')}</div>
  <header class="top">
    <a class="brand" href="#/"><span class="logo">K</span><span><b>${esc(CONFIG.shop.name)}</b><small>${esc(CONFIG.shop.address[S.lang])}</small></span></a>
    <div class="tools">
      <div class="seg" role="tablist">
        <a href="#/" class="${staff ? '' : 'on'}">${t('roleCustomer')}</a>
        <a href="#/staff" class="${staff ? 'on' : ''}">${t('roleStaff')}</a>
      </div>
      <div class="langs">${Object.keys(LANGS).map((l) => `<button data-act="lang" data-v="${l}" class="${l === S.lang ? 'on' : ''}" title="${LANGS[l]}">${l.toUpperCase()}</button>`).join('')}</div>
      <button class="icon" data-act="share" title="${t('share')}" aria-label="${t('share')}">⇄</button>
    </div>
  </header>`;
}
function vFooter() {
  return `<footer class="foot">
    <a href="#/about">${t('aboutLink')}</a><a href="#/mail">✉️ ${t('mailbox')}${S.mail.length ? ` (${S.mail.length})` : ''}</a>
    <span class="mode">${store.mode === 'shared' ? `● ${esc(room)}` : '○ local'}</span>
  </footer>`;
}
function vPrices() {
  return `<section class="card"><h2>${t('pricesTitle')}</h2>
    <div class="prices">${CONFIG.formats.map((f) => `<div><b>${fmtLabel(f.id)}</b><span>${money(f.price)}</span></div>`).join('')}</div>
    ${CONFIG.pricesAreDemo ? `<p class="note">⚠︎ ${t('pricesDemo')}</p>` : ''}</section>`;
}
function vLanding() {
  const mine = S.orders.filter((o) => myIds().includes(o.id));
  return `
  <section class="hero">
    <div><h1>${t('heroTitle')}</h1><p>${t('heroText')}</p>
    <a class="btn primary big" href="#/order">${t('heroCta')} →</a></div>
    <div class="stack" aria-hidden="true"><i></i><i></i><i></i></div>
  </section>
  <ol class="how">${['how1', 'how2', 'how3', 'how4'].map((k, i) => `<li><span>${i + 1}</span>${t(k)}</li>`).join('')}</ol>
  ${mine.length ? `<section class="card"><h2>${t('myOrders')}</h2>${mine.map((o) => `<a class="row" href="#/track/${o.id}"><b>${o.number}</b><span>${fmtLabel(o.format)} · ${o.prints} ${t('prints')} · ${money(o.total)}</span>${badge(o)}</a>`).join('')}</section>` : ''}
  ${vPrices()}`;
}
function vSteps() {
  const names = ['sFormat', 'sPaper', 'sPhotos', 'sContact'];
  return `<div class="steps">${names.map((k, i) => `<div class="${i === S.step ? 'cur' : i < S.step ? 'ok' : ''}"><span>${i < S.step ? '✓' : i + 1}</span><em>${t(k)}</em></div>`).join('')}</div>`;
}
function vWizard() {
  const d = S.draft;
  let body = '', canNext = false;
  if (S.step === 0) {
    canNext = !!d.format;
    body = `<h1>${t('qFormat')}</h1><div class="grid formats">${CONFIG.formats.map((f) => `
      <button class="opt ${d.format === f.id ? 'on' : ''}" data-act="format" data-v="${f.id}">
        ${f.popular ? `<span class="tag">${t('popular')}</span>` : ''}
        <span class="paper" style="--w:${f.w};--h:${f.h}"></span>
        <b>${fmtLabel(f.id)}</b><small>${money(f.price)} · ${t('perPrint')}</small>
      </button>`).join('')}</div>${CONFIG.pricesAreDemo ? `<p class="note">⚠︎ ${t('pricesDemo')}</p>` : ''}`;
  } else if (S.step === 1) {
    canNext = !!d.paper;
    body = `<h1>${t('qPaper')}</h1><div class="grid papers">${CONFIG.papers.map((p) => `
      <button class="opt ${d.paper === p ? 'on' : ''}" data-act="paper" data-v="${p}">
        <span class="swatch ${p}"></span><b>${t(p)}</b><small>${t(`${p}Hint`)}</small>
      </button>`).join('')}</div>`;
  } else if (S.step === 2) {
    canNext = d.photos.length > 0;
    body = `<h1>${t('qPhotos')}</h1>
      <p class="note warn">⚠︎ ${t('uploadWarn')}</p>
      <div class="uploadbar">
        <button class="btn primary" data-act="samples">✨ ${t('addSamples')}</button>
        <label class="btn"><input type="file" accept="image/*" multiple hidden id="file">⬆ ${t('upload')}</label>
        <div class="stepper wide"><em>${t('copiesAll')}</em><button data-act="allc" data-v="-1">−</button><b>${d.allCopies}</b><button data-act="allc" data-v="1">+</button></div>
      </div>
      ${d.photos.length ? `<div class="grid photos">${d.photos.map((p, i) => `
        <figure class="ph"><img src="${p.thumb}" alt=""><button class="x" data-act="rm" data-v="${i}" aria-label="${t('remove')}">×</button>
          <figcaption><span>${esc(p.name)}</span><div class="stepper"><button data-act="cp" data-v="${i}" data-d="-1">−</button><b>${p.copies}</b><button data-act="cp" data-v="${i}" data-d="1">+</button></div></figcaption>
        </figure>`).join('')}</div>` : `<div class="empty">${t('noPhotos')}</div>`}`;
  } else {
    canNext = true;
    const c = d.customer;
    body = `<h1>${t('sContact')}</h1>
      <section class="card sum"><h2>${t('summary')}</h2>
        <div class="thumbs">${d.photos.slice(0, 8).map((p) => `<img src="${p.thumb}" alt="">`).join('')}${d.photos.length > 8 ? `<span>+${d.photos.length - 8}</span>` : ''}</div>
        <dl><dt>${t('sFormat')}</dt><dd>${fmtLabel(d.format)}</dd><dt>${t('sPaper')}</dt><dd>${t(d.paper)}</dd>
        <dt>${t('sPhotos')}</dt><dd>${d.photos.length} ${t('photos')} · ${draftPrints()} ${t('prints')}</dd>
        <dt>${t('pickup')}</dt><dd>${esc(CONFIG.shop.address[S.lang])}</dd>
        <dt class="tot">${t('total')}</dt><dd class="tot">${money(draftTotal())}</dd></dl>
      </section>
      <section class="card form">
        <label>${t('name')}<input id="f-name" autocomplete="name" value="${esc(c.name)}" class="${S.errors.name ? 'bad' : ''}">${S.errors.name ? `<i>${S.errors.name}</i>` : ''}</label>
        <label>${t('email')}<input id="f-email" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" value="${esc(c.email)}" class="${S.errors.email ? 'bad' : ''}">${S.errors.email ? `<i>${S.errors.email}</i>` : `<small>${t('emailHint')}</small>`}</label>
        <label>${t('phone')}<input id="f-phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(c.phone)}"></label>
      </section>`;
  }
  const busy = S.busy && !S.busy.pay;
  return `${vSteps()}<div class="wiz">${body}</div>
  <div class="bottombar ${S.step === 3 ? 'last' : ''}"><div class="in">
    <div class="tot">${d.format ? `<small>${fmtLabel(d.format)}${d.paper ? ` · ${t(d.paper)}` : ''}${d.photos.length ? ` · ${draftPrints()} ${t('prints')}` : ''}</small><b>${money(draftTotal())}</b>` : `<small>${t('step')} ${S.step + 1} ${t('of')} 4</small>`}</div>
    <button class="btn" data-act="prev">${t('back')}</button>
    ${S.step < 3 ? `<button class="btn primary" data-act="next" ${canNext ? '' : 'disabled'}>${t('next')}</button>`
      : `<button class="btn primary" data-act="submit" ${busy ? 'disabled' : ''}>${busy ? `${t('saving')} ${S.busy.done}/${S.busy.of}` : `${t('toPay')} · ${money(draftTotal())}`}</button>`}
  </div></div>`;
}
function vPay(id) {
  const o = byId(id);
  if (!o) return vMissing();
  if (o.payment.status === 'paid') return vDone(id);
  const busy = S.busy?.pay;
  return `<div class="bank">
    <div class="bankhead"><b>Bank of Georgia · Payment Gateway</b><span>${t('testMode')}</span></div>
    <p class="note warn">⚠︎ ${t('bankTest')}</p>
    <dl><dt>${t('bankMerchant')}</dt><dd>${esc(CONFIG.shop.name)} (demo)</dd><dt>${t('bankOrder')}</dt><dd>${o.number}</dd><dt class="tot">${t('total')}</dt><dd class="tot">${money(o.total)}</dd></dl>
    <h2>${t('bankTitle')}</h2>
    <label>${t('bankCard')}<input value="4000 0000 0000 0001" readonly></label>
    <div class="two"><label>${t('bankExp')}<input value="12/30" readonly></label><label>CVV<input value="•••" readonly></label></div>
    ${S.payError ? `<p class="err">${t('payFailed')}</p>` : ''}
    <button class="btn primary big" data-act="pay" data-v="${o.id}" ${busy ? 'disabled' : ''}>${busy ? `<span class="spin"></span> ${t('payProcessing')}` : `${t('pay')} ${money(o.total)}`}</button>
    <button class="btn ghost" data-act="decline" data-v="${o.id}" ${busy ? 'disabled' : ''}>${t('payDecline')}</button>
  </div>`;
}
function vDone(id) {
  const o = byId(id);
  if (!o) return vMissing();
  return `<section class="done card">
    <div class="check">✓</div><h1>${t('doneTitle')}</h1><p>${t('doneText')}</p>
    <div class="num">${o.number}</div>
    <p class="muted">✉️ ${t('doneMail')} <b>${esc(o.customer.email)}</b> <a href="#/mail">(${t('testMode')})</a></p>
    <div class="acts"><a class="btn primary" href="#/track/${o.id}">${t('track')}</a><a class="btn" href="#/">${t('home')}</a></div>
    <p class="note">💡 ${t('tipStaff')} <a href="#/staff">${t('roleStaff')} →</a></p>
  </section>`;
}
function vTrack(id) {
  const o = byId(id);
  if (!o) return vMissing();
  const paid = o.payment.status === 'paid';
  const stage = !paid ? -1 : ['new', 'printing', 'ready', 'issued'].indexOf(o.status);
  const steps = [['stNew', o.payment.paidAt], ['stPrinting', o.printingAt], ['stReady', o.readyAt], ['stIssued', o.issuedAt]];
  return `<section class="card track">
    <p class="muted">${t('track')}</p><div class="num">${o.number}</div>${badge(o)}
    ${o.status === 'ready' && paid ? `<div class="readybox">🎉 <b>${t('readyToast')}</b><br>${t('readyBanner')}<br><small>${esc(CONFIG.shop.address[S.lang])}</small></div>` : ''}
    ${!paid ? `<a class="btn primary" href="#/pay/${o.id}">${t('toPay')}</a>` : `<ol class="timeline">${steps.map(([k, ts], i) => `<li class="${i <= stage ? 'ok' : ''} ${i === stage ? 'cur' : ''}"><b>${t(k)}</b>${ts && i <= stage ? `<small>${time(ts)}</small>` : ''}</li>`).join('')}</ol>`}
    <dl><dt>${t('sFormat')}</dt><dd>${fmtLabel(o.format)} · ${t(o.paper)}</dd><dt>${t('sPhotos')}</dt><dd>${o.items.length} ${t('photos')} · ${o.prints} ${t('prints')}</dd><dt class="tot">${t('total')}</dt><dd class="tot">${money(o.total)}</dd></dl>
    <div class="acts"><a class="btn" href="#/order">${t('newOrder')}</a><a class="btn ghost" href="#/">${t('home')}</a></div>
  </section>`;
}
function vMissing() {
  return `<section class="card done"><h1>${S.loaded ? t('notFound') : t('loading')}</h1><a class="btn" href="#/">${t('home')}</a></section>`;
}
function vStaff() {
  const paid = S.orders.filter((o) => o.payment?.status === 'paid');
  const filters = {
    all: () => true,
    active: (o) => o.payment?.status === 'paid' && (o.status === 'new' || o.status === 'printing'),
    ready: (o) => o.payment?.status === 'paid' && o.status === 'ready',
    done: (o) => o.status === 'issued',
  };
  const list = S.orders.filter(filters[S.filter]);
  const k = [
    ['kToday', S.orders.length], ['kTodo', paid.filter(filters.active).length],
    ['kReady', paid.filter(filters.ready).length], ['kSum', money(paid.reduce((s, o) => s + o.total, 0))],
  ];
  return `<div class="staffhead"><h1>${t('staffTitle')}</h1><p class="note">🔒 ${t('staffNote')}</p></div>
  <div class="kpis">${k.map(([l, v]) => `<div><b>${v}</b><span>${t(l)}</span></div>`).join('')}</div>
  <div class="chips">${[['all', 'fAll'], ['active', 'fActive'], ['ready', 'fReady'], ['done', 'fDone']].map(([f, l]) => `<button data-act="filter" data-v="${f}" class="${S.filter === f ? 'on' : ''}">${t(l)} <i>${S.orders.filter(filters[f]).length}</i></button>`).join('')}</div>
  ${list.length ? list.map(vOrderCard).join('') : `<div class="empty">${S.loaded ? t('noOrders') : t('loading')}</div>`}
  <div class="staffend"><button class="btn ghost" data-act="reset">🗑 ${t('reset')}</button></div>`;
}
function vOrderCard(o) {
  const open = S.open.has(o.id), ph = S.photoCache[o.id], paid = o.payment?.status === 'paid';
  let acts = '';
  if (paid && o.status === 'new') acts = `<button class="btn" data-act="st" data-v="${o.id}" data-s="printing">🖨 ${t('actPrint')}</button><button class="btn primary" data-act="st" data-v="${o.id}" data-s="ready">✓ ${t('actReady')}</button>`;
  if (paid && o.status === 'printing') acts = `<button class="btn primary" data-act="st" data-v="${o.id}" data-s="ready">✓ ${t('actReady')}</button>`;
  if (paid && o.status === 'ready') acts = `<span class="muted">✉️ ${t('notified')} · ${time(o.notifiedAt)}</span><button class="btn primary" data-act="st" data-v="${o.id}" data-s="issued">${t('actIssued')}</button>`;
  return `<article class="order ${S.flash.has(o.id) ? 'flash' : ''} ${open ? 'open' : ''}">
    <button class="ohead" data-act="toggle" data-v="${o.id}">
      <b class="onum">${o.number}</b>
      <span class="ometa">${fmtLabel(o.format)} · ${t(o.paper)} · ${o.prints} ${t('prints')}<small>${time(o.createdAt)} · ${esc(o.customer.name)}</small></span>
      <span class="oright"><b>${money(o.total)}</b><span class="badge ${paid ? 'paid' : 'wait'}">${paid ? t('paid') : o.payment?.status === 'failed' ? t('payFail') : t('unpaid')}</span>${paid ? badge(o) : ''}</span>
    </button>
    ${open ? `<div class="obody">
      <dl><dt>${t('customer')}</dt><dd>${esc(o.customer.name)} · ${esc(o.customer.email)}${o.customer.phone ? ` · ${esc(o.customer.phone)}` : ''}</dd>
      <dt>${t('payment')}</dt><dd>${paid ? `${t('paid')} · ${time(o.payment.paidAt)} · Bank of Georgia (${t('testMode')}) · ${esc(o.payment.txn)}` : t(statusOf(o).key)}</dd></dl>
      <div class="fileshead"><h3>${t('files')}</h3>${ph?.length ? `<button class="btn small" data-act="zip" data-v="${o.id}">⬇ ${t('downloadAll')}</button>` : ''}</div>
      ${!ph ? `<div class="empty">${t('loading')}</div>` : `<div class="grid photos">${ph.map((p, i) => `
        <figure class="ph"><img src="${p.thumb}" alt=""><span class="cnt">×${p.copies}</span>
          <figcaption><span>${esc(p.name)}</span><button class="btn small" data-act="dl" data-v="${o.id}" data-i="${i}">⬇ ${t('download')}</button></figcaption></figure>`).join('')}</div>`}
      ${acts ? `<div class="oacts">${acts}</div>` : ''}
    </div>` : ''}
  </article>`;
}
function vMail() {
  return `<h1>✉️ ${t('mailbox')}</h1><p class="note">${t('mailNote')}</p>
  ${S.mail.length ? S.mail.map((m) => {
    const o = byId(m.orderId); if (!o) return '';
    const L = o.lang || S.lang, key = m.type === 'ready' ? 'mReady' : 'mConfirm';
    const v = { n: o.number, name: esc(o.customer.name), sum: money(o.total), addr: esc(CONFIG.shop.address[L]) };
    return `<article class="mail"><header><b>${tl(L, `${key}Subj`, v)}</b><small>${time(m.at)}</small></header>
      <p class="muted">${t('mailTo')}: ${esc(m.to)} · ${esc(CONFIG.shop.name)}</p><p>${tl(L, `${key}Body`, v)}</p>
      <a href="#/track/${o.id}">${tl(L, 'track')} →</a></article>`;
  }).join('') : `<div class="empty">${t('mailEmpty')}</div>`}`;
}
function vAbout() {
  const li = (k) => T[k][S.lang].map((x) => `<li>${x}</li>`).join('');
  return `<section class="card about"><h1>${t('aboutTitle')}</h1>
    <p class="note warn">⚠︎ ${t('demoBar')}. ${t('pricesDemo')}</p>
    <h2>${t('aboutIn')}</h2><ul>${li('aboutInList')}</ul>
    <h2>${t('aboutNext')}</h2><ul>${li('aboutNextList')}</ul>
    <p class="muted">${store.mode === 'shared' ? t('shareText') : t('shareLocal')}</p>
    <a class="btn primary" href="#/order">${t('heroCta')} →</a></section>`;
}
function vShare() {
  const c = linkFor('/'), s = linkFor('/staff');
  const block = (title, url) => `<div class="qr"><b>${title}</b>${store.mode === 'shared' ? qrSvg(url) : ''}<button class="btn small" data-act="copy" data-v="${esc(url)}">${t('copyLink')}</button></div>`;
  return `<div class="modal" data-act="closemodal"><div class="sheet" data-stop>
    <h2>${t('share')}</h2><p class="muted">${store.mode === 'shared' ? t('shareText') : t('shareLocal')}</p>
    <div class="qrs">${block(t('linkCustomer'), c)}${block(t('linkStaff'), s)}</div>
    <button class="btn" data-act="closemodal" data-force>${t('close')}</button></div></div>`;
}

/* ---------- render / events ---------- */
function render() {
  const r = route();
  document.documentElement.lang = S.lang;
  let main;
  switch (r[0]) {
    case undefined: main = vLanding(); break;
    case 'order': main = vWizard(); break;
    case 'pay': main = vPay(r[1]); break;
    case 'done': main = vDone(r[1]); break;
    case 'track': main = vTrack(r[1]); break;
    case 'staff': main = vStaff(); break;
    case 'mail': main = vMail(); break;
    case 'about': main = vAbout(); break;
    default: main = vLanding();
  }
  $('#app').innerHTML = `${vHeader(r)}<main class="v-${r[0] || 'home'}">${main}</main>${vFooter()}${S.modal === 'share' ? vShare() : ''}`;
}

const ACT = {
  lang: (v) => { S.lang = v; ls.set('ppLang', v); },
  share: () => { S.modal = 'share'; },
  closemodal: (v, el, ev) => { if (ev.target === el || el.hasAttribute('data-force')) S.modal = null; else return false; },
  copy: (v) => { navigator.clipboard?.writeText(v).then(() => toast(t('copied')), () => prompt('', v)); return false; },
  format: (v) => { S.draft.format = v; },
  paper: (v) => { S.draft.paper = v; },
  samples: () => { addSamples(); return false; },
  allc: (v) => { const d = S.draft; d.allCopies = Math.max(1, Math.min(50, d.allCopies + Number(v))); d.photos.forEach((p) => { p.copies = d.allCopies; }); },
  cp: (v, el) => { const p = S.draft.photos[v]; p.copies = Math.max(1, Math.min(99, p.copies + Number(el.dataset.d))); },
  rm: (v) => { S.draft.photos.splice(v, 1); },
  prev: () => { if (S.step === 0) { go('/'); return false; } S.step--; window.scrollTo(0, 0); },
  next: () => { S.step++; window.scrollTo(0, 0); },
  submit: () => { submitOrder(); return false; },
  pay: (v) => { pay(v, true); return false; },
  decline: (v) => { pay(v, false); return false; },
  filter: (v) => { S.filter = v; },
  toggle: (v) => { toggleOrder(v); return false; },
  st: (v, el) => { setStatus(v, el.dataset.s); return false; },
  dl: (v, el) => { downloadOne(v, Number(el.dataset.i)); return false; },
  zip: (v) => { downloadAll(v); return false; },
  reset: () => { if (confirm(t('resetAsk'))) { S.open.clear(); S.photoCache = {}; ls.set('ppMy', []); store.reset(); } return false; },
};
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  if (ACT[el.dataset.act](el.dataset.v, el, ev) !== false) render();
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'file') addFiles(ev.target.files); });
document.addEventListener('input', (ev) => {
  const m = { 'f-name': 'name', 'f-email': 'email', 'f-phone': 'phone' }[ev.target.id];
  if (m) { S.draft.customer[m] = ev.target.value; ev.target.classList.remove('bad'); ev.target.parentElement.querySelector('i')?.remove(); }
});
window.addEventListener('hashchange', () => { S.modal = null; window.scrollTo(0, 0); render(); });

store.subscribe(({ orders, mail }) => {
  const first = !S.loaded;
  S.orders = orders; S.mail = mail; S.loaded = true;
  const r = route()[0];
  if (!first && S.known) {
    for (const o of orders) if (!S.known.has(o.id) && r === 'staff') { S.flash.add(o.id); setTimeout(() => { S.flash.delete(o.id); }, 6000); }
    const fresh = orders.filter((o) => o.payment?.status === 'paid' && !S.paidSeen.has(o.id));
    if (fresh.length && r === 'staff') { toast(`🔔 ${t('newOrderToast')}: ${fresh.map((o) => o.number).join(', ')}`); beep(); }
  }
  S.known = new Set(orders.map((o) => o.id));
  S.paidSeen = new Set(orders.filter((o) => o.payment?.status === 'paid').map((o) => o.id));
  const mine = myIds();
  for (const o of orders) {
    if (mine.includes(o.id) && o.status === 'ready' && !S.readySeen.has(o.id)) {
      S.readySeen.add(o.id);
      if (!first && r !== 'staff') { toast(`🎉 ${t('readyToast')}: ${o.number}`); beep(); }
    }
  }
  if (r !== 'order' || S.busy) render();
});

render();
