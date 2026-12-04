/**
 * Justified rows: every item keeps its ratio, the items of a row share one height and together fill the width.
 * A last row too short to fill the width is merged into the row above. Only when there is no row above (very few
 * items) is space left empty, because filling it would mean huge or cropped images.
 * Rows with portrait items are made taller, so portraits are not left as narrow slivers.
 */
export function justify(ratios: number[], width: number, target: number, gap = 8): { width: number; height: number }[] {
  if (width <= 0) return [];
  const sum = (from: number, to: number) => ratios.slice(from, to).reduce((a, b) => a + b, 0);
  /** the height at which items from..to exactly fill the width */
  const fit = (from: number, to: number) => (width - gap * (to - from - 1)) / sum(from, to);
  /** the height wanted for a row: the more portrait its items, the taller (up to 1.8× the target) */
  const want = (from: number, to: number) => (target * ratios.slice(from, to).reduce((a, r) => a + Math.min(1.8, Math.max(1, 1 / r)), 0)) / (to - from);
  /** row height relative to the wanted height */
  const rel = (from: number, to: number) => fit(from, to) / want(from, to);

  const starts: number[] = [];
  let start = 0;
  for (let end = 1; end <= ratios.length; end++) {
    if (rel(start, end) > 1) continue;
    // close the row with or without the last item, whichever lands closer to the target height
    const without = end - 1 > start && rel(start, end - 1) < 1 / rel(start, end);
    const next = without ? end - 1 : end;
    starts.push(start);
    start = next;
    end = next;
  }
  if (start < ratios.length && (!starts.length || rel(start, ratios.length) <= 1.5)) starts.push(start);

  return starts.flatMap((from, row) => {
    const to = starts[row + 1] ?? ratios.length;
    let height = fit(from, to);
    if (starts.length === 1 && rel(from, to) > 1.5) height = want(from, to);
    // rounded down, so a full row never wraps early
    return ratios.slice(from, to).map((r) => ({ width: Math.floor(r * height * 100) / 100, height }));
  });
}
