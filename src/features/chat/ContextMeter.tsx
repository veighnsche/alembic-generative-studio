import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Message, type Project } from '../../db/schema';
import { getAutoCompact, liveMessages, messageTokens, setAutoCompact } from '../../agent/compact';
import { compactNow } from '../../agent/queue';
import { contextSize, getOwnContext, setOwnContext, type ContextSize } from '../../providers/llm/context';
import { DraftInput, Field, Spinner } from '../../components/common';
import { useUI } from '../../store/ui';

const short = (n: number) => (n < 1000 ? String(n) : n < 999_500 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0).replace(/\.0$/, '')}k` : `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`);

/** Tokens the chat takes now: from the newest reply, or a guess for a chat from before these were counted. */
function usedTokens(messages: Message[]): number {
  const last = [...messages].reverse().find((m) => m.context || m.compact?.after !== undefined);
  if (last) return last.context?.used ?? last.compact!.after!;
  return messageTokens(liveMessages(messages).rest);
}

/** How full the chat model's context is, with the compact settings behind a click. */
export function ContextMeter({ project, messages }: { project: Project; messages: Message[] }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState<ContextSize>();
  const conn = useLiveQuery(async () => (project.llmConnId ? await db.connections.get(project.llmConnId) : undefined), [project.llmConnId]);
  const model = project.llmModel || conn?.chatModels?.[0];
  const own = useLiveQuery(async () => (conn && model ? await getOwnContext(conn, model) : undefined), [conn?.id, model]);
  const auto = useLiveQuery(getAutoCompact, []);
  const busy = useUI((s) => !!s.busy[project.id]);
  const compacting = useUI((s) => !!s.compacting[project.id]);
  // looked up again after every reply: a local server only tells once the model is loaded
  const replies = messages.filter((m) => m.context).length;

  useEffect(() => {
    if (!conn?.chatApi || !model) return setSize(undefined);
    let live = true;
    contextSize(conn, model)
      .then((s) => live && setSize(s))
      .catch(() => live && setSize(undefined));
    return () => {
      live = false;
    };
  }, [conn, model, own, replies, busy]);

  if (!conn?.chatApi || !model || auto === undefined) return null;
  const used = usedTokens(messages);
  const pct = size ? Math.round((used / size.tokens) * 100) : undefined;
  const high = pct !== undefined && pct >= (auto || 90);

  return (
    <div className="relative">
      <button
        className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted hover:text-zinc-200"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={size ? `The chat fills about ${pct}% of what ${model} can read at once` : `About ${short(used)} tokens; the context size of ${model} is not known`}
      >
        {compacting ? (
          <>
            <Spinner size={11} /> Compacting…
          </>
        ) : (
          <>
            {pct !== undefined && (
              <span className="h-1.5 w-14 overflow-hidden rounded-full bg-zinc-700">
                <span className={`block h-full rounded-full ${high ? 'bg-amber-400' : 'bg-accent'}`} style={{ width: `${Math.min(100, pct)}%` }} />
              </span>
            )}
            <span className={`tabular-nums ${high ? 'text-amber-300' : ''}`}>{pct !== undefined ? `${pct}%` : `${short(used)} tokens`}</span>
          </>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute top-full right-0 z-40 mt-1 w-72 space-y-3 rounded-xl border border-line bg-panel p-3 text-xs shadow-2xl">
            <div>
              <div className="font-medium text-zinc-100">Context</div>
              <div className="mt-0.5 text-muted">
                {size ? `About ${short(used)} of ${short(size.tokens)} tokens used` : `About ${short(used)} tokens used. This provider doesn’t say how much ${model} can read, so type it in below.`}
              </div>
            </div>
            <label className="flex items-center justify-between gap-2">
              Compact automatically
              <select className="rounded border border-line bg-bg px-1.5 py-1 text-zinc-200" value={auto} onChange={(e) => void setAutoCompact(+e.target.value)}>
                <option value={0}>Off</option>
                {[50, 60, 75, 85, 90].map((n) => (
                  <option key={n} value={n}>
                    at {n}%
                  </option>
                ))}
              </select>
            </label>
            <Field label="Context size (tokens)" hint={size?.source === 'set' ? 'Your own value. Empty it to find out automatically.' : size?.source === 'known' ? 'Known for this model family. Type a number to change it.' : size ? 'Reported by the provider. Type a number to change it.' : undefined}>
              <DraftInput className="input" type="number" min={512} value={own ?? ''} placeholder={size ? String(size.tokens) : 'e.g. 32768'} onValue={(v) => void setOwnContext(conn, model, +v >= 512 ? Math.floor(+v) : undefined)} />
            </Field>
            <div>
              <button className="btn w-full justify-center text-xs" disabled={busy || messages.length < 2} onClick={() => (setOpen(false), void compactNow(project.id))}>
                Compact now
              </button>
              <p className="mt-1.5 leading-snug text-muted">The assistant continues from a summary of the older messages. You still see the whole chat.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
