import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));
vi.mock("@/lib/own-fonts", () => ({ loadOwnFonts: async () => {}, ownFonts: () => [] }));

import { freshPsd, type PsdTemplate } from "./psd-template";
import { DEFAULT_BACKDROP, DEFAULT_TEXT, NO_PHOTO, SPLIT_SHARE, BUILTIN, builtinOf, charactersIn, copyDesign, designName, designsOf, renameDesign, dropTemplate, keepDesign, starterOf, classicDesign, defaultDesign, designOf, framed, freePiece, gameOf, isLight, keptOn, peekOf, photoFor, pieceOf, withoutPiece, setBig, standOutColor, thumbFontFor, turnOf } from "./vod-thumbnail";

const part = (id: string, channel: string, createdAt: string, start: number) => ({ id, channel_id: channel, stream: { createdAt }, start_s: start, created_at: createdAt });

describe("designOf", () => {
  it("starts a thumbnail saved as layers, before this design, again from the default", () => {
    expect(designOf({ layers: [{ id: "a", kind: "text", x: 0, y: 0, w: 10, h: 10 }] })).toEqual(defaultDesign());
    expect(designOf(undefined)).toEqual(defaultDesign());
  });

  it("leaves a design saved before the bold look as it was, and gives one saved since what that look has", () => {
    expect(designOf({ version: 2, line: "GG" })).toEqual({ ...classicDesign(), line: "GG" });
    expect(classicDesign()).toMatchObject({ look: "classic", big: "{game}", line: "{channel}", background: { at: 0.5 }, autoCharacter: false, outline: "none", text: DEFAULT_TEXT });
    expect(designOf({ version: 2, look: "bold", big: "GG" })).toEqual({ ...defaultDesign(), big: "GG" });
    expect(designOf(JSON.parse(JSON.stringify(defaultDesign())))).toEqual(defaultDesign());
    expect(designOf({ version: 2, look: "bold", autoCharacter: false, background: { at: 0.2 }, outline: "white" })).toMatchObject({ autoCharacter: false, background: { at: 0.2 }, outline: "white" });
  });

  it("keeps what a saved design chose and fills in what it lacks", () => {
    const design = designOf({ version: 2, big: "WIN", characters: { character2: { game: "valorant", id: "a", art: "https://x/a.png" }, character3: { game: "chess", id: "b", art: "b" } }, boxes: { words: { x: 1, y: 2, w: 3, h: 4 } } });
    expect(design).toMatchObject({ big: "WIN", line: classicDesign().line, background: { at: 0.5 }, boxes: { words: { x: 1, y: 2, w: 3, h: 4 } } });
    expect(design.characters).toEqual({ character2: { game: "valorant", id: "a", art: "https://x/a.png" } });
  });

  it("keeps the one character of a design saved before there could be several", () => {
    const jett = { game: "valorant", id: "jett", art: "https://x/jett.png" };
    const design = designOf({ version: 2, character: jett, boxes: { character: { x: 5, y: 6, w: 7, h: 8 } }, flipped: ["character"] });
    expect(design).toMatchObject({ characters: { character: jett }, boxes: { character: { x: 5, y: 6, w: 7, h: 8 } }, flipped: ["character"] });
    expect(design).not.toHaveProperty("character");
  });

  it("keeps a League champion saved before other games, with where it was moved", () => {
    const design = designOf({ version: 2, champion: "Jhin", boxes: { champion: { x: 5, y: 6, w: 7, h: 8 } } });
    expect(design.characters.character).toMatchObject({ game: "lol", id: "Jhin", art: expect.stringContaining("/Jhin_0.jpg") });
    expect(design.boxes).toEqual({ character: { x: 5, y: 6, w: 7, h: 8 } });
    expect(design).not.toHaveProperty("champion");
  });

  it("sets the words of a design saved before fonts could be picked in the default ones, and keeps a picked font", () => {
    expect(designOf({ version: 2, big: "WIN" }).text).toEqual(DEFAULT_TEXT);
    expect(designOf({ version: 2, text: { bigFont: "Gilroy Bold", capitals: false } }).text).toEqual({ ...DEFAULT_TEXT, bigFont: "Gilroy Bold", capitals: false });
  });

  it("never lets a saved font name reach a canvas's font as anything but a name", () => {
    const text = designOf({ version: 2, text: { bigFont: '"; 900 40px serif', lineFont: 12, slant: "no" } }).text;
    expect(text).toEqual(DEFAULT_TEXT);
  });
});

