// CORS for /api/* and /m/*: the native apps (Capacitor) load public/ from a local origin and call this Worker.
// Allowed: capacitor://localhost (iOS), https://localhost and http://localhost (Android), and the Worker's own origin.
export const NATIVE_ORIGINS = ['capacitor://localhost', 'https://localhost', 'http://localhost'];

export function allowedOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (!origin) return null;
  return NATIVE_ORIGINS.includes(origin) || origin === url.origin ? origin : null;
}

export const isCorsPath = path => path === '/api' || path.startsWith('/api/') || path.startsWith('/m/');

// Answer to a preflight. A refused origin gets no CORS headers, so the browser blocks the call.
export function preflight(request, url) {
  const origin = allowedOrigin(request, url);
  const headers = new Headers({ vary: 'Origin', 'cache-control': 'no-store' });
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'GET, HEAD, POST, PATCH, DELETE, OPTIONS');
    headers.set('access-control-allow-headers', 'Authorization, Content-Type');
    headers.set('access-control-max-age', '86400');
  }
  return new Response(null, { status: 204, headers });
}

// Adds the CORS headers to a response (copied, since some responses have immutable headers).
export function withCors(response, request, url) {
  const origin = allowedOrigin(request, url);
  const res = new Response(response.body, response);
  res.headers.append('vary', 'Origin');
  if (origin) {
    res.headers.set('access-control-allow-origin', origin);
    res.headers.set('access-control-expose-headers', 'Content-Length, ETag');
  }
  return res;
}
