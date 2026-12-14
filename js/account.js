/* Accounts: a username (or email) and password unlock your data on any device.
 * Backed by Firebase Authentication and Firestore (free tier). An account made
 * without an email is stored as <username>@vgclab.example.com behind the scenes;
 * one with a real email can reset a forgotten password through Firebase's own
 * reset email, and a username-only account can add an email later. Each record is its own document under users/<uid>/records, and
 * sync only moves what changed since the last sync.
 * Config lives in js/firebase-config.js; with no config, accounts stay off. */
(function () {
  'use strict';
  const VL = (window.VL = window.VL || {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DOMAIN = 'vgclab.example.com';
  // our own copy (vendor/firebase/VERSION says which release), resolved from the page, not from this script's folder
  const SDK = new URL('vendor/firebase/', document.baseURI).href;
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } } };
  const OWNER = 'vgclab-owner', NOACCT = 'vgclab-noacct';
  const docId = (c, i) => `${c}~${String(i).replace(/\//g, '%2F')}`;

  // ---------- backend: Firebase, or a fake one injected for testing ----------
  let bePromise = null;
  function backend() {
    if (bePromise) return bePromise;
    if (window.VL_FAKE_BACKEND) return (bePromise = Promise.resolve(window.VL_FAKE_BACKEND));
    const cfg = window.VL_FIREBASE;
    if (!cfg || !cfg.apiKey) return (bePromise = Promise.resolve(null));
    bePromise = Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')]).then(async ([app, auth, fs]) => {
      const a = app.initializeApp(cfg); const au = auth.getAuth(a); const db = fs.getFirestore(a);
      try { await auth.setPersistence(au, auth.browserLocalPersistence); } catch (e) { /* default persistence */ }
      return {
        signUp: (email, pw) => auth.createUserWithEmailAndPassword(au, email, pw).then(c => c.user),
        signIn: (email, pw) => auth.signInWithEmailAndPassword(au, email, pw).then(c => c.user),
        signOut: () => auth.signOut(au),
        onAuth: (cb) => auth.onAuthStateChanged(au, cb),
        changePassword: async (oldPw, newPw) => {
          const u = au.currentUser; const cred = auth.EmailAuthProvider.credential(u.email, oldPw);
          await auth.reauthenticateWithCredential(u, cred); await auth.updatePassword(u, newPw);
        },
        async pull(uid, since) {
          const q = fs.query(fs.collection(db, 'users', uid, 'records'), fs.where('s', '>', fs.Timestamp.fromMillis(Math.max(0, since))), fs.orderBy('s'));
          const snap = await fs.getDocs(q);
          return snap.docs.map(d => { const x = d.data(); let r = null; try { r = JSON.parse(x.d); } catch (e) { r = null; } return { c: x.c, i: x.i, r, s: x.s ? x.s.toMillis() : 0 }; }).filter(x => x.r);
        },
        resetPassword: (email) => auth.sendPasswordResetEmail(au, email),
        setName: (name) => auth.updateProfile(au.currentUser, { displayName: name }),
        // Firebase emails a link to the new address; the login email changes only once that link is opened
        async addEmail(pw, email) {
          const u = au.currentUser;
          await auth.reauthenticateWithCredential(u, auth.EmailAuthProvider.credential(u.email, pw));
          if (!u.displayName) await auth.updateProfile(u, { displayName: u.email.split('@')[0] }); // keep showing the username
          await auth.verifyBeforeUpdateEmail(u, email);
        },
        async push(uid, list) {
          for (let k = 0; k < list.length; k += 400) {
            const b = fs.writeBatch(db);
            for (const { c, i, r } of list.slice(k, k + 400)) b.set(fs.doc(db, 'users', uid, 'records', docId(c, i)), { c, i, u: r.u || 0, d: JSON.stringify(r), s: fs.serverTimestamp() });
            await b.commit();
          }
        },
      };
    }).catch(() => null);
    return bePromise;
  }

  // ---------- state ----------
  const A = (VL.account = { user: null, enabled: false, resolved: false, status: 'off', message: '', waiters: [] });
  // run fn once this device has the account's data (right away with no account). Anything that writes a
  // default (a setting, a "seen" mark) waits for this, so it can't replace the account's real record.
  VL.whenDataReady = function (fn) {
    (function wait() {
      if (A.resolved && !A.user) return fn();
      if (A.resolved && A.user) { if (A.pulled) fn(); else A.waiters.push(fn); return; }
      setTimeout(wait, 300);
    })();
  };
  const nameOf = (u) => (u ? u.displayName || String(u.email || '').split('@')[0] : '');
  const hasEmail = (u) => !!(u && u.email && !u.email.endsWith('@' + DOMAIN));
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, USER = /^[a-z0-9_]{3,20}$/;
  function setStatus(status, message) {
    A.status = status; A.message = message;
    for (const id of ['syncdot', 'syncdot2']) { const el = $(id); if (!el) continue; el.className = 'syncdot ' + (status === 'ok' ? 'ok' : status === 'err' ? 'err' : status === 'busy' ? 'busy' : ''); el.textContent = message; }
    const el = $('acct-body'), st = $('acct-status');
    if (el && st && el.dataset.who === who()) { st.className = 'syncdot ' + (status === 'ok' ? 'ok' : status === 'err' ? 'err' : status === 'busy' ? 'busy' : ''); st.textContent = message; }
    else renderCard();
  }
  function friendly(e) {
    const code = String((e && e.code) || e && e.message || e);
    if (/email-already-in-use/.test(code)) return 'That username or email is already used. Pick another, or sign in if it\'s yours.';
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(code)) return 'Wrong username, email or password.';
    if (/invalid-email|missing-email/.test(code)) return 'Check the email address.';
    if (/requires-recent-login/.test(code)) return 'For safety, sign out and back in, then try again.';
    if (/weak-password/.test(code)) return 'Use a password with at least 6 characters.';
    if (/too-many-requests/.test(code)) return 'Too many tries. Wait a few minutes and try again.';
    if (/network|unavailable|offline|Failed to fetch/i.test(code)) return 'Couldn\'t reach the server. Check your connection.';
    if (/permission/.test(code)) return 'The server refused access. The Firestore rules may not be set up yet.';
    return 'Something went wrong. Try again.';
  }

  // ---------- sync ----------
  let running = false, again = false, timer = null;
  A.soon = function () { if (!A.user) return; clearTimeout(timer); timer = setTimeout(syncNow, 3000); };
  async function syncNow() {
    if (!A.user) return;
    if (running) { again = true; return; }
    running = true; setStatus('busy', 'Syncing…');
    try {
      const be = await backend(); const uid = A.user.uid;
      const pk = 'vgclab-acct-pull-' + uid, sk = 'vgclab-acct-push-' + uid;
      // pull with a one-minute overlap so writes that commit out of order aren't missed.
      // Once per account per device (and after any switch of account), download everything: a device that
      // was signed out and back in used to ask only for changes since its last visit and miss the rest.
      const fk = 'vgclab-acct-full2-' + uid;
      if (!ls.get(fk)) ls.del(pk);
      const since = +(ls.get(pk) || 0);
      const got = await be.pull(uid, since ? since - 60000 : 0);
      if (got.length) { VL.store.mergeRecords(got); ls.set(pk, got.reduce((m, g) => Math.max(m, g.s || 0), since)); }
      ls.set(fk, '1'); A.pulled = true; const w = A.waiters.splice(0); w.forEach(f => { try { f(); } catch (x) { console.error(x); } });
      const pushedU = +(ls.get(sk) || 0);
      const out = VL.store.changedSince(pushedU);
      if (out.length) { await be.push(uid, out); ls.set(sk, out.reduce((m, o) => Math.max(m, o.r.u || 0), pushedU)); }
      setStatus('ok', `${nameOf(A.user)} · synced ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    } catch (e) {
      setStatus('err', friendly(e));
    } finally {
      running = false;
      if (again) { again = false; A.soon(); }
    }
  }
  A.syncNow = syncNow;

  // a different account's data must never mix with this one's on a shared device
  let adopting = null;
  async function adopt(user) {
    if (adopting === user.uid || (A.user && A.user.uid === user.uid)) return;
    adopting = user.uid;
    try { await adoptInner(user); } finally { adopting = null; }
  }
  async function adoptInner(user) {
    await VL.store.ready;
    const owner = ls.get(OWNER);
    if (owner && owner !== 'local' && owner !== user.uid) {
      await VL.store.clearAll();
      ls.del('vgclab-acct-pull-' + user.uid); ls.del('vgclab-acct-push-' + user.uid);
    } else if ((!owner || owner === 'local') && VL.store.count()) {
      // data made before signing in on this device joins the account
      ls.del('vgclab-acct-push-' + user.uid);
      VL.toast && VL.toast('Added this device\'s data to your account');
    }
    if (owner !== user.uid) { ls.del('vgclab-acct-pull-' + user.uid); ls.del('vgclab-acct-full2-' + user.uid); }
    ls.set(OWNER, user.uid);
    A.user = user; A.pulled = false;
    hideGate();
    await syncNow();
  }

  // ---------- sign-in screen ----------
  let mode = 'in';
  function showGate(m) {
    mode = m || mode;
    $('auth').hidden = false;
    document.querySelectorAll('[data-authmode]').forEach(b => { const on = b.dataset.authmode === mode; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); });
    $('auth-user-label').textContent = mode === 'up' ? 'Username' : mode === 'reset' ? 'Email' : 'Username or email';
    $('auth-user').autocomplete = mode === 'reset' ? 'email' : 'username';
    $('auth-email-wrap').hidden = mode !== 'up';
    $('auth-pass-wrap').hidden = mode === 'reset'; $('auth-pass').required = mode !== 'reset';
    $('auth-confirm-wrap').hidden = mode !== 'up';
    $('auth-pass').autocomplete = mode === 'in' ? 'current-password' : 'new-password';
    $('auth-go').textContent = mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in';
    $('auth-forgot').hidden = mode === 'up';
    $('auth-forgot').textContent = mode === 'reset' ? 'Back to sign in' : 'Forgot password?';
    $('auth-note').innerHTML = mode === 'up'
      ? 'Usernames use letters, numbers and underscores. Add an email if you want to be able to <b>reset a forgotten password</b>; with an email you sign in with the email.'
      : mode === 'reset' ? 'Enter the email on your account and we\'ll send a link to set a new password. Accounts with only a username have no email, so they can\'t be reset.'
      : 'Sign in to load your data on this device.';
    $('auth-err').textContent = '';
    setTimeout(() => $('auth-user').focus(), 30);
  }
  function hideGate() { $('auth').hidden = true; }
  A.showGate = showGate;
  document.querySelectorAll('[data-authmode]').forEach(b => b.onclick = () => showGate(b.dataset.authmode));
  $('auth-forgot').onclick = () => showGate(mode === 'reset' ? 'in' : 'reset');
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('auth-user').value.trim().toLowerCase(); const pw = $('auth-pass').value;
    const email = $('auth-email').value.trim().toLowerCase();
    const err = (t) => { $('auth-err').textContent = t; };
    const m = mode;
    if (m === 'reset') {
      if (!EMAIL.test(name)) return err(name.includes('@') ? 'Check the email address.' : 'Password reset works by email. An account with only a username has no email to send the link to.');
    } else {
      if (m === 'up' || !name.includes('@') ? !USER.test(name) : !EMAIL.test(name)) return err(m === 'up' ? 'Usernames are 3 to 20 letters, numbers or underscores.' : 'Enter your username (3 to 20 letters, numbers or underscores) or your email.');
      if (m === 'up' && email && !EMAIL.test(email)) return err('Check the email address, or leave it empty.');
      if (pw.length < 6) return err('Use a password with at least 6 characters.');
      if (m === 'up' && pw !== $('auth-confirm').value) return err('The passwords don\'t match.');
    }
    $('auth-go').disabled = true; err('');
    try {
      const be = await backend(); if (!be) throw new Error('unavailable');
      if (m === 'reset') {
        await be.resetPassword(name);
        $('auth-note').textContent = `If ${name} belongs to an account, a reset link is on its way. Check your spam folder too, then sign in with the new password.`;
        return;
      }
      let u;
      if (m === 'up') {
        u = await be.signUp(email || `${name}@${DOMAIN}`, pw);
        if (email) await be.setName(name).catch(() => {});
      } else {
        u = await be.signIn(name.includes('@') ? name : `${name}@${DOMAIN}`, pw);
      }
      ls.del(NOACCT);
      $('auth-pass').value = ''; $('auth-confirm').value = ''; $('auth-email').value = '';
      await adopt(u);
      hideGate();
      if (VL.toast) VL.toast(m === 'up' ? `Welcome, ${name}` : `Signed in as ${nameOf(u) || name}`);
    } catch (x) { err(friendly(x)); }
    finally { $('auth-go').disabled = false; }
  });
  $('auth-skip').onclick = () => { ls.set(NOACCT, '1'); if (!ls.get(OWNER)) ls.set(OWNER, 'local'); hideGate(); };

  // ---------- settings card ----------
  const who = () => (A.enabled ? (A.user ? A.user.uid + '|' + A.user.email : '-') : 'off');
  function renderCard() {
    const el = $('acct-body'); if (!el) return;
    el.dataset.who = who();
    if (!A.enabled) { el.innerHTML = '<p class="sub">Accounts aren\'t switched on yet. Your data saves on this device in the meantime.</p>'; return; }
    if (!A.user) {
      el.innerHTML = `<p class="sub">You're using the app without an account, so your data is only on this device. Sign in or create an account to keep it safe and use it on your phone and computer.</p>
        <div class="row"><button class="btn" data-acct="in">Sign in</button><button class="btn ghost" data-acct="up">Create account</button></div>`;
      return;
    }
    const em = hasEmail(A.user)
      ? `<span class="sub">Email: <b>${esc(A.user.email)}</b>. Forgot your password? Use "Forgot password?" on the sign-in screen.</span>`
      : '<span class="sub">No email on this account, so a forgotten password <b style="color:var(--loss)">can\'t be reset</b>. Add one to fix that.</span>';
    el.innerHTML = `<div class="kv" style="justify-content:space-between"><div><div class="sub">Signed in as</div><div style="font-size:18px;font-weight:600">${esc(nameOf(A.user))}</div></div><span id="acct-status" class="syncdot ${A.status === 'ok' ? 'ok' : A.status === 'err' ? 'err' : A.status === 'busy' ? 'busy' : ''}">${esc(A.message)}</span></div>
      <div class="row"><button class="btn ghost" data-acct="sync">Sync now</button><button class="btn ghost" data-acct="pw">Change password</button><button class="btn ghost" data-acct="out">Sign out</button></div>
      <div id="acct-pw" hidden class="row"><label for="pw-old">Current password<input type="password" id="pw-old" autocomplete="current-password"></label><label for="pw-new">New password<input type="password" id="pw-new" autocomplete="new-password"></label><button class="btn small" data-acct="pwsave" style="height:36px">Save</button></div>
      <div class="row" style="align-items:center;justify-content:space-between">${em}${hasEmail(A.user) ? '' : '<button class="btn ghost" data-acct="em">Add an email</button>'}</div>
      <div id="acct-em" hidden class="row"><label for="em-new">Email<input type="email" id="em-new" autocomplete="email"></label><label for="em-pw">Your password<input type="password" id="em-pw" autocomplete="current-password"></label><button class="btn small" data-acct="emsave" style="height:36px">Send link</button></div>
      <p class="sub">Signing out removes your data from this device. It stays safe in your account.</p>`;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acct]'); if (!b) return;
    const k = b.dataset.acct;
    if (k === 'in' || k === 'up') showGate(k);
    if (k === 'sync') syncNow();
    if (k === 'pw') { $('acct-pw').hidden = !$('acct-pw').hidden; }
    if (k === 'em') { $('acct-em').hidden = !$('acct-em').hidden; if (!$('acct-em').hidden) $('em-new').focus(); }
    if (k === 'pwsave') {
      const np = $('pw-new').value; if (np.length < 6) { VL.toast('Use at least 6 characters'); return; }
      try {
        const be = await backend(); await be.changePassword($('pw-old').value, np);
        VL.toast('Password changed'); $('acct-pw').hidden = true; $('pw-old').value = ''; $('pw-new').value = '';
      } catch (err) { VL.toast(friendly(err)); }
    }
    if (k === 'emsave') {
      const email = $('em-new').value.trim().toLowerCase(), pw = $('em-pw').value;
      if (!EMAIL.test(email)) { VL.toast('Check the email address'); return; }
      if (!pw) { VL.toast('Enter your password'); return; }
      b.disabled = true;
      try {
        const be = await backend(); await be.addEmail(pw, email);
        $('em-pw').value = ''; $('acct-em').hidden = true;
        VL.toast(`Link sent to ${email}. Open it to confirm; after that, sign in with ${email} instead of your username.`);
      } catch (err) { VL.toast(friendly(err)); }
      finally { b.disabled = false; }
    }
    if (k === 'out') {
      VL.armDelete(b, async () => {
        await syncNow().catch(() => {});
        const be = await backend(); await be.signOut();
        const was = A.user && A.user.uid;
        A.user = null; await VL.store.clearAll(); ls.set(OWNER, 'local');
        if (was) { ls.del('vgclab-acct-pull-' + was); ls.del('vgclab-acct-push-' + was); ls.del('vgclab-acct-full2-' + was); }
        setStatus('off', 'Not signed in'); showGate('in');
      });
    }
  });

  // ---------- start ----------
  backend().then(be => {
    A.enabled = !!be;
    if (!be) { A.resolved = true; renderCard(); return; }
    let first = true;
    be.onAuth(async (u) => {
      if (u) { await adopt(u); A.resolved = true; }
      else {
        A.resolved = true;
        A.user = null; setStatus('off', 'Not signed in');
        if (first && !ls.get(NOACCT)) showGate('in');
      }
      first = false; renderCard();
    });
  });
  setInterval(() => { if (A.user && document.visibilityState === 'visible') syncNow(); }, 3 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') A.soon(); });
  window.addEventListener('online', () => A.soon());
})();
