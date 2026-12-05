// Batching for the timeline: short blocks next to each other are drawn as one "Mixed" block,
// so a busy stretch of quick switches reads as one shape instead of a stack of thin slivers.
//
// minMs is the shortest block worth drawing on its own. It follows the zoom: about 30 px of height
// (1× → 17 min, 0.5× → 33 min, 4× → 4 min), so zooming in brings the detail back.
// A Mixed block never swallows a long block, and it closes once it spans 2 × minMs, so a long
// fragmented afternoon becomes a few readable groups, not one giant blur.

export const GROUP_GAP_MS = 5 * 60 * 1000;

const dur = (b) => b.endedAt - b.startedAt;

export function minBlockMs(hourPx, minPx = 30) {
  return Math.round((minPx / hourPx) * 3600e3);
}

function makeGroup(items) {
  const byCat = new Map();
  for (const b of items) byCat.set(b.category, (byCat.get(b.category) || 0) + dur(b));
  const mix = [...byCat.entries()].map(([category, ms]) => ({ category, ms })).sort((a, b) => b.ms - a.ms);
  const startedAt = items[0].startedAt;
  const endedAt = Math.max(...items.map((b) => b.endedAt));
  const apps = new Map();
  for (const b of items) for (const a of b.apps || []) apps.set(a.name, (apps.get(a.name) || 0) + a.ms);
  return {
    id: `mix-${startedAt}`,
    kind: 'group',
    category: mix[0].category, // the biggest part, for the accent color
    startedAt,
    endedAt,
    activeMs: items.reduce((s, b) => s + (b.activeMs ?? dur(b)), 0),
    apps: [...apps.entries()].sort((a, b) => b[1] - a[1]).map(([name, ms]) => ({ name, ms })),
    events: items.flatMap((b) => b.events || []),
    items,
    mix,
    sessionId: null,
    sessionKind: null,
    title: null,
  };
}

export function batchBlocks(blocks, minMs, gapMs = GROUP_GAP_MS) {
  const out = [];
  let group = [];
  const flush = () => {
    if (group.length === 1) out.push(group[0]);
    else if (group.length > 1) out.push(makeGroup(group));
    group = [];
  };
  for (const b of blocks) {
    if (dur(b) >= minMs) {
      flush();
      out.push(b);
      continue;
    }
    const last = group[group.length - 1];
    if (last && b.startedAt - last.endedAt > gapMs) flush();
    group.push(b);
    const span = group[group.length - 1].endedAt - group[0].startedAt;
    if (span >= 2 * minMs) flush();
  }
  flush();

  // Leftovers: a short piece right after (or before) a Mixed block joins it, so no thin sliver hangs
  // off its edge. A long block is never touched.
  const merged = [];
  for (const b of out) {
    const prev = merged[merged.length - 1];
    const small = dur(b) < minMs;
    if (prev && small && prev.kind === 'group' && b.startedAt - prev.endedAt <= gapMs) {
      merged[merged.length - 1] = makeGroup([...prev.items, ...(b.kind === 'group' ? b.items : [b])]);
      continue;
    }
    if (prev && b.kind === 'group' && dur(prev) < minMs && prev.kind !== 'group' && b.startedAt - prev.endedAt <= gapMs) {
      merged[merged.length - 1] = makeGroup([prev, ...b.items]);
      continue;
    }
    merged.push(b);
  }
  return merged;
}
