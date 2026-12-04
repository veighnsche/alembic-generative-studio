import PhotoSwipe from 'photoswipe';
import 'photoswipe/style.css';
import { db } from '../../db/schema';

/** Zoom level at which the image is as large as the screen allows (small images are enlarged too). */
const fill = (z: { panAreaSize?: { x: number; y: number } | null; elementSize?: { x: number; y: number } | null }) =>
  z.panAreaSize && z.elementSize ? Math.min(z.panAreaSize.x / z.elementSize.x, z.panAreaSize.y / z.elementSize.y) : 1;

/**
 * Full-screen view of the images `ids`, starting at `start`. PhotoSwipe handles pinch (touch and trackpad),
 * double-click zoom, drag to pan, arrow keys and Esc. `onClose` gets the id that was showing last.
 */
export async function openLightbox(ids: string[], start: string, onClose: (id: string) => void): Promise<PhotoSwipe | undefined> {
  const records = (await db.images.bulkGet(ids)).filter((r) => !!r);
  const index = records.findIndex((r) => r.id === start);
  if (index < 0) return;
  const urls = records.map((r) => URL.createObjectURL(r.blob));
  const pswp = new PhotoSwipe({
    dataSource: records.map((r, i) => ({ src: urls[i], width: r.width, height: r.height, alt: r.prompt ?? '' })),
    index,
    bgOpacity: 1,
    showHideAnimationType: 'fade',
    padding: { top: 0, bottom: 0, left: 0, right: 0 },
    initialZoomLevel: fill,
    secondaryZoomLevel: (z) => Math.max(1, fill(z) * 2.5),
    maxZoomLevel: (z) => Math.max(4, fill(z) * 6),
    imageClickAction: 'zoom',
    doubleTapAction: 'zoom',
    bgClickAction: 'close',
  });

  // Safari reports a trackpad pinch as gesture events instead of ctrl + wheel; touch screens are handled already
  let from = 1;
  const gesture = (e: Event) => {
    const g = e as Event & { scale: number; clientX: number; clientY: number };
    e.preventDefault();
    const slide = pswp.currSlide;
    if (!slide || 'ontouchstart' in window) return;
    if (e.type === 'gesturestart') from = slide.currZoomLevel;
    else {
      const { min, max } = slide.zoomLevels;
      slide.zoomTo(Math.min(max, Math.max(min, from * g.scale)), { x: g.clientX, y: g.clientY });
    }
  };
  pswp.on('bindEvents', () => {
    pswp.element?.addEventListener('gesturestart', gesture);
    pswp.element?.addEventListener('gesturechange', gesture);
  });

  let last = start;
  pswp.on('change', () => {
    last = records[pswp.currIndex]?.id ?? last;
  });
  pswp.on('destroy', () => {
    urls.forEach((u) => URL.revokeObjectURL(u));
    onClose(last);
  });
  pswp.init();
  return pswp;
}