describe("withoutPiece", () => {
  const one = (id: string) => ({ game: "valorant" as const, id, art: id });
  const design = { ...defaultDesign(), photo: "p1", left: "l1", badge: "REACT", characters: { character: one("a"), character2: one("b"), character3: one("c") } };

  it("takes one character off and leaves the others where they stand, its place free for the next", () => {
    const { characters } = withoutPiece(design, "character2");
    expect(characters).toEqual({ character: one("a"), character3: one("c") });
    expect(freePiece(characters!)).toBe("character2");
    expect(pieceOf(characters!, one("c"))).toBe("character3");
    expect(pieceOf(characters!, one("b"))).toBeUndefined();
  });

  it("takes an automatic character off for good", () => {
    expect(withoutPiece(defaultDesign(), "character")).toEqual({ characters: {}, autoCharacter: false });
  });

  it("takes a photo off for good, rather than going back to taking the channel's in turn", () => {
    expect(photoFor({ ...design, ...withoutPiece(design, "photo") }, { photos: ["p1", "p2"], turn: 0 })).toBeNull();
  });
});

describe("a video's thumbnail", () => {
  it("is made from the newest template once Template is picked, else the built-in design", () => {
    const template: PsdTemplate = { id: "t1", name: "ZYB VOD", width: 1280, height: 720, sheets: [], layers: [], missing: [] };
    const builtin = { ...defaultDesign(), big: "GG" };
    expect(starterOf({ templates: [template], builtin })).toEqual(freshPsd(template));
    expect(starterOf({ builtin })).toEqual(builtin);
  });
});

describe("a channel's designs", () => {
  const lfl: PsdTemplate = { id: "lfl", name: "LFL", width: 1280, height: 720, sheets: [], layers: [], missing: [] };
  const scrim: PsdTemplate = { ...lfl, id: "scrim", name: "Scrim" };
  const builtin = { ...defaultDesign(), big: "GG" };
  const apply = (settings: object, patch: object) => ({ ...settings, ...patch });

  it("keeps each template as it was set up", () => {
    let settings = { templates: [lfl, scrim], builtin } as object;
    for (const design of [{ ...freshPsd(scrim), words: { Title: "SCRIM" } }, { ...freshPsd(lfl), words: { Title: "LFL" } }]) settings = apply(settings, keepDesign(settings, design));
    expect(designsOf(settings).map(({ id, design }) => [id, "words" in design ? design.words : design.big])).toEqual([[BUILTIN, "GG"], ["lfl", { Title: "LFL" }], ["scrim", { Title: "SCRIM" }]]);
  });

  it("finds the built-in design where channels from before kept it", () => {
    const old = { ...builtin, big: "WIN" };
    expect(builtinOf({ builtin, thumbnail: old })).toEqual(builtin);
    expect(builtinOf({ thumbnail: old })).toEqual(old);
  });

  it("removes a template with its set-up", () => {
    const lflSaved = { version: "psd" as const, template: "lfl", shown: {}, pictures: {}, words: {}, moves: {} };
    const settings = { templates: [lfl, scrim], builtin, designs: { lfl: lflSaved } };
    const dropped = apply(settings, dropTemplate(settings, "lfl"));
    expect(designsOf(dropped).map(({ id }) => id)).toEqual([BUILTIN, "scrim"]);
    expect(dropTemplate(settings, "lfl").designs).toEqual({});
  });

  it("keeps several of its own beside the built-in one, each changed, renamed and removed alone", () => {
    let settings = { builtin } as object;
    const first = copyDesign(settings, builtin, "Ranked");
    settings = apply(settings, first.patch);
    const second = copyDesign(settings, defaultDesign(), "Reacts");
    settings = apply(settings, second.patch);
    const at = (id: string) => designsOf(settings).find((one) => one.id === id)!.design;
    settings = apply(settings, keepDesign(settings, { ...at(first.id), big: "RANKED" } as typeof builtin));
    settings = apply(settings, renameDesign(settings, at(second.id), "News"));
    settings = apply(settings, renameDesign(settings, at(BUILTIN), "Main"));
    expect(designsOf(settings).map(({ id, design }) => [id, designName(design), "big" in design && design.big])).toEqual([[BUILTIN, "Main", "GG"], [first.id, "Ranked", "RANKED"], [second.id, "News", "{short}"]]);
    expect(starterOf(settings)).toEqual(at(second.id));
    settings = apply(settings, dropTemplate(settings, first.id));
    expect(designsOf(settings).map(({ id }) => id)).toEqual([BUILTIN, second.id]);
  });

  it("copies a Photoshop template with its set-up, which then changes apart from the first's", () => {
    let settings = { templates: [lfl], builtin } as object;
    settings = apply(settings, keepDesign(settings, { ...freshPsd(lfl), words: { Title: "LFL" } }));
    const { id, patch } = copyDesign(settings, designsOf(settings)[1].design, "LFL copy");
    settings = apply(settings, patch);
    const copy = designsOf(settings)[2].design as ReturnType<typeof freshPsd>;
    settings = apply(settings, keepDesign(settings, { ...copy, words: { Title: "FINAL" } }));
    settings = apply(settings, renameDesign(settings, designsOf(settings)[2].design, "Final"));
    expect(designsOf(settings).slice(1).map((one) => [one.id, designName(one.design), "words" in one.design && one.design.words])).toEqual([["lfl", "LFL", { Title: "LFL" }], [id, "Final", { Title: "FINAL" }]]);
  });

  it("doesn't bring back a design removed while a change to it waited to be saved", () => {
    const { id, patch } = copyDesign({ builtin }, builtin, "Ranked");
    const settings = apply({ builtin }, patch);
    const held = designsOf(settings).find((one) => one.id === id)!.design;
    const dropped = apply(settings, dropTemplate(settings, id));
    expect(designsOf(apply(dropped, keepDesign(dropped, held))).map((one) => one.id)).toEqual([BUILTIN]);
  });
});

