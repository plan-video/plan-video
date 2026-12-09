/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Built by scripts/build-kill-read.mjs from apps/web/src/lib/kill-read.ts. Don't edit: run `node services/clips/scripts/build-kill-read.mjs`.

// apps/web/src/lib/kill-read.ts
var ROW = 32;
var WEAPON = Math.round(90 * ROW / 128);
var BADGE = Math.round(84 * ROW / 128);
var TEAL = 1;
var RED = 2;
var YELLOW = 3;
function kind(r, g, b) {
  if (r > 140 && g > 140 && b < Math.min(r, g) - 45 && Math.abs(r - g) < 60) return YELLOW;
  if (g > 120 && b > 100 && g - r > 45 && b - r > 30 && Math.abs(g - b) < 80) return TEAL;
  if (r > 150 && r - g > 70 && r - b > 60) return RED;
  return 0;
}
function meetings(kinds, width, y, unit) {
  const found = [];
  const leftRun = Math.max(3, Math.round(6 * unit));
  const rightRun = Math.max(5, Math.round(10 * unit));
  const gap = Math.max(2, Math.round(3 * unit));
  const row = y * width;
  let x = 0;
  while (x < width) {
    const color = kinds[row + x];
    let end = x;
    while (end < width && kinds[row + end] === color) end++;
    if ((color === TEAL || color === RED) && end - x >= leftRun) {
      const other = color === TEAL ? RED : TEAL;
      let start = end;
      while (start < width && start - end <= gap && kinds[row + start] !== other) start++;
      if (start < width && start - end <= gap && start + rightRun <= width) {
        let count = 0;
        for (let at = start; at < start + rightRun; at++) if (kinds[row + at] === other) count++;
        if (count >= rightRun * 0.6) found.push({ y, x: start, enemyKill: color === RED });
      }
    }
    x = end;
  }
  return found;
}
function classify(frame) {
  const { data, width, height } = frame;
  const kinds = new Uint8Array(width * height);
  for (let index = 0, at = 0; index < kinds.length; index++, at += 4) kinds[index] = kind(data[at], data[at + 1], data[at + 2]);
  return kinds;
}
var PRINT_W = 48;
var PRINT_H = 6;
function print(frame, left, right, top, bottom) {
  const out = new Float32Array(PRINT_W * PRINT_H);
  const { width } = frame;
  for (let py = 0; py < PRINT_H; py++) {
    for (let px = 0; px < PRINT_W; px++) {
      const x0 = Math.floor(left + (right - left) * px / PRINT_W);
      const x1 = Math.max(x0 + 1, Math.floor(left + (right - left) * (px + 1) / PRINT_W));
      const y0 = Math.floor(top + (bottom - top) * py / PRINT_H);
      const y1 = Math.max(y0 + 1, Math.floor(top + (bottom - top) * (py + 1) / PRINT_H));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          sum += whiteness(frame, (y * width + x) * 4);
          count++;
        }
      }
      out[py * PRINT_W + px] = sum / count;
    }
  }
  return out;
}
function printOf(frame, notch, top, bottom) {
  const tall = bottom - top;
  return print(frame, Math.max(0, notch - 3 * tall), Math.min(frame.width, notch + 3 * tall), top + 0.2 * tall, bottom - 0.2 * tall);
}
function bridgeText(frame, kinds, unit) {
  const { data, width, height } = frame;
  const most = Math.round(10 * unit);
  const light = (index) => Math.min(data[index * 4], data[index * 4 + 1], data[index * 4 + 2]) >= 100;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let last = -1;
    for (let x = 0; x < width; x++) {
      const at = kinds[row + x];
      if (at !== TEAL && at !== RED) continue;
      if (last >= 0 && x - last - 1 > 0 && x - last - 1 <= most) {
        let open = true;
        for (let between = row + last + 1; between < row + x && open; between++) open = kinds[between] === 0 && light(between);
        const half = row + Math.ceil((last + x) / 2);
        if (open) {
          kinds.fill(kinds[row + last], row + last + 1, half);
          kinds.fill(at, half, row + x);
        }
      }
      last = x;
    }
  }
}
function readRows(frame, unit, { loose = false } = {}) {
  const kinds = classify(frame);
  bridgeText(frame, kinds, unit);
  const { width, height } = frame;
  const lines = [];
  for (let y = 0; y < height; y++) lines.push(...meetings(kinds, width, y, unit));
  const groups = [];
  const near = 12 * unit;
  for (const line of lines) {
    const group = groups.find((lines2) => {
      const last = lines2[lines2.length - 1];
      return last.enemyKill === line.enemyKill && line.y - last.y <= Math.max(2, 3 * unit) && line.y !== last.y && Math.abs(line.x - last.x) <= near;
    });
    if (group) group.push(line);
    else groups.push([line]);
  }
  const middle = (lines2) => lines2[Math.floor(lines2.length / 2)].x;
  const joined = [];
  for (const group of groups.sort((a, b) => a[0].y - b[0].y)) {
    const last = joined[joined.length - 1];
    const fits = last && last[0].enemyKill === group[0].enemyKill && Math.abs(middle(last) - middle(group)) <= near;
    if (fits && group[group.length - 1].y + 1 - last[0].y <= 40 * unit) last.push(...group);
    else joined.push(group);
  }
  const rows = [];
  for (const group of joined) {
    const top = group[0].y;
    const bottom = group[group.length - 1].y + 1;
    const tall = bottom - top;
    if (tall < 20 * unit || tall > 50 * unit || group.length < tall * 0.6) continue;
    const xs = group.map((line) => line.x).sort((a, b) => a - b);
    const notch = xs[Math.floor(xs.length / 2)];
    const enemyKill = group[0].enemyKill;
    const victimColor = enemyKill ? TEAL : RED;
    let right = notch;
    const reach = Math.round(1.2 * tall);
    for (let x = notch; x < width && x - right <= reach; x++) {
      for (let y = top; y < bottom; y++) {
        const at = kinds[y * width + x];
        if (at === victimColor || at === YELLOW) {
          right = x;
          break;
        }
      }
    }
    const edge = Math.max(2, Math.round(3 * unit));
    const warm = (x, y) => {
      const at = (y * width + x) * 4;
      const r = frame.data[at];
      const g = frame.data[at + 1];
      const b = frame.data[at + 2];
      return r >= 150 && g >= 150 && r - b >= 25 && g - b >= 15;
    };
    const yellowAt = (x, y) => y >= 0 && y < height && (kinds[y * width + x] === YELLOW || loose && warm(x, y));
    const yours = (x, y, room) => loose || frame.data[(y * width + x) * 4 + 1] >= frame.data[(y * width + x) * 4] - room;
    const lined = (from2, to2, y0, step = 1) => {
      let count = 0;
      const first = step > 0 ? Math.max(0, y0 - edge) : Math.min(height - 1, y0 + edge);
      for (let x = Math.max(0, from2); x < Math.min(width, to2); x++) {
        for (let y = first; y >= Math.max(0, y0 - edge) && y <= Math.min(height - 1, y0 + edge); y += step) {
          if (!yellowAt(x, y)) continue;
          let run = 1;
          while (yellowAt(x, y + run)) run++;
          for (let up = y - 1; yellowAt(x, up); up--) run++;
          if (run <= edge && yours(x, y, 25)) count++;
          break;
        }
      }
      return count;
    };
    const filledAt = (x) => {
      if (x < 0 || x >= width) return false;
      let filled = 0;
      for (let y = top; y < bottom; y++) if (kinds[y * width + x] === YELLOW && yours(x, y, 10)) filled++;
      return filled >= 0.8 * tall;
    };
    const thinnest = loose ? edge : Math.max(2, Math.round(2 * unit));
    const barred = (from2, to2) => {
      for (let x = Math.max(0, from2); x < Math.min(width, to2); x++) {
        if (!filledAt(x) || filledAt(x - 1)) continue;
        let end = x;
        while (filledAt(end)) end++;
        if (end - x >= thinnest && end - x <= 0.6 * tall && end < width && x > 0) return true;
        x = end;
      }
      return false;
    };
    const from = Math.round(notch - 8 * tall);
    const to = Math.round(notch - tall);
    const killerLined = loose ? lined(from, notch, top) + lined(from, notch, bottom - 1, -1) >= 2 * tall : Math.min(lined(from, notch, top), lined(from, notch, bottom - 1)) >= 1.5 * tall;
    const barFrom = loose ? from : Math.round(notch - 16 * tall);
    const mine = !enemyKill && (killerLined || barred(barFrom, to)) ? "killer" : enemyKill && barred(right - Math.round(0.6 * tall), right + Math.round(0.6 * tall)) ? "victim" : null;
    rows.push({ top, bottom, notch, right, enemyKill, mine });
  }
  return rows.sort((a, b) => a.top - b.top);
}
function measureColumn(rows) {
  if (!rows.length) return null;
  const counts = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const key = Math.round(row.right / 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let top = [0, 0];
  for (const entry of counts) if (entry[1] > top[1]) top = entry;
  const right = Math.max(...rows.filter((row) => Math.abs(row.right / 3 - top[0]) <= 1).map((row) => row.right));
  const talls = rows.map((row) => row.bottom - row.top).sort((a, b) => a - b);
  return { right, tall: talls[Math.floor(talls.length * 0.8)] };
}
var SETTLED = 3;
var LIKE = 0.3;
var NEXT = 0.25;
var STEP_ROOM = 4;
function createTracker({ gap = NEXT } = {}) {
  const tracks = [];
  let before = [];
  let beforeTime = -Infinity;
  return {
    see(time, frame, rows, column, unit) {
      if (!rows.length) return;
      if (time - beforeTime > gap + 1e-6) before = [];
      const prints = new Map(rows.map((row) => [row, printOf(frame, row.notch, row.top, row.top + column.tall)]));
      const fit = (track, row) => {
        if (track.row.enemyKill !== row.enemyKill || Math.abs(track.row.notch - row.notch) > 6 * unit) return -1;
        const alike = correlation(track.print, prints.get(row));
        return alike >= LIKE ? 1 + alike : -1;
      };
      const pairUp = (step) => {
        const n = before.length;
        const m = rows.length;
        const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
        for (let i = 1; i <= n; i++) {
          for (let j = 1; j <= m; j++) {
            const track = before[i - 1];
            const row = rows[j - 1];
            const like = fit(track, row);
            const pair = like > 0 && Math.abs(row.top - track.row.top - step) <= STEP_ROOM * unit ? like + 1 : like;
            best[i][j] = Math.max(best[i - 1][j], best[i][j - 1], pair > 0 ? best[i - 1][j - 1] + pair : -Infinity);
          }
        }
        const pairs2 = /* @__PURE__ */ new Map();
        for (let i = n, j = m; i > 0 && j > 0; ) {
          if (best[i][j] === best[i - 1][j]) i--;
          else if (best[i][j] === best[i][j - 1]) j--;
          else {
            pairs2.set(rows[j - 1], before[i - 1]);
            i--;
            j--;
          }
        }
        return { pairs: pairs2, score: best[n][m] };
      };
      const steps = new Set(before.flatMap((track) => rows.filter((row) => fit(track, row) > 0).map((row) => row.top - track.row.top)));
      let pairs = /* @__PURE__ */ new Map();
      let top = -Infinity;
      for (const step of steps) {
        const tried = pairUp(step);
        if (tried.score > top) ({ pairs, score: top } = tried);
      }
      const now = [];
      for (const row of rows) {
        let track = pairs.get(row);
        if (!track) {
          track = { first: time, last: time, seen: 0, row, arrived: row, print: prints.get(row), mine: null, marked: 0, cutFrom: 0 };
          tracks.push(track);
        }
        now.push(track);
        track.row = row;
        track.print = prints.get(row);
        track.last = time;
        if (row.mine) {
          track.mine = row.mine;
          track.marked++;
        }
        track.seen++;
        const tall = row.bottom - row.top;
        if (!track.picture || track.seen >= SETTLED && tall > track.cutFrom) {
          track.picture = cutRow(frame, row, column);
          track.cutFrom = track.seen >= SETTLED ? tall : 0;
        }
      }
      before = now;
      beforeTime = time;
    },
    /**
     * Yours, seen more than once so not a frame's noise. A kill must show yours in a third of its sightings, as
     * light behind the feed can look like your bar or lines now and then; your death's yellow flickers, so one sighting does.
     */
    kills: () => tracks.filter((track) => track.mine && track.seen >= 2 && (track.mine === "victim" || track.marked >= Math.ceil(track.seen / 3))).sort((a, b) => a.first - b.first),
    /** Every entry followed, yours or not. */
    entries: () => tracks
  };
}
function correlation(a, b) {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    ab += da * db;
    aa += da * da;
    bb += db * db;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
function resample(source, left, top, width, height, outWidth, outHeight) {
  const data = new Uint8ClampedArray(outWidth * outHeight * 4);
  const sx = width / outWidth;
  const sy = height / outHeight;
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const x0 = left + x * sx;
      const y0 = top + y * sy;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      const steps = Math.max(1, Math.round(Math.max(sx, sy)));
      for (let j = 0; j < steps; j++) {
        for (let i = 0; i < steps; i++) {
          const px = Math.min(source.width - 1, Math.max(0, Math.floor(x0 + (i + 0.5) * sx / steps)));
          const py = Math.min(source.height - 1, Math.max(0, Math.floor(y0 + (j + 0.5) * sy / steps)));
          const at = (py * source.width + px) * 4;
          r += source.data[at];
          g += source.data[at + 1];
          b += source.data[at + 2];
          a += source.data[at + 3];
          count++;
        }
      }
      const out = (y * outWidth + x) * 4;
      data[out] = r / count;
      data[out + 1] = g / count;
      data[out + 2] = b / count;
      data[out + 3] = a / count;
    }
  }
  return { data, width: outWidth, height: outHeight };
}
function cutRow(frame, row, column) {
  const { tall } = column;
  const scale = ROW / tall;
  const top = (row.top + row.bottom - tall) / 2;
  const left = Math.max(0, Math.round(row.notch - 14 * tall));
  const right = Math.min(frame.width, column.right + Math.round(3 * tall));
  const width = Math.max(1, Math.round((right - left) * scale));
  return { ...resample(frame, left, top, right - left, tall, width, ROW), notch: Math.round((row.notch - left) * scale), right: Math.round((Math.min(row.right, right) - left) * scale) };
}
var SAME_VICTIM = 0.8;
function sameVictim(a, b) {
  const found = (face, place) => {
    if (face.right === void 0 || place.right === void 0 || face.right - face.notch < 2 * ROW) return -1;
    const template = colorTemplate(resample(face, face.right - 1.75 * ROW, 3, 1.5 * ROW, ROW - 6, 1.5 * ROW, ROW - 6));
    let best = -1;
    for (let x = place.notch; x <= place.right - 1.5 * ROW + 2; x++) {
      for (let y = 0; y <= 6; y++) best = Math.max(best, matchColor(place, template, x, y));
    }
    return best;
  };
  return Math.max(found(a, b), found(b, a)) >= SAME_VICTIM;
}
function whiteness(picture, at) {
  const r = picture.data[at];
  const g = picture.data[at + 1];
  const b = picture.data[at + 2];
  const low = Math.min(r, g, b);
  if (Math.max(r, g, b) - low >= 60) return 0;
  return Math.max(0, Math.min(1, (low - 150) / 70));
}
function colorTemplate(picture) {
  const at = [];
  const values = [];
  let sum = 0;
  let squares = 0;
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const index = (y * picture.width + x) * 4;
      if (picture.data[index + 3] < 200) continue;
      at.push(y * 4096 + x);
      for (let c = 0; c < 3; c++) {
        const value = picture.data[index + c];
        values.push(value);
        sum += value;
        squares += value * value;
      }
    }
  }
  return { width: picture.width, height: picture.height, at: Int32Array.from(at), values: Float32Array.from(values), sum, squares };
}
var ncc = (n, sp, st, spp, stt, spt) => {
  const vp = spp - sp * sp / n;
  const vt = stt - st * st / n;
  return vp > 0 && vt > 0 ? (spt - sp * st / n) / Math.sqrt(vp * vt) : -1;
};
function matchColor(picture, template, ox, oy) {
  if (ox < 0 || oy < 0 || ox + template.width > picture.width || oy + template.height > picture.height) return -1;
  let sp = 0;
  let spp = 0;
  let spt = 0;
  const { at, values } = template;
  for (let index = 0; index < at.length; index++) {
    const spot = at[index];
    const p = ((oy + (spot >> 12)) * picture.width + ox + (spot & 4095)) * 4;
    for (let c = 0; c < 3; c++) {
      const a = picture.data[p + c];
      sp += a;
      spp += a * a;
      spt += a * values[index * 3 + c];
    }
  }
  return values.length < 30 ? -1 : ncc(values.length, sp, template.sum, spp, template.squares, spt);
}
var PADDING = Math.round(40 * ROW / 128);
var NAME_GAP = 0.4 * ROW;
var STEP = 0.1;
var ENTRY_LIFE = 5 - STEP / 2;
export {
  createTracker,
  measureColumn,
  readRows,
  sameVictim
};
