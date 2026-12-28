// Boabe DEMO Worker: serves the demo build (.demo-dist) and resolves /j/{slug} join links in the
// browser, because the demo's data lives in localStorage (see demo/firebase-demo.js).
const page = slug => `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boabe</title></head><body><script>
(function () {
  var slug = ${JSON.stringify(slug)}, seeded = { 'demo': 'cafeDemo01', 'ceasca-albastra': 'cafeCeasca01' }, id = seeded[slug];
  try {
    var db = JSON.parse(localStorage.getItem('boabe-demo-db-v1') || 'null');
    if (db && db.docs) for (var p in db.docs) if (/^cafes\\/[^/]+$/.test(p) && db.docs[p].slug === slug) id = p.split('/')[1];
  } catch (e) {}
  location.replace(id ? '/?join=' + encodeURIComponent(id) : '/');
})();
</script></body></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = /^\/j\/([a-z0-9-]{3,40})\/?$/.exec(url.pathname);
    if (m) return new Response(page(m[1]), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    return env.ASSETS.fetch(request);
  }
};
