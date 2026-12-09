import type { Connection } from '../../db/schema';
import { asset } from '../../lib/base';
import { apiFetch, apiJson, sleep, trimUrl, via } from '../../lib/http';
import { uid } from '../../lib/id';
import { isOwnHost } from '../../lib/ownHost';
import { imageSize, toPng } from '../../lib/image';
import type { BackendCapabilities, GenContext, GenImage, GenParams, ImageBackend, Img2ImgParams, UpscaleOptions } from './types';
import { bypassLoras, fillWorkflow, IMG2IMG, INPAINT, TXT2IMG, UPSCALE_MODEL, UPSCALE_SIMPLE, usesLora, type Workflow } from './comfyWorkflows';

/** Model list entry for custom workflows that have the model written into their JSON. */
const WORKFLOW_MODEL = '(model set in workflow)';

const COMFY_CAPS: BackendCapabilities = {
  img2img: true,
  inpaint: true,
  upscale: true,
  interrogate: false,
  negative: true,
  steps: true,
  samplers: true,
  seed: true,
  denoise: true,
  promptStyle: 'tags',
};

/**
 * ComfyUI via its HTTP API. Uses built-in default workflows (checkpoint + KSampler)
 * unless the connection has custom API-format workflows in extra.workflows.{txt2img,img2img,inpaint,upscale}.
 */
export class ComfyBackend implements ImageBackend {
  private clientId = uid(12);
  constructor(private conn: Connection) {}

  get capabilities(): BackendCapabilities {
    return { ...COMFY_CAPS, lora: (['txt2img', 'img2img', 'inpaint'] as const).some((k) => usesLora(this.custom(k))) };
  }

  private get base() {
    return trimUrl(this.conn.baseUrl || 'http://127.0.0.1:8188');
  }
  private u(path: string) {
    return via(this.conn, this.base + path);
  }
  /** Progress socket. With the proxy on, a local copy relays it too (server/wsRelay.ts); hosted copies have no relay. */
  private wsUrl() {
    const direct = this.base.replace(/^http/, 'ws') + `/ws?clientId=${this.clientId}`;
    if (!this.conn.useProxy || !isOwnHost()) return direct;
    return `${location.origin.replace(/^http/, 'ws')}${asset('api/proxy-ws')}?url=${encodeURIComponent(direct)}`;
  }
  private headers(json = true): Record<string, string> {
    const h: Record<string, string> = json ? { 'Content-Type': 'application/json' } : {};
    if (this.conn.apiKey) h.Authorization = `Bearer ${this.conn.apiKey}`;
    return h;
  }

  private workflow(kind: 'txt2img' | 'img2img' | 'inpaint' | 'upscale', withModel = !!this.conn.extra?.upscaleModel): Workflow {
    const custom = this.conn.extra?.workflows?.[kind];
    if (custom) {
      try {
        return typeof custom === 'string' ? JSON.parse(custom) : custom;
      } catch {
        throw new Error(`Custom ComfyUI ${kind} workflow is not valid JSON`);
      }
    }
    if (kind === 'txt2img') return TXT2IMG;
    if (kind === 'img2img') return IMG2IMG;
    if (kind === 'inpaint') return INPAINT;
    return withModel ? UPSCALE_MODEL : UPSCALE_SIMPLE;
  }

  private async objectInfo(node: string): Promise<any> {
    const j = await apiJson<any>(this.u(`/object_info/${node}`), { headers: this.headers(false) });
    return j[node]?.input?.required ?? {};
  }

  private custom(kind: 'txt2img' | 'img2img' | 'inpaint') {
    return this.conn.extra?.workflows?.[kind];
  }

  /** Checkpoints, plus "model set in workflow" when the connection has its own workflows (which may load the model themselves). */
  async listModels(): Promise<string[]> {
    const req = await this.objectInfo('CheckpointLoaderSimple');
    const checkpoints: string[] = req.ckpt_name?.[0] ?? [];
    return this.custom('txt2img') || this.custom('img2img') || this.custom('inpaint') ? [WORKFLOW_MODEL, ...checkpoints] : checkpoints;
  }

  /** "Model set in workflow" only works with a custom workflow that names its model itself. */
  private modelWorkflow(kind: 'txt2img' | 'img2img' | 'inpaint', model: string): Workflow {
    const wf = this.workflow(kind);
    if (model === WORKFLOW_MODEL && (!this.custom(kind) || JSON.stringify(wf).includes('{{model}}'))) {
      throw new Error(`"${WORKFLOW_MODEL}" needs a custom ${kind} workflow with the model name written in it (connection's advanced settings). Otherwise pick a checkpoint.`);
    }
    return wf;
  }

