// JSON responses ({ ok, ... }, never cached) and a typed error that the router turns into one.

const NO_STORE = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

export function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE });
}

export class HttpError extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra || null;
  }
}

export const fail = (status, code, extra) => { throw new HttpError(status, code, extra); };
export const badRequest = (field) => fail(400, 'invalid', field ? { field } : null);

export function errorResponse(e) {
  if (e instanceof HttpError) return json(e.status, Object.assign({ ok: false, error: e.code }, e.extra || {}));
  console.error('[api] ' + (e && e.stack || e));
  return json(500, { ok: false, error: 'server' });
}

const MAX_BODY = 16 * 1024;

// Reads a JSON object body (max 16 KB). Anything else is a 400.
export async function readJson(request) {
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > MAX_BODY) fail(413, 'too-large');
  let text;
  try { text = await request.text(); } catch (_) { badRequest(); }
  if (text.length > MAX_BODY) fail(413, 'too-large');
  if (!text) return {};
  let body;
  try { body = JSON.parse(text); } catch (_) { badRequest(); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) badRequest();
  return body;
}
