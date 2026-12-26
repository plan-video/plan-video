/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ marked: true, maker: null as null | { madeIn: string; markSide: string } }));

vi.mock("@/lib/paid-tools", () => ({ downloadsMarked: () => state.marked }));
vi.mock("@/projects/host", () => ({ projectMaker: async () => state.maker }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/lib/clips-allowance", () => ({ showClipsOut: () => null }));
vi.mock("@/lib/guest", () => ({ askForAccount: () => {}, inGuestMode: () => false }));

vi.stubGlobal("document", { fonts: { load: async () => [] } });

const { markSide, watermarkFor } = await import("./watermark");

// The words measure 200 wide, so the mark spans about x 790–1020 on the right, 60–290 on the left, y 150–195.
const ctx = { save() {}, restore() {}, measureText: () => ({ width: 200 }) } as unknown as CanvasRenderingContext2D;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe("the corner the plan.video mark takes", () => {
  it("is the top right while nothing sits there, even with the tag in the top left", () => {
    expect(markSide(ctx, [])).toBe("right");
    expect(markSide(ctx, [box(60, 150, 300, 84), box(0, 1400, 1080, 200)])).toBe("right");
  });

  it("moves to the top left when the tag or a picture is put in the top right", () => {
    expect(markSide(ctx, [box(700, 150, 320, 84)])).toBe("left");
  });

  it("stays right when the top left is just as taken, as by a hook across the top", () => {
    expect(markSide(ctx, [box(40, 120, 1000, 120)])).toBe("right");
    expect(markSide(ctx, [box(700, 150, 320, 84), box(0, 130, 400, 120)])).toBe("right");
  });
});

describe("what a download carries", () => {
  it("is the mark on Free, whether Clip Studio or the editor made the project", async () => {
    state.marked = true;
    state.maker = null;
    expect(await watermarkFor("mine")).toBeTypeOf("function");
    state.maker = { madeIn: "clip-studio", markSide: "left" };
    expect(await watermarkFor("clip")).toBeTypeOf("function");
  });

  it("is nothing on a paid plan", async () => {
    state.marked = false;
    expect(await watermarkFor("mine")).toBeUndefined();
  });
});
