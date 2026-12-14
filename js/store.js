/* VGC Lab storage: everything lives in one state object on this device
 * (IndexedDB, falling back to localStorage) and, optionally, in one private
 * GitHub gist so several devices share it. Every record carries `u`, its
 * last-change time; merging keeps the newer copy of each record, and deletes
 * are kept as tombstones so they sync too. */
(function () {
  'use strict';
  const VL = (window.VL = window.VL || {});
  const COLLS = ['meta', 'games', 'matchups', 'teams', 'days', 'reports', 'drills', 'recaps', 'playbook', 'events', 'opponents', 'predictions', 'arcade', 'tests', 'ratings', 'ratinghist', 'reviews', 'sheets'];
  const empty = () => Object.fromEntries([['v', 1], ...COLLS.map(c => [c, {}])]);
  let state = empty();
  const listeners = new Set();

  // ---------- persistence on this device ----------
  const DB_NAME = 'vgclab', STORE = 'kv', KEY = 'state', LS_KEY = 'vgclab-state';
  function idb() {
    return new Promise((res, rej) => {
      if (!('indexedDB' in window)) return rej(new Error('no idb'));
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function loadLocal() {
    try {
      const db = await idb();
      const v = await new Promise((res, rej) => { const t = db.transaction(STORE).objectStore(STORE).get(KEY); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
      if (v) return v;
    } catch (e) { /* fall through */ }
    try { const raw = localStorage.getItem(LS_KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignore */ }
    return null;
  }
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveLocal, 250);
  }
  async function saveLocal() {
    const snapshot = JSON.parse(JSON.stringify(state));
    try {
      const db = await idb();
      await new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(snapshot, KEY); t.oncomplete = res; t.onerror = () => rej(t.error); });
      return;
    } catch (e) { /* fall back */ }
    try { localStorage.setItem(LS_KEY, JSON.stringify(snapshot)); } catch (e) { VL.toast && VL.toast('Could not save on this device. Download a backup.'); }
  }
  // Records from a backup file, the gist or the account server are untrusted: keep only plain objects under
  // safe ids, and give game fields that some pages print as-is the type they should have.
  const BAD_ID = new Set(['__proto__', 'constructor', 'prototype']);
  const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  function cleanRec(c, id, r) {
    if (typeof id !== 'string' || !id || id.length > 200 || BAD_ID.has(id) || !plain(r)) return null;
    const out = { ...r }; out.u = num(r.u) || 0;
    if (out.del) return { del: true, u: out.u };
    if (c === 'games') {
      out.result = r.result === 'W' || r.result === 'L' ? r.result : null;
      for (const k of ['ts', 'rating', 'turn', 'setGame', 'setOf']) if (k in r) out[k] = num(r[k]);
      for (const k of ['opp', 'tags']) if (k in r) out[k] = Array.isArray(r[k]) ? r[k].filter(x => typeof x === 'string') : [];
    }
    return out;
  }
  function normalize(s) {
    const out = empty();
    if (!plain(s)) return out;
    for (const c of COLLS) if (plain(s[c])) for (const [id, r] of Object.entries(s[c])) { const x = cleanRec(c, id, r); if (x) out[c][id] = x; }
    return out;
  }
  function merge(a, b) {
    const out = empty(); let changed = false;
    for (const c of COLLS) {
      const A = a[c] || {}, B = b[c] || {};
      const ids = new Set([...Object.keys(A), ...Object.keys(B)]);
      for (const id of ids) {
        const x = A[id], y = B[id];
        const pick = !x ? y : !y ? x : ((y.u || 0) > (x.u || 0) ? y : x);
        out[c][id] = pick;
        if (pick !== x) changed = true;
      }
    }
    return { state: out, changed };
  }
  function emit(fromSync) { for (const fn of listeners) { try { fn(fromSync); } catch (e) { console.error(e); } } }

  // ---------- doubles and singles keep separate records ----------
  // Your games, teams, notebook, reviews, plans and daily checklists belong to one play style; switching
  // style shows only that style's records. Knowledge (ratings, tests, drills, training games) and settings
  // are shared. A record's style is its `style` field; older records without one go by their format,
  // else count as doubles (everything was doubles before singles existed). Daily checklists are keyed by
  // date, so singles days are stored under "S~<date>".
  const SCOPED = new Set(['games', 'matchups', 'teams', 'days', 'reports', 'recaps', 'playbook', 'events', 'opponents', 'predictions', 'reviews', 'sheets']);
  const curStyle = () => (VL.style ? VL.style() : 'doubles');
  const recStyle = (id, r) => r.style || (String(id).startsWith('S~') ? 'singles' : null) || (r.fmt && VL.styleOfFmt ? VL.styleOfFmt(r.fmt) : null) || 'doubles';
  const dayId = (id) => (curStyle() === 'singles' && !String(id).startsWith('S~') ? 'S~' + id : id);
  const store = {
    ready: null,
    onChange(fn) { listeners.add(fn); },
    list(c) {
      const all = Object.entries(state[c] || {}).filter(([, r]) => r && !r.del);
      if (!SCOPED.has(c)) return all.map(([id, r]) => ({ id, ...r }));
      const st = curStyle();
      return all.filter(([id, r]) => recStyle(id, r) === st).map(([id, r]) => ({ id: c === 'days' ? String(id).replace(/^S~/, '') : id, ...r }));
    },
    // every record of a collection, whichever play style it belongs to
    listAll(c) { return Object.entries(state[c] || {}).filter(([, r]) => r && !r.del).map(([id, r]) => ({ id, ...r })); },
    get(c, id) {
      if (c === 'days') id = dayId(id); const r = state[c] && state[c][id];
      if (!r || r.del) return null;
      // a team, game or plan from the other play style doesn't exist from this one (doubles and singles are independent)
      if (SCOPED.has(c) && c !== 'days' && recStyle(id, r) !== curStyle()) return null;
      return { id: c === 'days' ? String(id).replace(/^S~/, '') : id, ...r };
    },
    put(c, id, body) {
      if (c === 'days') id = dayId(id);
      const rec = { ...body, u: Date.now() }; delete rec.id;
      if (SCOPED.has(c) && !rec.style) { const prev = state[c][id]; rec.style = prev && !prev.del ? recStyle(id, prev) : curStyle(); }
      state[c][id] = rec; scheduleSave(); emit(false); sync.soon(); VL.account && VL.account.soon();
    },
    del(c, id) { if (c === 'days') id = dayId(id); state[c][id] = { del: true, u: Date.now() }; scheduleSave(); emit(false); sync.soon(); VL.account && VL.account.soon(); },
    // ---- used by account sync ----
    // every record (tombstones included) changed after time t
    changedSince(t) { const out = []; for (const c of COLLS) for (const [id, r] of Object.entries(state[c] || {})) if (r && (r.u || 0) > t) out.push({ c, i: id, r }); return out; },
    // merge records from the server; the newer copy of each record wins
    mergeRecords(list) {
      let changed = false;
      for (const item of list) {
        const c = item.c, i = item.i, r = COLLS.includes(c) ? cleanRec(c, i, item.r) : null;
        if (!r) continue;
        const cur = state[c][i];
        if (c === 'meta' && i === 'profile' && cur && !cur.del && !r.del) {
          // settings: keep every field either copy has, the newer copy's value winning. If the newer one
          // was missing fields (a default written before the real profile arrived), the result is new, so it syncs back.
          const [old, nw] = (r.u || 0) > (cur.u || 0) ? [cur, r] : [r, cur];
          const m = { ...old, ...nw };
          if (Object.keys(old).some(k => !(k in nw))) m.u = Date.now();
          if (JSON.stringify(m) !== JSON.stringify(cur)) { state[c][i] = m; changed = true; }
          continue;
        }
        if (!cur || (r.u || 0) > (cur.u || 0)) { state[c][i] = r; changed = true; }
      }
      if (changed) { scheduleSave(); emit(true); }
      return changed;
    },
    count() { let n = 0; for (const c of COLLS) n += Object.keys(state[c] || {}).length; return n; },
    async flush() { clearTimeout(saveTimer); await saveLocal(); },
    async clearAll() { state = empty(); await saveLocal(); emit(true); },
    exportJSON() { return JSON.stringify(state, null, 1); },
    importJSON(obj) {
      const m = merge(state, normalize(obj)); state = m.state; scheduleSave(); emit(true); sync.soon();
    },
  };
  store.ready = loadLocal().then(s => { state = normalize(s); emit(true); });
  VL.store = store;
  VL.newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---------- sync through a private gist ----------
  const TOKEN_KEY = 'vgclab-token', GIST_KEY = 'vgclab-gist', FILE = 'vgc-lab.json', DESC = 'VGC Lab data (do not edit)';
  const API = 'https://api.github.com';
  const sync = {
    status: 'off', message: '', last: null, running: false, again: false, timer: null,
    token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
    setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(GIST_KEY); } } catch (e) { /* ignore */ } },
    set(status, message) { this.status = status; this.message = message; VL.onSync && VL.onSync(status, message); },
    soon() { if (!this.token()) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), 4000); },
    async api(path, opts = {}) {
      const r = await fetch(API + path, { ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + this.token(), 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
      if (r.status === 401) throw new Error('GitHub rejected the token. Make a new one with Gists set to Read and write.');
      if (r.status === 403 || r.status === 404) throw new Error('The token can\'t reach gists. Check that Gists is set to Read and write.');
      if (!r.ok) throw new Error('GitHub answered ' + r.status + '. Try again in a minute.');
      return r.json();
    },
    async findGist() {
      let id = ''; try { id = localStorage.getItem(GIST_KEY) || ''; } catch (e) { /* ignore */ }
      if (id) return id;
      for (let page = 1; page <= 5; page++) {
        const list = await this.api('/gists?per_page=100&page=' + page);
        const hit = list.find(g => g.description === DESC && g.files && g.files[FILE]);
        if (hit) { id = hit.id; break; }
        if (list.length < 100) break;
      }
      if (id) try { localStorage.setItem(GIST_KEY, id); } catch (e) { /* ignore */ }
      return id;
    },
    async run() {
      if (!this.token()) { this.set('off', 'Not set up'); return; }
      if (!navigator.onLine) { this.set('err', 'Offline. Will sync when you\'re back online.'); return; }
      if (this.running) { this.again = true; return; }
      this.running = true; this.set('busy', 'Syncing…');
      try {
        await store.ready;
        let id = await this.findGist();
        if (!id) {
          const g = await this.api('/gists', { method: 'POST', body: JSON.stringify({ description: DESC, public: false, files: { [FILE]: { content: JSON.stringify(state) } } }) });
          id = g.id; try { localStorage.setItem(GIST_KEY, id); } catch (e) { /* ignore */ }
        } else {
          const g = await this.api('/gists/' + id);
          const f = g.files && g.files[FILE];
          let remote = null;
          if (f) {
            let text = f.content;
            if (f.truncated && f.raw_url) text = await (await fetch(f.raw_url)).text();
            try { remote = JSON.parse(text); } catch (e) { remote = null; }
          }
          const m = merge(state, normalize(remote));
          const before = JSON.stringify(state);
          state = m.state;
          if (JSON.stringify(state) !== before) { scheduleSave(); emit(true); }
          const merged = JSON.stringify(state);
          if (!remote || merged !== JSON.stringify(normalize(remote))) {
            await this.api('/gists/' + id, { method: 'PATCH', body: JSON.stringify({ files: { [FILE]: { content: merged } } }) });
          }
        }
        this.last = new Date();
        this.set('ok', 'Synced ' + this.last.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      } catch (e) {
        if (String(e.message || '').includes('gist') || String(e.message).includes('token')) { try { localStorage.removeItem(GIST_KEY); } catch (x) { /* ignore */ } }
        this.set('err', e.message || 'Sync failed. Your data is still saved on this device.');
      } finally {
        this.running = false;
        if (this.again) { this.again = false; this.soon(); }
      }
    },
  };
  VL.sync = sync;
  window.addEventListener('online', () => sync.soon());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync.soon(); });
  setInterval(() => { if (document.visibilityState === 'visible') sync.run(); }, 5 * 60 * 1000);
})();
