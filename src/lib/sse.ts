import { duration } from './errors';
import { ApiError, targetOf } from './http';

/** No byte for this long in the middle of a reply counts as a stalled server. */
const IDLE_MS = 5 * 60_000;

/**
 * Iterate Server-Sent Events from a fetch Response.
 * A connection that drops or goes quiet mid-reply ends in an ApiError that says so (and how far it got),
 * instead of the browser's bare "network error". Aborts (the Stop button) pass through unchanged.
 */
export async function* readSSE(res: Response, opts: { idleMs?: number } = {}): AsyncGenerator<{ event?: string; data: string }> {
  if (!res.body) return;
  const idleMs = opts.idleMs ?? IDLE_MS;
  const t = targetOf(res.url || '');
  const host = t.host || 'The server';
  const started = Date.now();
  let bytes = 0;
  const reader = res.body.getReader();
  const read = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reader.cancel().catch(() => {});
        reject(
          new ApiError(`${host} stopped sending for ${duration(idleMs)} in the middle of its reply.`, undefined, 'timeout', {
            hint: 'The server stalled (stuck, overloaded, or a model loading into a full GPU). What arrived so far is kept. Retry, and restart the server if it repeats.',
            detail: `${bytes} bytes received over ${duration(Date.now() - started)} from ${t.url.split('?')[0]}${t.proxied ? ' (via the app server)' : ''}`,
          }),
        );
      }, idleMs);
    });
    try {
      return await Promise.race([reader.read(), idle]);
    } catch (e) {
      if (e instanceof ApiError || (e as Error).name === 'AbortError') throw e;
      throw new ApiError(
        `The connection to ${host} dropped ${duration(Date.now() - started)} into the reply${bytes ? '' : ', before anything arrived'}.`,
        undefined,
        'stream',
        {
          hint: t.proxied
            ? `The provider, the app server (${location.host}) or the network between them cut it off: a restart, a crash, or this device sleeping or switching networks. What arrived so far is kept; send the message again to retry.`
            : 'The server restarted or crashed, or this device slept or switched networks. What arrived so far is kept; send the message again to retry.',
          detail: `${(e as Error).name}: ${(e as Error).message} · ${bytes} bytes received from ${t.url.split('?')[0]}${t.proxied ? ' (via the app server)' : ''}`,
        },
      );
    } finally {
      clearTimeout(timer);
    }
  };

  const dec = new TextDecoder();
  let buf = '';
  let event: string | undefined;
  let data: string[] = [];
  while (true) {
    const { value, done } = await read();
    if (done) break;
    bytes += value.byteLength;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n')) >= 0) {
      let line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') {
        if (data.length) yield { event, data: data.join('\n') };
        event = undefined;
        data = [];
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      let val = colon < 0 ? '' : line.slice(colon + 1);
      if (val.startsWith(' ')) val = val.slice(1);
      if (field === 'event') event = val;
      else if (field === 'data') data.push(val);
    }
  }
  if (data.length) yield { event, data: data.join('\n') };
}
