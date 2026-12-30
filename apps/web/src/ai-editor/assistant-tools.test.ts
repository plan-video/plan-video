/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { World } from "koota";

// The engine's modules reach for these as they load; nothing here draws.
vi.hoisted(() => {
  const target = { addEventListener() {}, removeEventListener() {} };
  const page = { ...target, fonts: target, hidden: false, documentElement: { style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, toggleAttribute() {} } };
  const Stub = class {};
  Object.assign(globalThis, {
    document: page,
    window: { ...page, matchMedia: () => ({ matches: false, ...target }) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    Path2D: Stub, Node: Stub, Text: Stub, Element: Stub, HTMLElement: Stub, HTMLImageElement: Stub, HTMLVideoElement: Stub, HTMLCanvasElement: Stub,
  });
});
vi.mock("somoto", () => ({ toast: Object.assign(() => {}, { error() {}, success() {} }) }));
vi.mock("idb", () => ({ openDB: () => new Promise(() => {}) }));

const { Library, Root, createRuntimeWorld, getEntityChildren } = await import("@plan.video/runtime");
const { mount } = await import("@plan.video/reconciler");
const { compositionBundle } = await import("@/projects/composition");
const { getEditHistory } = await import("@/engine/history");
const { DEFAULT_EFFECTS, RETIRED_EFFECTS } = await import("@/engine/effects");
const { TRANSITION_GROUPS } = await import("@/components/sidebar-right/inspector/transition-types");
const { HOOK_CAMERAS } = await import("@/engine/hook-camera");
const { textStyles } = await import("@/engine/title-styles");
const { CAPTION_TEMPLATES } = await import("@/lib/caption-templates");
const { SOCIAL_STICKERS, STICKER_NETWORKS } = await import("@/lib/social-stickers");
const { emoteNamed } = await import("@/lib/twitch-emotes");
const { ASSISTANT_TOOLS, captionStyleId, effectOptions, fitted, readState, runAssistantTool } = await import("./assistant-tools");

type Schema = { enum?: string[]; items?: Schema; properties?: Record<string, Schema> };
const offered = JSON.parse(readFileSync(new URL("../../../../services/agent/editor-tools.json", import.meta.url), "utf8")) as { name: string; input_schema: Schema }[];
const choices = (tool: string, input: string) => offered.find((entry) => entry.name === tool)!.input_schema.properties![input]!.enum!;

let world: World;
const clip = (source: string, start: number, end: number) => ({ tag: "rect", source, props: { name: source, width: 1080, height: 1920, fill: "#ff0000", opacity: 0.5, start, end }, children: [] });

beforeEach(() => {
  world = createRuntimeWorld(crypto.randomUUID());
  const scene = { tag: "scene", source: "scene", props: { width: 1080, height: 1920, active: true }, children: [clip("one", 0, 4), clip("two", 4, 10)] };
  world.set(Library, { list: () => [], get: () => undefined } as never);
  mount(compositionBundle({ version: 1, children: [scene] }), world);
  // It records from here on.
  getEditHistory(world);
});

const run = (name: string, input: object) =>
  runAssistantTool({ world, dir: "test", signal: new AbortController().signal, picturesLeft: 4, pastChats: async () => "", captionScene: async () => false, emoteChannel: async () => null }, name, input);
const ids = () => {
  const [scene] = getEntityChildren(world, world.get(Root)!);
  return { scene: `e${scene!.id()}`, clips: getEntityChildren(world, scene!).map((entity) => `e${entity.id()}`) };
};
const read = (id: string) => JSON.parse(readState(world, id)) as { props: Record<string, unknown> };

describe("what the model is offered", () => {
  it("is what the editor can run", () => {
    expect(offered.map((tool) => tool.name).sort()).toEqual(Object.keys(ASSISTANT_TOOLS).sort());
  });

  it("names the editor's own styles and effects", () => {
    expect(choices("set_captions", "style").sort()).toEqual(CAPTION_TEMPLATES.map(captionStyleId).sort());
    expect(choices("add_styled_text", "style").sort()).toEqual(textStyles("all").map((style) => style.id).sort());
    expect(choices("add_social_sticker", "style")).toEqual(SOCIAL_STICKERS.map((sticker) => sticker.id));
    expect(offered.find((entry) => entry.name === "add_social_sticker")!.input_schema.properties!.networks!.items!.enum).toEqual(STICKER_NETWORKS.map((network) => network.id));
    expect(choices("set_hook_camera", "move")).toEqual([...HOOK_CAMERAS.map((camera) => camera.id), "none"]);
    expect([...choices("add_effect", "kind"), "autoZoom"].sort()).toEqual(Object.keys(DEFAULT_EFFECTS).filter((kind) => !RETIRED_EFFECTS.includes(kind as never)).sort());
    expect(choices("set_transitions", "type")).toEqual([...TRANSITION_GROUPS.flatMap((group) => group.options.map((option) => option.name)), "none"]);
  });
});

it("finds the emote someone names, and doesn't guess between two", () => {
  const emotes = ["lirikGG", "lirikEGG", "lirikHYPE", "lirikHype"].map((name) => ({ from: "twitch" as const, id: name, name, moving: false }));
  const named = (typed: string) => emoteNamed(emotes, typed)?.name;
  expect(["LIRIKgg", "lirikHype", "egg"].map(named)).toEqual(["lirikGG", "lirikHype", "lirikEGG"]);
  expect(["gg", "hype", "lirik", " "].map(named)).toEqual([undefined, undefined, undefined, undefined]);
});

describe("changing the video", () => {
  it("takes a call back in one undo, and a prop off with null", async () => {
    const [one] = ids().clips;
    expect(await run("update_elements", { updates: [{ id: one, props: { opacity: null, rotation: 20 } }] })).toMatchObject({ error: false });
    expect(read(one!).props).toMatchObject({ rotation: 20 });
    expect(read(one!).props.opacity || undefined).toBeUndefined();
    getEditHistory(world).undo();
    expect(read(one!).props.opacity).toBe(0.5);
    expect(read(one!).props.rotation || undefined).toBeUndefined();
  });

  it.each([
    ["a prop that doesn't exist", { tag: "text", text: "Hi", props: { colour: "red" } }, "colour"],
    ["an element that would load from anywhere", { tag: "html", props: {} }, "html"],
    ["a file the project doesn't have", { tag: "image", props: { src: "https://example.com/a.png" } }, "list_files"],
    ["captions, which spend the person's hours", { tag: "group", children: [{ tag: "captions" }] }, "set_captions"],
  ])("refuses %s, and adds none of the call", async (_, element, says) => {
    const { scene, clips } = ids();
    const result = await run("insert_elements", { parent_id: scene, elements: [{ tag: "text", text: "First" }, element] });
    expect(result.error).toBe(true);
    expect(result.text).toContain(says);
    expect(ids().clips).toEqual(clips);
  });

  it("never deletes the whole video", async () => {
    expect(await run("delete_elements", { ids: [ids().scene] })).toMatchObject({ error: true });
    expect(await run("cut_video", { ranges: [{ from: 0, to: 5 }, { from: 5, to: 60 }] })).toMatchObject({ error: true });
    expect(ids().clips).toHaveLength(2);
  });

  it("says when an element is gone", async () => {
    const [one] = ids().clips;
    await run("delete_elements", { ids: [one] });
    expect((await run("update_elements", { updates: [{ id: one, props: { opacity: 1 } }] })).text).toContain("get_editor_state");
  });

  it("cuts stretches out and closes the gaps", async () => {
    const result = await run("cut_video", { ranges: [{ from: 1, to: 2 }, { from: 6, to: 8 }] });
    expect(result.text).toContain("7 s long now");
    getEditHistory(world).undo();
    expect(readState(world)).toContain("10 s long");
  });

  it("undoes back to a step, and only while that step is there", async () => {
    const history = getEditHistory(world);
    const [one, two] = ids().clips;
    const opacity = (id: string) => read(id).props.opacity;
    await run("update_elements", { updates: [{ id: one, props: { opacity: 0.1 } }] });
    const before = history.lastStep();
    await run("update_elements", { updates: [{ id: one, props: { opacity: 0.2 } }] });
    await run("update_elements", { updates: [{ id: two, props: { opacity: 0.3 } }] });
    history.undoTo(before);
    expect([opacity(one!), opacity(two!)]).toEqual([0.1, 0.5]);
    expect(history.lastStep()).toBe(before);
    history.undo();
    await run("update_elements", { updates: [{ id: two, props: { opacity: 0.4 } }] });
    history.undoTo(before);
    expect(opacity(two!)).toBe(0.4);
  });
});

it("keeps what it reads within its room, and says what was left out", () => {
  const child = (id: number) => ({ id: `e${id}`, tag: "group", props: {}, children: [{ id: `e${id}x`, tag: "text", props: {}, text: "x".repeat(200) }] });
  const view = { id: "e0", tag: "scene", props: {}, children: Array.from({ length: 50 }, (_, index) => child(index + 1)) };
  const outer = JSON.parse(fitted(view, 5000)) as { children: { more: number }[] };
  expect(outer.children).toHaveLength(50);
  expect(outer.children[0]!.more).toBe(1);
  const cut = fitted(view, 1000);
  expect(cut.length).toBeLessThan(1100);
  expect((JSON.parse(cut) as { more: string }).more).toMatch(/more elements/);
});

it("gives an effect only settings it has", () => {
  expect(effectOptions("slowMotion", { speed: "0.25", motion: "smooth", strength: "strong" })).toMatchObject({ speed: 0.25, ramp: "smooth" });
  expect(effectOptions("slowMotion", { strength: "strong" })).not.toHaveProperty("strength");
  expect(effectOptions("bars", { strength: "strong" })).toMatchObject({ size: "strong" });
});
