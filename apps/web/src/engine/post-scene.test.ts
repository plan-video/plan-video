/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";
import { createRuntimeDocument } from "@plan.video/reconciler";
import { Trim, createRuntimeWorld } from "@plan.video/runtime";

import { hasSomethingToPost } from "./post-scene";

import type { SceneNode } from "@plan.video/runtime";

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ["Element", "HTMLElement", "HTMLCanvasElement", "HTMLImageElement", "HTMLVideoElement"]) vi.stubGlobal(name, class {});

function project() {
  const world = createRuntimeWorld("post-scene");
  const document = createRuntimeDocument(world);
  const add = (parent: SceneNode, tag: string) => {
    const node = document.createElement(tag) as SceneNode;
    document.insertNode(parent, node);
    return node;
  };
  const addScene = () => {
    const scene = add(document.stage, "Scene");
    add(scene, "SolidPaint");
    return scene;
  };
  return { world, document, add, addScene, ready: () => hasSomethingToPost(world) };
}

describe("whether a project has anything to post", () => {
  it("has nothing without a scene, or with one that only has its background", () => {
    const { addScene, ready } = project();
    expect(ready()).toBe(false);
    addScene();
    expect(ready()).toBe(false);
  });

  it("has nothing in an empty scene with a set length", () => {
    const { addScene, ready } = project();
    addScene().entity.add(Trim({ start: 0, end: 90 }));
    expect(ready()).toBe(false);
  });

  it("follows a layer being added and removed", () => {
    const { document, add, addScene, ready } = project();
    const scene = addScene();
    const layer = add(scene, "Group");
    expect(ready()).toBe(false);
    const clip = add(layer, "Rect");
    expect(ready()).toBe(true);
    document.removeNode(layer, clip);
    expect(ready()).toBe(false);
  });

  it("counts a picture painted straight on the scene", () => {
    const { add, addScene, ready } = project();
    add(addScene(), "ImagePaint");
    expect(ready()).toBe(true);
  });
});
