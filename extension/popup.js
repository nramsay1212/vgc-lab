'use strict';
const DEFAULTS = { enabled: true, lossesOnly: false, format: 'gen9championsvgc2026regmc', headsUp: true, askAfter: true, sets: true, practice: false };
const $ = (id) => document.getElementById(id);

async function load() {
  const s = { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) };
  $('enabled').checked = s.enabled; $('lossesOnly').checked = s.lossesOnly; $('headsUp').checked = s.headsUp; $('askAfter').checked = s.askAfter; $('sets').checked = s.sets; $('practice').checked = s.practice;
  $('state').textContent = s.enabled ? (s.lossesOnly ? 'On: sending losses only' : 'On: sending every ladder game') : 'Off: nothing is sent';
  // every finished battle and what happened to it, so a game that didn't come in says why
  const { seen = [] } = await chrome.storage.local.get('seen');
  if (seen.length) {
    const sb = $('seen'); sb.textContent = '';
    for (const x of seen) {
      const row = document.createElement('div'); row.className = 'seen';
      const top = document.createElement('div'); top.className = 'who';
      top.textContent = `${x.tier || x.id}${x.result ? ' · ' + (x.result === 'W' ? 'win' : x.result === 'L' ? 'loss' : 'tie') : ''} · ${new Date(x.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      const why = document.createElement('div'); why.textContent = x.what; why.style.color = /^Sent/.test(x.what) ? '#4CB782' : '#E2A03F';
      row.append(top, why); sb.append(row);
    }
  }
  const { recent = [] } = await chrome.storage.local.get('recent');
  const box = $('recent');
  if (!recent.length) return;
  box.textContent = '';
  for (const g of recent) {
    const row = document.createElement('div'); row.className = 'game';
    const p = document.createElement('span'); p.className = 'pill ' + g.result; p.textContent = g.result === 'W' ? 'Win' : 'Loss';
    const who = document.createElement('span'); who.className = 'who';
    who.textContent = (g.skipped ? '(skipped) ' : '') + (g.set ? `Game ${g.set.n} of ${g.set.of}: ` : '') + (g.opp && g.opp.length ? g.opp.join(', ') : 'Opponent');
    who.title = (g.oppName ? g.oppName + ': ' : '') + (g.opp || []).join(', ') + ' · ' + new Date(g.t).toLocaleString();
    row.append(p, who);
    if (g.hash) {
      const b = document.createElement('button'); b.textContent = g.skipped ? 'Send' : 'Send again';
      b.onclick = async () => { b.disabled = true; b.textContent = 'Sending…'; const r = await chrome.runtime.sendMessage({ type: 'resend', id: g.id }); b.textContent = r && r.ok ? 'Sent' : 'Couldn\'t send'; };
      row.append(b);
    }
    box.append(row);
  }
}
for (const k of ['enabled', 'lossesOnly', 'sets', 'practice', 'askAfter', 'headsUp']) $(k).addEventListener('change', async () => { await chrome.storage.sync.set({ [k]: $(k).checked }); load(); });
load();
