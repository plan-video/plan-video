// How Stream Clipper's finds compare with what viewers clipped. Times are seconds of the broadcast.

/** A viewer clip joins a moment when at least this share of the shorter one overlaps, so a run of clips doesn't chain into one. */
const SAME_MOMENT = 0.5;

const share = (a, b) => (Math.min(a.end, b.end) - Math.max(a.start, b.start)) / Math.max(1e-9, Math.min(a.end - a.start, b.end - b.start));

/** Two stretches show the same moment: most of the shorter one is inside the other. */
export const matches = (a, b) => share(a, b) >= SAME_MOMENT;

/**
 * Viewers' clips (`{ start, duration, views, title }`) joined into moments where they show the same thing,
 * most viewed first: `{ start, end, views, clips, title }`, `title` being the most viewed clip's.
 */
export function viewerMoments(clips) {
  const moments = [];
  for (const clip of [...clips].sort((a, b) => b.views - a.views)) {
    const stretch = { start: clip.start, end: clip.start + clip.duration };
    const same = moments.find((moment) => matches(moment, stretch));
    if (same) {
      same.views += clip.views;
      same.clips += 1;
    } else moments.push({ ...stretch, views: clip.views, clips: 1, title: clip.title });
  }
  return moments.sort((a, b) => b.views - a.views || a.start - b.start);
}

/** A window found the moment when the middle of what viewers clipped is inside it. */
export const covers = (window, moment) => {
  const middle = (moment.start + moment.end) / 2;
  return middle >= window.start && middle < window.end;
};

/** The share of the broadcast the windows take up together: what windows put down at random would find. */
export function coverage(windows, seconds) {
  const sorted = [...windows].sort((a, b) => a.start - b.start);
  let total = 0;
  let reach = 0;
  for (const window of sorted) {
    const start = Math.max(window.start, reach);
    if (window.end > start) total += window.end - start;
    reach = Math.max(reach, window.end);
  }
  return seconds > 0 ? total / seconds : 0;
}

/** The chance a random hit scores above a random miss, ties counting half; null without both. */
export function auc(hits, misses) {
  if (!hits.length || !misses.length) return null;
  let wins = 0;
  for (const hit of hits) for (const miss of misses) wins += hit > miss ? 1 : hit === miss ? 0.5 : 0;
  return wins / (hits.length * misses.length);
}
