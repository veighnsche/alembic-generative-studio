/**
 * Minimal pass-through proxy used to get around providers that block browser (CORS) requests.
 * Used by the Vite dev/preview server (start.bat) and by the Vercel function in api/proxy.ts.
 * Request: <origin>/api/proxy?url=<encoded target URL>; method, headers and body are forwarded.
 * Nothing is stored or logged.
 *
 * Every answer carries x-alembic-proxy: "upstream" when it is the provider's own (relayed), "error" when the
 * proxy itself failed (JSON {error:{message, code}}). An answer without it never reached this code (a login
 * gate or gateway in front of the app), which the browser side uses to say where a failure happened.
 */

const DROP_REQ = new Set([
  'host',
  'origin',
  'referer',
  'cookie',
  'connection',
  'content-length',
  'accept-encoding',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'via',
  'forwarded',
]);
const DROP_RES = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie', 'keep-alive']);

function isPrivateHost(h: string): boolean {
  h = h.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** The proxy's own failure, in the shape the browser side reads (src/lib/http.ts). */
function proxyFail(status: number, message: string, code?: string): Response {
  return new Response(JSON.stringify({ error: { message, ...(code ? { code } : {}) } }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-alembic-proxy': 'error' },
  });
}

/** The most specific cause of a failed fetch: undici wraps the socket error in `cause`, sometimes twice. */
export function netCause(e: unknown): { code?: string; message: string } {
  let cur: any = e;
  let code: string | undefined;
  let message = (e as Error)?.message ?? String(e);
  for (let i = 0; cur && i < 4; i++) {
    if (cur.code && typeof cur.code === 'string') code = cur.code;
    if (cur.message && cur !== e) message = cur.message;
    cur = cur.cause;
  }
  return { code, message };
}

export async function handleProxy(req: Request, opts: { allowPrivate: boolean; signal?: AbortSignal }): Promise<Response> {
  const u = new URL(req.url);
  if (u.searchParams.has('health')) return new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-alembic-proxy': 'self' } });

  const target = u.searchParams.get('url');
  if (!target) return proxyFail(400, 'Missing ?url=');
  let t: URL;
  try {
    t = new URL(target);
  } catch {
    return proxyFail(400, `Invalid url: ${target.slice(0, 200)}`);
  }
  if (t.protocol !== 'https:' && t.protocol !== 'http:') return proxyFail(400, 'Only http(s) targets are allowed');
  if (!opts.allowPrivate && isPrivateHost(t.hostname)) {
    return proxyFail(403, 'This proxy cannot reach private/local addresses. Connect to local servers directly or run the app locally.', 'PRIVATE');
  }

  const headers = new Headers();
  req.headers.forEach((v, k) => {
    const key = k.toLowerCase();
    if (DROP_REQ.has(key) || key.startsWith('sec-') || key.startsWith('x-forwarded') || key.startsWith('x-vercel') || key.startsWith('cf-')) return;
    headers.set(k, v);
  });

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let upstream: Response;
  try {
    upstream = await fetch(t, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      redirect: 'follow',
      signal: opts.signal,
    });
  } catch (e) {
    const c = netCause(e);
    return proxyFail(502, `Proxy could not reach ${t.origin}: ${c.message}${c.code ? ` (${c.code})` : ''}`, c.code);
  }

  const out = new Headers();
  upstream.headers.forEach((v, k) => {
    if (!DROP_RES.has(k.toLowerCase())) out.set(k, v);
  });
  out.set('cache-control', 'no-store');
  out.set('x-alembic-proxy', 'upstream');
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}
