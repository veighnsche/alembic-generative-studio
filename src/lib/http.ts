import { PROXY_PATH } from './base';
import { describeHttp, describeNetCode, errorText, hostOf, type Described, type ErrorKind } from './errors';

export type { ErrorKind } from './errors';

/**
 * A failed request, described for people: message says what went wrong and where, hint what to try,
 * detail the technical facts (status, address, the server's own words) for when the hint isn't enough.
 */
export class ApiError extends Error {
  hint?: string;
  detail?: string;
  /** the raw response body, for callers that parse it */
  body?: string;
  /** machine-readable cause, for callers that treat some failures differently */
  code?: string;
  constructor(
    message: string,
    public status?: number,
    public kind: ErrorKind = 'other',
    extra: { hint?: string; detail?: string; body?: string; code?: string } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    Object.assign(this, extra);
  }
}

export function trimUrl(u: string) {
  return u.trim().replace(/\/+$/, '');
}

/** Rewrites a provider URL to go through the app's own proxy (/api/proxy) when the provider has useProxy on. */
export function via(conn: { useProxy?: boolean }, url: string): string {
  if (!conn.useProxy) return url;
  return `${location.origin}${PROXY_PATH}?url=${encodeURIComponent(url)}`;
}

let proxyAvailable: Promise<boolean> | undefined;
/** True when this page is served by the bundled server (start.bat / npm run dev) or a Vercel deployment with api/proxy. */
export function checkProxy(): Promise<boolean> {
  proxyAvailable ??= fetch(`${PROXY_PATH}?health=1`)
    .then(async (r) => r.ok && (await r.text()) === 'ok')
    .catch(() => false);
  return proxyAvailable;
}

/** Where a request really goes: the provider's address, even when it is wrapped in the app's proxy URL. */
export function targetOf(url: string): { url: string; host: string; proxied: boolean } {
  try {
    const u = new URL(url, location.href);
    if (u.pathname === PROXY_PATH) {
      const real = u.searchParams.get('url') ?? '';
      return { url: real, host: hostOf(real), proxied: true };
    }
    return { url: u.href, host: u.host, proxied: false };
  } catch {
    return { url, host: url, proxied: false };
  }
}

/** The browser could not connect at all: say which link in the chain is the likely culprit. */
function networkError(url: string, e: Error): ApiError {
  const t = targetOf(url);
  const detail = `${e.name}: ${e.message} · ${t.proxied ? `browser → ${location.host} (app server) → ${t.host}` : `browser → ${t.host}`}`;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new ApiError(`This device is offline, so ${t.host} could not be reached.`, undefined, 'network', {
      hint: 'Reconnect to the network and retry.',
      detail,
    });
  }
  if (t.proxied) {
    return new ApiError(
      `The request to ${t.host} didn't get past this app's own server (${location.host}): the browser could not connect to it.`,
      undefined,
      'network',
      {
        hint: `Usually this device lost its connection to ${location.host} for a moment: it slept, switched Wi-Fi, or left the network or VPN the server is on. It also happens while that server restarts. Retry; if ${location.host} itself doesn't open in a new tab, the app server is down.`,
        detail,
      },
    );
  }
  if (location.protocol === 'https:' && t.url.startsWith('http:')) {
    return new ApiError(`The browser blocked the request to ${t.host}: this page is https and the provider is plain http.`, undefined, 'network', {
      hint: 'Turn on "Route through proxy" for this provider (when this copy has one), use an https address, or open the app locally (start.bat).',
      detail,
    });
  }
  return new ApiError(`The browser could not reach ${t.host}.`, undefined, 'network', {
    hint: `Either it's offline or unreachable from this device, the address is wrong, or it doesn't accept requests from web pages (CORS). Turn on "Route through proxy" for this provider, or allow this page's origin on the server (Ollama: OLLAMA_ORIGINS=${location.origin}; ComfyUI: --enable-cors-header; A1111: --cors-allow-origins).`,
    detail,
  });
}

