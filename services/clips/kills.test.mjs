import { test } from "node:test";
import assert from "node:assert/strict";

import { bunches, findMultiKills, isValorant, sightingsOnce } from "./kills.mjs";

test("kills bunch into runs that a long gap or the streamer's death ends", () => {
  assert.deepEqual(bunches([10, 14, 20, 100, 104, 108, 112]), [[10, 14, 20], [100, 104, 108, 112]]);
  // Dying ends the run: the kill after it is another round's.
  assert.deepEqual(bunches([10, 14, 20, 26], [21]), [[10, 14, 20]]);
  assert.deepEqual(bunches([10, 14, 20, 26], [17]), []);
  assert.deepEqual(bunches([10, 14, 20, 26], [21], { least: 1 }), [[10, 14, 20], [26]]);
  assert.deepEqual(bunches([10, 12]), []);
});

test("more kills than a round has enemies split where they're furthest apart", () => {
  assert.deepEqual(bunches([0, 5, 10, 15, 20, 45, 50, 55]), [[0, 5, 10, 15, 20], [45, 50, 55]]);
});

test("an entry a flash hid is one kill, but a kill that came in as another left is its own", () => {
  const track = (first, last, top, lastTop = top) => ({ first, last, mine: "killer", seen: 10, arrived: { top }, row: { top: lastTop } });
  // Cut short at 51.0 by a flash, followed afresh at 51.4 where it was.
  assert.equal(sightingsOnce([track(50, 51, 96), track(51.4, 55, 96)]).length, 1);
  // The first lasted its full five seconds: the next one in its place is new.
  assert.equal(sightingsOnce([track(50, 54.9, 96), track(55, 60, 96)]).length, 2);
  // Overlapping in time: two entries.
  assert.equal(sightingsOnce([track(50, 52, 96), track(51, 55, 130)]).length, 2);
});

test("only Valorant broadcasts are read", () => {
  assert.equal(isValorant({ game: "VALORANT", title: "ranked" }), true);
  assert.equal(isValorant({ game: "Counter-Strike", title: "valorant later" }), false);
  assert.equal(isValorant({ game: "", title: "Valorant ranked grind" }), true);
});

test("the quick pass picks where to read sharply, and the sharp read decides", async () => {
  const sharpReads = [];
  const read = async (id, start, end, sharp) => {
    if (!sharp) {
      if (start === 0) return { kills: [100, 104, 300], deaths: [] };
      if (start === 600) throw new Error("piece missing");
      return { kills: [1300, 1310], deaths: [] };
    }
    sharpReads.push([start, end]);
    // Around 100: the quick pass saw two, the sharp read finds three. Around 1300: only two.
    return start < 600 ? { kills: [99.5, 103.2, 107.9], deaths: [] } : { kills: [1300.1, 1309.8], deaths: [] };
  };
  const shares = [];
  const found = await findMultiKills("1", 1800, { read, onShare: (share) => shares.push(share) });

  assert.deepEqual(found, [{ kills: [99.5, 103.2, 107.9] }]);
  // A lone kill isn't read again; a piece that couldn't be read is left out without stopping the rest.
  assert.deepEqual(sharpReads.sort((a, b) => a[0] - b[0]), [[90, 110], [1290, 1316]]);
  assert.equal(shares.at(-1), 1);
});

test("a deathmatch's runs of kills aren't read: they come one after another there", async () => {
  const sharpReads = [];
  const deathmatch = Array.from({ length: 14 }, (_, index) => 200 + index * 9);
  const read = async (id, start, end, sharp) => {
    if (sharp) {
      sharpReads.push(start);
      return { kills: [], deaths: [] };
    }
    return start === 0 ? { kills: [...deathmatch, 500, 506], deaths: [] } : { kills: [], deaths: [] };
  };
  await findMultiKills("1", 1200, { read });
  assert.deepEqual(sharpReads, [490]);
});

test("team deathmatch's runs aren't read either: its killfeed never goes quiet, while a round has ten deaths at most", async () => {
  const sharpReads = [];
  // Team deathmatch until 420: an entry every 7 s, the streamer's own kills too few to tell it by. A real round from 1280, then the buy phase.
  const teamDeathmatch = Array.from({ length: 27 }, (_, index) => 230 + index * 7);
  const round = [1280, 1286, 1291, 1295, 1300, 1302, 1305, 1309, 1312, 1318, 1321];
  const read = async (id, start, end, sharp) => {
    if (sharp) {
      sharpReads.push(start);
      return { kills: [], deaths: [] };
    }
    if (start === 0) return { kills: [396, 398, 410], deaths: [], entries: teamDeathmatch };
    return start === 1200 ? { kills: [1300, 1305], deaths: [], entries: [...round, 1380, 1384] } : { kills: [], deaths: [], entries: [] };
  };
  await findMultiKills("1", 1800, { read });
  assert.deepEqual(sharpReads, [1290]);
});

test("kills in a clip shown on stream aren't the streamer's: the game wasn't on screen long before them", async () => {
  // Discord until 470, then a viewer's clip with an ace in it; the streamer's own game from 1000.
  const away = Array.from({ length: 30 }, (_, index) => 412 + index * 2);
  const read = async (id, start, end, sharp) => {
    if (sharp) return start < 600 ? { kills: [478, 480, 482], deaths: [] } : { kills: [1300, 1305, 1311], deaths: [] };
    return start === 0 ? { kills: [478, 482], deaths: [], away, shown: 60 } : { kills: [1300, 1311], deaths: [], away: [1250, 1252], shown: 290 };
  };
  assert.deepEqual(await findMultiKills("1", 1800, { read }), [{ kills: [1300, 1305, 1311] }]);

  // A stream whose overlay hides the game's top bar never shows it: nothing to go on, so nothing is left out.
  const hidden = async (id, start, end, sharp) => {
    const found = await read(id, start, end, sharp);
    return sharp ? found : { ...found, away: [...away, 1250, 1252], shown: 0 };
  };
  assert.equal((await findMultiKills("1", 1800, { read: hidden })).length, 2);
});
