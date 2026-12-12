/**
 * Turns failed requests into messages that say what broke, where, and what to do about it.
 * A request to a provider can fail at three places, and the fix differs for each:
 *   1. between this browser and the app's own server (only when "Route through proxy" is on),
 *   2. between the app's server (the proxy) and the provider,
 *   3. at the provider itself, which answered with an error.
 * Messages name the place, so "the server is down" is never confused with "the model isn't installed".
 */

export type ErrorKind = 'network' | 'auth' | 'http' | 'timeout' | 'stream' | 'other';

export interface Described {
  /** one or two sentences: what went wrong, and where */
  message: string;
  /** what to try */
  hint?: string;
  /** machine-readable cause */
  code?: string;
}

/** The host a URL points at, readable ("ollama.example.net", "localhost:11434"). */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const secs = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
export const duration = secs;

/** Patterns in a provider's error text that point at a known cause. Checked before the generic status meaning. */
const KNOWN: { re: RegExp; only?: number[]; d: (m: RegExpMatchArray, host: string) => Described }[] = [
  {
    re: /model ["'`]?([^"'`\s]+)["'`]? not found|model_not_found|no such model|model .*does not exist|unknown model/i,
    d: (m, host) => ({
      message: `${host} doesn't have the model${m[1] ? ` "${m[1]}"` : ''}.`,
      hint: `Pick another model in the model picker, or install it on that server (for Ollama: ollama pull ${m[1] ?? '<model>'}).`,
    }),
  },
  {
    re: /does not support tools|tools? (are|is) not supported|tool[_ ]?(use|calling)? (is )?not supported/i,
    d: (_m, host) => ({
      message: `The chosen model on ${host} can't call tools, and the assistant needs tools to make images.`,
      hint: 'Pick a model with tool support (e.g. a Qwen, Llama 3.1+ or Gemma 3+ model), or switch on "Minimal tools" / use Direct mode.',
    }),
  },
  {
    re: /does not support (images|vision|image input)|image input is not supported|vision is not supported|multimodal.*not supported/i,
    d: (_m, host) => ({
      message: `The chosen model on ${host} can't look at images, but this chat contains some.`,
      hint: 'Pick a vision model, or start a new chat without images.',
    }),
  },
  {
    re: /(requires more system memory|out of memory|cudaMalloc|CUDA error|not enough memory|insufficient memory|failed to allocate)/i,
    d: (_m, host) => ({
      message: `${host} ran out of memory loading or running the model.`,
      hint: 'Something else is probably using the GPU (another model, an image generation). Wait for it to finish and retry, or pick a smaller model.',
    }),
  },
  {
    re: /llama runner process (has )?terminated|runner process .*(exited|crashed)|model runner has unexpectedly stopped/i,
    d: (_m, host) => ({
      message: `The model crashed on ${host} while answering.`,
      hint: 'Retry once. If it keeps crashing, the server probably ran out of memory: pick a smaller model or free the GPU.',
    }),
  },
  {
    re: /context (length|window|size)|maximum context|reduce the length of the messages|too many tokens|prompt is too long|exceeds? the (model'?s? )?(context|maximum)|input is too long|n_ctx/i,
    d: () => ({
      message: 'This conversation has grown longer than the model can read at once.',
      hint: 'Compact the chat (the context meter above the chat), clear it (the images stay in the gallery), or pick a model with a larger context window.',
      code: 'too_long',
    }),
  },
  {
    re: /insufficient[_ ]quota|exceeded your current quota|billing|credit balance|payment required|out of credits/i,
    d: (_m, host) => ({
      message: `${host} refused the request because the account has no credit or quota left.`,
      hint: "Top up or check the plan on the provider's site, or switch to another provider.",
    }),
  },
  {
    re: /invalid[_ ]api[_ ]key|incorrect api key|api key not valid|invalid x-api-key|unauthorized|authentication/i,
    only: [401, 403],
    d: (_m, host) => ({
      message: `${host} rejected the API key.`,
      hint: 'Open Settings → Connections and check the key for this provider (no spaces, not expired, right account).',
    }),
  },
];

