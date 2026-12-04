/**
 * Fallback for models and servers that write a tool call into the reply text instead of returning `tool_calls`
 * (typical for local models without a matching tool parser). Understood:
 *   Native      <|tool_call>call:name{prompt:<|"|>…<|"|>,count:1}<tool_call|>   (also without the markers)
 *   JSON        {"name":"…","arguments":{…}}, also "parameters", "function", "tool_call(s)", arrays,
 *               in <tool_call>…</tool_call> tags or code fences
 *   Python-like name(prompt="…", count=1), on its own line or in print(…)   ("tool_code" style)
 * Only names of tools that were really offered count. The native format is handled like Ollama's parser for it does:
 * thoughts and tool responses never count as calls, and broken <|tool_call> blocks are repaired.
 */
export interface TextToolCall {
  name: string;
  args: Record<string, any>;
}

const NATIVE_QUOTE = '<|"|>';
const FAIL = Symbol('no value');

/** Reads one lenient literal starting at `i`: JSON, the native object syntax or Python-like values. */
class Reader {
  constructor(
    private s: string,
    public i: number,
  ) {}

  private ws() {
    while (/\s/.test(this.s[this.i] ?? '')) this.i++;
  }

  private take(token: string): boolean {
    this.ws();
    if (!this.s.startsWith(token, this.i)) return false;
    this.i += token.length;
    return true;
  }

