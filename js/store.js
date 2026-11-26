// One order model for both roles. Two interchangeable backends:
//  - local:  IndexedDB + BroadcastChannel (customer and staff tabs in the same browser share data)
//  - shared: Firebase Realtime Database over REST + EventSource (different devices share a "room")
// Neither is the production storage of the workshop: this is a demonstration.

const clone = (o) => JSON.parse(JSON.stringify(o));

function applyAtPath(root, path, data, merge) {
  const keys = path.split('/').filter(Boolean);
  if (!keys.length) {
    if (merge) return Object.assign(root || {}, data || {});
    return data || {};
  }
  root = root || {};
  let node = root;
  for (let i = 0; i < keys.length - 1; i++) {
    if (node[keys[i]] == null || typeof node[keys[i]] !== 'object') node[keys[i]] = {};
    node = node[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (data === null) delete node[last];
  else if (merge && node[last] && typeof node[last] === 'object') Object.assign(node[last], data);
  else node[last] = data;
  return root;
}

class Base {
  constructor() { this.orders = {}; this.mail = {}; this.listeners = new Set(); this.ready = false; }
  subscribe(cb) { this.listeners.add(cb); if (this.ready) cb(this.snapshot()); return () => this.listeners.delete(cb); }
  snapshot() {
    const orders = Object.values(this.orders).filter((o) => o && o.id).sort((a, b) => b.createdAt - a.createdAt);
    const mail = Object.values(this.mail).filter((m) => m && m.id).sort((a, b) => b.at - a.at);
    return { orders, mail };
  }
  emit() { this.ready = true; const s = this.snapshot(); this.listeners.forEach((cb) => cb(s)); }
}

/* ---------- local backend ---------- */
class LocalStore extends Base {
  constructor() {
    super();
    this.mode = 'local';
    this.bc = 'BroadcastChannel' in window ? new BroadcastChannel('ppdemo') : null;
    if (this.bc) this.bc.onmessage = () => this.reload();
    this.dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('ppdemo', 1);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        ['orders', 'mail', 'photos'].forEach((n) => db.objectStoreNames.contains(n) || db.createObjectStore(n));
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    this.reload();
  }
  async tx(store, mode, fn) {
    const db = await this.dbp;
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
      t.onerror = () => rej(t.error);
    });
  }
  async all(store) {
    const db = await this.dbp;
    return new Promise((res, rej) => {
      const rq = db.transaction(store).objectStore(store).getAll();
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
  }
  async reload() {
    const [o, m] = await Promise.all([this.all('orders'), this.all('mail')]);
    this.orders = Object.fromEntries(o.map((x) => [x.id, x]));
    this.mail = Object.fromEntries(m.map((x) => [x.id, x]));
    this.emit();
  }
  changed() { if (this.bc) this.bc.postMessage('changed'); return this.reload(); }
  async saveOrder(order) { await this.tx('orders', 'readwrite', (s) => s.put(clone(order), order.id)); await this.changed(); }
  async updateOrder(id, patch) {
    const cur = (await this.all('orders')).find((o) => o.id === id);
    if (!cur) return;
    for (const [k, v] of Object.entries(patch)) applyAtPath(cur, k, v, false);
    await this.tx('orders', 'readwrite', (s) => s.put(cur, id));
    await this.changed();
  }
  async savePhoto(orderId, i, photo) { await this.tx('photos', 'readwrite', (s) => s.put(photo, `${orderId}/${String(i).padStart(3, '0')}`)); }
  async loadPhotos(orderId) {
    const db = await this.dbp;
    return new Promise((res, rej) => {
      const range = IDBKeyRange.bound(`${orderId}/`, `${orderId}/￿`);
      const rq = db.transaction('photos').objectStore('photos').getAll(range);
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
  }
  async addMail(m) { await this.tx('mail', 'readwrite', (s) => s.put(clone(m), m.id)); await this.changed(); }
  async reset() {
    for (const n of ['orders', 'mail', 'photos']) await this.tx(n, 'readwrite', (s) => s.clear());
    await this.changed();
  }
}

/* ---------- shared backend (Firebase RTDB REST) ---------- */
class SharedStore extends Base {
  constructor(dbUrl, room) {
    super();
    this.mode = 'shared';
    this.room = room;
    this.base = `${dbUrl.replace(/\/$/, '')}/rooms/${room}`;
    this.online = false;
    this.got = { orders: false, mail: false };
    this.listen('orders');
    this.listen('mail');
  }
  listen(node) {
    const es = new EventSource(`${this.base}/${node}.json`);
    const handle = (merge) => (ev) => {
      const { path, data } = JSON.parse(ev.data);
      if (merge && data && typeof data === 'object') {
        // patch: every key (possibly a deep "a/b" path) replaces the value at that location
        for (const [k, v] of Object.entries(data)) this[node] = applyAtPath(this[node], `${path}/${k}`, v, false) || {};
      } else this[node] = applyAtPath(this[node], path, data, false) || {};
      this.got[node] = true; this.online = true;
      if (this.got.orders && this.got.mail) this.emit();
    };
    es.addEventListener('put', handle(false));
    es.addEventListener('patch', handle(true));
    es.onerror = () => { this.online = false; if (this.ready) this.emit(); };
  }
  async req(method, path, body) {
    const r = await fetch(`${this.base}/${path}.json`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok) throw new Error(`storage ${r.status}`);
    return r.json();
  }
  async saveOrder(order) { this.orders[order.id] = clone(order); this.emit(); await this.req('PUT', `orders/${order.id}`, order); }
  async updateOrder(id, patch) {
    if (this.orders[id]) for (const [k, v] of Object.entries(patch)) applyAtPath(this.orders[id], k, v, false);
    this.emit();
    await this.req('PATCH', `orders/${id}`, patch); // keys may be deep paths: "payment/status"
  }
  async savePhoto(orderId, i, photo) { await this.req('PUT', `photos/${orderId}/p${String(i).padStart(3, '0')}`, photo); }
  async loadPhotos(orderId) { const d = await this.req('GET', `photos/${orderId}`); return d ? Object.keys(d).sort().map((k) => d[k]) : []; }
  async addMail(m) { this.mail[m.id] = clone(m); this.emit(); await this.req('PUT', `mail/${m.id}`, m); }
  async reset() { this.orders = {}; this.mail = {}; this.emit(); await fetch(`${this.base}.json`, { method: 'DELETE' }); }
}

export function createStore(cfg, room) {
  if (cfg.dbUrl && room) return new SharedStore(cfg.dbUrl, room);
  return new LocalStore();
}
