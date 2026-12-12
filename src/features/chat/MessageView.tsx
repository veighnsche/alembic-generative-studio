import { memo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Brain, ChevronRight, ImageOff, Wrench } from 'lucide-react';
import { db, type Message, type Project } from '../../db/schema';
import { Markdown, Spinner, useBlobUrl } from '../../components/common';
import { useUI } from '../../store/ui';
import { DETAILS_SEP } from '../../lib/http';

export function Thumb({ imageId, projectId, size = 'md' }: { imageId: string; projectId: string; size?: 'sm' | 'md' }) {
  const rec = useLiveQuery(() => db.images.get(imageId), [imageId], null);
  const url = useBlobUrl(rec?.thumb);
  const setViewing = useUI((s) => s.setViewing);
  const cls = size === 'sm' ? 'h-14 w-14' : 'h-28 w-28';
  if (rec === undefined)
    return (
      <div className={`${cls} flex items-center justify-center rounded-lg border border-line text-zinc-600`} title="Image deleted">
        <ImageOff size={16} />
      </div>
    );
  return (
    <button className={`${cls} checker overflow-hidden rounded-lg border border-line hover:border-accent`} onClick={() => setViewing(projectId, imageId)} title={rec?.prompt}>
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
    </button>
  );
}

const TOOL_LABEL: Record<string, string> = {
  generate_image: 'Generating',
  edit_image: 'Editing',
  upscale_image: 'Upscaling',
  view_image: 'Looking at image',
  generate_batch: 'Generating batch',
  update_settings: 'Changing settings',
  list_models: 'Looking for models',
  request_model_change: 'Asking to switch model',
};

/** How a pose reference was applied to these images (ControlNet, reference image, text). */
function PoseNote({ imageIds }: { imageIds: string[] }) {
  const via = useLiveQuery(async () => {
    const recs = await db.images.bulkGet(imageIds);
    return [...new Set(recs.map((r) => r?.params?.poseVia).filter(Boolean) as string[])];
  }, [imageIds.join()]);
  if (!via?.length) return null;
  return <div className="mt-1 text-[11px] text-muted">Pose applied via {via.join(' / ')}</div>;
}

function MessageViewInner({ message: m, project, streamingText, streamingThinking }: { message: Message; project: Project; streamingText?: string; streamingThinking?: string }) {
  if (m.compact) return <CompactNote message={m} />;
  if (m.role === 'user') {
    const images = m.parts.filter((p) => p.type === 'image');
    const text = m.parts.filter((p) => p.type === 'text').map((p) => (p as any).text).join('\n');
    return (
      <div className="flex flex-col items-end gap-1.5">
        {!!images.length && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {images.map((p) => (
              <Thumb key={(p as any).imageId} imageId={(p as any).imageId} projectId={project.id} size="sm" />
            ))}
          </div>
        )}
        {m.midRun && <span className="text-[11px] text-muted">Added while working</span>}
        {m.references && !!images.length && <span className="text-[11px] text-muted">Character reference</span>}
        {m.pose && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-muted">Pose reference</span>
            <Thumb imageId={m.pose} projectId={project.id} size="sm" />
          </div>
        )}
        {text && <div className="max-w-[88%] rounded-2xl rounded-br-md bg-accent/90 px-3 py-2 text-sm whitespace-pre-wrap text-white">{text}</div>}
      </div>
    );
  }

  if (m.role === 'tool') {
    return (
      <div className="space-y-2">
        {m.toolResults?.map((r) => (
          <div key={r.callId}>
            {r.isError && (
              <div className="flex items-start gap-1.5 text-xs text-red-400">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {r.content}
              </div>
            )}
            {!!r.imageIds?.length && r.name !== 'view_image' && (
              <div className="flex flex-wrap gap-1.5">
                {r.imageIds.map((id) => (
                  <Thumb key={id} imageId={id} projectId={project.id} />
                ))}
              </div>
            )}
            {!!r.imageIds?.length && r.name !== 'view_image' && <PoseNote imageIds={r.imageIds} />}
          </div>
        ))}
      </div>
    );
  }

  // assistant
  const text = streamingText ?? m.parts.filter((p) => p.type === 'text').map((p) => (p as any).text).join('\n');
  const images = m.parts.filter((p) => p.type === 'image');
  const thinking = streamingThinking ?? m.thinking;
  return (
    <div className="space-y-1.5">
      {thinking && <Thoughts text={thinking} live={streamingText === ''} />}
      {text ? (
        <Markdown text={text} onImageRef={(id) => useUI.getState().setViewing(project.id, id)} />
      ) : streamingText !== undefined && !thinking ? (
        <div className="flex items-center gap-2 text-xs text-muted">
          <Spinner size={12} /> Thinking…
        </div>
      ) : null}
      {!!images.length && (
        <div className="flex flex-wrap gap-1.5">
          {images.map((p) => (
            <Thumb key={(p as any).imageId} imageId={(p as any).imageId} projectId={project.id} />
          ))}
        </div>
      )}
      {m.toolCalls?.map((c) => (
        <ToolCallChip key={c.id} name={c.name} args={c.args} messageId={m.id} callId={c.id} projectId={project.id} />
      ))}
      {m.error && <ErrorNote error={m.error} at={m.createdAt} />}
    </div>
  );
}

