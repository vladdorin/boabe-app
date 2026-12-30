// App links for the native apps (Portafiltru ro.portafiltru.app, Portafiltru Casă ro.portafiltru.casa):
//   GET /.well-known/apple-app-site-association  from APPLE_TEAM_ID (404 when empty)
//   GET /.well-known/assetlinks.json              from ANDROID_SHA256 (Portafiltru) and ANDROID_SHA256_CASA (defaults to ANDROID_SHA256)
// The customer app opens /j/* and /?cafe=*, the staff app /staff/*.
// Android paths live in each app's intent filters; assetlinks only proves the domain trusts the signing keys.
export const APP_ID = 'ro.portafiltru.app';
export const CASA_ID = 'ro.portafiltru.casa';

const list = v => String(v || '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
const out = body => new Response(JSON.stringify(body), {
  status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' }
});
const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export function appleAssociation(teamId) {
  const app = teamId + '.' + APP_ID, casa = teamId + '.' + CASA_ID;
  return {
    applinks: {
      apps: [],
      details: [
        {
          appIDs: [app], appID: app,
          components: [{ '/': '/j/*' }, { '/': '/', '?': { cafe: '*' } }],
          paths: ['/j/*', '/?cafe=*']
        },
        { appIDs: [casa], appID: casa, components: [{ '/': '/staff/*' }], paths: ['/staff/*'] }
      ]
    },
    webcredentials: { apps: [app, casa] }
  };
}

export function assetLinks(appFingerprints, casaFingerprints) {
  const entry = (pkg, fps) => ({
    relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
    target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fps }
  });
  return [entry(APP_ID, appFingerprints), entry(CASA_ID, casaFingerprints)];
}

export function wellKnownRoute(env, request, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  if (path === '/.well-known/apple-app-site-association') {
    const team = String(env.APPLE_TEAM_ID || '').trim();
    if (!/^[A-Z0-9]{10}$/.test(team)) return notFound();
    return out(appleAssociation(team));
  }
  if (path === '/.well-known/assetlinks.json') {
    const fp = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
    const app = list(env.ANDROID_SHA256).map(s => s.toUpperCase()).filter(s => fp.test(s));
    if (!app.length) return notFound();
    const casaRaw = list(env.ANDROID_SHA256_CASA).map(s => s.toUpperCase()).filter(s => fp.test(s));
    return out(assetLinks(app, casaRaw.length ? casaRaw : app));
  }
  return null;
}
