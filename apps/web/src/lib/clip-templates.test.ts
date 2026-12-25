/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/account-sync-bus", () => ({ queueAccountSync: () => {} }));
vi.mock("@/lib/guest", () => ({ ownerOf: (userId?: string) => userId }));
const stored = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });

const { addedClip, clipFromMoment, editorCaptionStyle } = await import("./clip-studio");
const templates = await import("./clip-templates");
const { applyLook, clipTemplatesKey, deleteClipTemplate, hasLook, isClipTemplateRow, loadClipTemplates, lookOf, myClipTemplates, newClipsTemplate, preferredLayout } = templates;
const { myProjectTemplates, renameClipTemplate, restoreClipTemplateRows, saveClipTemplate, saveProjectTemplate, startNewClipsWith, styledLook, updateClipTemplate } = templates;

import type { ClipEdit } from "./clip-studio";
import type { ClipLook } from "./clip-templates";
import type { StreamMoment, StreamVideo } from "./stream-clips";

const video: StreamVideo = { id: "1", title: "Stream", seconds: 3600, channel: "tarik", login: "tarik", game: "VALORANT" };
const moment: StreamMoment = { start: 1010, end: 1035, score: 80, title: "No way", caption: "", reason: "", words: [{ text: "no", start: 1010.2, end: 1010.5, speaker: "b" }], quiet: ["b"] };
const facecam = { x: 0.02, y: 0.05, width: 0.2, height: 0.25 };
const ui = { x: 0.4, y: 0, width: 0.2, height: 0.08 };

/** A clip someone made their own: game UI layout, yellow captions up top, a sliding hook, agents' names on kills. */
function styledClip(): ClipEdit {
  const clip = clipFromMoment(moment, video);
  clip.layout = "game-ui";
  clip.crops = { facecam, ui };
  clip.looked = true;
  clip.captions = { ...clip.captions, style: "yellow", size: 90, color: "#FFE14D", words: 2, y: 0.2 };
  clip.hook = { ...clip.hook, text: "Ace!", look: "comic", motion: "slide", seconds: 2 };
  clip.killfeed = { on: true, looked: true, kills: [], names: "agents", animation: "fade", vibrate: true, shine: true, flash: true };
  return clip;
}

