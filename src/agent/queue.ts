import { useUI, type QueuedMessage } from '../store/ui';
import { runAgent, runCompact, runDirect } from './runAgent';

/**
 * Sends a composer message. While a run is going it waits in the queue: the assistant's loop picks it up at its
 * next safe point (see runAgent), anything left over is sent when the run is finished.
 */
export async function sendMessage(projectId: string, m: Omit<QueuedMessage, 'id'>) {
  useUI.getState().enqueue(projectId, m);
  await sendQueued(projectId);
}

/** Compacts the chat now, then sends what was queued meanwhile. */
export async function compactNow(projectId: string) {
  if (await runCompact(projectId)) await sendQueued(projectId);
}

/** Works through the queue, one run after another. A stopped or failed run leaves the rest waiting for the user. */
export async function sendQueued(projectId: string) {
  // the run that is going gets to them itself
  if (useUI.getState().busy[projectId]) return;
  for (;;) {
    const [m] = useUI.getState().takeQueued(projectId, 1);
    if (!m) return;
    const finished = m.mode === 'agent' ? await runAgent(projectId, m) : await runDirect(projectId, m);
    if (!finished) return;
  }
}
