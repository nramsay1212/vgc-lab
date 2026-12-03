/* Team builder: six slots, search pickers for Pokémon, items and moves (only
 * what's legal in the format), Stat Points or EV sliders with live stats,
 * damage against the meta, and the team checker's analysis, all updating as
 * you build. Teams save themselves as Showdown text, so the rest of the app
 * (logging, the checker, the battle companion) reads them as before.
 * Sprites and item icons load from Pokémon Showdown's image server. */
(function () {
  'use strict';
  const VL = (window.VL = window.VL || {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toId = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const D = () => VL.D;
  const store = () => VL.store;

  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const LABEL = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
  const SHORT = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
  const BAR = ['#e5484d', '#f76b15', '#f5b400', '#3e63dd', '#30a46c', '#d6409f'];
  const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
  const NATURES = { Hardy: [], Lonely: ['atk', 'def'], Brave: ['atk', 'spe'], Adamant: ['atk', 'spa'], Naughty: ['atk', 'spd'], Bold: ['def', 'atk'], Docile: [], Relaxed: ['def', 'spe'], Impish: ['def', 'spa'], Lax: ['def', 'spd'], Timid: ['spe', 'atk'], Hasty: ['spe', 'def'], Serious: [], Jolly: ['spe', 'spa'], Naive: ['spe', 'spd'], Modest: ['spa', 'atk'], Mild: ['spa', 'def'], Quiet: ['spa', 'spe'], Bashful: [], Rash: ['spa', 'spd'], Calm: ['spd', 'atk'], Gentle: ['spd', 'def'], Sassy: ['spd', 'spe'], Careful: ['spd', 'spa'], Quirky: [] };
  const NATNAME = { atk: 'Atk', def: 'Def', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };

  const itemIcon = (name) => VL.itemIcon(name);
  const tyBadge = VL.typeBadge;
  const catIcon = (c) => `<span class="cat ${c === 'P' ? 'phys' : c === 'S' ? 'stat' : 'spec'}" title="${c === 'P' ? 'Physical' : c === 'S' ? 'Status' : 'Special'}">${c === 'P' ? 'Phys' : c === 'S' ? 'Status' : 'Spec'}</span>`;

  // ---------- format helpers ----------
  let T = null; // the open team: { id, name, fmt, sets: [6], why, weak, src }
  let sel = 0, rtab = 'off', atab = 'mm', asked = null;
  const fmt = () => D().format(T && T.fmt);
  const isChamp = () => { const f = fmt(); return !!(f && f.mod && f.mod.startsWith('champions')); };
  const spMax = () => (isChamp() ? 32 : 252);
  const spTotal = () => (isChamp() ? 66 : 508);
  const spStep = () => (isChamp() ? 1 : 4);
  const hasTera = () => { const f = fmt(); return f && f.gen === 9 && !isChamp(); };
  const recOf = (name) => { const i = D().find(name); return i >= 0 ? D().mon(i, fmt()) : null; };
  const metaE = () => VL.meta && VL.meta.forFormat ? VL.meta.forFormat(fmt().id) : null;
  const metaOf = (name) => { const e = metaE(); return e && VL.meta.get(e, name); };
  // Item Clause: no two Pokémon may hold the same item. Who holds what, leaving out one slot.
  function heldItems(except) {
    const out = {}; T.sets.forEach((x, i) => { if (i !== except && x && x.species && x.item) out[toId(x.item)] = x.species; }); return out;
  }
  // the most common item for it that nobody else on the team holds
  function freeItem(m, except, want) {
    const held = heldItems(except);
    if (want && !held[toId(want)]) return want;
    const list = (m ? m.items : []).map(x => x[0]).filter(n => n && n !== 'No item');
    return list.find(n => !held[toId(n)]) || '';
  }

  // learnsets load per format, on demand
  const lsCache = {};
  function learnset(fid) {
    if (!lsCache[fid]) lsCache[fid] = fetch(`data/learnsets/${fid}.json`).then(r => r.ok ? r.json() : null).catch(() => null);
    return lsCache[fid];
  }
  let LS = null, LSfor = '';
  function movesFor(rec) {
    if (!LS || !rec) return null;
    let l = LS.l[rec.i];
    if (!l && rec.b) { const bi = D().find(rec.b); l = LS.l[bi]; }
    return l ? l.map(k => LS.m[k]) : null;
  }
  let MT = null; // move descriptions
  const moveText = () => MT || (MT = fetch('data/movetext.json').then(r => r.json()).catch(() => ({})));
  let MTX = {}; moveText().then(x => { MTX = x || {}; });

  // ---------- sets and Showdown text ----------
  const blank = () => ({ species: '', item: '', ability: '', nature: '', evs: [0, 0, 0, 0, 0, 0], ivs: [31, 31, 31, 31, 31, 31], moves: ['', '', '', ''], tera: '' });
  const STATWORD = { hp: 0, atk: 1, def: 2, spa: 3, spd: 4, spe: 5, 'sp. atk': 3, 'sp. def': 4, spatk: 3, spdef: 4, attack: 1, defense: 2, speed: 5 };
  function parsePaste(text) {
    const blocks = String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
    const out = [];
    for (const b of blocks) {
      const lines = b.split('\n').map(l => l.trim()).filter(Boolean); if (!lines.length) continue;
      const s = blank();
      const [head, item] = lines[0].split(' @ ');
      if (item) s.item = item.trim();
      let nm = head.replace(/\((M|F)\)\s*$/, '').trim(); const par = nm.match(/\(([^)]+)\)\s*$/); if (par) nm = par[1];
      s.species = nm.trim();
      let mi = 0;
      for (const l of lines.slice(1)) {
        if (/^Ability:/i.test(l)) s.ability = l.slice(8).trim();
        else if (/^Tera Type:/i.test(l)) s.tera = l.slice(10).trim();
        else if (/^(EVs|SPs|Stat Points):/i.test(l)) for (const part of l.split(':')[1].split('/')) { const m = part.trim().match(/^(\d+)\s+(.+)$/); if (m) { const k = STATWORD[m[2].toLowerCase()]; if (k !== undefined) s.evs[k] = +m[1]; } }
        else if (/^IVs:/i.test(l)) for (const part of l.slice(4).split('/')) { const m = part.trim().match(/^(\d+)\s+(.+)$/); if (m) { const k = STATWORD[m[2].toLowerCase()]; if (k !== undefined) s.ivs[k] = +m[1]; } }
        else if (/Nature$/i.test(l)) s.nature = l.replace(/\s*Nature$/i, '').trim();
        else if (/^[-~]/.test(l) && mi < 4) s.moves[mi++] = l.replace(/^[-~]\s*/, '').split(' / ')[0].trim();
      }
      out.push(s);
      if (out.length === 6) break;
    }
    // a bare list of names also works
    if (!out.length && text && !/\n-/.test(text)) for (const n of String(text).split(/[,/\n]+/).map(x => x.trim()).filter(Boolean).slice(0, 6)) out.push({ ...blank(), species: n });
    return out;
  }
  function exportSet(s) {
    if (!s || !s.species) return '';
    const L = [`${s.species}${s.item ? ` @ ${s.item}` : ''}`];
    if (s.ability) L.push(`Ability: ${s.ability}`);
    L.push('Level: 50');
    if (s.tera && hasTera()) L.push(`Tera Type: ${s.tera}`);
    const ev = STATS.map((k, i) => s.evs[i] ? `${s.evs[i]} ${SHORT[i]}` : '').filter(Boolean);
    if (ev.length) L.push(`EVs: ${ev.join(' / ')}`);
    if (s.nature) L.push(`${s.nature} Nature`);
    if (!isChamp()) { const iv = STATS.map((k, i) => s.ivs[i] !== 31 ? `${s.ivs[i]} ${SHORT[i]}` : '').filter(Boolean); if (iv.length) L.push(`IVs: ${iv.join(' / ')}`); }
    for (const m of s.moves) if (m) L.push(`- ${m}`);
    return L.join('\n');
  }
  const exportTeam = () => T.sets.filter(s => s && s.species).map(exportSet).join('\n\n');

  // ---------- stats ----------
  // the Mega (or Primal) form this Pokémon becomes with its held item, if any
  function megaName(s, rec) { const k = D().megaOf(rec, s.item); return k === null ? null : D().dex.species[k].n; }
  function statsOf(s, rec) {
    const nat = NATURES[s.nature] || [];
    return STATS.map((k, i) => {
      const b = rec.s[i], ev = s.evs[i] || 0;
      if (isChamp()) {
        if (i === 0) return b === 1 ? 1 : b + ev + 75;
        return Math.floor((b + ev + 20) * (nat[0] === k ? 1.1 : nat[1] === k ? 0.9 : 1));
      }
      const iv = s.ivs[i] ?? 31;
      if (i === 0) return b === 1 ? 1 : Math.floor((2 * b + iv + Math.floor(ev / 4)) * 50 / 100) + 60;
      return Math.floor((Math.floor((2 * b + iv + Math.floor(ev / 4)) * 50 / 100) + 5) * (nat[0] === k ? 1.1 : nat[1] === k ? 0.9 : 1));
    });
  }

  // ---------- teams in storage ----------
  // the team you had open, remembered per play style (doubles keeps the original key)
  const LAST = () => 'vgclab-builder-team' + (VL.style && VL.style() === 'singles' ? '-singles' : '');
  const teamsList = () => store().list('teams').sort((a, b) => (b.u || b.ts || 0) - (a.u || a.ts || 0));
  function openTeam(id) {
    const t = id && store().get('teams', id);
    if (t) {
      const sets = parsePaste(t.paste || ''); while (sets.length < 6) sets.push(null);
      T = { id: t.id, name: t.name || 'Untitled team', fmt: t.fmt || VL.curFormatId(), sets, why: t.why || '', weak: t.weak || '', src: t.src || '' };
      try { localStorage.setItem(LAST(), t.id); } catch (e) { /* ignore */ }
    } else {
      T = { id: null, name: 'Untitled team', fmt: VL.curFormatId(), sets: [null, null, null, null, null, null], why: '', weak: '', src: '' };
    }
    if (!D().dex.formats.some(f => f.id === T.fmt)) T.fmt = D().format('').id;
    sel = Math.max(0, T.sets.findIndex(s => s && s.species)); if (sel < 0) sel = 0;
  }
  let saveTimer = null;
  function save(now) {
    clearTimeout(saveTimer);
    const go = () => {
      if (!T.sets.some(s => s && s.species) && !T.id) return; // nothing to save yet
      if (!T.id) { T.id = VL.newId('t'); try { localStorage.setItem(LAST(), T.id); } catch (e) { /* ignore */ } }
      const prev = store().get('teams', T.id);
      store().put('teams', T.id, { ts: prev?.ts || Date.now(), name: T.name.trim() || 'Untitled team', fmt: T.fmt, paste: exportTeam(), why: T.why, weak: T.weak, src: T.src });
      const st = $('bd-saved'); if (st) st.textContent = 'Saved';
    };
    if (now) go(); else { const st = $('bd-saved'); if (st) st.textContent = 'Saving…'; saveTimer = setTimeout(go, 500); }
  }

  // ---------- rendering ----------
  function render() {
    const root = $('bd-root'); if (!root || !D().dex) return;
    // open the team you last had for your current format; a team from another format isn't legal here
    if (!T) {
      const cur = VL.curFormatId(); let last = null; try { last = localStorage.getItem(LAST()); } catch (e) { /* ignore */ }
      const lt = last && store().get('teams', last);
      // a team you asked for (from Top teams, say) opens whatever its format
      openTeam(lt && (VL.teamFits(lt, cur) || asked === last) ? last : (teamsList().find(t => VL.teamFits(t, cur)) || {}).id); asked = null;
    }
    const f = fmt();
    if (LSfor !== f.id) { LSfor = f.id; LS = null; learnset(f.id).then(x => { if (LSfor === f.id) { LS = x; renderEditor(); } }); }
    root.innerHTML = `
      <div class="bd-top">
        <div class="bd-name"><input type="text" id="bd-name" value="${esc(T.name)}" aria-label="Team name" maxlength="60">
          <select id="bd-pick" aria-label="Open a saved team"><option value="">Saved teams…</option>${pickOptions()}<option value="__new">+ New team</option></select></div>
        <div class="bd-actions">
          <select id="bd-fmt" aria-label="Format">${D().formats().map(x => `<option value="${esc(x.id)}" ${x.id === f.id ? 'selected' : ''}>${esc(x.name)} · ${esc(x.game)}</option>`).join('')}</select>
          <button class="btn ghost small" data-bd="import">Import</button><button class="btn ghost small" data-bd="export">Showdown export</button><button class="btn ghost small" data-bd="notes">Notes</button><button class="btn ghost small" data-bd="del">Delete</button>
        </div>
      </div>
      <div class="bd-sub"><span><b id="bd-count">${T.sets.filter(s => s && s.species).length}/6</b> Pokémon</span>${recordPill()}<span class="sub" id="bd-saved">${T.id ? 'Saved' : 'Starts saving when you add a Pokémon'}</span><button class="linkbtn" data-bd="clear">Clear all</button></div>
      ${otherFmt()}
      <div class="bd-slots" id="bd-slots"></div>
      <div id="bd-rules"></div>
      <div class="bd-main">
        <div class="bd-edit card" id="bd-edit"></div>
        <div class="bd-side card" id="bd-side"></div>
      </div>
      <div class="card bd-analysis" id="bd-analysis"></div>`;
    renderSlots(); renderEditor(); renderAnalysis();
  }
  // saved teams, your current format's first; the rest under the format each was built for
  function pickOptions() {
    const cur = VL.curFormatId(); const all = teamsList();
    const opt = (t) => `<option value="${esc(t.id)}">${esc(t.name || 'Untitled team')}</option>`;
    const here = all.filter(t => VL.teamFits(t, cur)); const by = {};
    for (const t of all) if (!VL.teamFits(t, cur)) (by[t.fmt] = by[t.fmt] || []).push(t);
    return here.map(opt).join('') + Object.entries(by).map(([f, ts]) => `<optgroup label="${esc(D().format(f).name)}">${ts.map(opt).join('')}</optgroup>`).join('');
  }
  // a team built for another format than the one you play now
  function otherFmt() {
    const cur = VL.curFormatId(); if (!T.sets.some(x => x && x.species) || VL.teamFits(T, cur) || !D().dex.formats.some(x => x.id === cur)) return '';
    const n = D().format(cur).name;
    return `<div class="bd-rule info bd-otherfmt"><b>This team is for ${esc(fmt().name)}.</b> Your current format is ${esc(n)}, so it isn't offered in the Log, the calculator or Team sheet practice there. <button class="linkbtn" data-bd="newcur">Start a ${esc(n)} team</button></div>`;
  }
  function recordPill() {
    if (!T.id) return '';
    const g = store().list('games').filter(x => x.team === T.id); if (!g.length) return '';
    // climb and testing games counted apart, so testing a team doesn't blur its real record
    const pill = (list, label) => { if (!list.length) return ''; const w = list.filter(x => x.result === 'W').length; return `<span class="pill ${w * 2 >= list.length ? 'w' : 'l'}">${w}–${list.length - w} ${label}</span>`; };
    const test = g.filter(x => VL.isTestGame && VL.isTestGame(x));
    return pill(g.filter(x => !test.includes(x)), 'climb') + pill(test, 'testing');
  }
  // ---------- the format's team rules ----------
  // Restricted legendaries, and how many each format allows (formats not listed allow none or ban them outright).
  const RESTRICTED = ['Mewtwo', 'Lugia', 'Ho-Oh', 'Kyogre', 'Groudon', 'Rayquaza', 'Dialga', 'Palkia', 'Giratina', 'Reshiram', 'Zekrom', 'Kyurem', 'Xerneas', 'Yveltal', 'Zygarde', 'Cosmog', 'Cosmoem', 'Solgaleo', 'Lunala', 'Necrozma', 'Zacian', 'Zamazenta', 'Eternatus', 'Calyrex', 'Koraidon', 'Miraidon', 'Terapagos'];
  const RLIMIT = { gen9vgc2024regg: 1, gen9vgc2025regi: 2, gen8vgc2022: 2, gen7vgc2019: 2, gen6vgc2016: 2, gen4vgc2010: 2 };
  const isRestricted = (name) => { const r = recOf(name); const b = r ? (r.b || r.n) : name; return RESTRICTED.some(x => b === x || b.startsWith(x + '-') || name === x || name.startsWith(x + '-')); };
  const GIMMICK = { 'Mega Evolution': 'one Mega Evolution per battle', 'Mega Evolution and Z-Moves': 'one Mega Evolution and one Z-Move per battle', Dynamax: 'Dynamax once per battle', Terastallization: 'Terastallize once per battle' };
  function renderRules() {
    const el = $('bd-rules'); if (!el) return;
    const f = fmt(); const have = T.sets.filter(x => x && x.species);
    const lim = RLIMIT[f.id];
    const parts = [f.doubles ? 'bring 6, pick 4' : 'bring 6, pick 3', 'level 50', 'no two of the same Pokémon', 'no two of the same item'];
    if (GIMMICK[f.gimmick]) parts.push(GIMMICK[f.gimmick]);
    if (lim) parts.push(`up to ${lim} restricted legendar${lim === 1 ? 'y' : 'ies'}`);
    let h = `<details class="bd-rule info"><summary><b>${esc(f.name)} rules</b></summary>${esc(parts.join(' · '))}.</details>`;
    // Item Clause
    const by = {}; have.forEach(x => { if (x.item) (by[toId(x.item)] = by[toId(x.item)] || { n: x.item, who: [] }).who.push(x.species); });
    Object.values(by).filter(x => x.who.length > 1).forEach(x => { h += `<div class="bd-rule bad"><b>Item Clause:</b> ${esc(x.who.join(' and '))} both hold ${esc(x.n)}. No two Pokémon can hold the same item, so change one before you play.</div>`; });
    // Species Clause
    const sp = {}; have.forEach(x => { const r = recOf(x.species); const b = r ? (r.b || r.n) : x.species; (sp[b] = sp[b] || []).push(x.species); });
    Object.entries(sp).filter(([, v]) => v.length > 1).forEach(([b]) => { h += `<div class="bd-rule bad"><b>Species Clause:</b> you have two ${esc(b)}. Each Pokémon can only be on the team once.</div>`; });
    // restricted legendaries
    const rs = have.filter(x => isRestricted(x.species)).map(x => x.species);
    if (rs.length && lim !== undefined && rs.length > lim) h += `<div class="bd-rule bad"><b>Too many restricted legendaries:</b> ${esc(f.name)} allows ${lim}, and you have ${rs.length} (${esc(rs.join(', '))}).</div>`;
    // Pokémon and items the format doesn't allow
    const legal = new Set(f.species); const items = new Set(f.items);
    const badMon = have.filter(x => { const i = D().find(x.species); return i < 0 || !legal.has(i); }).map(x => x.species);
    if (badMon.length) h += `<div class="bd-rule bad"><b>Not allowed in ${esc(f.name)}:</b> ${esc(badMon.join(', '))}.</div>`;
    const badItem = have.filter(x => x.item && !items.has(toId(x.item))).map(x => `${x.item} (${x.species})`);
    if (badItem.length) h += `<div class="bd-rule bad"><b>Items not allowed in ${esc(f.name)}:</b> ${esc(badItem.join(', '))}.</div>`;
    // Mega Stones: allowed, but only one Mega Evolves
    const megas = /Mega/.test(f.gimmick || '') ? have.filter(x => megaName(x, recOf(x.species))) : [];
    if (megas.length > 1) h += `<div class="bd-rule info"><b>${megas.length} Mega Stones</b> (${esc(megas.map(x => x.species).join(', '))}). That's allowed, but only one Pokémon can Mega Evolve per battle. You pick which one during the battle.</div>`;
    el.innerHTML = h;
  }
  function renderSlots() {
    renderRules();
    const dupIds = (() => { const c = {}; T.sets.forEach(x => { if (x && x.species && x.item) c[toId(x.item)] = (c[toId(x.item)] || 0) + 1; }); return c; })();
    const c = $('bd-count'); if (c) c.textContent = `${T.sets.filter(s => s && s.species).length}/6`;
    $('bd-slots').innerHTML = T.sets.map((s, i) => {
      const rec = s && s.species ? recOf(s.species) : null;
      if (!s || !s.species) return `<button type="button" class="bd-slot empty ${i === sel ? 'on' : ''}" data-slot="${i}"><span class="plus">+</span><span>Slot ${i + 1}</span></button>`;
      const mega = megaName(s, rec);
      return `<div class="bd-slot ${i === sel ? 'on' : ''}" data-slot="${i}" role="button" tabindex="0" aria-label="${esc(s.species)}">
        <button type="button" class="x" data-rm="${i}" aria-label="Remove ${esc(s.species)}">×</button>
        ${VL.sprite(rec || s.species, 'md')}${mega ? '<span class="megabadge" title="Mega Evolves">M</span>' : ''}
        <b>${esc(rec ? rec.n : s.species)}</b>
        <span class="tys">${rec ? rec.t.map(tyBadge).join('') : '<span class="sub">Not found</span>'}</span>
        ${s.item ? `<span class="itm ${dupIds[toId(s.item)] > 1 ? 'dup' : ''}">${itemIcon(s.item)}${esc(s.item)}</span>` : ''}</div>`;
    }).join('');
  }

  function renderEditor() {
    const el = $('bd-edit'); if (!el) return;
    const s = T.sets[sel];
    if (!s || !s.species) {
      el.innerHTML = `<div class="bd-emptyedit"><h3>Slot ${sel + 1}</h3><p class="sub">Pick a Pokémon for this slot. You'll see everything legal in ${esc(fmt().name)}, most used first${T.sets.some(x => x && x.species) ? ', with the ones that pair well with your team marked' : ''}.</p><button class="btn" data-bd="pickmon">Choose a Pokémon</button></div>`;
      renderSide(); return;
    }
    const rec = recOf(s.species);
    if (!rec) { el.innerHTML = `<div class="bd-emptyedit"><h3>${esc(s.species)}</h3><p class="sub">This Pokémon isn't in ${esc(fmt().name)}'s data. Pick another, or switch the format above.</p><button class="btn" data-bd="pickmon">Choose a Pokémon</button></div>`; renderSide(); return; }
    const m = metaOf(rec.n); const champ = isChamp();
    const mega = megaName(s, rec); const megaRec = mega ? recOf(mega) : null;
    const statRec = megaRec || rec;
    const st = statsOf(s, statRec); const used = s.evs.reduce((a, b) => a + b, 0);
    const abilList = (megaRec ? [] : rec.a);
    const pct = (list, n) => { const x = list && list.find(y => toId(y[0]) === toId(n)); return x ? x[1] : null; };
    const nat = NATURES[s.nature] || [];
    el.innerHTML = `
      <div class="bd-head">
        <button type="button" class="bd-bigspr" data-bd="pickmon" aria-label="Change Pokémon">${VL.sprite(megaRec || rec, 'lg')}</button>
        <div><div class="kv"><h3>${esc(rec.n)}</h3>${megaRec ? `<span class="pill n">Mega: ${esc(megaRec.n)}</span>` : ''}</div>
          <div class="kv">${(megaRec || rec).t.map(tyBadge).join('')}${m ? `<span class="mini">${m.u.toFixed(1)}% of teams</span>` : ''}</div>
          <div class="kv" style="margin-top:6px"><button class="btn ghost small" data-bd="pickmon">Change</button>${m ? '<button class="btn ghost small" data-bd="common">Use most common set</button>' : ''}</div></div>
      </div>
      <div class="bd-field"><div class="section-label">Ability${megaRec ? ' (after Mega Evolving it becomes ' + esc(megaRec.a[0]) + ')' : ''}</div>
        <div class="bd-abils">${rec.a.map(a => { const ab = D().ability(toId(a), fmt()); const p = m && pct(m.abilities, a); return `<button type="button" class="bd-abil" data-abil="${esc(a)}" aria-pressed="${toId(s.ability) === toId(a)}"><b>${esc(a)}</b>${p !== null && p !== undefined ? `<span class="mini">${p}%</span>` : ''}<span class="sub">${esc(ab ? ab.d : '')}</span></button>`; }).join('')}</div></div>
      <div class="bd-grid2">
        <div class="bd-field"><div class="section-label">Item</div><button type="button" class="bd-input" data-bd="pickitem">${s.item ? `${itemIcon(s.item)}<span>${esc(s.item)}</span>` : '<span class="sub">No item</span>'}${m && s.item && pct(m.items, s.item) ? `<span class="mini">${pct(m.items, s.item)}%</span>` : ''}</button></div>
        <div class="bd-field"><div class="section-label">Nature</div><select id="bd-nature">${Object.entries(NATURES).map(([n, [p, q]]) => `<option value="${n}" ${s.nature === n ? 'selected' : ''}>${n}${p ? ` (+${NATNAME[p]}, −${NATNAME[q]})` : ' (no change)'}</option>`).join('')}</select></div>
        ${hasTera() ? `<div class="bd-field"><div class="section-label">Tera type</div><select id="bd-tera"><option value="">Not set</option>${TYPES.concat(['Stellar']).map(t => `<option ${s.tera === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>` : ''}
      </div>
      <div class="bd-field"><div class="section-label">Moves${LS ? '' : ' <span class="mini">loading legal moves…</span>'}</div>
        <div class="bd-moves">${s.moves.map((mn, k) => {
          const mv = mn && D().move(mn, fmt());
          if (!mn) return `<button type="button" class="bd-move empty" data-move="${k}">Move ${k + 1}</button>`;
          const p = m && pct(m.moves, mn);
          return `<div class="bd-move" data-move="${k}" role="button" tabindex="0"><div class="mt"><b>${esc(mv ? mv.n : mn)}</b>${mv ? tyBadge(mv.t) + catIcon(mv.c) : ''}${p ? `<span class="mini">${p}%</span>` : ''}<span class="mini r">${mv && mv.bp ? mv.bp + ' power' : ''}</span></div><div class="sub">${esc(MTX[toId(mn)] || '')}</div><button type="button" class="x" data-mvx="${k}" aria-label="Remove ${esc(mn)}">×</button></div>`;
        }).join('')}</div></div>
      <div class="bd-field"><div class="section-label">Stats at level 50${megaRec ? ` (as ${esc(megaRec.n)})` : ''}</div>
        <div class="bd-stats">${STATS.map((k, i) => `<div class="bd-stat"><span class="nm ${nat[0] === k ? 'up' : nat[1] === k ? 'down' : ''}">${LABEL[i]}</span><span class="bs">${statRec.s[i]}</span><span class="bar"><i style="width:${Math.min(100, st[i] / (i === 0 ? 2.6 : 2.4))}%;background:${BAR[i]}"></i></span><b class="v">${st[i]}</b><span class="mini">${s.evs[i] ? '+' + s.evs[i] : ''}</span></div>`).join('')}</div></div>
      <div class="bd-field"><div class="section-label">${champ ? '<span class="term" data-term="statpoints">Stat Points</span> (32 max per stat)' : 'Effort values (252 max per stat)'} <span class="r ${used > spTotal() ? 'bad' : ''}" id="bd-used">${used}/${spTotal()}</span></div>
        <div class="bd-sliders">${STATS.map((k, i) => `<label class="bd-slider"><span>${LABEL[i]}</span><input type="range" min="0" max="${spMax()}" step="${spStep()}" value="${s.evs[i]}" data-ev="${i}" aria-label="${LABEL[i]} ${champ ? 'Stat Points' : 'effort values'}"><input type="number" min="0" max="${spMax()}" step="${spStep()}" value="${s.evs[i]}" data-evn="${i}" aria-label="${LABEL[i]}"></label>`).join('')}</div>
        <div class="kv bd-presets">${[['Max Atk/Spe', [0, 1, 0, 0, 0, 1]], ['Max SpA/Spe', [0, 0, 0, 1, 0, 1]], ['Max HP/Def', [1, 0, 1, 0, 0, 0]], ['Max HP/SpD', [1, 0, 0, 0, 1, 0]], ['Max HP/Atk', [1, 1, 0, 0, 0, 0]], ['Max HP/SpA', [1, 0, 0, 1, 0, 0]]].map(([l, v]) => `<button class="chipbtn" data-preset="${v.join('')}">${l}</button>`).join('')}<button class="chipbtn" data-preset="000000">Reset</button></div>
        ${m && m.spreads && m.spreads.length ? `<div class="kv bd-presets"><span class="mini">Common spreads:</span>${m.spreads.slice(0, 4).map(([sp, p]) => `<button class="chipbtn" data-spread="${esc(sp)}">${esc(sp.replace(':', ' '))} <span class="mini">${p}%</span></button>`).join('')}</div>` : ''}
      </div>
      <details class="bd-helper" id="bd-helper" ${H.open ? 'open' : ''}><summary>${champ ? 'Stat Points' : 'Effort value'} helper <span class="sub">Find the least investment that outspeeds, survives or knocks out a specific Pokémon</span></summary><div id="bd-help"></div></details>`;
    renderHelper();
    renderSide();
  }

  // ---------- this Pokémon against the meta ----------
  let sideToken = 0;
  function renderSide() {
    const el = $('bd-side'); if (!el) return;
    const s = T.sets[sel]; const rec = s && s.species ? recOf(s.species) : null;
    const e = metaE();
    const head = `<div class="card-head"><h3>${rec ? esc(rec.n) + ' vs the meta' : 'Against the meta'}</h3></div>
      <div class="seg bd-tabs" role="group" aria-label="View">${[['off', 'Offense'], ['def', 'Defense'], ['spe', 'Speed']].map(([k, l]) => `<button type="button" data-rtab="${k}" aria-pressed="${rtab === k}">${l}</button>`).join('')}</div>`;
    if (!rec) { el.innerHTML = head + '<p class="sub">Pick a Pokémon to see how it does against the most used Pokémon.</p>'; return; }
    if (!e) { el.innerHTML = head + `<p class="sub">There are no usage stats for ${esc(fmt().name)}, so there's no meta to compare against. Current formats have them.</p>`; return; }
    if (rtab === 'spe') { el.innerHTML = head + speedHtml(s, rec, e); return; }
    el.innerHTML = head + '<p class="sub">Calculating…</p>';
    const tok = ++sideToken;
    VL.calc.engine().then(() => { if (tok !== sideToken) return; el.innerHTML = head + damageHtml(s, rec, e, rtab === 'off'); }).catch(() => { el.innerHTML = head + '<p class="sub">Couldn\'t load the damage calculator.</p>'; });
  }
  function speedHtml(s, rec, e) {
    const mega = megaName(s, rec); const r = mega ? recOf(mega) : rec;
    const mine = statsOf(s, r)[5];
    const others = e.mons.slice(0, 40).filter(x => x.n !== rec.n && x.n !== mega).map(x => {
      const i = D().find(x.n); if (i < 0) return null; const p = D().mon(i, fmt());
      const [nat, nums] = (x.spreads[0] ? x.spreads[0][0] : 'Hardy:0/0/0/0/0/0').split(':');
      const ev = (nums || '').split('/').map(Number);
      const sp = statsOf({ ...blank(), nature: nat, evs: ev.length === 6 ? ev : [0, 0, 0, 0, 0, 0] }, p)[5];
      const scarf = x.items[0] && x.items[0][0] === 'Choice Scarf';
      return { n: x.n, s: scarf ? Math.floor(sp * 1.5) : sp, scarf, rec: p };
    }).filter(Boolean);
    const list = others.concat([{ n: rec.n, s: mine, me: true, rec: r }]).sort((a, b) => b.s - a.s);
    const faster = others.filter(o => o.s > mine).length, ties = others.filter(o => o.s === mine).length;
    return `<p class="sub">${mine} Speed. Faster than ${others.length - faster - ties} of the ${others.length} most used Pokémon${ties ? `, tied with ${ties}` : ''}, each with its most common spread${others.some(o => o.scarf) ? ' (Choice Scarf users shown with it)' : ''}.</p>
      <div class="bd-speed">${list.map(o => `<div class="${o.me ? 'me' : o.s === mine ? 'tie' : ''}"><span class="num">${o.s}</span>${VL.sprite(o.rec, 'xs')}<span>${esc(o.n)}${o.scarf ? ' <span class="mini">Scarf</span>' : ''}${o.me ? ' <b class="mini">yours</b>' : ''}</span></div>`).join('')}</div>`;
  }
  function damageHtml(s, rec, e, offense) {
    const C = window.calc; const f = fmt(); const g = C.Generations.get(isChamp() ? 0 : f.gen);
    const field = () => new C.Field({ gameType: f.doubles ? 'Doubles' : 'Singles' });
    const mine = calcMon(C, g, s, rec);
    if (!mine) return '<p class="sub">The calculator doesn\'t know this Pokémon yet.</p>';
    const myMoves = s.moves.map(n => n && D().move(n, fmt())).filter(mv => mv && mv.c !== 'S' && mv.bp > 0);
    if (offense && !myMoves.length) return '<p class="sub">Add an attacking move to see how much damage it does.</p>';
    const opp = e.mons.slice(0, 16).filter(x => x.n !== rec.n).slice(0, 14);
    const cards = opp.map(x => {
      const set = { ...blank(), species: x.n, item: x.items[0] && x.items[0][0] !== 'No item' ? x.items[0][0] : '', ability: x.abilities[0] ? x.abilities[0][0] : '' };
      const [nat, nums] = (x.spreads[0] ? x.spreads[0][0] : 'Hardy:0/0/0/0/0/0').split(':'); set.nature = nat; const ev = (nums || '').split('/').map(Number); if (ev.length === 6) set.evs = ev;
      const orec = recOf(x.n); if (!orec) return null;
      const them = calcMon(C, g, set, orec); if (!them) return null;
      let rows;
      if (offense) rows = myMoves.map(mv => row(C, g, mine, them, mv.n, field));
      else rows = x.moves.map(y => D().move(y[0], fmt())).filter(mv => mv && mv.c !== 'S' && mv.bp > 0).slice(0, 3).map(mv => row(C, g, them, mine, mv.n, field));
      rows = rows.filter(Boolean);
      const best = Math.max(0, ...rows.map(r => r.hi));
      const cls = offense ? (best >= 100 ? 'good' : best >= 50 ? 'mid' : '') : (best >= 100 ? 'bad' : best >= 50 ? 'mid' : 'good');
      return `<div class="bd-vs ${cls}"><div class="kv">${VL.sprite(orec, 'xs')}<b>${esc(x.n)}</b><span class="mini">${x.u.toFixed(1)}%</span></div>${rows.map(r => `<div class="dmg"><span>${esc(r.n)}</span><span class="bar"><i style="width:${Math.min(100, r.hi)}%" class="${r.hi >= 100 ? 'ko' : r.hi >= 50 ? 'two' : ''}"></i></span><span class="num ${r.hi >= 100 ? 'ko' : r.hi >= 50 ? 'two' : ''}">${r.lo}–${r.hi}%</span></div>`).join('') || '<span class="sub">No damaging moves</span>'}</div>`;
    }).filter(Boolean);
    return `<p class="sub">${offense ? `Your moves into the 14 most used Pokémon` : `Their most used attacks into your ${esc(rec.n)}`}, each with its most common set. Level 50, no field effects. <span class="good-t">Green</span> ${offense ? 'can knock out in one hit' : 'is a safe matchup'}, <span class="mid-t">orange</span> is ${offense ? 'two hits' : 'a big hit (50% or more)'}${offense ? '' : ', <span class="bad-t">red</span> can knock you out'}.</p><div class="bd-vsgrid">${cards.join('')}</div>`;
  }
  function calcMon(C, g, s, rec) {
    try {
      let name = rec.n; const mega = megaName(s, rec); if (mega) name = mega;
      const evs = {}; STATS.forEach((k, i) => { evs[k] = s.evs[i] || 0; });
      const opts = { level: 50, nature: s.nature || 'Hardy', evs };
      if (s.ability && !mega) opts.ability = s.ability;
      if (s.item) opts.item = s.item;
      if (!isChamp()) { const ivs = {}; STATS.forEach((k, i) => { ivs[k] = s.ivs[i] ?? 31; }); opts.ivs = ivs; }
      return new C.Pokemon(g, name, opts);
    } catch (e) { return null; }
  }
  function row(C, g, a, d, moveName, field) {
    try {
      const r = C.calculate(g, a, d, new C.Move(g, moveName), field());
      const [lo, hi] = r.range(); const hp = d.maxHP();
      return { n: moveName, lo: Math.round(100 * lo / hp), hi: Math.round(100 * hi / hp) };
    } catch (e) { return null; }
  }

  // ---------- whole-team analysis (from the team checker) ----------
  function renderAnalysis() {
    const el = $('bd-analysis'); if (!el) return;
    const tabs = [['mm', 'Vs the meta'], ['weak', 'Weaknesses'], ['coverage', 'Coverage'], ['checklist', 'What\'s missing'], ['counters', 'Counters'], ['speed', 'Speed tiers']];
    const sec = VL.teamcheck && VL.teamcheck.analyze(exportTeam(), fmt().id);
    if (sec && sec._threats) CT.threats = sec._threats;
    if (atab === 'counters' || atab === 'mm') {
      el.innerHTML = `<div class="card-head"><h3>Team analysis</h3><span class="sub">Updates as you build</span></div>
        <div class="seg bd-tabs" role="group" aria-label="Analysis">${tabs.map(([k, l]) => `<button type="button" data-atab="${k}" aria-pressed="${atab === k}">${l}</button>`).join('')}</div>
        <div class="bd-an" id="${atab === 'mm' ? 'bd-mm' : 'bd-ctr'}"></div>`;
      if (atab === 'mm') renderMatchup(); else renderCounters();
      return;
    }
    el.innerHTML = `<div class="card-head"><h3>Team analysis</h3><span class="sub">Updates as you build</span></div>
      <div class="seg bd-tabs" role="group" aria-label="Analysis">${tabs.map(([k, l]) => `<button type="button" data-atab="${k}" aria-pressed="${atab === k}">${l}</button>`).join('')}</div>
      <div class="bd-an">${sec ? (sec.notes || '') + (sec[atab] || '<p class="sub">Nothing to show yet.</p>') : '<p class="sub">Add Pokémon to see what your team is weak to, what it\'s missing, and which popular Pokémon threaten it.</p>'}</div>`;
  }
  let anTimer = null;
  const analysisSoon = () => { clearTimeout(anTimer); anTimer = setTimeout(renderAnalysis, 250); };
  let sideTimer = null;
  const sideSoon = () => { clearTimeout(sideTimer); sideTimer = setTimeout(renderSide, 300); };

  // ---------- Counters: which Pokémon answer the ones you're struggling with ----------
  // Every meta Pokémon you don't have yet, with its most common set, against each target's most
  // common set: the best damage it does, the most it takes from the target's attacks, and who's faster.
  const CT = { targets: [], custom: false, speed: 'normal', prev: {}, threats: [], key: '', res: null, busy: false, tok: 0 };
  const commonSet = (name) => {
    const set = targetSet(name, 'common'); const m = metaOf(name); if (!set || !m) return null;
    const rec = recOf(name);
    set.moves = m.moves.slice(0, 4).map(x => x[0]);
    if (rec && rec.mg && !set.item) set.item = rec.ri || '';
    return set;
  };
  const attacks = (set) => set.moves.map(n => n && D().move(n, fmt())).filter(mv => mv && mv.c !== 'S' && mv.bp > 0);
  const teamNames = () => T.sets.filter(x => x && x.species).map(x => x.species);
  const baseOf = (name) => { const r = recOf(name); return r ? (r.mg ? (r.bo || r.b || r.n) : r.n) : name; };
  // weather and terrain for a pair: both abilities go off at the start, and the slower one's goes last, so it stays
  function pairFieldMaker(C, f) {
    const WEATHER = { Drought: 'Sun', 'Orichalcum Pulse': 'Sun', Drizzle: 'Rain', 'Sand Stream': 'Sand', 'Snow Warning': f.gen >= 9 || isChamp() ? 'Snow' : 'Hail' };
    const TERRAIN = { 'Psychic Surge': 'Psychic', 'Grassy Surge': 'Grassy', 'Electric Surge': 'Electric', 'Hadron Engine': 'Electric', 'Misty Surge': 'Misty' };
    return (a, aSpe, b, bSpe) => {
      const [first, last] = aSpe >= bSpe ? [a, b] : [b, a];
      const ab = (m) => String(m.ability || '');
      const weather = WEATHER[ab(last)] || WEATHER[ab(first)]; const terrain = TERRAIN[ab(last)] || TERRAIN[ab(first)];
      const o = { gameType: f.doubles ? 'Doubles' : 'Singles' }; if (weather) o.weather = weather; if (terrain) o.terrain = terrain;
      return () => new C.Field(o);
    };
  }
  function verdict(v, mode) {
    mode = mode || CT.speed;
    const { off, offLo, def, faster } = v;
    if (def < 50 && off >= 100) return ['Hard counter', 'w', 4];
    if (def < 50 && off >= 50) return ['Counter', 'w', 3];
    if (faster && off >= 100) return [mode === 'tr' ? 'Moves first under Trick Room and can KO' : 'Outspeeds and can KO', 'y', 2.5];
    if (def < 100 && offLo >= 100) return ['Takes a hit and KOs back', 'y', 2];
    // otherwise, one on one: fewer hits to knock the other out wins, and with the same number the one that moves first wins
    const hits = (lo, hi) => (hi > 0 ? Math.ceil(100 / ((lo + hi) / 2)) : 99);
    const myH = hits(offLo, off), theirH = hits(v.defLo ?? def, def);
    if (myH < theirH || (myH === theirH && faster)) return ['Wins the trade', 'y', 1.8];
    if (def < 35) return ['Walls it', 'y', 1];
    return ['Loses to it', 'l', 0];
  }
  // how many recent top-cut teams in this format bring Tailwind or Trick Room
  function prevText() {
    const id = fmt().id; const p = CT.prev[id];
    if (p === undefined) {
      CT.prev[id] = null;
      if (VL.topteams) Promise.all([VL.topteams.load(), VL.topteams.loadLatestSeason()]).then(() => {
        const teams = VL.topteams.allTeams().filter(t => t.ev && t.ev.fmt === id);
        const has = (t, mv) => t.mons.some(m => (m.m || []).includes(mv));
        CT.prev[id] = teams.length ? { n: teams.length, tw: teams.filter(t => has(t, 'Tailwind')).length, tr: teams.filter(t => has(t, 'Trick Room')).length } : false;
        const el = $('ctr-prev'); if (el) el.innerHTML = prevText();
      }).catch(() => { CT.prev[id] = false; });
      return '';
    }
    if (!p) return '';
    const pc = (x) => Math.round(100 * x / p.n);
    return `Right now: <b>Tailwind on ${pc(p.tw)}%</b> of top-cut teams and <b>Trick Room on ${pc(p.tr)}%</b>, from ${p.n} team sheets at recent events in this format.`;
  }
  // Vs the meta's problems first, then its shaky ones, most used first
  const weakFrom = (r) => r.out.filter(x => x.st === 'bad' || x.st === 'shaky').sort((a, b) => (a.st === 'bad' ? 0 : 1) - (b.st === 'bad' ? 0 : 1) || b.u - a.u).map(x => x.n);
  function renderCounters() {
    const box = $('bd-ctr'); if (!box) return;
    const e = metaE();
    if (!e) { box.innerHTML = `<p class="sub">Counters need usage stats for ${esc(fmt().name)}, so there's no meta to search. Current formats have them.</p>`; return; }
    const mr = MM.cache[mmKey(CT.speed)];
    if (mr) CT.weak = weakFrom(mr);
    if (!CT.custom) {
      if (!mr) {
        box.innerHTML = '<p class="sub">Finding your team\'s weak spots against the meta…</p>';
        matchupFor(CT.speed).then(() => { if ($('bd-ctr') && atab === 'counters') renderCounters(); }).catch(() => { box.innerHTML = '<p class="sub">Couldn\'t load the damage calculator.</p>'; });
        return;
      }
      CT.targets = CT.weak.slice(0, 3);
    }
    const chips = [...new Set((CT.weak || []).slice(0, 6).concat(CT.targets))];
    const head = `<div class="ctr-pick"><div class="section-label">Find answers to</div>
      <div class="kv bd-chips">${chips.map(n => `<button type="button" class="chipbtn ctr-chip" data-ctrt="${esc(n)}" aria-pressed="${CT.targets.includes(n)}">${VL.sprite(recOf(n) || n, 'xs')}${esc(n)}</button>`).join('')}
        <button type="button" class="chipbtn" data-bd="ctradd">+ Another Pokémon</button>${CT.custom ? '<button type="button" class="chipbtn" data-bd="ctrauto">↺ Back to my threats</button>' : ''}</div>
      ${CT.custom ? '<p class="sub">You picked these yourself, so they won\'t change as you build. <b>Back to my threats</b> goes back to following your team.</p>' : ''}
      <div class="kv bd-chips"><span class="mini">Speed</span>${[['normal', 'Normal'], ['mytw', 'Your Tailwind'], ['theirtw', 'Their Tailwind'], ['tr', 'Under Trick Room']].map(([k, l]) => `<button type="button" class="chipbtn" data-ctrsp="${k}" aria-pressed="${CT.speed === k}">${l}</button>`).join('')}</div>
      <p class="sub" id="ctr-prev">${prevText()}</p>
      <details class="ctr-how"><summary>How it's worked out</summary><p>${CT.custom ? '' : 'Your problems and shaky Pokémon from Vs the meta are picked to start, problems first, then the most used. '}Tap to pick up to 4. Each Pokémon you don't have is checked with its most common set against each threat's most common set, at level 50. Each side uses its strongest attack among its 4 most used moves. Weather and terrain from either Pokémon's ability count; Intimidate and your teammates' support don't. Tailwind and Trick Room count only when you pick them under Speed. Your Tailwind doubles the suggestion's Speed; Their Tailwind doubles the threat's.</p><p><span class="good-t">Green</span> is good for you, <span class="mid-t">yellow</span> works but has a risk, <span class="bad-t">red</span> is bad. <b>Hard counter</b>: takes its best hit twice and can knock it out. <b>Counter</b>: takes its best hit twice and hits back for half or more. <b>Outspeeds and can KO</b>: moves first and can knock it out, but may not survive a hit. <b>Takes a hit and KOs back</b>: survives one hit, then can knock it out. <b>Wins the trade</b>: one on one it knocks the other out first, but only just. <b>Walls it</b>: barely hurt, but can't do much back.</p></details></div>`;
    if (!CT.targets.length) { box.innerHTML = head + (CT.custom ? '<p class="sub">Pick at least one Pokémon above.</p>' : '<p class="sub">Vs the meta found nothing shaky or a problem for your team among the 30 most used Pokémon. Use + Another Pokémon to find answers to anything else.</p>'); return; }
    const key = [fmt().id, CT.speed, CT.targets.join(','), teamNames().map(baseOf).sort().join(','), Object.keys(heldItems(-1)).sort().join(',')].join('|');
    if (CT.key === key && CT.res) { box.innerHTML = head + countersHtml(CT.res); return; }
    box.innerHTML = head + '<p class="sub" id="ctr-prog">Checking the meta…</p>';
    const tok = ++CT.tok;
    VL.calc.engine().then(() => runCounters(tok, key, e)).catch(() => { const pr = $('ctr-prog'); if (pr) pr.textContent = 'Couldn\'t load the damage calculator.'; });
  }
  function runCounters(tok, key, e) {
    const C = window.calc; const f = fmt(); const g = C.Generations.get(isChamp() ? 0 : f.gen);
    const pairField = pairFieldMaker(C, f);
    const have = new Set(teamNames().map(baseOf));
    const speedOfSet = (set, tw) => { const r = recOf(set.species); return r ? speedWith(set, r, set.item === 'Choice Scarf', !!tw) : 0; };
    const tg = CT.targets.map(n => { const set = commonSet(n); const rec = recOf(n); if (!set || !rec) return null; const mon = calcMon(C, g, set, rec); return mon ? { n, set, rec, mon, atk: attacks(set), spe: speedOfSet(set), espe: speedOfSet(set, CT.speed === 'theirtw') } : null; }).filter(Boolean);
    if (!tg.length) { box(); return; }
    const targetBases = new Set(tg.map(t => baseOf(t.n)));
    const mates = matesOf(teamNames(), e);
    const pool = e.mons.filter(x => !have.has(baseOf(x.n)) && !targetBases.has(baseOf(x.n))).slice(0, 120);
    const out = []; let i = 0;
    function box() { const pr = $('ctr-prog'); if (pr) pr.textContent = 'Couldn\'t work out sets for those Pokémon in this format.'; }
    function step() {
      if (tok !== CT.tok) return;
      const end = Math.min(pool.length, i + 8);
      for (; i < end; i++) {
        const x = pool[i]; const set = commonSet(x.n); const rec = recOf(x.n); if (!set || !rec) continue;
        const want = set.item; set.item = freeItem(metaOf(x.n), -1, want); const swapped = want && set.item !== want ? want : '';
        const me = calcMon(C, g, set, rec); if (!me) continue;
        const myAtk = attacks(set); const spe = speedOfSet(set); const espe = speedOfSet(set, CT.speed === 'mytw');
        const vs = tg.map(t => {
          const field = pairField(me, spe, t.mon, t.spe);
          let off = 0, offLo = 0, offMv = '', def = 0, defMv = '';
          for (const mv of myAtk) { const r = row(C, g, me, t.mon, mv.n, field); if (r && r.hi > off) { off = r.hi; offLo = r.lo; offMv = mv.n; } }
          let defLo = 0;
          for (const mv of t.atk) { const r = row(C, g, t.mon, me, mv.n, field); if (r && r.hi > def) { def = r.hi; defLo = r.lo; defMv = mv.n; } }
          const v = { t: t.n, off, offLo, offMv, def, defLo, defMv, faster: CT.speed === 'tr' ? espe < t.espe : espe > t.espe, tie: espe === t.espe, spe: espe, tspe: t.espe };
          v.ver = verdict(v); return v;
        });
        const answered = vs.filter(v => v.ver[2] >= 2).length;
        const score = vs.reduce((a, v) => a + v.ver[2] + Math.min(1, v.off / 100) * 0.4 + Math.max(0, 1 - v.def / 100) * 0.4, 0) + (mates[x.n] || 0) / 100 + x.u / 200;
        out.push({ n: x.n, rec, set, swapped, mega: !!(rec.mg || megaName(set, rec)), u: x.u, mate: mates[x.n] || 0, vs, answered, score });
      }
      const pr = $('ctr-prog'); if (pr) pr.textContent = `Checking the meta… ${i} of ${pool.length}`;
      if (i < pool.length) { setTimeout(step, 0); return; }
      const seen = new Set(); const best = out.sort((a, b) => b.score - a.score).filter(c => { const k = baseOf(c.n); if (c.answered < 1 || seen.has(k)) return false; seen.add(k); return true; });
      CT.key = key; CT.res = { list: best.slice(0, 12), n: pool.length, tg: tg.map(t => t.n) };
      const el = $('bd-ctr'); if (el && atab === 'counters') renderCounters();
    }
    step();
  }
  function countersHtml(res) {
    const empty = T.sets.findIndex(x => !x || !x.species);
    const teamMega = /Mega/.test(fmt().gimmick || '') && T.sets.some(x => x && x.species && megaName(x, recOf(x.species)));
    // a menu of all six slots: empty ones first, then "Replace <Pokémon>"
    const slotMenu = (name) => `<select class="ctr-slot" data-ctrslot="${esc(name)}" aria-label="Put ${esc(name)} in a slot"><option value="">${empty >= 0 ? 'Add to team…' : 'Replace…'}</option>${T.sets.map((x, i) => [x, i]).sort((a, b) => (a[0] && a[0].species ? 1 : 0) - (b[0] && b[0].species ? 1 : 0)).map(([x, i]) => `<option value="${i}">${x && x.species ? `Replace ${esc(x.species)} (slot ${i + 1})` : `Slot ${i + 1} (empty)`}</option>`).join('')}</select>`;
    const pct = (n) => `${n}%`;
    // one block per threat: what it does to them, what they do to it, who moves first, and the catch
    const block = (c, v) => {
      const me = c.n, them = v.t;
      const out = v.off ? `<b>${esc(v.offMv)}</b> does <b>${v.offLo}–${v.off}%</b> into ${esc(them)}.` : `${esc(me)} has no attack that hurts ${esc(them)}.`;
      const inn = v.def ? `${esc(them)}'s <b>${esc(v.defMv)}</b> does <b>${v.defLo}–${v.def}%</b> into ${esc(me)}.` : `${esc(them)} can't hurt ${esc(me)}.`;
      const nums = `(${v.spe}${CT.speed === 'mytw' ? ' with Tailwind' : ''} vs ${v.tspe}${CT.speed === 'theirtw' ? ' with Tailwind' : ''})`;
      const sp = v.tie ? `${esc(me)} and ${esc(them)} speed tie ${nums}.`
        : CT.speed === 'tr' ? `${esc(me)} moves ${v.faster ? 'first' : 'second'} under Trick Room ${nums}.`
        : `${esc(me)} is ${v.faster ? 'faster' : 'slower'} ${nums}.`;
      const risk = v.ver[1] !== 'y' ? '' : v.ver[0] === 'Walls it' ? 'Risk: it can\'t knock it out.' : v.ver[0] === 'Wins the trade' ? 'Risk: it only just wins one on one, so one extra hit from a partner swings it.' : v.def >= 100 ? 'Risk: it gets knocked out if it\'s hit first.' : 'Risk: it can\'t take two hits.';
      return `<div class="ctr-vs ctr-${v.ver[1]}"><div class="ctr-vh"><span class="pill ${v.ver[1]}">${esc(v.ver[0])}</span> <span>vs <b>${esc(them)}</b></span></div>
        <div>${out}</div><div>${inn}</div><div>${sp}</div>${risk ? `<div class="ctr-risk">${esc(risk)}</div>` : ''}</div>`;
    };
    if (!res.list.length) return `<p class="sub">None of the ${res.n} most used Pokémon you don't have answers ${res.tg.length > 1 ? 'any of these' : 'it'} on its own. Try fewer at once, or check Vs the meta to see which of your Pokémon already handle it.</p>`;
    return `<p class="sub">The ${res.list.length} best of the ${res.n} most used Pokémon you don't have.</p>
      <div class="ctr-key"><span><i class="dot w"></i>Good: a safe answer</span><span><i class="dot y"></i>Works, but risky</span><span><i class="dot l"></i>Bad: loses to it</span></div>
      ${res.list.map(c => `<div class="threat ctr-row"><div class="h"><div class="kv">${VL.sprite(c.rec, 'xs')}<b>${esc(c.n)}</b>${c.rec.t.map(tyBadge).join('')}${c.set.item ? `<span class="mini">${esc(c.set.item)}${c.swapped ? ` (${esc(c.swapped)} is taken)` : ''}</span>` : ''}${c.mega && teamMega ? `<span class="pill y" title="Only one Pokémon can Mega Evolve per battle">2nd Mega: only one can Mega Evolve</span>` : ''}<span class="pill ${c.answered === res.tg.length ? 'w' : c.answered ? 'y' : 'l'}">Answers ${c.answered} of ${res.tg.length}</span>${c.mate >= 10 ? '<span class="pill m">Often with your team</span>' : ''}</div>
        ${slotMenu(c.n)}</div>
        <div class="ctr-blocks">${c.vs.map(v => block(c, v)).join('')}</div></div>`).join('')}`;
  }

  // ---------- Vs the meta: how the whole team does against the most used Pokémon ----------
  // Your actual sets against each of the 30 most used Pokémon (their most common sets): for each one,
  // which of yours answer it and which it beats. (Its internal score isn't shown; see matchupHtml.)
  const MM = { speed: 'normal', cache: {}, wait: {}, n: 30, mega: '' };
  // only one Pokémon can Mega Evolve per battle: with more than one Mega Stone, you pick which, and the others count as their regular form
  const teamMegas = () => T.sets.filter(x => x && x.species && megaName(x, recOf(x.species))).map(x => x.species);
  const megaPick = () => { const ms = teamMegas(); return ms.length > 1 ? (ms.includes(MM.mega) ? MM.mega : ms[0]) : ''; };
  const STATUS = { well: ['Well covered', 'w', 1], ok: ['Covered', 'w', 0.8], shaky: ['Shaky', 'y', 0.45], bad: ['Problem', 'l', 0] };
  function renderMatchup() {
    const box = $('bd-mm'); if (!box) return;
    const e = metaE();
    if (!e) { box.innerHTML = `<p class="sub">This needs usage stats for ${esc(fmt().name)}, so there's no meta to test against. Current formats have them.</p>`; return; }
    const have = T.sets.filter(x => x && x.species && recOf(x.species));
    if (!have.length) { box.innerHTML = '<p class="sub">Add Pokémon to see how your team does against the meta.</p>'; return; }
    const head = `<div class="kv bd-chips"><span class="mini">Speed</span>${[['normal', 'Normal'], ['mytw', 'Your Tailwind'], ['theirtw', 'Their Tailwind'], ['tr', 'Under Trick Room']].map(([k, l]) => `<button type="button" class="chipbtn" data-mmsp="${k}" aria-pressed="${MM.speed === k}">${l}</button>`).join('')}</div>`;
    const ms = teamMegas(); const pick = megaPick();
    const cmp = ms.length > 1 ? ms.map(m => { const x = MM.cache[mmKey(MM.speed, m)]; if (!x) return null; const n = (k) => x.out.filter(r => r.st === k).length; return `${esc(m)}: ${n('bad')} problem${n('bad') === 1 ? '' : 's'}, ${n('shaky')} shaky`; }) : [];
    const megaRow = ms.length > 1 ? `<div class="kv bd-chips"><span class="mini">Mega Evolves</span>${ms.map(m => `<button type="button" class="chipbtn" data-mmmega="${esc(m)}" aria-pressed="${m === pick}">${VL.sprite(recOf(m), 'xs')}${esc(m)}</button>`).join('')}</div>
      <p class="sub">Only one Pokémon can Mega Evolve per battle, so the others are counted as their regular form.${cmp.every(Boolean) ? ` With each as your Mega: <b>${cmp.join(' · ')}</b>.` : ''}</p>` : '';
    const r = MM.cache[mmKey(MM.speed)];
    if (r) {
      box.innerHTML = head + megaRow + matchupHtml(r);
      // work out the other Mega choices in the background, so the comparison fills in
      if (ms.length > 1 && !cmp.every(Boolean)) Promise.all(ms.map(m => matchupFor(MM.speed, m))).then(() => { if ($('bd-mm') && atab === 'mm') renderMatchup(); }).catch(() => {});
      return;
    }
    box.innerHTML = head + megaRow + '<p class="sub" id="mm-prog">Testing your team against the meta…</p>';
    const sp = MM.speed;
    matchupFor(sp).then(() => { if ($('bd-mm') && atab === 'mm' && MM.speed === sp) renderMatchup(); }).catch(() => { const pr = $('mm-prog'); if (pr) pr.textContent = 'Couldn\'t load the damage calculator.'; });
  }
  const mmKey = (speed, mega) => [fmt().id, speed, mega ?? megaPick(), exportTeam()].join('|');
  // the matchup for one speed setting, worked out once and kept
  function matchupFor(speed, mega) {
    mega = mega ?? megaPick(); const key = mmKey(speed, mega);
    if (MM.cache[key]) return Promise.resolve(MM.cache[key]);
    if (MM.wait[key]) return MM.wait[key];
    const e = metaE(); if (!e) return Promise.resolve(null);
    if (Object.keys(MM.cache).length > 24) MM.cache = {};
    return (MM.wait[key] = VL.calc.engine().then(() => new Promise(done => runMatchup(speed, e, done, mega))).then(r => { MM.cache[key] = r; delete MM.wait[key]; return r; }, err => { delete MM.wait[key]; throw err; }));
  }
  function runMatchup(mode, e, done, mega) {
    const C = window.calc; const f = fmt(); const g = C.Generations.get(isChamp() ? 0 : f.gen);
    const pairField = pairFieldMaker(C, f);
    const mine = T.sets.map(s0 => {
      if (!s0 || !s0.species) return null; const rec = recOf(s0.species); if (!rec) return null;
      // a Mega Stone holder that isn't the one Mega Evolving fights as its regular form (the stone does nothing)
      const s = mega && s0.species !== mega && megaName(s0, rec) ? { ...s0, item: '' } : s0;
      const mon = calcMon(C, g, s, rec); if (!mon) return null;
      return { n: megaName(s, rec) || rec.n, s, mon, atk: attacks(s), spe: speedWith(s, rec, s.item === 'Choice Scarf', mode === 'mytw') };
    }).filter(Boolean);
    const list = e.mons.slice(0, MM.n); const out = []; let i = 0;
    function step() {
      const end = Math.min(list.length, i + 4);
      for (; i < end; i++) {
        const x = list[i]; const set = commonSet(x.n); const rec = recOf(x.n); if (!set || !rec) continue;
        const them = calcMon(C, g, set, rec); if (!them) continue;
        const tAtk = attacks(set); const tspe = speedWith(set, rec, set.item === 'Choice Scarf', mode === 'theirtw');
        const vs = mine.map(m => {
          const field = pairField(m.mon, m.spe, them, tspe);
          let off = 0, offLo = 0, offMv = '', def = 0, defLo = 0, defMv = '';
          for (const mv of m.atk) { const r = row(C, g, m.mon, them, mv.n, field); if (r && r.hi > off) { off = r.hi; offLo = r.lo; offMv = mv.n; } }
          for (const mv of tAtk) { const r = row(C, g, them, m.mon, mv.n, field); if (r && r.hi > def) { def = r.hi; defLo = r.lo; defMv = mv.n; } }
          const v = { me: m.n, off, offLo, offMv, def, defLo, defMv, faster: mode === 'tr' ? m.spe < tspe : m.spe > tspe, spe: m.spe, tspe };
          v.ver = verdict(v, mode); return v;
        });
        const safe = vs.filter(v => v.ver[1] === 'w'), risky = vs.filter(v => v.ver[1] === 'y' && v.ver[2] >= 1.8), loses = vs.filter(v => v.ver[1] === 'l');
        const st = safe.length >= 2 ? 'well' : safe.length === 1 ? 'ok' : risky.length ? 'shaky' : 'bad';
        const best = vs.slice().sort((a, b) => b.ver[2] - a.ver[2] || (b.off - b.def) - (a.off - a.def))[0];
        out.push({ n: x.n, rec, u: x.u, st, best, safe, risky, loses });
      }
      const pr = $('mm-prog'); if (pr && mode === MM.speed) pr.textContent = `Testing your team against the meta… ${i} of ${list.length}`;
      if (i < list.length) { setTimeout(step, 0); return; }
      const tw = out.reduce((a, r) => a + r.u, 0) || 1;
      const score = Math.round(100 * out.reduce((a, r) => a + r.u * STATUS[r.st][2], 0) / tw);
      done({ out, score, size: mine.length, mode, mega });
    }
    step();
  }
  function matchupHtml(res) {
    const { out } = res;
    const count = (k) => out.filter(r => r.st === k).length;
    const verb = (v) => `${esc(v.me)} (${esc(v.ver[0])}: ${esc(v.offMv || 'no attack')} does ${v.offLo}–${v.off}%, takes up to ${v.def}%)`;
    const item = (r) => {
      const st = STATUS[r.st];
      const lines = [];
      if (r.safe.length) lines.push(`<div><span class="good-t">Answered by</span> ${r.safe.map(verb).join(', ')}.</div>`);
      else if (r.risky.length) lines.push(`<div><span class="mid-t">Only risky answers:</span> ${r.risky.map(verb).join(', ')}.</div>`);
      else lines.push('<div><span class="bad-t">Nothing on your team answers it.</span></div>');
      if (r.loses.length) lines.push(`<div>It beats ${r.loses.length} of your ${res.size}: ${esc(r.loses.map(v => v.me).join(', '))}.</div>`);
      return `<div class="mm-item ctr-vs ctr-${st[1]}"><div class="ctr-vh">${VL.sprite(r.rec, 'xs')}<b>${esc(r.n)}</b><span class="mini">${r.u.toFixed(1)}% of teams</span><span class="pill ${st[1]}">${st[0]}</span>${r.st === 'shaky' || r.st === 'bad' ? `<button type="button" class="linkbtn" data-ctr="${esc(r.n)}">Find a counter →</button><button type="button" class="linkbtn" data-tcnb="${esc(r.n)}">Make a plan →</button>` : ''}</div>${lines.join('')}</div>`;
    };
    const group = (keys, title, open) => { const rs = out.filter(r => keys.includes(r.st)); return rs.length ? `<details class="mm-group" ${open ? 'open' : ''}><summary><b>${title}</b> <span class="sub">${rs.length}</span></summary><div class="ctr-blocks">${rs.map(item).join('')}</div></details>` : ''; };
    // no score or grade on purpose: one-on-one checks miss what makes many good teams work (partners,
    // Intimidate, Fake Out, positioning), so a number would call strong teams bad. Just the matchups.
    return `<div class="mm-score"><div><b>Against the ${out.length} most used Pokémon</b>${res.mega ? ` with ${esc(res.mega)} as your Mega` : ''}${res.mode !== 'normal' ? ` (${res.mode === 'tr' ? 'under Trick Room' : res.mode === 'mytw' ? 'with your Tailwind' : 'with their Tailwind'})` : ''}: ${count('well')} well covered · ${count('ok')} covered · ${count('shaky')} shaky · ${count('bad')} problems.
        <div class="sub">A guide to what to plan for, not a verdict on the team. It checks one Pokémon against one, so partners, Intimidate, Fake Out and good positioning, which many strong teams rely on, don't show up here.${res.size < 6 ? ` You have ${res.size} of 6, so more get covered as you fill the team.` : ''}</div></div></div>
      <div class="ctr-key"><span><i class="dot w"></i>Covered: something on your team handles it safely</span><span><i class="dot y"></i>Shaky: only risky answers</span><span><i class="dot l"></i>Problem: nothing answers it</span></div>
      ${group(['bad'], 'Problems', true)}${group(['shaky'], 'Shaky', true)}${group(['ok', 'well'], 'Covered', false)}
      <details class="ctr-how"><summary>How it's worked out</summary><p>Your six sets as you've built them, against each of the ${out.length} most used Pokémon with its most common set, at level 50. Each side uses its strongest attack among its moves; weather and terrain from abilities count; Intimidate, Fake Out and partners don't. Well covered = 2 or more of yours handle it safely, Covered = 1, Shaky = only risky answers (it can't take two hits, only wins by moving first, or only just wins the trade), Problem = none.</p></details>`;
  }

  // ---------- Stat Points helper ----------
  // Finds the smallest investment that reaches a benchmark against one target Pokémon.
  const H = { open: false, goal: 'outspeed', target: '', tspread: 'common', tscarf: false, ttw: false, mtw: false, tmove: '', mymove: '', hits: 1, intim: false, tbulk: 'common' };
  const unitName = () => (isChamp() ? 'Stat Points' : 'effort values');
  function targetList() {
    const e = metaE(); if (e) return e.mons.slice(0, 60).map(x => x.n);
    return fmt().species.map(i => D().mon(i, fmt())).filter(p => p.fe).map(p => p.n).sort();
  }
  // the target's set: its most common one, or a preset
  function targetSet(name, kind, category) {
    const m = metaOf(name); const rec = recOf(name); if (!rec) return null;
    const set = { ...blank(), species: name, nature: 'Hardy' };
    if (m) { set.item = m.items[0] && m.items[0][0] !== 'No item' ? m.items[0][0] : ''; set.ability = m.abilities[0] ? m.abilities[0][0] : ''; }
    const max = spMax();
    if (kind === 'common' && m && m.spreads[0]) { const [nat, nums] = m.spreads[0][0].split(':'); set.nature = nat; const ev = (nums || '').split('/').map(Number); if (ev.length === 6) set.evs = ev; }
    else if (kind === 'maxspe+') { set.nature = 'Timid'; set.evs = [0, 0, 0, 0, 0, max]; }
    else if (kind === 'maxspe') { set.nature = 'Hardy'; set.evs = [0, 0, 0, 0, 0, max]; }
    else if (kind === 'nospe') { set.nature = 'Hardy'; set.evs = [0, 0, 0, 0, 0, 0]; }
    else if (kind === 'maxatk') { set.nature = category === 'P' ? 'Adamant' : 'Modest'; set.evs = category === 'P' ? [0, max, 0, 0, 0, 0] : [0, 0, 0, max, 0, 0]; }
    else if (kind === 'nobulk') { set.evs = [0, 0, 0, 0, 0, 0]; }
    else if (kind === 'maxbulk') { set.nature = category === 'P' ? 'Bold' : 'Calm'; set.evs = category === 'P' ? [max, 0, max, 0, 0, 0] : [max, 0, 0, 0, max, 0]; }
    return set;
  }
  // the game multiplies Scarf and Tailwind together before rounding: both at once is exactly 3×
  const speedWith = (set, rec, scarf, tw) => { const mega = megaName(set, rec); const v = statsOf(set, mega ? recOf(mega) : rec)[5]; return scarf && tw ? v * 3 : scarf ? Math.floor(v * 1.5) : tw ? v * 2 : v; };
  const steps = () => { const out = []; for (let v = 0; v <= spMax(); v += spStep()) out.push(v); return out; };
  const budgetFor = (s, idxs) => spTotal() - s.evs.reduce((a, v, i) => a + (idxs.includes(i) ? 0 : v), 0);

  function renderHelper() {
    const box = $('bd-help'); if (!box) return;
    const s = T.sets[sel]; const rec = s && s.species ? recOf(s.species) : null; if (!rec) { box.innerHTML = ''; return; }
    const names = targetList(); if (!H.target || !names.includes(H.target)) H.target = names.find(n => n !== rec.n) || names[0] || '';
    const tm = metaOf(H.target);
    const tmoves = tm ? tm.moves.map(x => D().move(x[0], fmt())).filter(mv => mv && mv.c !== 'S' && mv.bp > 0) : Object.keys(D().dex.moves).map(id => D().move(id, fmt())).filter(mv => mv && mv.c !== 'S' && mv.bp >= 80).slice(0, 80);
    if (!tmoves.some(mv => mv.n === H.tmove)) H.tmove = tmoves[0] ? tmoves[0].n : '';
    const mine = s.moves.map(n => n && D().move(n, fmt())).filter(mv => mv && mv.c !== 'S' && mv.bp > 0);
    if (!mine.some(mv => mv.n === H.mymove)) H.mymove = mine.length ? mine.slice().sort((a, b) => b.bp - a.bp)[0].n : '';
    const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-h="${key}" data-v="${v}" aria-pressed="${String(H[key]) === String(v)}">${l}</button>`).join('')}</div>`;
    const chk = (key, label) => `<label class="inline"><input type="checkbox" data-hc="${key}" ${H[key] ? 'checked' : ''}> ${label}</label>`;
    const spreadOpts = [['common', tm ? 'its most common spread' : null], ['maxspe+', 'max Speed with a Speed nature'], ['maxspe', 'max Speed, neutral nature'], ['nospe', 'no Speed investment']].filter(x => x[1]);
    if (!spreadOpts.some(x => x[0] === H.tspread)) H.tspread = spreadOpts[0][0];
    let opts = '';
    if (H.goal === 'outspeed' || H.goal === 'underspeed') opts = `<label>Their Speed<select data-hs="tspread">${spreadOpts.map(([v, l]) => `<option value="${v}" ${H.tspread === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="kv" style="flex-wrap:wrap">${chk('tscarf', 'They hold a Choice Scarf')}${chk('ttw', 'Their Tailwind is up')}${chk('mtw', 'My Tailwind is up')}</div>`;
    if (H.goal === 'survive') opts = `<label>Their attack<select data-hs="tmove">${tmoves.map(mv => `<option ${mv.n === H.tmove ? 'selected' : ''}>${esc(mv.n)}</option>`).join('')}</select></label>
      <label>Their set<select data-hs="tspread">${[['common', tm ? 'its most common set' : null], ['maxatk', 'max attack with a boosting nature']].filter(x => x[1]).map(([v, l]) => `<option value="${v}" ${H.tspread === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="kv">${chk('intim', 'After my Intimidate (−1 Attack)')}</div>`;
    if (H.goal === 'ko') opts = mine.length ? `<label>My attack<select data-hs="mymove">${mine.map(mv => `<option ${mv.n === H.mymove ? 'selected' : ''}>${esc(mv.n)}</option>`).join('')}</select></label>
      <label>Their bulk<select data-hs="tbulk">${[['common', tm ? 'its most common spread' : null], ['nobulk', 'no investment'], ['maxbulk', 'max HP and defense with a boosting nature']].filter(x => x[1]).map(([v, l]) => `<option value="${v}" ${H.tbulk === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="kv"><span class="sub">Knock out in</span>${seg('hits', [[1, 'one hit'], [2, 'two hits']])}</div>` : '<p class="sub">Add an attacking move first.</p>';
    box.innerHTML = `${seg('goal', [['outspeed', 'Outspeed'], ['underspeed', 'Move after it'], ['survive', 'Survive a hit'], ['ko', 'Knock it out']])}
      <div class="bd-hgrid"><label>Target Pokémon<select data-hs="target">${names.map(n => `<option ${n === H.target ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>${opts}</div>
      <div class="bd-hout" id="bd-help-out"><span class="sub">Working it out…</span></div>`;
    solveHelper();
  }
  let helpToken = 0, helpApply = null, helpTimer = null;
  function solveHelper() {
    const out = $('bd-help-out'); if (!out) return;
    const s = T.sets[sel]; const rec = recOf(s.species); const trec = recOf(H.target);
    helpApply = null;
    const show = (html, apply, label) => { helpApply = apply || null; out.innerHTML = html + (apply ? ` <button class="btn small" data-bd="helpapply">${label || 'Apply'}</button>` : ''); };
    if (!rec || !trec) { show('<span class="sub">Pick a target.</span>'); return; }
    const unit = unitName();
    if (H.goal === 'outspeed' || H.goal === 'underspeed') {
      const tset = targetSet(H.target, H.tspread); const theirs = speedWith(tset, trec, H.tscarf || toId(tset.item) === 'choicescarf' && H.tspread === 'common', H.ttw);
      const scarfNote = toId(tset.item) === 'choicescarf' && H.tspread === 'common' && !H.tscarf ? ' (its usual Choice Scarf included)' : '';
      const myScarf = toId(s.item) === 'choicescarf';
      const at = (ev, nature) => speedWith({ ...s, nature: nature || s.nature, evs: s.evs.map((v, i) => i === 5 ? ev : v) }, rec, myScarf, H.mtw);
      const avail = budgetFor(s, [5]);
      const mods = `${myScarf ? ' with your Choice Scarf' : ''}${H.mtw ? ' under your Tailwind' : ''}`;
      if (H.goal === 'outspeed') {
        const need = steps().find(ev => at(ev) > theirs);
        if (need === undefined) {
          const natUp = (NATURES[s.nature] || [])[0] === 'spe'; const alt = !natUp && steps().find(ev => at(ev, 'Jolly') > theirs);
          return show(`<b>Can't outspeed it.</b> ${esc(H.target)} reaches <b>${theirs}</b> Speed${scarfNote}; your max is ${at(spMax())}${mods}.${alt !== undefined && alt !== false ? ` With a Speed-boosting nature you'd need ${alt} Speed ${unit}.` : ''}`);
        }
        if (need <= s.evs[5]) return show(`<b>You already outspeed it.</b> You're at ${at(s.evs[5])}${mods} and ${esc(H.target)} is at <b>${theirs}</b>${scarfNote}.${need < s.evs[5] ? ` You'd still outspeed with ${need} Speed ${unit} (${at(need)}), which frees ${s.evs[5] - need}.` : ''}`, need < s.evs[5] ? () => { s.evs[5] = need; } : null, 'Use the minimum');
        const msg = `<b>${need} Speed ${unit}</b> gets you to <b>${at(need)}</b>${mods}, just past ${esc(H.target)}'s <b>${theirs}</b>${scarfNote}. You have ${s.evs[5]} now.`;
        if (need > avail) return show(`${msg} <span class="bad-t">You only have ${Math.max(0, avail)} free, so take ${need - avail} out of another stat first.</span>`);
        return show(msg, need === s.evs[5] ? null : () => { s.evs[5] = need; });
      }
      // underspeed: the most Speed you can keep while still moving after it (for Trick Room)
      const ok = steps().filter(ev => at(ev) < theirs); 
      if (!ok.length) {
        const natDown = (NATURES[s.nature] || [])[1] === 'spe'; const low = at(0, 'Brave');
        return show(`<b>Still faster with nothing invested.</b> You're at ${at(0)}${mods} and ${esc(H.target)} is at <b>${theirs}</b>.${!natDown && low < theirs ? ` A Speed-lowering nature (Brave, Quiet, Relaxed or Sassy) drops you to ${low}.` : ''}${!isChamp() ? ' A Speed individual value of 0 lowers it further.' : ''}`);
      }
      const keep = ok[ok.length - 1];
      return show(`You can keep up to <b>${keep} Speed ${unit}</b> (${at(keep)} Speed${mods}) and still move after ${esc(H.target)} at <b>${theirs}</b>${scarfNote}, so you go first under Trick Room. You have ${s.evs[5]} now.`, s.evs[5] > keep ? () => { s.evs[5] = keep; } : null);
    }
    out.innerHTML = '<span class="sub">Working it out…</span>';
    const tok = ++helpToken;
    VL.calc.engine().then(() => {
      if (tok !== helpToken || !$('bd-help-out')) return;
      const C = window.calc; const f = fmt(); const g = C.Generations.get(isChamp() ? 0 : f.gen);
      const field = new C.Field({ gameType: f.doubles ? 'Doubles' : 'Singles' });
      const dmg = (a, d, move) => { const r = C.calculate(g, a, d, new C.Move(g, move), field); const [lo, hi] = r.range(); return { lo, hi }; };
      try {
        if (H.goal === 'survive') {
          const mv = D().move(H.tmove, f); if (!mv) return show('<span class="sub">Pick their attack.</span>');
          const tset = targetSet(H.target, H.tspread, mv.c); const atk = calcMon(C, g, tset, trec); if (!atk) return show('<span class="sub">The calculator doesn\'t know that Pokémon yet.</span>');
          if (H.intim && mv.c === 'P') atk.boosts.atk = -1;
          const di = mv.c === 'P' ? 2 : 4; const dn = mv.c === 'P' ? 'Defense' : 'Sp. Def';
          const avail = budgetFor(s, [0, di]);
          const mk = (h, d) => calcMon(C, g, { ...s, evs: s.evs.map((v, i) => i === 0 ? h : i === di ? d : v) }, rec);
          let best = null, bestAny = null;
          for (const d of steps()) {
            const me = mk(0, d); const hit = dmg(atk, me, mv.n).hi;
            for (const h of steps()) {
              const hp = mk(h, d).maxHP(); if (hp <= hit) continue;
              const cand = { h, d, total: h + d, hp, hit };
              if (!bestAny || cand.total < bestAny.total) bestAny = cand;
              if (cand.total <= avail && (!best || cand.total < best.total || (cand.total === best.total && cand.hp - cand.hit > best.hp - best.hit))) best = cand;
              break; // smallest HP for this defense
            }
          }
          const now = mk(s.evs[0], s.evs[di]); const cur = dmg(atk, now, mv.n); const pct = (x, hp) => Math.round(1000 * x / hp) / 10;
          const curTxt = `Right now ${esc(H.tmove)} does ${pct(cur.lo, now.maxHP())}–${pct(cur.hi, now.maxHP())}%.`;
          const setTxt = `${esc(H.target)}${tset.item ? ' (' + esc(tset.item) + ')' : ''}, ${H.tspread === 'common' ? 'most common set' : 'max attack'}${H.intim && mv.c === 'P' ? ', at −1 Attack' : ''}`;
          if (!bestAny) { const top = mk(spMax(), spMax()); const w = dmg(atk, top, mv.n); return show(`<b>${w.lo < top.maxHP() ? 'Can\'t be sure of surviving it' : 'Can\'t survive it'}.</b> Even with max HP and ${dn}, ${esc(H.tmove)} from ${setTxt} does ${pct(w.lo, top.maxHP())}–${pct(w.hi, top.maxHP())}%${w.lo < top.maxHP() ? ', so you only live on a low roll' : ''}. ${curTxt}`); }
          if (cur.hi < now.maxHP()) { const free = best ? s.evs[0] + s.evs[di] - best.total : 0; return show(`<b>You already survive it.</b> ${esc(H.tmove)} from ${setTxt} does ${pct(cur.lo, now.maxHP())}–${pct(cur.hi, now.maxHP())}%.${free > 0 ? ` The least that still survives is ${best.h} HP and ${best.d} ${dn}, which frees ${free} ${unit}.` : ''}`, free > 0 ? () => { s.evs[0] = best.h; s.evs[di] = best.d; } : null, 'Use the minimum'); }
          if (!best) return show(`<b>${bestAny.h} HP and ${bestAny.d} ${dn}</b> ${unit} would survive ${esc(H.tmove)} from ${setTxt}, but that's ${bestAny.total} and you only have ${Math.max(0, avail)} free. <span class="bad-t">Take ${bestAny.total - avail} out of other stats first.</span> ${curTxt}`);
          return show(`<b>${best.h} HP and ${best.d} ${dn}</b> ${unit} always survives ${esc(H.tmove)} from ${setTxt}: it does at most ${pct(best.hit, best.hp)}%. ${curTxt}`, () => { s.evs[0] = best.h; s.evs[di] = best.d; });
        }
        if (H.goal === 'ko') {
          const mv = D().move(H.mymove, f); if (!mv) return show('<span class="sub">Add an attacking move first.</span>');
          const tset = targetSet(H.target, H.tbulk, mv.c); const def = calcMon(C, g, tset, trec); if (!def) return show('<span class="sub">The calculator doesn\'t know that Pokémon yet.</span>');
          const ai = mv.c === 'P' ? 1 : 3; const an = mv.c === 'P' ? 'Attack' : 'Sp. Atk';
          const avail = budgetFor(s, [ai]); const hp = def.maxHP();
          const mk = (a) => calcMon(C, g, { ...s, evs: s.evs.map((v, i) => i === ai ? a : v) }, rec);
          const res = steps().map(a => ({ a, ...dmg(mk(a), def, mv.n) }));
          const need = res.find(r => r.lo * H.hits >= hp); const cur = res.find(r => r.a === s.evs[ai]) || res[0];
          const pct = (x) => Math.round(1000 * x / hp) / 10; const hitsTxt = H.hits === 1 ? 'in one hit' : 'in two hits';
          const setTxt = `${esc(H.target)} (${H.tbulk === 'common' ? 'most common spread' : H.tbulk === 'nobulk' ? 'no investment' : 'max bulk'})`;
          const curTxt = `Right now ${esc(mv.n)} does ${pct(cur.lo)}–${pct(cur.hi)}%.`;
          if (!need) { const top = res[res.length - 1]; return show(`<b>Can't guarantee the knockout ${hitsTxt}.</b> With max ${an}, ${esc(mv.n)} does ${pct(top.lo)}–${pct(top.hi)}% to ${setTxt}${top.hi * H.hits >= hp ? ', so it only knocks out on a high roll' : ''}. ${curTxt}`); }
          if (need.a <= s.evs[ai]) return show(`<b>You already knock it out ${hitsTxt}.</b> ${curTxt}${need.a < s.evs[ai] ? ` You'd still do it with ${need.a} ${an} ${unit}, which frees ${s.evs[ai] - need.a}.` : ''}`, need.a < s.evs[ai] ? () => { s.evs[ai] = need.a; } : null, 'Use the minimum');
          const msg = `<b>${need.a} ${an} ${unit}</b> always knocks out ${setTxt} ${hitsTxt} with ${esc(mv.n)} (${pct(need.lo)}–${pct(need.hi)}% each hit). ${curTxt}`;
          if (need.a > avail) return show(`${msg} <span class="bad-t">You only have ${Math.max(0, avail)} free, so take ${need.a - avail} out of another stat first.</span>`);
          return show(msg, () => { s.evs[ai] = need.a; });
        }
      } catch (e) { show('<span class="sub">The calculator couldn\'t work this one out.</span>'); }
    }).catch(() => show('<span class="sub">Couldn\'t load the damage calculator.</span>'));
  }

  // ---------- pickers ----------
  function modal(html, onReady) {
    const m = $('bd-modal');
    // a fresh body each time, so listeners from the last picker don't linger
    const old = $('bd-modal-body'); const body = old.cloneNode(false); old.replaceWith(body); body.innerHTML = html; m.hidden = false;
    document.body.classList.add('modal-open');
    if (onReady) onReady($('bd-modal-body'));
  }
  function closeModal() { $('bd-modal').hidden = true; document.body.classList.remove('modal-open'); }

  // how often each Pokémon is seen alongside the ones already picked (from usage stats)
  function matesOf(names, e) {
    if (!e) return {};
    const sc = {};
    for (const name of names) {
      const m = VL.meta.get(e, name); if (!m || !m.mates) continue;
      for (const [n, p] of m.mates) sc[n] = Math.max(sc[n] || 0, p);
    }
    return sc;
  }
  function pickMon() { pickMonFor({ fmtId: fmt().id, names: T.sets.filter(Boolean).map(s => s.species).filter(Boolean), onPick: (n) => { setMon(n); VL.sound && VL.sound.play('tap'); } }); }
  // the Pokémon picker, shared with the Battle companion: o = { fmtId, names (already picked), onPick(name) }
  function pickMonFor(o) {
    const f = D().format(o.fmtId); const have = new Set(o.names || []);
    let e = null, mates = {}, usage = {}; let redraw = null;
    const useStats = () => { e = VL.meta && VL.meta.forFormat(f.id); mates = matesOf(o.names || [], e); usage = {}; if (e) e.mons.forEach((x) => { usage[x.n] = x.u; }); };
    useStats();
    // an older format's usage stats arrive a moment later; sort by them once they do
    if (!e && VL.meta && VL.meta.load) VL.meta.load(f.id).then(x => { if (x && redraw && !$('bd-modal').hidden) { useStats(); redraw(); } });
    // Megas aren't shown at team preview, so the companion leaves them out
    const all = f.species.map(i => D().mon(i, f)).filter(p => !have.has(p.n) && !(o.noMega && /-Mega(-[XYZ])?$/.test(p.n)));
    let q = '', types = new Set(), sort = 'use', megaOnly = false;
    modal(`<div class="bd-mhead"><input type="search" id="bm-q" placeholder="Search Pokémon by name" autocomplete="off"><button class="x" data-close aria-label="Close">×</button></div>
      <div class="kv bd-chips">${TYPES.map(t => `<button type="button" class="tychip ty ${t}" data-ty="${t}" aria-pressed="false">${t}</button>`).join('')}</div>
      <div class="kv bd-chips"><span class="mini">Sort</span>${[['use', 'Most used'], ['5', 'Speed'], ['1', 'Atk'], ['3', 'SpA'], ['2', 'Def'], ['4', 'SpD'], ['0', 'HP'], ['name', 'Name']].map(([k, l]) => `<button type="button" class="chipbtn" data-sort="${k}" aria-pressed="${k === 'use'}">${l}</button>`).join('')}${o.noMega ? '' : '<button type="button" class="chipbtn" data-mega aria-pressed="false">Mega only</button>'}<span class="mini r" id="bm-n"></span></div>
      <div class="bd-mongrid" id="bm-grid"></div>`, (body) => {
      const draw = () => {
        let list = all.filter(p => (!q || toId(p.n).includes(q)) && [...types].every(t => p.t.includes(t)) && (!megaOnly || p.mg));
        list.sort((a, b) => sort === 'use' ? ((mates[b.n] || 0) * 2 + (usage[b.n] || 0)) - ((mates[a.n] || 0) * 2 + (usage[a.n] || 0)) || a.n.localeCompare(b.n) : sort === 'name' ? a.n.localeCompare(b.n) : b.s[+sort] - a.s[+sort]);
        $('bm-n').textContent = `${list.length} Pokémon`;
        $('bm-grid').innerHTML = list.slice(0, 240).map(p => `<button type="button" class="bd-moncard ${mates[p.n] ? 'mate' : ''}" data-mon="${esc(p.n)}">${VL.sprite(p, 'md')}<b>${esc(p.n)}</b><span class="dots">${p.t.map(t => `<i class="ty ${t}" title="${t}"></i>`).join('')}</span>${mates[p.n] ? `<span class="mini mate-t">${Math.round(mates[p.n])}% together</span>` : ''}${usage[p.n] ? `<span class="mini">${usage[p.n].toFixed(1)}% used</span>` : sort !== 'use' && sort !== 'name' ? `<span class="mini">${SHORT[+sort]} ${p.s[+sort]}</span>` : ''}</button>`).join('') + (list.length > 240 ? '<p class="sub">Keep typing to narrow it down.</p>' : '') || '<p class="sub">No Pokémon match.</p>';
      };
      body.addEventListener('input', (ev) => { if (ev.target.id === 'bm-q') { q = toId(ev.target.value); draw(); } });
      body.addEventListener('click', (ev) => {
        const t = ev.target.closest('[data-ty]'); if (t) { const v = t.dataset.ty; if (types.has(v)) types.delete(v); else { if (types.size >= 2) types.clear(); types.add(v); } body.querySelectorAll('[data-ty]').forEach(b => b.setAttribute('aria-pressed', String(types.has(b.dataset.ty)))); draw(); }
        const so = ev.target.closest('[data-sort]'); if (so) { sort = so.dataset.sort; body.querySelectorAll('[data-sort]').forEach(b => b.setAttribute('aria-pressed', String(b === so))); draw(); }
        const mg = ev.target.closest('[data-mega]'); if (mg) { megaOnly = !megaOnly; mg.setAttribute('aria-pressed', String(megaOnly)); draw(); }
        const mn = ev.target.closest('[data-mon]'); if (mn) { closeModal(); o.onPick(mn.dataset.mon); }
      });
      redraw = draw; draw(); setTimeout(() => $('bm-q').focus(), 30);
    });
  }
  function setMon(name) {
    const rec = recOf(name); if (!rec) return;
    // a Mega form is picked as its base Pokémon holding the stone
    let species = rec.n, item = '';
    if (rec.mg) { species = rec.bo || rec.b; item = rec.ri || ''; }
    const s = { ...blank(), species, item, ability: (recOf(species) || rec).a[0] || '' };
    const m = metaOf(rec.n) || metaOf(species);
    if (m) applyCommon(s, m, !!item);
    if (rec.mg) { // keep the base Pokémon's ability: the Mega's own ability only applies after it Mega Evolves
      const base = recOf(species); const bm = metaOf(species);
      s.ability = (bm && bm.abilities[0] && base.a.includes(bm.abilities[0][0])) ? bm.abilities[0][0] : base.a[0] || '';
    }
    const note = s.itemNote; delete s.itemNote;
    T.sets[sel] = s;
    renderSlots(); renderEditor(); analysisSoon(); save();
    if (m) VL.toast(note ? `Filled in its most common set. ${note}` : 'Filled in its most common set. Change anything you like.');
    // an older format's numbers download the first time they're asked for: fill the set in once they arrive
    else if (!metaE() && VL.meta) { const slot = sel, want = species; VL.meta.ensure(fmt().id).then(x => { if (x && T.sets[slot] && T.sets[slot].species === want && !T.sets[slot].moves.some(Boolean) && (metaOf(rec.n) || metaOf(species))) { const keep = sel; sel = slot; setMon(name); sel = keep; renderSlots(); renderEditor(); } }); }
  }
  function applyCommon(s, m, keepItem) {
    if (!keepItem && m.items[0] && m.items[0][0] !== 'No item') {
      const want = m.items[0][0]; const held = heldItems(sel);
      s.item = freeItem(m, sel, want);
      if (s.item !== want) s.itemNote = `${want} is already on ${held[toId(want)]}, so it got ${s.item || 'no item'} instead (no two Pokémon can hold the same item).`;
    }
    if (m.abilities[0]) s.ability = m.abilities[0][0];
    if (m.spreads[0]) { const [nat, nums] = m.spreads[0][0].split(':'); s.nature = nat; const ev = (nums || '').split('/').map(Number); if (ev.length === 6) s.evs = ev.map(x => Math.min(spMax(), x)); }
    s.moves = m.moves.slice(0, 4).map(x => x[0]); while (s.moves.length < 4) s.moves.push('');
    if (hasTera() && m.tera && m.tera[0] && m.tera[0][0] !== 'nothing') s.tera = m.tera[0][0];
  }
  function pickItem() {
    const s = T.sets[sel]; const rec = recOf(s.species); const m = metaOf(rec.n);
    const items = fmt().items.map(id => ({ id, ...D().item(id, fmt()) })).filter(x => x.n);
    const pop = m ? m.items.filter(x => x[0] !== 'No item').map(([n, p]) => ({ ...(items.find(i => i.n === n) || { n, d: '' }), p })) : [];
    let q = '';
    modal(`<div class="bd-mhead"><input type="search" id="bm-q" placeholder="Search name or effect, e.g. rock 1.2" autocomplete="off"><button class="x" data-close aria-label="Close">×</button></div><div class="bd-list" id="bm-list"></div>`, (body) => {
      const held = heldItems(sel);
      const line = (it) => { const by = held[toId(it.n)]; return `<button type="button" class="bd-li ${by ? 'taken' : ''}" ${by ? 'disabled' : `data-item="${esc(it.n)}"`}>${itemIcon(it.n)}<span class="nm"><b>${esc(it.n)}</b><span class="sub">${by ? `Already on ${esc(by)}. No two Pokémon can hold the same item.` : esc(it.d || '')}</span></span>${it.p ? `<span class="mini">${it.p}%</span>` : ''}</button>`; };
      const draw = () => {
        const p = q ? VL.searchText(q, pop, x => [x.n, x.d]) : pop;
        const rest = VL.searchText(q, items.filter(x => !pop.some(y => y.n === x.n)).sort((a, b) => a.n.localeCompare(b.n)), x => [x.n, x.d]);
        $('bm-list').innerHTML = `<button type="button" class="bd-li" data-item=""><span class="iicon blank"></span><span class="nm"><b>No item</b></span></button>` + (p.length ? `<div class="section-label">Popular on ${esc(rec.n)}</div>${p.map(line).join('')}<div class="section-label">All items</div>` : '') + rest.map(line).join('');
      };
      body.addEventListener('input', (ev) => { if (ev.target.id === 'bm-q') { q = ev.target.value.trim(); draw(); } });
      body.addEventListener('click', (ev) => { const b = ev.target.closest('[data-item]'); if (b) { VL.sound && VL.sound.play('tap'); s.item = b.dataset.item; closeModal(); renderSlots(); renderEditor(); analysisSoon(); save(); } });
      draw(); setTimeout(() => $('bm-q').focus(), 30);
    });
  }
  function pickMove(k) {
    const s = T.sets[sel]; const rec = recOf(s.species); const m = metaOf(rec.n);
    const ids = movesFor(rec);
    const all = (ids || Object.keys(D().dex.moves)).map(id => ({ id, ...D().move(id, fmt()) })).filter(x => x.n);
    const usage = {}; if (m) for (const [n, p] of m.moves) usage[toId(n)] = p;
    let q = '', cat = '', type = '', sort = 'use';
    modal(`<div class="bd-mhead"><input type="search" id="bm-q" placeholder="Search moves" autocomplete="off"><button class="x" data-close aria-label="Close">×</button></div>
      ${ids ? '' : '<p class="sub">Legal move lists are still loading, so every move is shown for now.</p>'}
      <div class="kv bd-chips">${[['P', 'Physical'], ['Sp', 'Special'], ['S', 'Status']].map(([c, l]) => `<button type="button" class="chipbtn" data-cat="${c}" aria-pressed="false">${l}</button>`).join('')}<span class="mini">Sort</span>${[['use', 'Most used'], ['bp', 'Power'], ['name', 'Name']].map(([c, l]) => `<button type="button" class="chipbtn" data-sort="${c}" aria-pressed="${c === 'use'}">${l}</button>`).join('')}</div>
      <div class="kv bd-chips">${TYPES.map(t => `<button type="button" class="tychip ty ${t}" data-ty="${t}" aria-pressed="false">${t}</button>`).join('')}</div>
      <div class="bd-mvtable" id="bm-list"></div>`, (body) => {
      const draw = () => {
        let list = all.filter(x => (!q || toId(x.n).includes(q)) && (!type || x.t === type) && (!cat || x.c === cat));
        list.sort((a, b) => sort === 'bp' ? (b.bp || 0) - (a.bp || 0) : sort === 'name' ? a.n.localeCompare(b.n) : (usage[b.id] || 0) - (usage[a.id] || 0) || a.n.localeCompare(b.n));
        $('bm-list').innerHTML = `<div class="th"><span>Type</span><span>Move</span><span>Power</span><span>Acc.</span><span>PP</span></div>` + list.map(x => `<button type="button" class="tr ${s.moves.includes(x.n) ? 'have' : ''}" data-mv="${esc(x.n)}"><span class="tc">${tyBadge(x.t)}${catIcon(x.c)}</span><span class="nm"><b>${esc(x.n)}</b>${usage[x.id] ? ` <span class="mini">${usage[x.id]}%</span>` : ''}<span class="sub">${esc(MTX[x.id] || '')}</span></span><span class="num">${x.bp || '–'}</span><span class="num">${x.a ? x.a + '%' : '–'}</span><span class="num">${x.pp || ''}</span></button>`).join('');
      };
      body.addEventListener('input', (ev) => { if (ev.target.id === 'bm-q') { q = toId(ev.target.value); draw(); } });
      body.addEventListener('click', (ev) => {
        const c = ev.target.closest('[data-cat]'); if (c) { cat = cat === c.dataset.cat ? '' : c.dataset.cat; body.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === cat))); draw(); }
        const so = ev.target.closest('[data-sort]'); if (so) { sort = so.dataset.sort; body.querySelectorAll('[data-sort]').forEach(b => b.setAttribute('aria-pressed', String(b === so))); draw(); }
        const t = ev.target.closest('[data-ty]'); if (t) { type = type === t.dataset.ty ? '' : t.dataset.ty; body.querySelectorAll('[data-ty]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ty === type))); draw(); }
        const mv = ev.target.closest('[data-mv]'); if (mv) { VL.sound && VL.sound.play('tap'); const n = mv.dataset.mv; const other = s.moves.indexOf(n); if (other >= 0 && other !== k) s.moves[other] = s.moves[k]; s.moves[k] = n; closeModal(); renderEditor(); analysisSoon(); save(); }
      });
      draw(); setTimeout(() => $('bm-q').focus(), 30);
    });
  }

  // ---------- import, export and notes ----------
  function importDlg() {
    modal(`<div class="bd-mhead"><h3>Import a team</h3><button class="x" data-close aria-label="Close">×</button></div>
      <p class="sub">Paste a team in Showdown format (from Showdown's Export button, Pokepaste or a rental). It opens as a new team.</p>
      <textarea id="bm-paste" style="min-height:240px;font-family:var(--font-mono,monospace);font-size:12.5px" placeholder="Garchomp @ Choice Scarf&#10;Ability: Rough Skin&#10;Jolly Nature&#10;- Earthquake&#10;..."></textarea>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="bm-go">Import</button></div>`, () => {
      $('bm-go').onclick = () => {
        const sets = parsePaste($('bm-paste').value); if (!sets.length) { VL.toast('Nothing to import'); return; }
        save(true);
        while (sets.length < 6) sets.push(null);
        T = { id: null, name: 'Imported team', fmt: T.fmt, sets, why: '', weak: '', src: 'Imported' }; sel = 0;
        closeModal(); save(true); render(); VL.toast('Team imported'); VL.sound && VL.sound.play('save');
      };
      setTimeout(() => $('bm-paste').focus(), 30);
    });
  }
  function exportDlg() {
    const txt = exportTeam();
    modal(`<div class="bd-mhead"><h3>Showdown export</h3><button class="x" data-close aria-label="Close">×</button></div>
      <p class="sub">Paste this into Showdown's teambuilder with <b>Import from text</b>.</p>
      <textarea readonly id="bm-out" style="min-height:280px;font-family:var(--font-mono,monospace);font-size:12.5px">${esc(txt)}</textarea>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="bm-copy">Copy</button></div>`, () => {
      $('bm-copy').onclick = async () => { try { await navigator.clipboard.writeText(txt); VL.toast('Copied'); } catch (e) { $('bm-out').select(); VL.toast('Select the text and copy it'); } };
    });
  }
  function notesDlg() {
    modal(`<div class="bd-mhead"><h3>Team notes</h3><button class="x" data-close aria-label="Close">×</button></div>
      <label>Where it's from<input id="bm-src" value="${esc(T.src)}" placeholder="Rental code, player, or my own"></label>
      <label>Why it works<textarea id="bm-why">${esc(T.why)}</textarea></label>
      <label>What it struggles with<textarea id="bm-weak">${esc(T.weak)}</textarea></label>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="bm-save">Save notes</button></div>`, () => {
      $('bm-save').onclick = () => { T.src = $('bm-src').value.trim(); T.why = $('bm-why').value.trim(); T.weak = $('bm-weak').value.trim(); save(true); closeModal(); VL.toast('Notes saved'); };
    });
  }

  // ---------- events ----------
  function bind() {
    const root = $('bd-root');
    root.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]'); if (rm) { e.stopPropagation(); T.sets[+rm.dataset.rm] = null; renderSlots(); renderEditor(); analysisSoon(); save(); return; }
      const sl = e.target.closest('[data-slot]'); if (sl) { sel = +sl.dataset.slot; renderSlots(); renderEditor(); if (!T.sets[sel] || !T.sets[sel].species) pickMon(); return; }
      const b = e.target.closest('[data-bd]');
      if (b) {
        const k = b.dataset.bd;
        if (k === 'helpapply' && helpApply) { helpApply(); H.open = true; renderEditor(); analysisSoon(); save(); VL.toast('Applied'); return; }
        if (k === 'pickmon') pickMon();
        if (k === 'ctrauto') { CT.custom = false; renderAnalysis(); VL.toast('Following your team\'s threats again'); return; }
        if (k === 'ctradd') { pickMonFor({ fmtId: fmt().id, names: CT.targets, onPick: (n) => { CT.custom = true; CT.targets = CT.targets.filter(x => x !== n).concat([n]).slice(-4); renderAnalysis(); } }); return; }
        if (k === 'pickitem') pickItem();
        if (k === 'common') { const s = T.sets[sel]; const rec = recOf(s.species); const m = metaOf(megaName(s, rec) || rec.n) || metaOf(rec.n); if (m) { const keep = s.ability; applyCommon(s, m, false); if (!rec.a.some(a => toId(a) === toId(s.ability))) s.ability = rec.a.some(a => toId(a) === toId(keep)) ? keep : rec.a[0]; renderSlots(); renderEditor(); analysisSoon(); save(); } }
        if (k === 'newcur') { save(true); T = null; openTeam(null); render(); VL.toast('New team for your current format'); return; }
        if (k === 'import') importDlg();
        if (k === 'export') exportDlg();
        if (k === 'notes') notesDlg();
        if (k === 'clear') VL.armDelete(b, () => { T.sets = [null, null, null, null, null, null]; sel = 0; renderSlots(); renderEditor(); renderAnalysis(); save(); });
        if (k === 'del') VL.armDelete(b, () => { if (T.id) store().del('teams', T.id); try { localStorage.removeItem(LAST()); } catch (x) { /* ignore */ } T = null; openTeam((teamsList()[0] || {}).id); render(); VL.toast('Team deleted'); });
        return;
      }
      const hb = e.target.closest('[data-h]'); if (hb) { const v = hb.dataset.v; H[hb.dataset.h] = hb.dataset.h === 'hits' ? +v : v; if (hb.dataset.h === 'goal') H.tspread = 'common'; renderHelper(); return; }
      const ab = e.target.closest('[data-abil]'); if (ab) { T.sets[sel].ability = ab.dataset.abil; renderEditor(); analysisSoon(); save(); return; }
      const mx = e.target.closest('[data-mvx]'); if (mx) { e.stopPropagation(); T.sets[sel].moves[+mx.dataset.mvx] = ''; renderEditor(); analysisSoon(); save(); return; }
      const mv = e.target.closest('[data-move]'); if (mv) { pickMove(+mv.dataset.move); return; }
      const pr = e.target.closest('[data-preset]'); if (pr) { const v = pr.dataset.preset.split('').map(Number); const s = T.sets[sel]; s.evs = v.map(x => x ? spMax() : 0); const left = spTotal() - s.evs.reduce((a, c) => a + c, 0); if (left > 0) { const i = v.indexOf(1) === 0 ? 5 : 0; const room = spMax() - s.evs[i]; s.evs[i] += Math.min(left, room) - (Math.min(left, room) % spStep()); } if (!v.some(Boolean)) s.evs = [0, 0, 0, 0, 0, 0]; renderEditor(); analysisSoon(); save(); return; }
      const sp = e.target.closest('[data-spread]'); if (sp) { const [nat, nums] = sp.dataset.spread.split(':'); const s = T.sets[sel]; s.nature = nat; const ev = nums.split('/').map(Number); if (ev.length === 6) s.evs = ev; renderEditor(); analysisSoon(); save(); return; }
      const rt = e.target.closest('[data-rtab]'); if (rt) { rtab = rt.dataset.rtab; renderSide(); return; }
      const mg = e.target.closest('[data-mmmega]'); if (mg) { MM.mega = mg.dataset.mmmega; renderMatchup(); return; }
      const ms = e.target.closest('[data-mmsp]'); if (ms) { MM.speed = ms.dataset.mmsp; renderMatchup(); return; }
      const sp2 = e.target.closest('[data-ctrsp]'); if (sp2) { CT.speed = sp2.dataset.ctrsp; renderCounters(); return; }
      const ct = e.target.closest('[data-ctrt]'); if (ct) { const n = ct.dataset.ctrt; CT.custom = true; CT.targets = CT.targets.includes(n) ? CT.targets.filter(x => x !== n) : CT.targets.concat([n]).slice(-4); renderCounters(); return; }
      const cf = e.target.closest('[data-ctr]'); if (cf) { CT.custom = true; CT.targets = [cf.dataset.ctr]; atab = 'counters'; renderAnalysis(); $('bd-analysis').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      const ca = e.target.closest('[data-ctradd]'); if (ca) { const empty = T.sets.findIndex(x => !x || !x.species); if (empty >= 0) sel = empty; setMon(ca.dataset.ctradd); VL.sound && VL.sound.play('right'); return; }
      const nb = e.target.closest('[data-tcnb]'); if (nb) { location.hash = 'notebook'; setTimeout(() => { const nn = $('nb-name'); if (nn) nn.value = nb.dataset.tcnb; const np = $('nb-plan'); if (np) np.focus(); }, 80); return; }
      const at = e.target.closest('[data-atab]'); if (at) { atab = at.dataset.atab; renderAnalysis(); return; }
    });
    root.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); } });
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'bd-name') { T.name = t.value; save(); return; }
      if (t.dataset.ev !== undefined || t.dataset.evn !== undefined) {
        const s = T.sets[sel]; const i = +(t.dataset.ev ?? t.dataset.evn);
        let v = Math.max(0, Math.min(spMax(), Math.round((+t.value || 0) / spStep()) * spStep()));
        const others = s.evs.reduce((a, c, k) => a + (k === i ? 0 : c), 0);
        v = Math.min(v, Math.max(0, spTotal() - others)); v -= v % spStep();
        s.evs[i] = v;
        if (t.dataset.ev !== undefined) { const n = root.querySelector(`[data-evn="${i}"]`); if (n) n.value = v; t.value = v; } else { const r = root.querySelector(`[data-ev="${i}"]`); if (r) r.value = v; }
        updateStats(); analysisSoon(); sideSoon(); if (H.open) { clearTimeout(helpTimer); helpTimer = setTimeout(solveHelper, 250); } save();
      }
    });
    root.addEventListener('change', (e) => {
      const cs = e.target.closest('[data-ctrslot]');
      if (cs) { if (cs.value === '') return; sel = Number(cs.value); setMon(cs.dataset.ctrslot); VL.sound && VL.sound.play('right'); return; }
      const t = e.target;
      if (t.dataset.hs) { H[t.dataset.hs] = t.value; renderHelper(); return; }
      if (t.dataset.hc) { H[t.dataset.hc] = t.checked; renderHelper(); return; }
      if (t.id === 'bd-fmt') { T.fmt = t.value; save(); render(); return; }
      if (t.id === 'bd-pick') { const v = t.value; if (!v) return; save(true); if (v === '__new') { T = null; openTeam(null); } else { T = null; openTeam(v); } render(); return; }
      if (t.id === 'bd-nature') { T.sets[sel].nature = t.value; renderEditor(); analysisSoon(); save(); return; }
      if (t.id === 'bd-tera') { T.sets[sel].tera = t.value; save(); return; }
      if (t.dataset.evn !== undefined) renderEditor();
    });
    root.addEventListener('toggle', (e) => { if (e.target.id === 'bd-helper') H.open = e.target.open; }, true);

  }
  // light update while dragging a slider, so it stays smooth
  function updateStats() {
    const s = T.sets[sel]; const rec = recOf(s.species); if (!rec) return;
    const mega = megaName(s, rec); const r = mega ? recOf(mega) : rec; const st = statsOf(s, r);
    $('bd-edit').querySelectorAll('.bd-stat').forEach((row, i) => { row.querySelector('.v').textContent = st[i]; row.querySelector('.bar i').style.width = Math.min(100, st[i] / (i === 0 ? 2.6 : 2.4)) + '%'; row.querySelector('.mini').textContent = s.evs[i] ? '+' + s.evs[i] : ''; });
    const used = s.evs.reduce((a, b) => a + b, 0); const u = $('bd-used'); if (u) { u.textContent = `${used}/${spTotal()}`; u.classList.toggle('bad', used > spTotal()); }
  }

  let bound = false;
  // the picker is used outside the builder too, so its closing is wired up straight away
  $('bd-modal').addEventListener('click', (e) => { if (e.target.id === 'bd-modal' || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('bd-modal').hidden) closeModal(); });
  VL.pickMon = (o) => { if (D().dex) pickMonFor(o); };

  VL.builder = {
    // shared with Team sheet practice: weather and terrain for a pair, and one damage roll as % of HP
    pairFieldMaker, row,
    render() { if (!D().dex) return; if (!bound) { bind(); bound = true; } render(); },
    open(id) { try { localStorage.setItem(LAST(), id); } catch (e) { /* ignore */ } T = null; asked = id; if (bound && location.hash === '#teams') render(); },
    refreshSide() { /* the builder saves its own changes; nothing to redraw from outside */ },
    parsePaste, statsOf,
  };
})();