describe("designOf, the background and cut-outs", () => {
  it("gives a design saved before them a plain background, no outline and nothing flipped", () => {
    expect(designOf({ version: 2, big: "WIN" })).toMatchObject({ backdrop: DEFAULT_BACKDROP, outline: "none", flipped: [] });
  });

  it("keeps a saved zoom inside what can be drawn and drops what it doesn't know", () => {
    const design = designOf({ version: 2, backdrop: { zoom: 40, x: -2, y: "top", shade: "night", blur: "yes" }, outline: "rainbow", flipped: ["photo", "words", "photo", "sky"] });
    expect(design.backdrop).toEqual({ zoom: 3, x: 0, y: 0.5, shade: "dim", blur: false });
    expect(design.outline).toBe("none");
    expect(design.flipped).toEqual(["photo"]);
  });

  it("keeps a split background's left side and a badge, and drops a split with nothing to show", () => {
    const design = designOf({ version: 2, split: { source: { at: 1.4 }, x: 0.2 }, badge: "REACT" });
    expect(design.split).toEqual({ source: { at: 1 }, x: 0.2, y: 0.5 });
    expect(design.badge).toBe("REACT");
    expect(designOf({ version: 2, split: { source: { picture: "" } } }).split).toBeNull();
    expect(designOf({ version: 2, split: { source: { picture: "p1" }, x: 0.4, y: 0.6 } }).split).toEqual({ source: { picture: "p1" }, x: 0.4, y: 0.6 });
    expect(designOf({ version: 2, badge: 42, background: { at: "soon" } })).toMatchObject({ badge: "", background: { at: 0.5 } });
  });

  it("gives a badge and a border it doesn't know the plain ones, and keeps a border's colour, thickness and glow within reach", () => {
    expect(designOf({ version: 2, badgeColor: "gold", border: "neon" })).toMatchObject({ badgeColor: "red", border: null });
    expect(designOf({ version: 2, badgeColor: "black" }).badgeColor).toBe("black");
    expect(designOf({ version: 2, border: { color: "#06B6D4", width: 14, glow: 0 } }).border).toEqual({ color: "#06B6D4", width: 14, glow: 0 });
    expect(designOf({ version: 2, border: { color: "red; font: x", width: 400, glow: -1 } }).border).toEqual({ color: "#ffffff", width: 30, glow: 0 });
  });
});

describe("isLight", () => {
  it("puts dark words on the light swatches and white ones on the rest", () => {
    expect(["#facc15", "#22c55e", "#06b6d4", "#ffffff"].map(isLight)).toEqual([true, true, true, true]);
    expect(["#e11d2a", "#ec4899", "#3b82f6", "#8b5cf6", "#111214"].map(isLight)).toEqual([false, false, false, false, false]);
  });
});