/** Where the chat was compacted: the summary the assistant reads instead of the older messages. */
function CompactNote({ message: m }: { message: Message }) {
  const c = m.compact!;
  const short = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`);
  return (
    <details className="group text-xs text-muted">
      <summary className="flex cursor-pointer list-none items-center gap-2 hover:text-zinc-200">
        <span className="h-px flex-1 bg-line" />
        <ChevronRight size={12} className="transition group-open:rotate-90" />
        Chat compacted{c.before !== undefined && c.after !== undefined && c.after < c.before ? ` · ${short(c.before)} → ${short(c.after)} tokens` : ''}
        <span className="h-px flex-1 bg-line" />
      </summary>
      <div className="mt-2 rounded-lg border border-line bg-panel2 px-3 py-2 leading-relaxed text-zinc-300">
        <div className="mb-1 text-muted">The assistant reads this summary instead of the {c.count} oldest messages:</div>
        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap">{m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}
          {c.images && `\n\n${c.images}`}
        </div>
      </div>
    </details>
  );
}

/** A failed step: what went wrong, what to try, and the technical details folded away. */
function ErrorNote({ error, at }: { error: string; at: number }) {
  const cut = error.indexOf(DETAILS_SEP);
  const [what, ...tips] = (cut < 0 ? error : error.slice(0, cut)).split('\n\n');
  const details = cut < 0 ? '' : error.slice(cut + DETAILS_SEP.length);
  return (
    <div className="flex items-start gap-1.5 rounded-lg bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300">
      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
      <div className="min-w-0 space-y-1 break-words">
        <div className="whitespace-pre-wrap">{what}</div>
        {tips.map((t, i) => (
          <div key={i} className="whitespace-pre-wrap text-red-200/80">
            {t}
          </div>
        ))}
        {details && (
          <details className="text-[11px] text-red-200/60">
            <summary className="w-fit cursor-pointer list-none hover:text-red-200">Details</summary>
            <div className="mt-0.5 font-mono break-all select-text">
              {details} · request started {new Date(at).toLocaleString()}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

/** The model's reasoning: collapsed until clicked. */
function Thoughts({ text, live }: { text: string; live: boolean }) {
  return (
    <details className="text-xs text-muted">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 hover:text-zinc-200">
        {live ? <Spinner size={11} /> : <Brain size={12} />} {live ? 'Thinking…' : 'Thinking'}
      </summary>
      <div className="mt-1 max-h-64 overflow-y-auto border-l-2 border-line pl-2.5 text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-400">{text}</div>
    </details>
  );
}

function ToolCallChip({ name, args, callId, projectId }: { name: string; args: any; messageId: string; callId: string; projectId: string }) {
  // a call is "running" until a tool message with its result exists
  const done = useLiveQuery(
    async () => {
      const msgs = await db.messages.where('projectId').equals(projectId).filter((x) => x.role === 'tool').toArray();
      return msgs.some((x) => x.toolResults?.some((r) => r.callId === callId));
    },
    [callId, projectId],
    false,
  );
  const busy = useUI((s) => !!s.busy[projectId]);
  const approval = useUI((s) => s.approvals[callId]);
  if (approval) {
    return (
      <div className="rounded-lg border border-accent/60 bg-accent/10 p-3 text-sm">
        <div className="mb-1 font-medium text-zinc-100">{approval.title}</div>
        {approval.detail && <div className="mb-2 text-xs whitespace-pre-wrap text-zinc-300">{approval.detail}</div>}
        <div className="flex gap-2">
          <button className="btn-primary py-1" onClick={() => useUI.getState().answer(callId, true)}>
            Allow
          </button>
          <button className="btn py-1" onClick={() => useUI.getState().answer(callId, false)}>
            Decline
          </button>
        </div>
      </div>
    );
  }
  return (
    <details className="group rounded-lg border border-line bg-panel2 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-zinc-300">
        {!done && busy ? <Spinner size={11} /> : <Wrench size={12} className="text-muted" />}
        <span className="font-medium">{TOOL_LABEL[name] ?? name}</span>
        {args?.prompt && <span className="truncate text-muted">— {args.prompt}</span>}
      </summary>
      <pre className="overflow-x-auto border-t border-line px-2.5 py-2 text-[11px] whitespace-pre-wrap text-zinc-400">{JSON.stringify(args, null, 2)}</pre>
    </details>
  );
}

export const MessageView = memo(MessageViewInner);
