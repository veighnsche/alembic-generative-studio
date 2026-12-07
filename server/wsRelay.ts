/**
 * WebSocket side of the local proxy, for ComfyUI's progress messages (/ws). Like /api/proxy it connects from
 * this machine without the page's Origin, which ComfyUI refuses unless started with --enable-cors-header.
 * Request: ws://<app>/api/proxy-ws?url=<encoded target URL>. Dev/preview server only.
 */
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Duplex } from 'node:stream';

const LOCAL = ['localhost', '127.0.0.1', '[::1]', ...(process.env.APP_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)];

/** Only the app's own page (on this machine, or on a host in APP_HOSTS) may use the relay, not other websites open in the browser. */
function fromOwnPage(req: IncomingMessage): boolean {
  try {
    const origin = new URL(req.headers.origin ?? '');
    return origin.host === req.headers.host && LOCAL.includes(origin.hostname);
  } catch {
    return false;
  }
}

const head = (status: string, raw: string[]) => {
  let out = `HTTP/1.1 ${status}\r\n`;
  for (let i = 0; i < raw.length; i += 2) out += `${raw[i]}: ${raw[i + 1]}\r\n`;
  return `${out}\r\n`;
};

export function handleWsUpgrade(req: IncomingMessage, socket: Duplex, first: Buffer) {
  const u = new URL(req.url ?? '/', 'http://localhost');
  if (!u.pathname.endsWith('/api/proxy-ws')) return; // other upgrades (Vite's own) are not ours
  socket.on('error', () => socket.destroy());
  const refuse = (status: string) => socket.end(head(status, ['Connection', 'close']));
  if (!fromOwnPage(req)) return void refuse('403 Forbidden');
  let target: URL;
  try {
    target = new URL((u.searchParams.get('url') ?? '').replace(/^ws/, 'http'));
  } catch {
    return void refuse('400 Bad Request');
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return void refuse('400 Bad Request');

  const headers: Record<string, string> = { Connection: 'Upgrade', Upgrade: 'websocket' };
  for (const k of ['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol', 'sec-websocket-extensions']) {
    const v = req.headers[k];
    if (typeof v === 'string') headers[k] = v;
  }
  const up = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, { headers });
  up.on('upgrade', (res, upSocket, upFirst) => {
    upSocket.on('error', () => socket.destroy());
    upSocket.on('close', () => socket.destroy());
    socket.on('close', () => upSocket.destroy());
    socket.write(head('101 Switching Protocols', res.rawHeaders));
    if (upFirst.length) socket.write(upFirst);
    if (first.length) upSocket.write(first);
    upSocket.pipe(socket).pipe(upSocket);
  });
  up.on('response', (res) => {
    res.resume();
    refuse(`${res.statusCode} ${res.statusMessage}`);
  });
  up.on('error', () => refuse('502 Bad Gateway'));
  socket.on('close', () => up.destroy());
  up.end();
}