describe("framed", () => {
  const frame = { x: 0, y: 0, w: 1920, h: 1080 };

  it("shows the whole frame at zoom 1, wherever it was aimed", () => {
    expect(framed(frame, { zoom: 1, x: 0.9, y: 0.1 })).toEqual(frame);
  });

  it("shows a share of the frame around its aim at a zoom, and never runs past its edges", () => {
    expect(framed(frame, { zoom: 2, x: 0.5, y: 0.5 })).toEqual({ x: 480, y: 270, w: 960, h: 540 });
    expect(framed(frame, { zoom: 2, x: 1, y: 0 })).toEqual({ x: 960, y: 0, w: 960, h: 540 });
  });

  it("fills one side of a split with a narrower share of the frame", () => {
    const side = framed(frame, { zoom: 1, x: 0, y: 0.5 }, 1280 * SPLIT_SHARE, 720);
    expect(side).toMatchObject({ x: 0, y: 0, h: 1080 });
    expect(side.w).toBeCloseTo(1920 * SPLIT_SHARE);
  });

  it("covers the thumbnail from a picture of another shape, inside a storyboard's tile", () => {
    const tall = framed({ x: 100, y: 200, w: 1000, h: 2000 }, { zoom: 1, x: 0.5, y: 0.5 });
    expect(tall.w).toBe(1000);
    expect(tall.h).toBeCloseTo(562.5);
    expect(tall.y).toBeCloseTo(200 + (2000 - 562.5) / 2);
  });
});

describe("setBig", () => {
  // Every letter 0.5 of the size wide, capitals 0.7 of it tall, no slant.
  const measure = (text: string, size: number) => text.length * size * 0.5;
  const set = (text: string) => setBig(text, measure, 280, 900, 0.7, 0);

  it("keeps a short word on one line as tall as the room allows", () => {
    expect(set("WIN")).toEqual({ lines: ["WIN"], size: 400 });
  });

  it("breaks a long one at the space that makes it biggest, when two lines are clearly bigger", () => {
    const long = set("UNBELIEVABLE COMEBACK IN OVERTIME");
    expect(long.lines).toEqual(["UNBELIEVABLE", "COMEBACK IN OVERTIME"]);
    expect(long.size).toBeGreaterThan(set("UNBELIEVABLECOMEBACKINOVERTIME").size * 1.15);
  });

  it("stays on one line when two would be hardly bigger", () => {
    expect(set("GG WP").lines).toEqual(["GG WP"]);
  });
});

describe("keptOn", () => {
  const box = { x: 0, y: 0, w: 400, h: 400 };
  it("pulls a piece dragged off any edge back until a quarter of it shows", () => {
    expect(keptOn({ ...box, x: 1500 }, { x: 1500, y: 100, w: 400, h: 400 })).toMatchObject({ x: 1180, y: 0 });
    expect(keptOn({ ...box, x: -900 }, { x: -900, y: 100, w: 400, h: 400 })).toMatchObject({ x: -300 });
    expect(keptOn({ ...box, y: 900 }, { x: 100, y: 900, w: 400, h: 400 })).toMatchObject({ y: 620 });
    expect(keptOn({ ...box, y: -700 }, { x: 100, y: -700, w: 400, h: 400 })).toMatchObject({ y: -300 });
  });

  it("moves the box by as much as the drawn piece needs, and leaves a piece that shows alone", () => {
    expect(keptOn({ x: 1400, y: 0, w: 600, h: 720 }, { x: 1500, y: 300, w: 200, h: 420 })).toMatchObject({ x: 1100 });
    expect(keptOn({ x: 1000, y: 400, w: 600, h: 600 }, { x: 1000, y: 400, w: 600, h: 600 })).toEqual({ x: 1000, y: 400, w: 600, h: 600 });
    expect(keptOn({ x: 1250, y: 0, w: 40, h: 40 }, { x: 1250, y: 0, w: 40, h: 40 })).toMatchObject({ x: 1240 });
  });
});