/** An error answer that came from the app's proxy or from whatever stands in front of the app server, not from the provider. */
function proxyError(res: Response, t: ReturnType<typeof targetOf>, body: string, said: string): ApiError | undefined {
  const marker = res.headers.get('x-alembic-proxy');
  const status = res.status;
  const detail = `${[status, res.statusText].filter(Boolean).join(' ')} from ${marker === 'error' ? `the app server (${location.host})` : `in front of ${location.host}`}${said ? ` · ${said}` : ''}`;
  if (marker === 'error') {
    let code: string | undefined;
    try {
      code = JSON.parse(body)?.error?.code;
    } catch {
      /* plain text */
    }
    const d: Described =
      code === 'PRIVATE'
        ? {
            message: `This copy's proxy runs on the internet and can't reach the private/home address ${t.host}.`,
            hint: 'Run the app locally (start.bat) or on your own server, or turn the proxy off and allow this page on the provider (CORS).',
          }
        : (describeNetCode(code, t.host) ?? { message: `This app's server could not reach ${t.host}.${said ? ` ${said}` : ''}` });
    return new ApiError(d.message, status, 'network', { hint: d.hint, detail: `app server → ${t.host} failed · ${detail}`, body });
  }
  if (marker) return undefined; // the provider's own answer, relayed
  // no marker: the app server never handled it (a login gate, a gateway, or a server without the proxy)
  if (status === 401)
    return new ApiError(`This app's login has expired or was reset, so its server refused to pass the request on to ${t.host}.`, status, 'auth', {
      hint: 'Reload the page and sign in again.',
      detail,
      body,
    });
  if (status === 403)
    return new ApiError(`The server in front of this app (${location.host}) refused to pass the request on to ${t.host}.`, status, 'auth', {
      hint: 'This copy may only accept requests from the home network or VPN: reconnect and retry. Reloading the page can also help.',
      detail,
      body,
    });
  if (status === 404 || status === 405)
    return new ApiError(`This copy of the app (${location.host}) has no proxy, so it can't route requests to ${t.host}.`, status, 'http', {
      hint: 'Turn off "Route through proxy" for this provider, or run the app with start.bat / npm run dev / your own server.',
      detail,
      body,
    });
  if (status === 502 || status === 503 || status === 504)
    return new ApiError(`This app's server (${location.host}) isn't responding, so the request to ${t.host} went nowhere.`, status, 'network', {
      hint: 'It is probably restarting or has stopped. Wait a moment and retry; if the page itself no longer loads, restart the app server.',
      detail,
      body,
    });
  return undefined;
}

/** fetch wrapper that turns failures into messages saying what broke, where, and what to try. */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw networkError(url, e as Error);
  }
  if (!res.ok) {
    const t = targetOf(url);
    const body = await res.text().catch(() => '');
    const said = errorText(body);
    const fromProxy = t.proxied ? proxyError(res, t, body, said) : undefined;
    if (fromProxy) throw fromProxy;
    const d = describeHttp(res.status, res.statusText, said, t.host, res.headers.get('retry-after'));
    const kind = res.status === 401 || res.status === 403 ? 'auth' : 'http';
    throw new ApiError(d.message, res.status, kind, {
      hint: d.hint,
      detail: `${[res.status, res.statusText].filter(Boolean).join(' ')} from ${t.url.split('?')[0]}${t.proxied ? ' (via the app server)' : ''}${said ? ` · ${said}` : ''}`,
      body,
      code: d.code,
    });
  }
  return res;
}

/** Reads a JSON answer; a web page or other non-JSON answer gets a message saying so instead of "Unexpected token <". */
export async function readJson<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    const t = targetOf(res.url || '');
    const what = errorText(text) || 'an empty answer';
    throw new ApiError(`${t.host || 'The server'} answered with ${what.startsWith('(') ? what.slice(1, -1) : `something that isn't JSON: "${what.slice(0, 160)}"`}.`, res.status, 'http', {
      hint: 'The base URL probably points at a web page instead of the API (OpenAI-style APIs usually end in /v1), or a login page sits in front of the server.',
      detail: `${res.status} ${res.headers.get('content-type') ?? 'no content-type'} from ${t.url.split('?')[0]}`,
      body: text,
    });
  }
}

export async function apiJson<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  return readJson<T>(await apiFetch(url, init));
}

/** Short form for toasts and inline notes: what went wrong and what to try. */
export function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.hint ? `${e.message} ${e.hint}` : e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Separator between the readable part of a stored error and its technical details (see MessageView). */
export const DETAILS_SEP = '\n\nDetails: ';

/** Full form for the chat: what went wrong, what to try, and the technical details. */
export function errReport(e: unknown): string {
  if (e instanceof ApiError) return [e.message, e.hint].filter(Boolean).join('\n\n') + (e.detail ? DETAILS_SEP + e.detail : '');
  if (e instanceof Error) return e.message + (e.name && e.name !== 'Error' ? `${DETAILS_SEP}${e.name}` : '');
  return String(e);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