describe("clip templates", () => {
  it("save a clip's look without what's that clip's own, and survive a reload", () => {
    loadClipTemplates("u1");
    const template = saveClipTemplate("  My   look ", { ...styledClip(), captions: { ...styledClip().captions, track: 3, tracks: [2, 3] } })!;
    expect(template.name).toBe("My look");
    expect(template.layout).toBe("game-ui");
    // The facecam is looked for in every clip; the game's UI sits in the same place every stream.
    expect(template.crops).toEqual({ ui });
    expect(template.captions).not.toHaveProperty("off");
    // Which audio track the voice is on is the recording's, not the look's.
    expect(template.captions).not.toHaveProperty("track");
    expect(template.captions).not.toHaveProperty("tracks");
    expect(template.hook).not.toHaveProperty("text");
    startNewClipsWith(template.id);
    const saved: unknown[] = JSON.parse(stored.get(clipTemplatesKey("u1"))!);
    expect(saved.every(isClipTemplateRow)).toBe(true);
    stored.set(clipTemplatesKey("u2"), stored.get(clipTemplatesKey("u1"))!);
    loadClipTemplates("u2");
    expect(myClipTemplates()).toEqual([template]);
    expect(newClipsTemplate()).toBe(template.id);
  });

  it("rename, update from another clip, and delete with undo, which brings back what new clips start with", () => {
    loadClipTemplates("u3");
    const template = saveClipTemplate("A", styledClip())!;
    startNewClipsWith(template.id);
    expect(renameClipTemplate(template.id, "   ")).toBe(false);
    renameClipTemplate(template.id, "B");
    const plain = clipFromMoment(moment, video);
    updateClipTemplate(template.id, plain);
    expect(myClipTemplates()[0]).toMatchObject({ name: "B", layout: null, captions: { style: plain.captions.style } });
    const gone = deleteClipTemplate(template.id);
    expect(myClipTemplates()).toEqual([]);
    expect(newClipsTemplate()).toBeUndefined();
    restoreClipTemplateRows(gone);
    expect(myClipTemplates()[0]?.name).toBe("B");
    expect(newClipsTemplate()).toBe(template.id);
  });

  it("from the editor replace the one with their name, stay out of the clips' list, and drop one that can't be read", () => {
    loadClipTemplates("u5");
    const size = { width: 1080, height: 1920 };
    const first = saveProjectTemplate("Mine", { size, camera: "pushIn" })!;
    const second = saveProjectTemplate(" mine ", { size, camera: "pullOut" })!;
    expect(second.id).toBe(first.id);
    expect(myProjectTemplates()).toEqual([second]);
    expect(myClipTemplates()).toEqual([]);
    // A copy of the app from before these still takes the row for one of its own.
    const { project: _project, ...old } = second;
    expect(isClipTemplateRow(old)).toBe(true);
    expect(isClipTemplateRow({ ...second, project: { size, captions: { props: {}, children: [{ tag: "a b", props: {}, children: [] }] } } })).toBe(false);
  });

  it("refuse an empty name", () => {
    loadClipTemplates("u4");
    expect(saveClipTemplate(" ", styledClip())).toBeUndefined();
  });

  it("give a new clip the look and keep its own words, title, switched-off voices and audio track", () => {
    const look = lookOf(styledClip());
    const clip = applyLook(clipFromMoment(moment, video), look);
    expect(clip.captions).toMatchObject({ style: "yellow", size: 90, color: "#FFE14D", words: 2, y: 0.2, off: ["b"] });
    const mine = clipFromMoment(moment, video);
    mine.captions.track = 2;
    mine.captions.tracks = [2, 3];
    // A look saved while the track went with it still leaves each clip's own.
    expect(applyLook(mine, { ...look, captions: { ...look.captions, track: 3 } as ClipLook["captions"] }).captions).toMatchObject({ track: 2, tracks: [2, 3] });
    expect(applyLook(clipFromMoment(moment, video), { ...look, captions: { ...look.captions, track: 3 } as ClipLook["captions"] }).captions).not.toHaveProperty("track");
    expect(clip.hook).toMatchObject({ on: true, text: "No way", look: "comic", motion: "slide", seconds: 2 });
    // The kills aren't read yet, so the killfeed stays off until they are, then shows the saved way.
    expect(clip.killfeed).toEqual({ on: false, looked: false, kills: [], names: "agents", animation: "fade", vibrate: true, shine: true, flash: true });
    // Its facecam hasn't been looked for, so the finder puts the layout in when it is.
    expect(clip.layout).toBe("blurred");
    expect(hasLook(clip, look)).toBe(false);
    // Picked for this one clip, the layout goes on now; its facecam box can be dragged into place.
    expect(applyLook(clipFromMoment(moment, video), look, true).layout).toBe("game-ui");
  });

  it("carry the channel tag's look but never its name, which stays each clip's own", () => {
    const styled = { ...styledClip(), tag: { on: true, name: "tarik", logo: "kick" as const, look: "dark" as const, size: 100, x: 0.5, y: 0.8, animation: "slide" as const } };
    const look = lookOf(styled);
    expect(look.tag).not.toHaveProperty("name");
    const named = () => ({ ...clipFromMoment(moment, video), tag: { ...styled.tag, on: false, name: "other" } });
    expect(applyLook(named(), look).tag).toEqual({ ...styled.tag, name: "other" });
    expect(applyLook(clipFromMoment(moment, video), look).tag).not.toHaveProperty("name");
    // A template saved before tags were leaves the clip's own.
    const { tag: _tag, ...old } = look;
    expect(applyLook(named(), old).tag).toMatchObject({ on: false, name: "other" });
    expect(isClipTemplateRow({ id: "t", name: "A", createdAt: "", updatedAt: "", ...look })).toBe(true);
    expect(isClipTemplateRow({ id: "t", name: "A", createdAt: "", updatedAt: "", ...look, tag: { ...look.tag, look: "glow" } })).toBe(false);
    const faded = (opacity: unknown) => isClipTemplateRow({ id: "t", name: "A", createdAt: "", updatedAt: "", ...look, tag: { ...look.tag, opacity } });
    expect(faded(0.4)).toBe(true);
    expect(faded(4)).toBe(false);
    expect(faded("0.4")).toBe(false);
  });

  it("carry how pictures and chat messages look, never the pictures or messages themselves", () => {
    const blob = new Blob();
    const sticker = { x: 0.5, y: 0.3, size: 600, look: "sticker" as const, animation: "wiggle" as const };
    const styled: ClipEdit = {
      ...styledClip(),
      images: [{ id: "p", blob, width: 100, height: 100, on: "captions", at: 1012, style: sticker }],
      chats: [{ id: "c", text: "W", at: 1012, x: null, y: null }],
      chatLook: { platform: "tiktok", name: "fans", badges: ["level-24"], sound: "bubble", comeIn: "bounce" },
    };
    // Styled on its own, without "use on all": the template still takes that picture's look.
    const look = lookOf(styled);
    expect(look.pictureStyle).toEqual(sticker);
    expect(look).not.toHaveProperty("images");
    expect(look).not.toHaveProperty("chats");

    const target = clipFromMoment(moment, video);
    target.images = [
      { id: "h", blob, width: 100, height: 100, on: "hook", at: 1010 },
      { id: "q", blob, width: 100, height: 100, on: "captions", at: 1020 },
    ];
    target.chats = [{ id: "d", text: "LOL", at: 1020, x: null, y: null }];
    applyLook(target, look);
    expect(target.pictureStyle).toEqual(sticker);
    expect(target.images.map((image) => [image.id, image.style])).toEqual([
      ["h", undefined],
      ["q", sticker],
    ]);
    expect(target.chats).toEqual([{ id: "d", text: "LOL", at: 1020, x: null, y: null }]);
    expect(target.chatLook).toEqual(styled.chatLook);
    target.chatLook!.badges!.push("moderator");
    expect(look.chatLook?.badges).toEqual(["level-24"]);
    target.chatLook!.badges!.pop();
    const anyLayout = { ...look, layout: null };
    expect(hasLook(target, anyLayout)).toBe(true);
    expect(hasLook(target, { ...anyLayout, chatLook: { ...look.chatLook, name: "other" } })).toBe(false);
    expect(hasLook(target, { ...anyLayout, pictureStyle: { ...sticker, look: "circle" } })).toBe(false);

    // A template saved before these were leaves the clip's own.
    const { pictureStyle: _picture, chatLook: _chat, ...old } = look;
    const own = { ...clipFromMoment(moment, video), chatLook: { name: "mine" } };
    expect(applyLook(own, old).chatLook).toEqual({ name: "mine" });
    expect(own.pictureStyle).toBeUndefined();

    const row = (change: Partial<ClipLook>) => isClipTemplateRow({ id: "t", name: "A", createdAt: "", updatedAt: "", ...look, ...change });
    expect(row({})).toBe(true);
    expect(row({ pictureStyle: { ...sticker, look: "glow" as never } })).toBe(false);
    expect(row({ chatLook: { sound: "airhorn" as never } })).toBe(false);
    expect(row({ chatLook: { comeIn: "spin" as never } })).toBe(false);
    expect(row({ chatLook: { volume: 3 } })).toBe(false);
  });

  it("never put a hook on a clip picked by hand, whose title is only a time", () => {
    const look = lookOf(styledClip());
    expect(applyLook(addedClip(100, 30, video, "Clip at 1:40"), look).hook.on).toBe(false);
    const off = lookOf({ ...styledClip(), hook: { ...styledClip().hook, on: false } });
    expect(applyLook(clipFromMoment(moment, video), off).hook.on).toBe(false);
  });

  it("move a clip already looked at to the layout only when its facecam was found, keeping where it was", () => {
    const look = lookOf(styledClip());
    const withCam = { ...clipFromMoment(moment, video), layout: "split", looked: true, crops: { facecam: { x: 0.7, y: 0.6, width: 0.25, height: 0.3 } } };
    applyLook(withCam, look);
    expect(withCam.layout).toBe("game-ui");
    expect(withCam.crops).toEqual({ ui, facecam: { x: 0.7, y: 0.6, width: 0.25, height: 0.3 } });
    expect(hasLook(withCam, look)).toBe(true);
    const noCam = { ...clipFromMoment(moment, video), layout: "blurred", looked: true, crops: {} };
    applyLook(noCam, look);
    expect(noCam.layout).toBe("blurred");
  });

  it("put the template's layout in when the finder found a facecam, and leave the rest to the finder", () => {
    const found = { layout: "split" as const, crops: { facecam } };
    expect(styledLook(found, "circle-facecam")).toEqual({ layout: "circle-facecam", crops: { facecam } });
    expect(styledLook(found, "game-ui", { ui, facecam2: ui })).toEqual({ layout: "game-ui", crops: { ui, facecam } });
    // No one on camera, a layout without one, or none saved: the finder's own choice.
    expect(styledLook({ layout: "blurred" as const, crops: {} }, "game-ui")).toEqual({ layout: "blurred", crops: {} });
    expect(styledLook(found, "fullscreen")).toBe(found);
    expect(styledLook(found, null)).toBe(found);
  });

  it("keep the clip's own facecam layout when the facecam is looked for again", () => {
    const look = lookOf(styledClip());
    const clip = { ...clipFromMoment(moment, video), layout: "circle-facecam" };
    expect(preferredLayout(clip, look).layout).toBe("circle-facecam");
    expect(preferredLayout({ ...clip, layout: "blurred" }, look)).toEqual({ layout: "game-ui", crops: { ui } });
    expect(preferredLayout({ ...clip, layout: "blurred" }, undefined)).toEqual({ layout: null, crops: {} });
  });

  it("carry where the kills were moved and their size, and leave a clip's own place when the template has none", () => {
    const placed = styledClip();
    placed.killfeed = { ...placed.killfeed!, x: 0.3, y: 0.6, size: 1.5 };
    const look = lookOf(placed);
    expect(look.killfeed).toMatchObject({ x: 0.3, y: 0.6, size: 1.5 });
    expect(applyLook(clipFromMoment(moment, video), look).killfeed).toMatchObject({ x: 0.3, y: 0.6, size: 1.5 });
    const row = (killfeed: object) => isClipTemplateRow({ id: "t", name: "A", createdAt: "", updatedAt: "", ...look, killfeed: { ...look.killfeed, ...killfeed } });
    expect(row({})).toBe(true);
    expect(row({ size: 9 })).toBe(false);
    expect(row({ x: -2 })).toBe(false);

    const unmoved = lookOf(styledClip());
    expect(unmoved.killfeed).not.toHaveProperty("x");
    expect(applyLook(placed, unmoved).killfeed).toMatchObject({ x: 0.3, y: 0.6, size: 1.5 });
  });

  it("refuse saved rows that don't hold up", () => {
    loadClipTemplates("u5");
    const template = saveClipTemplate("A", styledClip())!;
    expect(isClipTemplateRow({ ...template, name: "" })).toBe(false);
    expect(isClipTemplateRow({ ...template, layout: "nope" })).toBe(false);
    expect(isClipTemplateRow({ ...template, crops: { ui: { x: "0" } } })).toBe(false);
    expect(isClipTemplateRow({ ...template, captions: { ...template.captions, color: "red; background: url(x)" } })).toBe(false);
    expect(isClipTemplateRow({ ...template, killfeed: { ...template.killfeed, animation: "spin" } })).toBe(false);
  });

  it("keep the person's own text styles and scan choices apart from templates, and put a picked style on a clip as its own copy", async () => {
    const { getTextLook } = await import("@plan.video/runtime");
    const { postCaptions, postHook } = await import("./clip-studio");
    const { NEW_OWN_STYLE, ownLook } = await import("./text-styles");
    const { applyStylePicks, deleteTextStyle, myTextStyles, rememberStyle, saveScanSettings, saveTextStyle, scanSettings } = templates;
    loadClipTemplates("u6");
    const mine = { ...NEW_OWN_STYLE, font: "Anton" as const, weight: 400, lit: "#00FF88", glow: { color: "#FF00AA", size: 60 } };
    const row = saveTextStyle(mine)!;
    saveScanSettings({ streamer: " wahibah ", channel: "wahibah", about: "", writing: "Hype", language: "de", captions: `own:${row.id}`, title: `own:${row.id}` });
    stored.set(clipTemplatesKey("u6"), JSON.stringify([...JSON.parse(stored.get(clipTemplatesKey("u6"))!), { ...row, id: "bad", style: { ...mine, fill: "red" } }]));
    templates.reloadClipTemplates("u6");
    expect(myTextStyles().map((entry) => entry.id)).toEqual([row.id]);
    expect(myClipTemplates()).toEqual([]);

    // A name is kept with the style, survives a reload, and can be cleared; one too long from storage is refused.
    saveTextStyle(mine, row.id, "  Neon pop  ");
    templates.reloadClipTemplates("u6");
    expect(myTextStyles()[0]).toMatchObject({ id: row.id, name: "Neon pop", style: mine });
    saveTextStyle(mine, row.id, " ");
    expect(myTextStyles()[0]).not.toHaveProperty("name");
    expect(isClipTemplateRow({ ...row, name: "x".repeat(41) })).toBe(false);
    expect(isClipTemplateRow({ ...row, name: 7 })).toBe(false);
    expect(scanSettings()).toMatchObject({ streamer: "wahibah", language: "de" });

    const clip = applyStylePicks(clipFromMoment(moment, video), scanSettings());
    expect(clip.captions).toMatchObject({ on: true, style: "own", own: mine });
    expect(clip.hook.own).toEqual(mine);
    const captions = postCaptions(clip)!;
    expect(captions).toMatchObject({ preset: "spotlight", colors: ["#00FF88"] });
    expect(getTextLook(captions.look)).toEqual(ownLook(mine));
    expect(getTextLook(postHook(clip)!.look)).toEqual(ownLook(mine));

    // Deleting the style leaves clips their copy; a pick of plan.video's own takes the copy away.
    deleteTextStyle(row.id);
    expect(applyStylePicks(clip, scanSettings()).captions.own).toEqual(mine);
    applyStylePicks(clip, { captions: "yellow", title: "comic" });
    expect(clip.captions).not.toHaveProperty("own");
    expect(clip.captions.style).toBe("yellow");
    expect(clip.hook).not.toHaveProperty("own");
    expect(clip.hook.look).toBe("comic");
    applyStylePicks(clip, { captions: "none", title: "none" });
    expect([clip.captions.on, clip.hook.on]).toEqual([false, false]);
    // A style picked for a clip whose captions and title are off, as a template can leave them, turns them on.
    applyStylePicks(clip, { captions: "yellow", title: "comic" });
    expect([clip.captions.on, clip.hook.on]).toEqual([true, true]);

    // What to find is kept too, and a style picked in the editor changes nothing but that style; a kind that isn't one, from storage, is refused.
    saveScanSettings({ ...scanSettings(), find: "highlights" });
    // One from the editor's library starts new clips as it looks there, without a look of its own too.
    for (const template of [{ look: "commentary", preset: "box", colors: ["#FF2D87"] }, { preset: "accent" }] as const) {
      const id = editorCaptionStyle(template as never);
      const picked = applyStylePicks(clipFromMoment(moment, video), { captions: id });
      expect(picked.captions.style).toBe(id);
      expect(postCaptions(picked)).toMatchObject(template);
    }
    rememberStyle({ captions: "yellow" });
    templates.reloadClipTemplates("u6");
    expect(scanSettings()).toMatchObject({ find: "highlights", language: "de", captions: "yellow", title: `own:${row.id}` });
    const rows = JSON.parse(stored.get(clipTemplatesKey("u6"))!) as { find?: string }[];
    expect(rows.filter((entry) => entry.find).map((entry) => isClipTemplateRow({ ...entry, find: "everything" }))).toEqual([false]);
  });

  it("keep a text style in a font from a file all the way to the export, and refuse a font name that isn't one", async () => {
    const { getTextLook } = await import("@plan.video/runtime");
    const { postCaptions, postHook } = await import("./clip-studio");
    const { NEW_OWN_STYLE, ownLook } = await import("./text-styles");
    const { applyStylePicks, myTextStyles, saveTextStyle } = templates;
    loadClipTemplates("u7");
    const mine = { ...NEW_OWN_STYLE, font: "Gilroy ExtraBold", weight: 400 };
    const row = saveTextStyle(mine)!;
    stored.set(clipTemplatesKey("u7"), JSON.stringify([...JSON.parse(stored.get(clipTemplatesKey("u7"))!), { ...row, id: "bad", style: { ...mine, font: '"Inter", 900 40px serif' } }]));
    templates.reloadClipTemplates("u7");
    expect(myTextStyles().map((entry) => entry.id)).toEqual([row.id]);

    const clip = applyStylePicks(clipFromMoment(moment, video), { captions: `own:${row.id}`, title: "none" });
    const look = getTextLook(postCaptions(clip)!.look);
    expect(look).toEqual(ownLook(mine));
    expect(look?.font).toBe("Gilroy ExtraBold");

    // Picked straight for plan.video's styles, it keeps their outlines, and a saved look keeps it.
    applyStylePicks(clip, { captions: "yellow", title: "comic" });
    clip.captions.font = clip.hook.font = "Gilroy ExtraBold";
    clip.hook.text = "No way";
    expect(getTextLook(postCaptions(clip)!.look)).toMatchObject({ font: "Gilroy ExtraBold", strokes: getTextLook("yellow")!.strokes });
    expect(getTextLook(postHook(clip)!.look)).toMatchObject({ font: "Gilroy ExtraBold", strokes: getTextLook("comic")!.strokes });
    expect(getTextLook(postCaptions({ ...clip, captions: { ...clip.captions, style: "subtle" } })!.look)?.font).toBe("Gilroy ExtraBold");
    const saved = saveClipTemplate("Gilroy", clip)!;
    templates.reloadClipTemplates("u7");
    expect(myClipTemplates()[0]).toMatchObject({ captions: { font: "Gilroy ExtraBold" }, hook: { font: "Gilroy ExtraBold" } });
    expect(hasLook(clip, saved)).toBe(true);
    expect(hasLook({ ...clip, hook: { ...clip.hook, font: "Anton" } }, saved)).toBe(false);
    expect(isClipTemplateRow({ ...saved, hook: { ...saved.hook, font: '"Inter", 900 40px serif' } })).toBe(false);
    // A style picked again comes in its own face.
    applyStylePicks(clip, { captions: "yellow", title: "comic" });
    expect([clip.captions.font, clip.hook.font]).toEqual([undefined, undefined]);
  });
});
