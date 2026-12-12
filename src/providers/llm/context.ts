import type { Connection } from '../../db/schema';
import { getSetting, setSetting } from '../../db/repo';
import { ApiError, apiJson, trimUrl, via } from '../../lib/http';
import { fetchModelList } from '../models';

export interface ContextSize {
  tokens: number;
  /** set = typed in by the user, server = reported by the provider, known = from the table below */
  source: 'set' | 'server' | 'known';
}

/**
 * Vendors whose own API doesn't say how much a model can read. Only families that are sure, smallest size of the family.
 * Not used for local servers: there the loaded size counts, whatever the model could do.
 */
const KNOWN: [RegExp, number][] = [
  [/^gpt-4\.1/, 1_047_576],
  [/^gpt-5/, 272_000],
  [/^(gpt-4o|chatgpt-4o|gpt-4-turbo)/, 128_000],
  [/^o[134](-|$)/, 128_000],
  [/^gpt-3\.5/, 16_385],
  [/^gemini-(1\.5|2|3)/, 1_048_576],
  [/^claude-/, 200_000],
];

const isLocal = (c: Connection) => ['ollama', 'lmstudio', 'custom'].includes(c.preset);
const id = (conn: Connection, model: string) => `${conn.id}::${model}`;
const setKey = (conn: Connection, model: string) => `context:${id(conn, model)}`;
const seenKey = (conn: Connection, model: string) => `contextSeen:${id(conn, model)}`;
const sane = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 512 ? Math.floor(Number(v)) : undefined);

/** The context size the user typed in for a model (undefined = find out automatically). */
export const getOwnContext = (conn: Connection, model: string) => getSetting<number>(setKey(conn, model));
export const setOwnContext = (conn: Connection, model: string, tokens?: number) => setSetting(setKey(conn, model), tokens);

/**
 * What a local server has really loaded the model with: often far less than the model could read.
 * 'unknown' = no server API that tells; undefined = it would, but the model isn't loaded yet.
 */
async function loadedSize(conn: Connection, model: string): Promise<number | 'unknown' | undefined> {
  const root = trimUrl(conn.baseUrl).replace(/\/v1$/, '');
  const headers: Record<string, string> = conn.apiKey ? { Authorization: `Bearer ${conn.apiKey}` } : {};
  const get = (path: string) => apiJson<any>(via(conn, root + path), { headers, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  const bare = (s: unknown) => String(s ?? '').replace(/:latest$/, '');
  if (conn.preset !== 'lmstudio') {
    // Ollama
    const ps = await get('/api/ps');
    const m = ps?.models?.find?.((x: any) => [x.name, x.model].some((n) => bare(n) === bare(model)));
    if (m?.context_length) return sane(m.context_length);
    if (ps?.models) return undefined;
  }
  if (conn.preset !== 'ollama') {
    const lm = await get('/api/v0/models');
    const m = lm?.data?.find?.((x: any) => x.id === model);
    if (m?.loaded_context_length) return sane(m.loaded_context_length);
    if (lm?.data) return undefined;
    // llama.cpp
    return sane((await get('/props'))?.default_generation_settings?.n_ctx) ?? 'unknown';
  }
  return 'unknown';
}

const probed = new Map<string, { at: number; tokens?: number | 'unknown' }>();

/**
 * How many tokens the model can read at once, or undefined when nobody says.
 * fresh: ask a local server again (after a reply, when the model is certainly loaded).
 */
export async function contextSize(conn: Connection, model: string, fresh = false): Promise<ContextSize | undefined> {
  const own = sane(await getOwnContext(conn, model));
  if (own) return { tokens: own, source: 'set' };
  if (conn.chatApi === 'demo') return undefined;
  if (isLocal(conn)) {
    const key = id(conn, model);
    let hit = probed.get(key);
    // a server without such an API is asked once per half hour, not after every reply
    if (!hit || (hit.tokens === 'unknown' ? Date.now() - hit.at > 1_800_000 : fresh || Date.now() - hit.at > 60_000)) {
      hit = { at: Date.now(), tokens: await loadedSize(conn, model) };
      probed.set(key, hit);
      if (typeof hit.tokens === 'number') await setSetting(seenKey(conn, model), hit.tokens);
    }
    if (typeof hit.tokens === 'number') return { tokens: hit.tokens, source: 'server' };
  }
  // the size it had last time, or the one named in a "too long" error
  const seen = sane(await getSetting<number>(seenKey(conn, model)));
  if (seen) return { tokens: seen, source: 'server' };
  const listed = sane((await fetchModelList(conn, 'chat')).context?.[model]);
  if (listed) return { tokens: listed, source: 'server' };
  if (isLocal(conn)) return undefined;
  const name = model.slice(model.lastIndexOf('/') + 1).toLowerCase();
  const known = KNOWN.find(([re]) => re.test(name))?.[1];
  return known ? { tokens: known, source: 'known' } : undefined;
}

export const isTooLong = (e: unknown): e is ApiError => e instanceof ApiError && e.code === 'too_long';

/** Many servers name their limit when they refuse a chat as too long: remember it. */
export async function learnContext(conn: Connection, model: string, e: ApiError): Promise<number | undefined> {
  const text = `${e.body ?? ''} ${e.detail ?? ''}`;
  const m =
    /"n_ctx"\s*:\s*(\d{3,8})/.exec(text) ??
    /(?:maximum context length|context (?:length|window|size))[^0-9]{0,30}(\d{3,8})/i.exec(text) ??
    /(\d{3,8})\s*(?:tokens?\s*)?(?:>\s*(\d{3,8})\s*)?maximum/i.exec(text);
  const tokens = sane(m?.[2] ?? m?.[1]);
  if (tokens) await setSetting(seenKey(conn, model), tokens);
  return tokens;
}

/** Context size from a provider's model list entry. Every provider names it differently. */
export function listedContext(meta: any): number | undefined {
  const cf = Array.isArray(meta?.properties) ? meta.properties.find((p: any) => p?.property_id === 'context_window')?.value : undefined;
  return sane(
    meta?.top_provider?.context_length ??
      meta?.context_length ??
      meta?.context_window ??
      meta?.max_model_len ??
      meta?.max_context_length ??
      meta?.max_input_tokens ??
      meta?.metadata?.context_length ??
      cf,
  );
}