  async listSamplers(): Promise<string[]> {
    const req = await this.objectInfo('KSampler');
    return req.sampler_name?.[0] ?? [];
  }

  async listLoras(): Promise<string[]> {
    const req = await this.objectInfo('LoraLoader');
    return req.lora_name?.[0] ?? [];
  }

  /**
   * Fills {{lora}} / {{loraStrength}}. With no LoRA picked the strength is 0, and the loader still gets an installed
   * file so ComfyUI accepts the workflow; with no LoRA files at all, the loader is taken out of the workflow.
   */
  private async withLora(wf: Workflow, p: GenParams, vars: Record<string, any>): Promise<Workflow> {
    if (!usesLora(wf)) return wf;
    vars.loraStrength = vars.lora_strength = p.lora ? (p.loraStrength ?? 1) : 0;
    vars.lora = p.lora || (await this.listLoras().catch(() => []))[0] || '';
    return vars.lora ? wf : bypassLoras(wf);
  }

  private async upload(blob: Blob, name: string): Promise<string> {
    const fd = new FormData();
    fd.append('image', blob, name);
    fd.append('overwrite', 'true');
    fd.append('type', 'input');
    const j = await apiJson<{ name: string; subfolder?: string }>(this.u(`/upload/image`), {
      method: 'POST',
      headers: this.headers(false),
      body: fd,
    });
    return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
  }

  private async vars(p: GenParams) {
    let model = p.model || this.conn.imageModels?.[0];
    if (!model) {
      const models = await this.listModels();
      if (!models.length) throw new Error('ComfyUI has no checkpoints installed (models/checkpoints).');
      model = models[0];
    }
    const seed = p.seed !== undefined && p.seed >= 0 ? p.seed : Math.floor(Math.random() * 2 ** 32);
    return {
      seed,
      vars: {
        prompt: p.prompt,
        negative: p.negative ?? '',
        seed,
        width: Math.round(p.width / 8) * 8,
        height: Math.round(p.height / 8) * 8,
        steps: p.steps ?? 25,
        cfg: p.cfg ?? 6,
        sampler: p.sampler || this.conn.extra?.sampler || 'euler',
        scheduler: this.conn.extra?.scheduler || 'normal',
        model,
        count: Math.min(p.count ?? 1, 8),
      } as Record<string, any>,
    };
  }

