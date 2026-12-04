import { useEffect } from 'react';
import { liveQuery } from 'dexie';
import { db, type ImageOp } from '../../db/schema';
import { useUI } from '../../store/ui';

/** What counts as generated; uploads, crops and cutouts are the user's own actions. */
const GENERATED: ImageOp[] = ['txt2img', 'img2img', 'inpaint', 'upscale', 'animate'];

/** While the detail view's "Auto" is on, moves it to each newly generated image. */
export function useAutoShow(projectId: string) {
  const on = useUI((s) => s.autoShow);
  useEffect(() => {
    if (!on) return;
    // only images made from now on
    let since = Date.now();
    const sub = liveQuery(() =>
      db.images
        .where('[projectId+createdAt]')
        .between([projectId, since], [projectId, Infinity], false, true)
        .filter((i) => GENERATED.includes(i.op))
        .last(),
    ).subscribe((img) => {
      if (!img || img.createdAt <= since) return;
      since = img.createdAt;
      useUI.getState().setViewing(projectId, img.id);
    });
    return () => sub.unsubscribe();
  }, [projectId, on]);
}
