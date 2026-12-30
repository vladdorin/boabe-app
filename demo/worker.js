// Portafiltru DEMO Worker: serves the demo build (.demo-dist).
// - GET / as a top-level page (no query) -> the showcase (/vitrina/): console + phone side by side.
//   Iframes and app links use a query ('/?embed=1', '/?app=1'), so they get the real customer app.
// - /j/{slug} join links are resolved in the browser, because the demo's data lives in localStorage
//   (see demo/firebase-demo.js).
const joinPage = slug => `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portafiltru</title></head><body><script>
(function () {
  var slug = ${JSON.stringify(slug)}, seeded = { 'demo': 'cafeDemo01', 'ceasca-albastra': 'cafeCeasca01' }, id = seeded[slug];
  try {
    var db = JSON.parse(localStorage.getItem('boabe-demo-db-v2') || 'null');
    if (db && db.docs) for (var p in db.docs) if (/^cafes\\/[^/]+$/.test(p) && db.docs[p].slug === slug) id = p.split('/')[1];
  } catch (e) {}
  location.replace(id ? '/?join=' + encodeURIComponent(id) : '/?app=1');
})();
</script></body></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = /^\/j\/([a-z0-9-]{3,40})\/?$/.exec(url.pathname);
    if (m) return new Response(joinPage(m[1]), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    if (url.pathname === '/' && !url.search && (request.method === 'GET' || request.method === 'HEAD')) {
      const dest = request.headers.get('sec-fetch-dest');
      if (!dest || dest === 'document') {
        const res = await env.ASSETS.fetch(new Request(new URL('/vitrina/', url), { headers: request.headers }));
        if (res.ok) {
          const h = new Headers(res.headers);
          h.set('cache-control', 'no-cache');
          h.set('vary', 'Sec-Fetch-Dest');
          h.delete('etag');
          return new Response(request.method === 'HEAD' ? null : res.body, { status: 200, headers: h });
        }
      }
    }
    return env.ASSETS.fetch(request);
  }
};