  private async execute(wf: Workflow, ctx?: GenContext): Promise<Blob[]> {
    // optional websocket for progress
    let ws: WebSocket | undefined;
    try {
      ws = new WebSocket(this.wsUrl());
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        try {
          const m = JSON.parse(ev.data);
          if (m.type === 'progress') ctx?.onProgress?.(m.data.value / m.data.max);
        } catch {
          /* ignore */
        }
      };
    } catch {
      ws = undefined;
    }
    try {
      const r = await apiJson<{ prompt_id: string; node_errors?: any }>(this.u(`/prompt`), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ prompt: wf, client_id: this.clientId }),
        signal: ctx?.signal,
      });
      const id = r.prompt_id;
      // cancel only this job: drop it from the queue, or stop it if it is the one running (a bare /interrupt stops whatever runs)
      const onAbort = () => void this.cancel(id);
      ctx?.signal?.addEventListener('abort', onAbort);
      try {
        let polls = 0;
        while (true) {
          if (ctx?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          await sleep(1000);
          let entry = await this.historyEntry(id);
          if (!entry) {
            // not finished yet: fine while it waits or runs in ComfyUI's queue, but a restart, a crash or a cleared queue
            // drops the job without a trace, and waiting for it would never end
            if (++polls % 5 || (await this.queueState(id))) continue;
            entry = await this.historyEntry(id); // it may have finished between the two requests
            if (!entry)
              throw new Error(
                'ComfyUI lost this job: it is neither in its queue nor in its history. ComfyUI probably restarted or crashed (often out of GPU memory, e.g. while another app uses the GPU), or its queue was cleared. Generate again; if it repeats, check the ComfyUI console.',
              );
          }
          if (entry.status?.status_str === 'error') {
            const msg = entry.status.messages?.find((m: any) => m[0] === 'execution_error')?.[1];
            throw new Error(`ComfyUI error: ${msg?.exception_message ?? 'execution failed'}`);
          }
          if (!entry.status?.completed && entry.status) continue;
          const images: { filename: string; subfolder: string; type: string }[] = Object.values<any>(entry.outputs ?? {}).flatMap((out) => out.images ?? []);
          // saved images first; a workflow ending in PreviewImage only has "temp" ones
          let files = images.filter((img) => img.type === 'output');
          if (!files.length) files = images.filter((img) => img.type === 'temp');
          if (!files.length) {
            throw new Error('ComfyUI finished but returned no image. End the workflow with a SaveImage node (SaveImageWebsocket and some custom save nodes do not list their images in /history).');
          }
          const blobs: Blob[] = [];
          for (const f of files) {
            const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder, type: f.type });
            const res = await apiFetch(this.u(`/view?${q}`), { headers: this.headers(false) });
            blobs.push(await res.blob());
          }
          return blobs;
        }
      } finally {
        ctx?.signal?.removeEventListener('abort', onAbort);
      }
    } finally {
      ws?.close();
    }
  }

  private async historyEntry(id: string): Promise<any> {
    return (await apiJson<any>(this.u(`/history/${id}`), { headers: this.headers(false) }))[id];
  }

  /** Where a job is in ComfyUI's queue: running, pending, or undefined when it is not there. */
  private async queueState(id: string): Promise<'running' | 'pending' | undefined> {
    const q = await apiJson<{ queue_running?: any[][]; queue_pending?: any[][] }>(this.u(`/queue`), { headers: this.headers(false) });
    if (q.queue_running?.some((j) => j[1] === id)) return 'running';
    if (q.queue_pending?.some((j) => j[1] === id)) return 'pending';
    return undefined;
  }

  /** Stops one job: removes it from the queue while it waits, interrupts it while it runs. */
  private async cancel(id: string): Promise<void> {
    try {
      const state = await this.queueState(id);
      if (state === 'pending') await apiFetch(this.u(`/queue`), { method: 'POST', headers: this.headers(), body: JSON.stringify({ delete: [id] }) });
      // newer ComfyUI interrupts only this prompt; older versions ignore the body and stop the running one, which is this one
      else if (state === 'running') await apiFetch(this.u(`/interrupt`), { method: 'POST', headers: this.headers(), body: JSON.stringify({ prompt_id: id }) });
    } catch {
      /* best effort: the wait loop ends on the abort either way */
    }
  }

  async txt2img(p: GenParams, ctx?: GenContext): Promise<GenImage[]> {
    const { seed, vars } = await this.vars(p);
    const wf = await this.withLora(this.modelWorkflow('txt2img', vars.model), p, vars);
    const blobs = await this.execute(fillWorkflow(wf, vars), ctx);
    return blobs.map((blob, i) => ({ blob, seed: seed + i }));
  }

  async img2img(p: Img2ImgParams, ctx?: GenContext): Promise<GenImage[]> {
    const { seed, vars } = await this.vars(p);
    const size = await imageSize(p.image);
    vars.image = await this.upload(await toPng(p.image), `studio-${uid()}.png`);
    vars.denoise = p.denoise;
    vars.width = size.width;
    vars.height = size.height;
    let kind: 'img2img' | 'inpaint' = 'img2img';
    if (p.mask) {
      vars.mask = await this.upload(await toPng(p.mask, size.width, size.height), `studio-mask-${uid()}.png`);
      kind = 'inpaint';
    }
    const wf = await this.withLora(this.modelWorkflow(kind, vars.model), p, vars);
    const blobs = await this.execute(fillWorkflow(wf, vars), ctx);
    return blobs.map((blob, i) => ({ blob, seed: seed + i }));
  }

  async listUpscalers(): Promise<string[]> {
    const req = await this.objectInfo('UpscaleModelLoader');
    return ['(lanczos, no model)', ...(req.model_name?.[0] ?? [])];
  }

  async upscale(image: Blob, scale: number, ctx?: GenContext, opts?: UpscaleOptions): Promise<GenImage> {
    const upscaleModel = opts?.model && !opts.model.startsWith('(') ? opts.model : opts?.model ? '' : this.conn.extra?.upscaleModel ?? '';
    const name = await this.upload(await toPng(image), `studio-${uid()}.png`);
    const blobs = await this.execute(
      fillWorkflow(this.workflow('upscale', !!upscaleModel), { image: name, scale, upscaleModel }),
      ctx,
    );
    if (!blobs[0]) throw new Error('ComfyUI returned no image');
    return { blob: blobs[0] };
  }
}
