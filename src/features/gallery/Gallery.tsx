import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, CheckSquare, Download, Heart, ImagePlus, MessageSquarePlus, Send, Trash2, Upload, X } from 'lucide-react';
import { approveImage } from '../../agent/verify';
import { pickForDramatis, useDramatis } from '../../lib/dramatis';
import { db, type ImageRecord, type Project } from '../../db/schema';
import { deleteImage, deleteImages, saveImage } from '../../db/repo';
import { Spinner, useBlobUrl } from '../../components/common';
import { downloadBlob, extFromType } from '../../lib/image';
import { errMsg } from '../../lib/http';
import { useUI, type Job } from '../../store/ui';
import { askConfirm } from '../../components/ConfirmDialog';
import { justify } from '../../lib/justify';

export function Gallery({ project }: { project: Project }) {
  const [filter, setFilter] = useState<'all' | 'fav' | 'gen' | 'upload'>('all');
  const [size, setSize] = useState(240);
  const images = useLiveQuery(
    () =>
      db.images
        .where('[projectId+createdAt]')
        .between([project.id, 0], [project.id, Infinity])
        .reverse()
        .filter((i) => (filter === 'fav' ? !!i.favorite : filter === 'upload' ? i.op === 'upload' : filter === 'gen' ? i.op !== 'upload' : true))
        .toArray(),
    [project.id, filter],
  );
  const allJobs = useUI((s) => s.jobs);
  const jobs = useMemo(() => allJobs.filter((j) => j.projectId === project.id), [allJobs, project.id]);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useUI((s) => s.toast);
  // the grid's width, for laying out the rows
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!grid) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(grid);
    return () => ro.disconnect();
  }, [grid]);
  const boxes = useMemo(() => {
    // a running job has no size yet: it gets the project's ratio
    const ratio = (w: number, h: number) => (w > 0 && h > 0 ? w / h : 1);
    const ratios = [...jobs.map(() => ratio(project.defaults.width, project.defaults.height)), ...(images ?? []).map((i) => ratio(i.width, i.height))];
    return justify(ratios, width, Math.min(size, width / 2));
  }, [jobs, images, width, size, project.defaults.width, project.defaults.height]);
  const [dropping, setDropping] = useState(false);
  // bulk selection: tap images to mark them, then delete them together
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const toggle = useCallback((id: string) => setSelected((s) => {
    if (!s) return s;
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  }), []);
  const deleteSelected = async () => {
    const ids = [...(selected ?? [])].filter((id) => images?.some((i) => i.id === id));
    if (!ids.length) return;
    if (!(await askConfirm(`Delete ${ids.length} image${ids.length === 1 ? '' : 's'} from the gallery? This cannot be undone.`))) return;
    await deleteImages(ids);
    setSelected(null);
    toast(`Deleted ${ids.length} image${ids.length === 1 ? '' : 's'}`, 'success');
  };

  /** every image of the project, whatever the filter shows */
  const clearGallery = async () => {
    const ids = await db.images.where('projectId').equals(project.id).primaryKeys();
    if (!ids.length) return;
    if (!(await askConfirm(`Delete all ${ids.length} image${ids.length === 1 ? '' : 's'} in this project, including favourites and uploads? Copies in your output folder are deleted too. The chat stays. This cannot be undone.`, 'Clear gallery'))) return;
    await deleteImages(ids);
  };

  const upload = async (files: Iterable<File>) => {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      try {
        await saveImage(project.id, f, { op: 'upload', prompt: f.name });
      } catch (e) {
        toast(errMsg(e));
      }
    }
  };

  return (
    <div
      className={`flex h-full min-h-0 flex-col ${dropping ? 'ring-2 ring-accent ring-inset' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        void upload(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="hidden text-xs font-medium tracking-wide text-muted uppercase sm:inline">Images</span>
        <span className="hidden text-xs text-zinc-600 sm:inline">{images?.length ?? 0}</span>
        <div className="flex sm:ml-3 rounded-lg border border-line p-0.5 text-xs">
          {(
            [
              ['all', 'All'],
              ['gen', 'Generated'],
              ['upload', 'Uploads'],
              ['fav', 'Favourites'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={`rounded-md px-2 py-0.5 ${filter === k ? 'bg-zinc-700 text-white' : 'text-muted hover:text-white'}`} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <input type="range" min={120} max={480} value={size} onChange={(e) => setSize(+e.target.value)} className="hidden w-24 accent-violet-500 sm:block" title="Thumbnail size" />
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => (upload(e.target.files ?? []), (e.target.value = ''))} />
        {selected ? (
          <>
            <span className="text-xs text-muted">{selected.size} selected</span>
            <button className="btn" onClick={() => setSelected(selected.size === (images?.length ?? 0) ? new Set() : new Set(images?.map((i) => i.id)))}>
              {selected.size === (images?.length ?? 0) && selected.size > 0 ? 'None' : 'All'}
            </button>
            <button className="btn text-red-400" disabled={!selected.size} onClick={() => void deleteSelected()}>
              <Trash2 size={14} /> <span className="hidden sm:inline">Delete</span>
            </button>
            <button className="btn" onClick={() => setSelected(null)} title="Stop selecting">
              <X size={14} />
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => setSelected(new Set())} disabled={!images?.length} title="Select several images to delete them together">
              <CheckSquare size={14} /> <span className="hidden sm:inline">Select</span>
            </button>
            <button className="btn" onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> <span className="hidden sm:inline">Upload</span>
            </button>
            <button className="btn-ghost text-red-400" onClick={() => void clearGallery()} disabled={!images?.length} title="Clear gallery: delete all images of this project">
              <Trash2 size={14} /> <span className="hidden sm:inline">Clear</span>
            </button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-gutter:stable]">
        {images && images.length === 0 && jobs.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center text-muted">
            <ImagePlus size={40} className="mb-3 text-zinc-700" />
            <p className="text-sm">Generated images appear here.</p>
            <p className="text-xs text-zinc-600">Drop images here to upload references.</p>
          </div>
        )}
        <div ref={setGrid} className="flex flex-wrap gap-2">
          {jobs.map((j, i) => (
            <JobTile key={j.id} job={j} width={boxes[i]?.width} height={boxes[i]?.height} />
          ))}
          {images?.map((img, i) => (
            <Tile key={img.id} img={img} width={boxes[jobs.length + i]?.width} height={boxes[jobs.length + i]?.height} selecting={!!selected} picked={!!selected?.has(img.id)} onPick={toggle} />
          ))}
        </div>
      </div>
    </div>
  );
}

function JobTile({ job, width, height }: { job: Job; width?: number; height?: number }) {
  return (
    <div style={{ width, height }} className="relative flex flex-col items-center justify-center overflow-hidden rounded-lg border border-accent/40 bg-panel2">
      {job.preview && <img src={job.preview} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />}
      <div className="relative flex flex-col items-center gap-2 px-3 text-center">
        <Spinner size={20} />
        <div className="line-clamp-2 text-xs text-zinc-300">{job.label}</div>
        <div className="text-[11px] text-muted">
          {job.count > 1 ? `${job.count} images · ` : ''}
          {Math.round(job.progress * 100)}%
        </div>
      </div>
      <div className="absolute right-0 bottom-0 left-0 h-1 bg-zinc-800">
        <div className="h-full bg-accent transition-all" style={{ width: `${Math.max(3, job.progress * 100)}%` }} />
      </div>
      <button className="absolute top-1.5 right-1.5 rounded bg-black/50 p-1 text-zinc-300 hover:text-white" onClick={() => job.abort.abort()} title="Cancel">
        <X size={12} />
      </button>
    </div>
  );
}

const Tile = memo(function Tile({ img, width, height, selecting, picked, onPick }: { img: ImageRecord; width?: number; height?: number; selecting: boolean; picked: boolean; onPick: (id: string) => void }) {
  // the stored thumbnail is 384px on its long side: bigger tiles show the original (not for animations, which would play)
  const large = Math.max(width ?? 0, height ?? 0) * window.devicePixelRatio > 384 && !img.params?.animated;
  const url = useBlobUrl(large ? img.blob : img.thumb);
  const { setViewing, attach, toast } = useUI.getState();
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const dramatis = useDramatis((s) => s.session);
  return (
    <div
      style={{ width, height }}
      className={`group checker relative cursor-pointer overflow-hidden rounded-lg border ${picked ? 'border-accent ring-2 ring-accent' : 'border-line hover:border-accent'}`}
      onClick={() => (selecting ? onPick(img.id) : setViewing(img.projectId, img.id))}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('application/x-studio-image', img.id)}
    >
      {url && <img src={url} alt={img.prompt ?? ''} className="h-full w-full object-cover" loading="lazy" draggable={false} />}
      {selecting && (
        <span className={`absolute top-1.5 right-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full border-2 ${picked ? 'border-accent bg-accent text-white' : 'border-white/80 bg-black/40'}`}>
          {picked && <Check size={12} />}
        </span>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent touch-show opacity-0 transition group-hover:opacity-100" />
      {img.op !== 'txt2img' && (
        <span className="absolute top-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-zinc-300">{img.op}</span>
      )}
      {img.favorite ? <Heart size={14} className="absolute top-1.5 right-1.5 fill-pink-500 text-pink-500" /> : null}
      {img.params?.check === 'fail' && (
        <span className="absolute bottom-1.5 left-1.5 rounded bg-red-900/80 px-1.5 py-0.5 text-[10px] text-red-100 group-hover:hidden" title={img.params.checkNote}>
          ✗ failed check
        </span>
      )}
      {img.params?.check === 'pass' && (
        <span className="absolute bottom-1.5 left-1.5 rounded bg-emerald-900/70 px-1 py-0.5 text-[10px] text-emerald-100 group-hover:hidden" title="Passed the AI check">
          ✓
        </span>
      )}
      {img.params?.check === 'approved' && (
        <span className="absolute bottom-1.5 left-1.5 rounded bg-sky-900/80 px-1.5 py-0.5 text-[10px] text-sky-100 group-hover:hidden" title={`Approved by you${img.params.checkNote ? ` (the check said: ${img.params.checkNote})` : ''}`}>
          ✓ approved
        </span>
      )}
      <div className={`absolute right-1.5 bottom-1.5 left-1.5 flex flex-wrap items-center justify-end gap-1 touch-show opacity-0 transition group-hover:opacity-100${selecting ? ' hidden' : ''}`}>
        <span className="min-w-0 flex-1 basis-16 truncate text-[11px] text-zinc-200">{img.prompt}</span>
        {dramatis && (
          <IconBtn title="Use in Dramatis" onClick={(e) => (stop(e), void pickForDramatis(img.blob))}>
            <Send size={13} />
          </IconBtn>
        )}
        {img.params?.check === 'fail' && (
          <IconBtn title={`Approve anyway${img.params.checkNote ? ` (the check said: ${img.params.checkNote})` : ''}`} onClick={(e) => (stop(e), void approveImage(img).then(() => toast('Approved', 'success')))}>
            <Check size={13} />
          </IconBtn>
        )}
        <IconBtn title="Use in chat" onClick={(e) => (stop(e), attach(img.projectId, img.id), toast('Attached to chat', 'info'))}>
          <MessageSquarePlus size={13} />
        </IconBtn>
        <IconBtn title="Favourite" onClick={(e) => (stop(e), db.images.update(img.id, { favorite: img.favorite ? 0 : 1 }))}>
          <Heart size={13} className={img.favorite ? 'fill-pink-500 text-pink-500' : ''} />
        </IconBtn>
        <IconBtn title="Download" onClick={(e) => (stop(e), downloadBlob(img.blob, `${img.id}.${extFromType(img.blob.type)}`))}>
          <Download size={13} />
        </IconBtn>
        <IconBtn title="Delete" onClick={(e) => (stop(e), void askConfirm('Delete this image?').then((ok) => { if (ok) void deleteImage(img.id); }))}>
          <Trash2 size={13} />
        </IconBtn>
      </div>
    </div>
  );
});

function IconBtn({ children, title, onClick }: { children: React.ReactNode; title: string; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button className="rounded-md bg-black/60 p-1 text-zinc-200 hover:bg-black/90 hover:text-white" title={title} onClick={onClick}>
      {children}
    </button>
  );
}
