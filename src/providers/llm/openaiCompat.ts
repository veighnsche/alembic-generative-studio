import type { Connection, ToolCall } from '../../db/schema';
import { ApiError, apiFetch, apiJson, readJson, trimUrl, via } from '../../lib/http';
import { blobToDataUrl, resizeBlob } from '../../lib/image';
import { extractModelList, isChatModel } from '../classify';
import { readSSE } from '../../lib/sse';
import { uid } from '../../lib/id';
import { parseLoose, splitThinking, textToolCalls } from './textToolCalls';
import { listedContext } from './context';
import type { ChatRequest, ChatResponse, LLMMessage, LLMProvider } from './types';
import { cutOff, emptyReply, reportedError } from './replyErrors';

/** connections whose server refuses stream_options */
const noUsage = new Set<string>();

/** OpenAI Chat Completions. Also works for Ollama (/v1), LM Studio, OpenRouter, vLLM, etc. */
export class OpenAICompatProvider implements LLMProvider {
  constructor(private conn: Connection) {}

  private get base() {
    let b = trimUrl(this.conn.baseUrl || 'https://api.openai.com/v1');
    // Ollama users often paste http://localhost:11434 — add /v1
    if (this.conn.preset === 'ollama' && !/\/v1$/.test(b)) b += '/v1';
    // the Sogni connection's base URL is the API root (the image workflows live beside /v1)
    if (this.conn.preset === 'sogni' && !/\/v1$/.test(b)) b += '/v1';
    return b;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.conn.apiKey) h.Authorization = `Bearer ${this.conn.apiKey}`;
    return h;
  }

  async listModels(): Promise<string[]> {
    return (await this.listModelsDetailed()).map((m) => m.id);
  }

  async listModelsDetailed(): Promise<{ id: string; context?: number }[]> {
    if (this.conn.preset === 'cloudflare') {
      // Workers AI has no /models on its OpenAI-compatible endpoint: use the account's model search
      const account = this.base.replace(/\/ai\/v1$/, '');
      const r = await apiJson<{ result?: { name: string; properties?: unknown }[] }>(
        via(this.conn, `${account}/ai/models/search?task=${encodeURIComponent('Text Generation')}&per_page=200`),
        { headers: this.headers() },
      );
      return (r.result ?? [])
        .filter((m) => m.name.startsWith('@cf/'))
        .map((m) => ({ id: m.name, context: listedContext(m) }))
        .sort((a, b) => (a.id < b.id ? -1 : 1));
    }
    // NanoGPT only adds the context size when asked for details
    const j = await apiJson(via(this.conn, `${this.base}/models${this.conn.preset === 'nanogpt' ? '?detailed=true' : ''}`), { headers: this.headers() });
    let list = extractModelList(j).filter((m) => isChatModel(m.id, m.meta));
    if (this.conn.preset === 'openai') list = list.filter((m) => /^(gpt|o\d|chatgpt)/.test(m.id));
    // Gemini's OpenAI endpoint returns "models/gemini-…" ids; both forms work, the short one reads better
    const byId = new Map(list.map((m) => [m.id.replace(/^models\//, ''), listedContext(m.meta)]));
    return [...byId].map(([id, context]) => ({ id, context })).sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  private toWire(messages: LLMMessage[], system?: string) {
    const out: any[] = [];
    if (system) out.push({ role: 'system', content: system });
    for (const m of messages) {
      if (m.role === 'user') {
        const onlyText = m.content.every((p) => p.type === 'text');
        out.push({
          role: 'user',
          content: onlyText
            ? m.content.map((p) => (p as any).text).join('\n')
            : m.content.map((p) =>
                p.type === 'text' ? { type: 'text', text: p.text } : { type: 'image_url', image_url: { url: p.dataUrl } },
              ),
        });
      } else if (m.role === 'assistant') {
        const msg: any = { role: 'assistant', content: m.content || (m.toolCalls?.length ? null : '') };
        if (m.toolCalls?.length) {
          msg.tool_calls = m.toolCalls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
          }));
        }
        out.push(msg);
      } else {
        const imgs: string[] = [];
        for (const r of m.results) {
          out.push({ role: 'tool', tool_call_id: r.callId, content: r.content });
          if (r.images) imgs.push(...r.images);
        }
        // Chat Completions tool messages are text-only: hand images back as a user turn.
        if (imgs.length) {
          out.push({
            role: 'user',
            content: [
              { type: 'text', text: '[Automatic message] These are the images produced by your tool call(s), in order.' },
              ...imgs.map((url) => ({ type: 'image_url', image_url: { url } })),
            ],
          });
        }
      }
    }
    return out;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const body: any = {
      model: req.model,
      messages: this.toWire(req.messages, req.system),
      stream: true,
    };
    // ask for the token count at the end of the stream (Mistral sends it anyway and refuses the field)
    if (this.conn.preset !== 'mistral' && !noUsage.has(this.conn.id)) body.stream_options = { include_usage: true };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
    }
    if (req.temperature !== undefined) body.temperature = req.temperature;
    if (req.maxTokens) body.max_completion_tokens = req.maxTokens;
    if (this.conn.preset === 'sogni') {
      // Sogni otherwise injects its own media tools (and creative-assistant prompt) and runs them on its servers,
      // generating images or videos outside Alembic, possibly on Premium-Spark models. Text only; Alembic's tools come back raw.
      body.sogni_tools = false;
      body.sogni_tool_execution = false;
      body.app_source = 'alembic-generative-studio';
      body.messages = await sogniImages(body.messages);
    }

    const post = () =>
      apiFetch(via(this.conn, `${this.base}/chat/completions`), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: req.signal,
      });
    const res = await post().catch((e) => {
      // a strict server that doesn't know the field: go on without counts
      if (!(e instanceof ApiError) || !body.stream_options || !/stream_options|include_usage/.test(`${e.body ?? ''}`)) throw e;
      noUsage.add(this.conn.id);
      delete body.stream_options;
      return post();
    });

    let text = '';
    let reasoning = '';
    let finish: string | undefined;
    let inputTokens: number | undefined;
    const calls: { id?: string; name: string; args: string }[] = [];
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.includes('event-stream')) {
      // Some servers ignore stream:true
      const j = await readJson(res);
      if (j.error) throw reportedError(j.error, res);
      const msg = j.choices?.[0]?.message ?? {};
      finish = j.choices?.[0]?.finish_reason ?? undefined;
      inputTokens = j.usage?.prompt_tokens || undefined;
      text = msg.content ?? '';
      reasoning = msg.reasoning ?? msg.reasoning_content ?? '';
      if (text) req.onText?.(text);
      for (const tc of msg.tool_calls ?? []) calls.push({ id: tc.id, name: tc.function?.name, args: tc.function?.arguments ?? '' });
    } else {
      let done = false;
      for await (const ev of readSSE(res)) {
        if (ev.data === '[DONE]') {
          done = true;
          break;
        }
        let j: any;
        try {
          j = JSON.parse(ev.data);
        } catch {
          continue;
        }
        if (j.error) throw reportedError(j.error, res);
        // the last chunk, or every chunk with a running count
        if (j.usage?.prompt_tokens) inputTokens = j.usage.prompt_tokens;
        if (j.choices?.[0]?.finish_reason) finish = j.choices[0].finish_reason;
        const delta = j.choices?.[0]?.delta;
        if (!delta) continue;
        // Ollama calls it `reasoning`, others `reasoning_content`
        const thought = delta.reasoning ?? delta.reasoning_content;
        if (typeof thought === 'string' && thought) {
          reasoning += thought;
          req.onThinking?.(thought);
        }
        if (delta.content) {
          text += delta.content;
          req.onText?.(delta.content);
        }
        for (const tc of delta.tool_calls ?? []) {
          const i = tc.index ?? calls.length;
          calls[i] ??= { name: '', args: '' };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].name += tc.function.name;
          if (tc.function?.arguments) {
            const a = tc.function.arguments;
            calls[i].args += typeof a === 'string' ? a : JSON.stringify(a);
          }
        }
      }
      // neither the [DONE] line nor a finish_reason: the stream was cut, not finished
      if (!done && !finish) throw cutOff(res, req.model);
    }
    if (!text.trim() && !reasoning.trim() && !calls.some((c) => c?.name)) throw emptyReply(res, req.model, finish);

    const toolCalls: ToolCall[] = calls
      .filter((c) => c && c.name)
      .map((c) => {
        let args: any = {};
        try {
          args = c.args ? JSON.parse(c.args) : {};
        } catch {
          args = parseLoose(c.args) ?? { _raw: c.args };
        }
        return { id: c.id || 'call_' + uid(), name: c.name, args };
      });
    const split = splitThinking(text);
    const thinking = [reasoning.trim(), split.thinking].filter(Boolean).join('\n\n') || undefined;
    // some local models write the call into the reply instead of returning tool_calls
    if (!toolCalls.length && req.tools?.length) {
      const found = textToolCalls(split.text, req.tools.map((t) => t.name));
      return { text: found.text, thinking, toolCalls: found.calls.map((c) => ({ id: 'call_' + uid(), ...c })), inputTokens };
    }
    return { text: split.text, thinking, toolCalls, inputTokens };
  }
}

/** Sogni vision accepts PNG/JPEG data URLs up to 1024 px on the longest side: re-encode anything else as a 1024 px JPEG. */
async function sogniImages(messages: any[]): Promise<any[]> {
  const fix = async (url: string) => {
    if (!url.startsWith('data:')) return url;
    const blob = await (await fetch(url)).blob();
    const bmp = await createImageBitmap(blob);
    const ok = /^image\/(png|jpeg)$/.test(blob.type) && Math.max(bmp.width, bmp.height) <= 1024;
    bmp.close();
    return ok ? url : blobToDataUrl(await resizeBlob(blob, 1024, 'image/jpeg', 0.88));
  };
  return Promise.all(
    messages.map(async (m) =>
      Array.isArray(m.content)
        ? {
            ...m,
            content: await Promise.all(
              m.content.map(async (p: any) => (p.type === 'image_url' ? { ...p, image_url: { url: await fix(p.image_url.url) } } : p)),
            ),
          }
        : m,
    ),
  );
}
