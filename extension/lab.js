/* Runs on the VGC Lab page only. When the page's address says #import=ext.<key>, the page asks
 * here for that game; this fetches it from background.js (which keeps it out of the address) and
 * hands it back to the page. It answers only the VGC Lab page itself. */
(function () {
  'use strict';
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const d = ev.data; if (!d || d.source !== 'vgclab-page' || d.type !== 'get-game' || typeof d.key !== 'string') return;
    const answer = (hash) => window.postMessage({ source: 'vgclab-ext', type: 'game', key: d.key, hash }, location.origin);
    try {
      chrome.runtime.sendMessage({ type: 'get-game', key: d.key }, (res) => { void chrome.runtime.lastError; answer(res && typeof res.hash === 'string' ? res.hash : null); });
    } catch (e) { answer(null); } // the extension was reloaded since this page opened
  });
  window.postMessage({ source: 'vgclab-ext', type: 'ready' }, location.origin);
})();