  value(): any {
    this.ws();
    if (this.take(NATIVE_QUOTE)) {
      const end = this.s.indexOf(NATIVE_QUOTE, this.i);
      if (end < 0) return FAIL;
      const out = this.s.slice(this.i, end);
      this.i = end + NATIVE_QUOTE.length;
      return out;
    }
    if (this.s[this.i] === '"' || this.s[this.i] === "'") return this.quoted();
    if (this.take('{')) return this.fields('}', ':');
    if (this.take('[')) return this.list();
    // bare value: ends before a closing bracket, or a comma that starts the next field or list item
    const m = /^[^{}[\]()]*?(?=\s*(?:[}\])]|,\s*(?:[A-Za-z_]\w*\s*[:=]|\d|["'[{<])|$))/.exec(this.s.slice(this.i));
    const raw = m?.[0].trim();
    if (!raw) return FAIL;
    this.i += m![0].length;
    if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
    if (/^true$/i.test(raw)) return true;
    if (/^false$/i.test(raw)) return false;
    return /^(null|none)$/i.test(raw) ? null : raw;
  }

  private quoted(): any {
    const q = this.s[this.i++];
    let out = '';
    while (this.i < this.s.length) {
      const c = this.s[this.i++];
      if (c === q) return out;
      if (c !== '\\') out += c;
      else {
        const e = this.s[this.i++];
        if (e === 'u') {
          out += String.fromCharCode(parseInt(this.s.slice(this.i, this.i + 4), 16));
          this.i += 4;
        } else out += ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[e] ?? e;
      }
    }
    return FAIL;
  }

  private list(): any {
    const out: any[] = [];
    while (!this.take(']')) {
      const v = this.value();
      if (v === FAIL) return FAIL;
      out.push(v);
      if (!this.take(',')) return this.take(']') ? out : FAIL;
    }
    return out;
  }

  /** `key: value` (objects) or `key=value` (arguments) up to `close`; the opening bracket is already read. */
  fields(close: string, sep: ':' | '='): any {
    const out: Record<string, any> = {};
    while (!this.take(close)) {
      this.ws();
      let key: any;
      if (this.s[this.i] === '"' || this.s[this.i] === "'") key = this.quoted();
      else if (this.take(NATIVE_QUOTE)) {
        this.i -= NATIVE_QUOTE.length;
        key = this.value();
      } else {
        key = /^[A-Za-z_]\w*/.exec(this.s.slice(this.i))?.[0] ?? FAIL;
        if (key !== FAIL) this.i += key.length;
      }
      if (key === FAIL || !this.take(sep)) return FAIL;
      const v = this.value();
      if (v === FAIL) return FAIL;
      out[key] = v;
      if (!this.take(',')) return this.take(close) ? out : FAIL;
    }
    return out;
  }
}

/** Parses a lenient literal on its own, e.g. broken JSON arguments. */
export function parseLoose(text: string): Record<string, any> | undefined {
  const v = new Reader(text, 0).value();
  return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
}

/** The calls described by a parsed JSON value, or [] when it is not a tool call. */
function fromJson(v: any, names: Set<string>): TextToolCall[] {
  if (Array.isArray(v)) return v.flatMap((x) => fromJson(x, names));
  if (!v || typeof v !== 'object') return [];
  if (v.tool_calls ?? v.tool_call ?? v.function_call) return fromJson(v.tool_calls ?? v.tool_call ?? v.function_call, names);
  if (v.function && typeof v.function === 'object') return fromJson(v.function, names);
  const name = [v.name, v.tool, v.tool_name, v.function].find((n) => typeof n === 'string' && names.has(n));
  let args = v.arguments ?? v.parameters ?? v.args;
  if (typeof args === 'string') args = parseLoose(args);
  return name && args && typeof args === 'object' ? [{ name, args }] : [];
}

/** The repairs Ollama makes to the body of a <|tool_call> block. */
function repairNative(body: string): string {
  let b = body.trim().split(`'${NATIVE_QUOTE}`).join("'");
  if (!b.endsWith('}')) b += '}';
  // a string that was never closed
  if ((b.split(NATIVE_QUOTE).length - 1) % 2) b = b.replace(/\}$/, `${NATIVE_QUOTE}}`);
  // text arguments written without quotes may hold commas and brackets
  return b.replace(/([{,]\s*(?:prompt|negative_prompt|image_id)\s*:\s*)(?!<\|"\|>|["'\s])([\s\S]*?)(?=,\s*[a-z_]+\s*:|\}$)/g, `$1${NATIVE_QUOTE}$2${NATIVE_QUOTE}`);
}

/** Separates thoughts written into the reply itself (a thought channel, or a leading <think> block); the end tag may still be missing. */
export function splitThinking(reply: string): { text: string; thinking: string } {
  const thoughts: string[] = [];
  const text = reply.replace(/<\|channel>(?:thought)?([\s\S]*?)(?:<channel\|>|$)|^\s*<think>([\s\S]*?)(?:<\/think>|$)/g, (_, channel, think) => {
    thoughts.push((channel ?? think).trim());
    return '';
  });
  return { text: thoughts.length ? text.trim() : reply, thinking: thoughts.filter(Boolean).join('\n\n') };
}

/** Finds tool calls written in `reply`; `text` comes back without them. */
export function textToolCalls(reply: string, toolNames: string[]): { text: string; calls: TextToolCall[] } {
  // thoughts and tool responses the model made up are not part of its answer
  const answer = reply
    .replace(/<\|channel>[\s\S]*?(?:<channel\|>|$)/g, '')
    .replace(/<\|tool_response>[\s\S]*?(?:<tool_response\|>|$)/g, '')
    .replace(/<\|turn>(?:model)?|<turn\|>/g, '')
    .trim();
  const text = answer.replace(
    /<\|tool_call>\s*(call:[\s\S]*?)(?:<tool_call\|>|(?=<\|tool_call>)|$)/g,
    (_, body) => `<|tool_call>${repairNative(body)}<tool_call|>`,
  );
  const names = new Set(toolNames);
  const found: { from: number; to: number; calls: TextToolCall[] }[] = [];
  const free = (at: number) => !found.some((f) => at >= f.from && at < f.to);
  const alt = toolNames.map((n) => n.replace(/\W/g, '')).join('|');
  if (!alt) return { text: answer, calls: [] };

  const scan = (re: RegExp, read: (m: RegExpExecArray) => { to: number; calls: TextToolCall[] } | undefined) => {
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!free(m.index)) continue;
      const hit = read(m);
      if (!hit?.calls.length) continue;
      found.push({ from: m.index, ...hit });
      re.lastIndex = hit.to;
    }
  };

  // native: call:name{…} or name{…}
  scan(new RegExp(`(?:\\bcall\\s*:\\s*|\\b)(${alt})\\s*\\{`, 'g'), (m) => {
    const r = new Reader(text, m.index + m[0].length);
    const args = r.fields('}', ':');
    return args === FAIL ? undefined : { to: r.i, calls: [{ name: m[1], args }] };
  });
  // JSON objects and arrays
  scan(/[{[]/g, (m) => {
    const r = new Reader(text, m.index);
    const v = r.value();
    return v === FAIL ? undefined : { to: r.i, calls: fromJson(v, names) };
  });
  // Python-like: only at the start of a line or inside print(…), so a mention in a sentence does not count
  scan(new RegExp(`(?<=^[ \\t]*(?:print\\(\\s*)?)(?:default_api\\.)?(${alt})\\(`, 'gm'), (m) => {
    const r = new Reader(text, m.index + m[0].length);
    const args = r.fields(')', '=');
    return args === FAIL ? undefined : { to: r.i, calls: [{ name: m[1], args }] };
  });

  if (!found.length) return { text: answer, calls: [] };
  found.sort((a, b) => a.from - b.from);
  let rest = '';
  let at = 0;
  for (const f of found) {
    rest += text.slice(at, f.from);
    at = f.to;
  }
  rest = (rest + text.slice(at))
    .replace(/<\|?\/?tool_(?:call|response)s?\|?>/g, '')
    .replace(/print\(\s*\)/g, '')
    .replace(/```[\w-]*\s*```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: rest, calls: found.flatMap((f) => f.calls) };
}
