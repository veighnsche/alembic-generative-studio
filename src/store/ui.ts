import { create } from 'zustand';
import { uid } from '../lib/id';

export interface Job {
  id: string;
  projectId: string;
  label: string;
  count: number;
  progress: number;
  preview?: string;
  abort: AbortController;
}

export interface Toast {
  id: string;
  kind: 'error' | 'info' | 'success';
  text: string;
}

/** A question the assistant asked that only the user can answer with a click (e.g. switching models). */
export interface Approval {
  /** tool call id the card belongs to */
  callId: string;
  projectId: string;
  title: string;
  detail?: string;
  resolve: (ok: boolean) => void;
}

/** A message sent while a run is going: it waits here until the run can take it. */
export interface QueuedMessage {
  id: string;
  mode: 'agent' | 'direct';
  text: string;
  imageIds: string[];
  /** the attached images are character references */
  references?: boolean;
  /** pose reference (image id) */
  pose?: string;
  /** direct mode: one prompt per line */
  batch?: boolean;
}

/** The assistant can take the next queued message into the run that is going (direct prompts wait for its end). */
export const steering = (projectId: string) => useUI.getState().queued[projectId]?.[0]?.mode === 'agent';

interface UIState {
  /** messages waiting for the current run, per project, oldest first */
  queued: Record<string, QueuedMessage[] | undefined>;
  enqueue(projectId: string, m: Omit<QueuedMessage, 'id'>): void;
  unqueue(projectId: string, id: string): void;
  /** removes and returns the first n messages */
  takeQueued(projectId: string, n: number): QueuedMessage[];
  approvals: Record<string, Approval>;
  ask(a: Omit<Approval, 'resolve'>, signal?: AbortSignal): Promise<boolean>;
  answer(callId: string, ok: boolean): void;
  jobs: Job[];
  toasts: Toast[];
  /** image open in the viewer, per project */
  viewing: Record<string, string | undefined>;
  /** the detail view moves on to every newly generated image */
  autoShow: boolean;
  toggleAutoShow(): void;
  /** composer attachments (image ids), per project */
  attachments: Record<string, string[]>;
  /** active pose reference (pose image id), per project: applied to every new image until removed */
  poses: Record<string, string | undefined>;
  setPose(projectId: string, imageId?: string): void;
  /** composer prefill text, per project */
  composerPrefill: Record<string, string | undefined>;
  /** streaming assistant text, keyed by message id */
  streaming: Record<string, string>;
  /** streaming reasoning, keyed by message id */
  thinking: Record<string, string>;
  /** project ids whose chat is being compacted right now */
  compacting: Record<string, boolean | undefined>;
  setCompacting(projectId: string, on: boolean): void;
  /** project ids with an agent run in progress */
  busy: Record<string, AbortController | undefined>;

  addJob(j: Omit<Job, 'id' | 'progress' | 'abort'>): Job;
  updateJob(id: string, patch: Partial<Job>): void;
  removeJob(id: string): void;
  toast(text: string, kind?: Toast['kind']): void;
  dismissToast(id: string): void;
  setViewing(projectId: string, imageId?: string): void;
  attach(projectId: string, imageId: string): void;
  detach(projectId: string, imageId: string): void;
  clearAttachments(projectId: string): void;
  prefill(projectId: string, text?: string): void;
  setStreaming(msgId: string, text?: string): void;
  setThinking(msgId: string, text?: string): void;
  setBusy(projectId: string, ctrl?: AbortController): void;
}

export const useUI = create<UIState>((set, get) => ({
  queued: {},
  enqueue(projectId, m) {
    set((s) => ({ queued: { ...s.queued, [projectId]: [...(s.queued[projectId] ?? []), { ...m, id: uid() }] } }));
  },
  unqueue(projectId, id) {
    set((s) => ({ queued: { ...s.queued, [projectId]: s.queued[projectId]?.filter((m) => m.id !== id) } }));
  },
  takeQueued(projectId, n) {
    const all = get().queued[projectId] ?? [];
    if (all.length) set((s) => ({ queued: { ...s.queued, [projectId]: all.slice(n) } }));
    return all.slice(0, n);
  },
  approvals: {},
  ask(a, signal) {
    return new Promise<boolean>((resolve, reject) => {
      const done = (ok: boolean) => {
        set((s) => {
          const next = { ...s.approvals };
          delete next[a.callId];
          return { approvals: next };
        });
        resolve(ok);
      };
      signal?.addEventListener('abort', () => {
        get().answer(a.callId, false);
        reject(new DOMException('Aborted', 'AbortError'));
      });
      set((s) => ({ approvals: { ...s.approvals, [a.callId]: { ...a, resolve: done } } }));
    });
  },
  answer(callId, ok) {
    get().approvals[callId]?.resolve(ok);
  },
  jobs: [],
  toasts: [],
  autoShow: localStorage.getItem('autoShow') === '1',
  toggleAutoShow() {
    set((s) => {
      localStorage.setItem('autoShow', s.autoShow ? '0' : '1');
      return { autoShow: !s.autoShow };
    });
  },
  viewing: {},
  attachments: {},
  poses: {},
  setPose(projectId, imageId) {
    set((s) => ({ poses: { ...s.poses, [projectId]: imageId } }));
  },
  composerPrefill: {},
  streaming: {},
  thinking: {},
  busy: {},
  compacting: {},
  setCompacting(projectId, on) {
    set((s) => ({ compacting: { ...s.compacting, [projectId]: on || undefined } }));
  },

  addJob(j) {
    const job: Job = { ...j, id: uid(), progress: 0, abort: new AbortController() };
    set((s) => ({ jobs: [...s.jobs, job] }));
    return job;
  },
  updateJob(id, patch) {
    set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }));
  },
  removeJob(id) {
    set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }));
  },
  toast(text, kind = 'error') {
    const t = { id: uid(), text, kind };
    set((s) => ({ toasts: [...s.toasts, t] }));
    setTimeout(() => get().dismissToast(t.id), kind === 'error' ? 9000 : 3500);
  },
  dismissToast(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  setViewing(projectId, imageId) {
    set((s) => ({ viewing: { ...s.viewing, [projectId]: imageId } }));
  },
  attach(projectId, imageId) {
    set((s) => {
      const cur = s.attachments[projectId] ?? [];
      return cur.includes(imageId) ? s : { attachments: { ...s.attachments, [projectId]: [...cur, imageId] } };
    });
  },
  detach(projectId, imageId) {
    set((s) => ({ attachments: { ...s.attachments, [projectId]: (s.attachments[projectId] ?? []).filter((x) => x !== imageId) } }));
  },
  clearAttachments(projectId) {
    set((s) => ({ attachments: { ...s.attachments, [projectId]: [] } }));
  },
  prefill(projectId, text) {
    set((s) => ({ composerPrefill: { ...s.composerPrefill, [projectId]: text } }));
  },
  setThinking(msgId, text) {
    set((s) => {
      const next = { ...s.thinking };
      if (text === undefined) delete next[msgId];
      else next[msgId] = text;
      return { thinking: next };
    });
  },
  setStreaming(msgId, text) {
    set((s) => {
      const next = { ...s.streaming };
      if (text === undefined) delete next[msgId];
      else next[msgId] = text;
      return { streaming: next };
    });
  },
  setBusy(projectId, ctrl) {
    set((s) => ({ busy: { ...s.busy, [projectId]: ctrl } }));
  },
}));