describe("photoFor", () => {
  it("takes the channel's photos in turn, so videos next to each other differ", () => {
    const design = defaultDesign();
    const photos = ["a", "b", "c"];
    expect([0, 1, 2, 3, 4].map((turn) => photoFor(design, { photos, turn }))).toEqual(["a", "b", "c", "a", "b"]);
    expect(photoFor({ ...design, photo: "c" }, { photos, turn: 0 })).toBe("c");
    expect(photoFor(design, { photos: [], turn: 3 })).toBeNull();
  });

  it("takes the face found in the stream when the channel has no photos, never on a design saved before it could", () => {
    expect(photoFor(defaultDesign(), { photos: [], turn: 0, face: "f" })).toBe("f");
    expect(photoFor(defaultDesign(), { photos: ["a"], turn: 0, face: "f" })).toBe("a");
    expect(photoFor({ ...defaultDesign(), photo: NO_PHOTO }, { photos: [], turn: 0, face: "f" })).toBeNull();
    expect(photoFor(classicDesign(), { photos: [], turn: 0, face: "f" })).toBeNull();
  });

  it("puts no photo on a design that says none, even with photos to take in turn", () => {
    expect(photoFor({ ...defaultDesign(), photo: NO_PHOTO }, { photos: ["a", "b"], turn: 1 })).toBeNull();
  });
});

describe("turnOf", () => {
  it("counts a video's place among its own channel's, by stream and then by where it starts", () => {
    const parts = [
      part("late-2", "c1", "2026-12-16T18:00:00Z", 7200),
      part("early", "c1", "2026-12-10T18:00:00Z", 0),
      part("other", "c2", "2026-12-01T18:00:00Z", 0),
      part("late-1", "c1", "2026-12-16T18:00:00Z", 0),
    ];
    expect(["early", "late-1", "late-2"].map((id) => turnOf({ id }, parts as never))).toEqual([0, 1, 2]);
    expect(turnOf({ id: "missing" }, parts as never)).toBe(0);
  });
});

describe("charactersIn", () => {
  const list = [
    { id: "Jhin", name: "Jhin" },
    { id: "Tristana", name: "Tristana" },
    { id: "KSante", name: "K'Sante" },
    { id: "Vi", name: "Vi" },
    { id: "MonkeyKing", name: "Wukong" },
  ];
  it("finds characters named in a title, as whole words", () => {
    expect(charactersIn("TRISTANA VS JHIN – victoire 5/7/9", list).map((one) => one.id)).toEqual(["Jhin", "Tristana"]);
    expect(charactersIn("k'sante top !discord", list).map((one) => one.id)).toEqual(["KSante"]);
    expect(charactersIn("victory review video", list)).toEqual([]);
  });
});

describe("gameOf", () => {
  it("knows the games with characters from a stream's category, and no other", () => {
    expect(["League of Legends", "VALORANT", "Deadlock", "Just Chatting"].map(gameOf)).toEqual(["lol", "valorant", "deadlock", null]);
  });
});

describe("peekOf", () => {
  const board = { images: ["s0", "s1"], width: 220, height: 124, cols: 5, rows: 4, interval: 10, count: 27 };
  it("finds the frame nearest a moment on the storyboard's sheets, and stays inside them", () => {
    expect(peekOf(board, 64)).toMatchObject({ sheet: "s0", col: 1, row: 1 });
    expect(peekOf(board, 214)).toMatchObject({ sheet: "s1", col: 1, row: 0 });
    expect(peekOf(board, 99_999)).toMatchObject({ sheet: "s1", col: 1, row: 1 });
    expect(peekOf(board, -5)).toMatchObject({ sheet: "s0", col: 0, row: 0 });
    expect(peekOf({ ...board, images: [] }, 30)).toBeNull();
  });
});

describe("standOutColor", () => {
  it("picks a swatch far round the wheel from the background, and yellow on grey", () => {
    expect(standOutColor([20, 60, 200])).toMatch(/#f97316|#facc15/);
    expect(standOutColor([200, 40, 40])).toMatch(/#06b6d4|#22c55e|#3b82f6/);
    expect(standOutColor([90, 90, 92])).toBe("#facc15");
  });
});

describe("thumbFontFor", () => {
  it("finds our own copy of a Photoshop file's font, in that weight only", () => {
    expect(["Anton-Regular", "BebasNeue-Regular", "Montserrat-Black", "Montserrat-Light", "Mongoose-BoldItalic"].map(thumbFontFor)).toEqual(["Anton", "Bebas Neue", "Montserrat", null, null]);
  });
});
