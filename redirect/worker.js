// The app moved from boabe.vladvdorin.workers.dev to portafiltru.vladvdorin.workers.dev (rename, 2026-12-30).
// This Worker keeps the old address alive: every request goes to the same path on the new host.
const NEW_HOST = 'portafiltru.vladvdorin.workers.dev';
export default {
  fetch(request) {
    const url = new URL(request.url);
    url.host = NEW_HOST;
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 301);
  }
};