/** Meaning of an HTTP status from a provider, with what to do. */
export function describeHttp(status: number, statusText: string, detail: string, host: string, retryAfter?: string | null): Described {
  for (const k of KNOWN) {
    if (k.only && !k.only.includes(status)) continue;
    const m = detail.match(k.re);
    if (m) return k.d(m, host);
  }
  const said = detail ? ` It said: "${detail.slice(0, 300)}"` : '';
  const code = `${status}${statusText ? ' ' + statusText : ''}`;
  switch (true) {
    case status === 400 || status === 422:
      return {
        message: `${host} refused the request as invalid (${code}).${said}`,
        hint: 'Often the model does not accept something in the request: tools, images, or a setting. Try another model, a new chat, or turning on "Minimal tools".',
      };
    case status === 401:
      return { message: `${host} says the request isn't signed in (${code}).${said}`, hint: 'Check the API key for this provider in Settings → Connections.' };
    case status === 402:
      return { message: `${host} wants payment (${code}).${said}`, hint: "Top up the account on the provider's site, or switch provider." };
    case status === 403:
      return {
        message: `${host} refused access (${code}).${said}`,
        hint: 'The key may lack permission for this model, or the server only accepts requests from certain places (CORS, IP allow-list, VPN).',
      };
    case status === 404:
      return {
        message: `${host} has nothing at that address (${code}).${said}`,
        hint: 'Check the base URL in Settings → Connections (OpenAI-style servers usually end in /v1), and that the model name exists there.',
      };
    case status === 405:
      return { message: `${host} doesn't accept this kind of request at that address (${code}).`, hint: 'The base URL probably points at the wrong API. Check it in Settings → Connections.' };
    case status === 408 || status === 504 || status === 524:
      return {
        message: `${host} (or a gateway in front of it) gave up waiting for an answer (${code}).${said}`,
        hint: 'The model may still be loading or the server is busy. Wait a moment and retry; a smaller model or shorter chat answers faster.',
      };
    case status === 413:
      return {
        message: `The request was too large for ${host} (${code}).`,
        hint: 'The chat carries every image in it. Start a new chat, or send fewer/smaller images.',
      };
    case status === 429: {
      const wait = retryAfter ? (/^\d+$/.test(retryAfter) ? `${retryAfter} s` : `until ${retryAfter}`) : 'a bit';
      return { message: `${host} is rate-limiting: too many requests (${code}).${said}`, hint: `Wait ${wait} and retry. Free tiers have low limits.` };
    }
    case status === 502:
      return {
        message: `A gateway in front of ${host} could not get an answer from the server behind it (${code}).${said}`,
        hint: 'The server behind the gateway is down, restarting, or crashed. Check that it runs, then retry.',
      };
    case status === 503:
      return {
        message: `${host} is unavailable right now (${code}).${said}`,
        hint: 'It may be overloaded, starting up, or loading the model. Retry in a minute.',
      };
    case status >= 500:
      return {
        message: `${host} hit an internal error (${code}).${said}`,
        hint: "This is a problem on the server's side. Retry; if it repeats, check the server's own log.",
      };
    default:
      return { message: `${host} answered ${code}.${said}` };
  }
}

/** Node/undici error codes the proxy reports, in words. */
export function describeNetCode(code: string | undefined, target: string): Described | undefined {
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return {
        message: `The name ${target} doesn't resolve from the app's server (DNS lookup failed).`,
        hint: 'Check the spelling of the URL. For a home-lab name, check that the DNS server the app runs against is up.',
      };
    case 'ECONNREFUSED':
      return { message: `Nothing is listening at ${target}: the connection was refused.`, hint: 'The service is stopped or on another port. Start it, or fix the port in the URL.' };
    case 'ECONNRESET':
    case 'EPIPE':
    case 'UND_ERR_SOCKET':
      return {
        message: `${target} dropped the connection.`,
        hint: 'It may have restarted or crashed mid-request (often out of memory). Retry; check the server if it repeats.',
      };
    case 'ETIMEDOUT':
    case 'UND_ERR_CONNECT_TIMEOUT':
      return { message: `${target} didn't answer the connection attempt.`, hint: 'The machine is off, asleep, or a firewall drops the traffic.' };
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return { message: `There is no network route to ${target}.`, hint: 'The machine is off or on a network the app server cannot reach (VPN, tailnet, other subnet).' };
    case 'UND_ERR_HEADERS_TIMEOUT':
      return {
        message: `${target} accepted the request but didn't start answering within 5 minutes.`,
        hint: 'The server is stuck or overloaded (a model loading into a full GPU can do this). Restart it or pick a smaller model.',
      };
    case 'UND_ERR_BODY_TIMEOUT':
      return { message: `${target} stopped sending in the middle of its answer for 5 minutes.`, hint: 'The server stalled. Retry, or restart it.' };
    case 'CERT_HAS_EXPIRED':
      return { message: `The HTTPS certificate of ${target} has expired.`, hint: 'Renew the certificate on that server.' };
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':
      return { message: `The HTTPS certificate of ${target} isn't trusted (self-signed or incomplete chain).`, hint: 'Use a trusted certificate, or connect over plain http on the local network.' };
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return { message: `The HTTPS certificate of ${target} is for a different name.`, hint: 'Use the host name the certificate was issued for.' };
    default:
      return undefined;
  }
}

/** Pulls the human part out of a JSON (or plain text) error body. */
export function errorText(body: string): string {
  const t = body.trim();
  if (!t) return '';
  if (/^<!doctype html|^<html|<\/(head|body|title)>/i.test(t)) {
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(t)?.[1]?.trim();
    return `(a web page${title ? ` titled "${title}"` : ''} instead of an API reply)`;
  }
  try {
    const j = JSON.parse(t);
    const pick = (v: any): string | undefined => {
      if (!v) return undefined;
      if (typeof v === 'string') return v;
      if (Array.isArray(v)) return v.map(pick).filter(Boolean).join('; ') || undefined;
      if (typeof v === 'object') return pick(v.message) ?? pick(v.error) ?? pick(v.detail) ?? pick(v.msg) ?? pick(v.errors);
      return String(v);
    };
    return pick(j) ?? JSON.stringify(j).slice(0, 500);
  } catch {
    return t.slice(0, 500);
  }
}

/** An error the provider reported inside a reply (a stream "error" event, or an error field in a 200 answer). */
export function describeReported(text: string, host: string): Described {
  for (const k of KNOWN) {
    if (k.only) continue;
    const m = text.match(k.re);
    if (m) return k.d(m, host);
  }
  return {
    message: `${host} stopped with an error while replying: "${text.slice(0, 300)}"`,
    hint: 'Retry. If it repeats, try another model or a new chat; the server\'s own log has the full story.',
  };
}
