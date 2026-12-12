import { describeNetCode, describeReported, type Described } from '../../lib/errors';
import { ApiError, targetOf } from '../../lib/http';

/** Errors about a reply that arrived but went wrong: shared by the chat providers. */

/** The provider sent an error inside the stream (or in a 200 answer). */
export function reportedError(err: any, res: Response): ApiError {
  const t = targetOf(res.url || '');
  const text = typeof err === 'string' ? err : err?.message || JSON.stringify(err);
  const net = typeof err?.code === 'string' ? describeNetCode(err.code, t.host) : undefined;
  // the app's proxy reports a provider that broke off mid-reply with the socket error's code
  const d: Described = net
    ? { message: `The provider broke off mid-reply. ${net.message}`, hint: `${net.hint ?? ''} What arrived so far is kept; send the message again to retry.`.trim() }
    : describeReported(String(text), t.host || 'The server');
  return new ApiError(d.message, undefined, 'stream', { hint: d.hint, detail: `error reported by ${t.url.split('?')[0]}: ${String(text).slice(0, 500)}`, code: d.code });
}

/** The stream closed without the end-of-reply marker: something between here and the model cut it off. */
export function cutOff(res: Response, model: string): ApiError {
  const t = targetOf(res.url || '');
  return new ApiError(`The reply from ${t.host || 'the server'} ended early: the connection closed before ${model} had finished.`, undefined, 'stream', {
    hint: `The server or a proxy in between cut the stream (a restart, a crash, or a timeout)${t.proxied ? `, possibly the app server at ${location.host}` : ''}. What arrived so far is kept; send the message again to retry.`,
    detail: `no end-of-stream marker from ${t.url.split('?')[0]}${t.proxied ? ' (via the app server)' : ''}`,
  });
}

/** The model finished without writing anything or calling a tool. */
export function emptyReply(res: Response, model: string, finish?: string): ApiError {
  const host = targetOf(res.url || '').host || 'the server';
  if (finish === 'length' || finish === 'max_tokens')
    return new ApiError(`${model} used up its token limit before writing an answer.`, undefined, 'other', {
      hint: 'Raise "max tokens" for this model if you set one, or start a new chat: a long conversation leaves little room for the answer. Thinking models can spend the whole budget on thinking.',
      detail: `finish_reason=${finish} from ${host}`,
    });
  if (finish === 'content_filter' || finish === 'refusal' || finish === 'safety')
    return new ApiError(`${host} blocked ${model}'s answer with its content filter.`, undefined, 'other', {
      hint: 'Rephrase the request, or use another model or provider.',
      detail: `finish_reason=${finish}`,
    });
  return new ApiError(`${model} on ${host} returned an empty reply: no text and no tool call.`, undefined, 'other', {
    hint: "Retry once. If it keeps happening, the conversation may be longer than the model's context, or the model doesn't handle tools or images well. Start a new chat or pick another model.",
    detail: `finish_reason=${finish ?? 'none'} from ${host}`,
    code: 'empty_reply',
  });
}
