// Portafiltru: bridge to the native plugins of the Capacitor apps (classic script, no build). Defines window.BoabeNative.
// Contract: ARCHITECTURE.md ("Module comune noi din browser"). Setup and plugins: NATIVE.md.
// On the web every function resolves to null/false and nothing throws, so the pages can call it unconditionally.
// In the native apps scripts/build-native.sh loads /shared/vendor/capacitor.js (Capacitor core) before this file.
(function () {
  'use strict';

  const cap = () => window.Capacitor;
  const isNative = () => {
    try { return !!(cap() && cap().isNativePlatform && cap().isNativePlatform()); } catch (_) { return false; }
  };
  const platform = () => {
    try { return isNative() ? cap().getPlatform() : 'web'; } catch (_) { return 'web'; }
  };

  // Plugin proxy by JS name, registered through the global Capacitor core (no bundler). null if missing.
  const proxies = {};
  function plugin(name) {
    if (!isNative()) return null;
    try {
      const c = cap();
      if (c.isPluginAvailable && !c.isPluginAvailable(name)) return null;
      if (proxies[name]) return proxies[name];
      if (c.Plugins && c.Plugins[name]) return (proxies[name] = c.Plugins[name]);
      if (typeof c.registerPlugin === 'function') return (proxies[name] = c.registerPlugin(name));
    } catch (e) { console.warn('[BoabeNative]', name, e); }
    return null;
  }

  // Last failure, for the UI: 'canceled' | 'unavailable' | 'denied' | 'not-configured' | 'installing' | 'failed'.
  const api = { lastError: '', lastProfile: null };
  function fail(code, e) {
    api.lastError = code;
    if (e && code !== 'canceled') console.warn('[BoabeNative]', code, e);
    return null;
  }
  const isCancel = e => /cancel|abort|12501|1001/i.test(String((e && (e.code || e.message)) || e));

  // ---------- sign-in (native UI, then the web SDK signs in with the credential) ----------
  async function signInGoogle() {
    api.lastError = ''; api.lastProfile = null;
    const p = plugin('FirebaseAuthentication');
    if (!p || !window.firebase || !firebase.auth) return fail('unavailable');
    try {
      const r = await p.signInWithGoogle({ skipNativeAuth: true });
      const c = r && r.credential;
      if (!c || !c.idToken) return fail('failed');
      api.lastProfile = profileOf(r);
      return firebase.auth.GoogleAuthProvider.credential(c.idToken, c.accessToken || null);
    } catch (e) { return fail(isCancel(e) ? 'canceled' : notConfigured(e) ? 'not-configured' : 'failed', e); }
  }

  // iOS only: on Android the plugin cannot skip native auth for Apple, so the Apple button is shown only on iOS.
  async function signInApple() {
    api.lastError = ''; api.lastProfile = null;
    const p = platform() === 'ios' ? plugin('FirebaseAuthentication') : null;
    if (!p || !window.firebase || !firebase.auth) return fail('unavailable');
    try {
      const r = await p.signInWithApple({ skipNativeAuth: true });
      const c = r && r.credential;
      if (!c || !c.idToken) return fail('failed');
      // Apple sends the name only on the first sign-in. authorizationCode: for revoking the token when the account is deleted.
      api.lastProfile = Object.assign(profileOf(r) || { displayName: '', email: '' }, { authorizationCode: c.authorizationCode || '' });
      return new firebase.auth.OAuthProvider('apple.com').credential({ idToken: c.idToken, rawNonce: c.nonce });
    } catch (e) { return fail(isCancel(e) ? 'canceled' : notConfigured(e) ? 'not-configured' : 'failed', e); }
  }

  const notConfigured = e => /configur|GoogleService|clientID|client id/i.test(String((e && e.message) || e));
  function profileOf(r) {
    const u = r && r.user;
    return u ? { displayName: u.displayName || '', email: u.email || '' } : null;
  }

  // Clears the native Google session too, so the next sign-in shows the account picker. Call it on logout.
  async function signOut() {
    const p = plugin('FirebaseAuthentication');
    if (!p) return false;
    try { await p.signOut(); return true; } catch (_) { return false; }
  }

  // ---------- push (FCM) ----------
  async function pushToken() {
    api.lastError = '';
    const p = plugin('FirebaseMessaging');
    if (!p) return fail('unavailable');
    try {
      let perm = await p.checkPermissions();
      if (perm.receive !== 'granted') perm = await p.requestPermissions();
      if (perm.receive !== 'granted') return fail('denied');
      const r = await p.getToken();
      return (r && r.token) || fail('failed');
    } catch (e) { return fail(notConfigured(e) ? 'not-configured' : 'failed', e); }
  }

  // Push received while the app is open: cb({ title, body, data }). Returns an unsubscribe function.
  function onPush(cb) {
    const p = plugin('FirebaseMessaging');
    if (!p || typeof cb !== 'function') return () => {};
    return listen(p, 'notificationReceived', ev => {
      const n = (ev && ev.notification) || {};
      cb({ title: n.title || '', body: n.body || '', data: n.data || {} });
    });
  }

  // ---------- QR scan (Portafiltru Casă) ----------
  async function scan() {
    api.lastError = '';
    const ml = plugin('BarcodeScanner');
    if (ml) return scanMlkit(ml);
    const os = plugin('CapacitorBarcodeScanner');   // @capacitor/barcode-scanner, if used instead of ML Kit
    if (os) {
      try {
        const r = await os.scanBarcode({ hint: 0, scanInstructions: 'Încadrează codul QR al clientului', scanButton: false });
        return (r && r.ScanResult) || fail('canceled');
      } catch (e) { return fail(isCancel(e) ? 'canceled' : 'failed', e); }
    }
    return fail('unavailable');
  }

  async function scanMlkit(p) {
    try {
      if (platform() === 'android') {
        const m = await p.isGoogleBarcodeScannerModuleAvailable();
        if (!m.available && !(await installScanner(p))) return fail('installing');
      } else {
        let perm = await p.checkPermissions();
        if (perm.camera !== 'granted' && perm.camera !== 'limited') perm = await p.requestPermissions();
        if (perm.camera !== 'granted' && perm.camera !== 'limited') return fail('denied');
      }
      const r = await p.scan({ formats: ['QR_CODE'], autoZoom: true });
      const b = r && r.barcodes && r.barcodes[0];
      return (b && (b.rawValue || b.displayValue)) || fail('canceled');
    } catch (e) { return fail(isCancel(e) ? 'canceled' : 'failed', e); }
  }

  // Android downloads the Google scanner module on first use. Waits up to 30 s.
  function installScanner(p) {
    return new Promise(resolve => {
      let off = () => {};
      const done = ok => { clearTimeout(t); off(); resolve(ok); };
      const t = setTimeout(() => done(false), 30000);
      off = listen(p, 'googleBarcodeScannerModuleInstallProgress', ev => {
        if (ev.state === 4) done(true);              // COMPLETED
        else if (ev.state === 3 || ev.state === 5) done(false);   // CANCELED, FAILED
      });
      p.installGoogleBarcodeScannerModule().catch(() => done(false));
    });
  }

  // ---------- deep links: universal/app links, push taps ----------
  // cb({ url, path, params, cafe, join, slug, cont, source }) where source is 'link' | 'launch' | 'push'.
  // /j/{slug} gives slug (look up cafes where slug == it, then join); /?cafe=X gives cafe; /?join=X gives join.
  const linkSubs = [];
  let pendingLinks = [], lastLink = { url: '', at: 0 };
  function parseLink(url, source) {
    let u;
    try { u = new URL(url, 'https://boabe.invalid'); } catch (_) { return null; }
    const params = {};
    u.searchParams.forEach((v, k) => { params[k] = v; });
    const m = u.pathname.match(/^\/j\/([a-z0-9-]{3,40})\/?$/);
    return {
      url, path: u.pathname, params, source,
      cafe: params.cafe || '', join: params.join || '', slug: m ? m[1] : '', cont: params.cont === '1'
    };
  }
  function emitLink(url, source) {
    if (!url) return;
    const now = Date.now();
    if (url === lastLink.url && now - lastLink.at < 3000) return;   // launch URL and appUrlOpen can both fire
    lastLink = { url, at: now };
    const link = parseLink(url, source);
    if (!link) return;
    if (!linkSubs.length) { pendingLinks.push(link); return; }
    for (const cb of linkSubs.slice()) { try { cb(link); } catch (e) { console.error(e); } }
  }
  function onDeepLink(cb) {
    if (typeof cb !== 'function') return () => {};
    linkSubs.push(cb);
    const queued = pendingLinks; pendingLinks = [];
    for (const l of queued) { try { cb(l); } catch (e) { console.error(e); } }
    return () => { const i = linkSubs.indexOf(cb); if (i >= 0) linkSubs.splice(i, 1); };
  }

  // addListener that works with the Capacitor proxy and returns a sync unsubscribe function.
  function listen(p, event, fn) {
    let handle = null, gone = false;
    try {
      Promise.resolve(p.addListener(event, fn)).then(h => { handle = h; if (gone && h) h.remove(); }).catch(() => {});
    } catch (_) {}
    return () => { gone = true; if (handle) handle.remove(); };
  }

  // ---------- startup (native only) ----------
  function start() {
    const app = plugin('App');
    if (app) {
      app.getLaunchUrl().then(r => { if (r && r.url) emitLink(r.url, 'launch'); }).catch(() => {});
      listen(app, 'appUrlOpen', ev => emitLink(ev && ev.url, 'link'));
      // Android back button: pages can preventDefault() on 'boabe:back' to close a dialog instead.
      listen(app, 'backButton', ev => {
        const e = new CustomEvent('boabe:back', { cancelable: true });
        if (!window.dispatchEvent(e)) return;
        if (ev && ev.canGoBack) history.back();
        else app.minimizeApp().catch(() => {});
      });
    }
    const msg = plugin('FirebaseMessaging');
    if (msg) {
      // Android channel named in AndroidManifest (default_notification_channel_id)
      if (platform() === 'android') msg.createChannel({ id: 'boabe', name: 'Portafiltru', description: 'Ștampile, recompense și oferte', importance: 4, visibility: 1 }).catch(() => {});
      listen(msg, 'notificationActionPerformed', ev => {
        const d = (ev && ev.notification && ev.notification.data) || {};
        const url = d.url || (d.cafeId ? '/?cafe=' + encodeURIComponent(d.cafeId) : '');
        if (url) emitLink(url, 'push');
      });
    }
    const splash = plugin('SplashScreen');
    if (splash) {
      const hide = () => splash.hide({ fadeOutDuration: 200 }).catch(() => {});
      if (document.readyState === 'complete') hide(); else window.addEventListener('load', hide, { once: true });
    }
    document.documentElement.classList.add('native', 'native-' + platform());
  }

  Object.assign(api, {
    isNative,
    platform,
    app: () => (isNative() && window.BOABE_CONFIG && window.BOABE_CONFIG.nativeApp) || null,
    has: feature => {
      if (!isNative()) return false;
      if (feature === 'google') return !!plugin('FirebaseAuthentication');
      if (feature === 'apple') return platform() === 'ios' && !!plugin('FirebaseAuthentication');
      if (feature === 'push') return !!plugin('FirebaseMessaging');
      if (feature === 'scan') return !!(plugin('BarcodeScanner') || plugin('CapacitorBarcodeScanner'));
      return false;
    },
    signInGoogle, signInApple, signOut,
    pushToken, onPush,
    scan,
    onDeepLink
  });
  window.BoabeNative = api;

  try { if (isNative()) start(); } catch (e) { console.warn('[BoabeNative] start', e); }
})();
