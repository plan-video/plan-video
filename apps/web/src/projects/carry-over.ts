/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A project made again from the same clip keeps the layers added to the last one in the editor.

import { AssetLibrary } from "@plan.video/assets";

import { importFiles } from "@/engine/asset-actions";

import { createBrowserProjectFS } from "./browser";
import { readBrowserComposition, writeBrowserComposition, type SavedComposition, type SavedNode } from "./composition";

/** A layer added in the editor, with where it sat: its parents and the layer just before it, by tag and name. */
export type Addition = { node: SavedNode; parents: string[]; after: string | null };

const keyOf = (node: SavedNode) => `${node.tag}|${typeof node.props.name === "string" ? node.props.name : ""}`;

function strings(value: unknown, into: string[]): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((entry) => strings(entry, into));
  else if (value && typeof value === "object") Object.values(value).forEach((entry) => strings(entry, into));
  return into;
}

/** Every string in a layer's props and its children's: the asset paths among them name its files. */
function propStrings(node: SavedNode, into: string[] = []): string[] {
  strings(node.props, into);
  node.children.forEach((child) => propStrings(child, into));
  return into;
}

/**
 * The layers in `saved` that weren't among the `made` sources, outermost first. One using a file the made
 * layers use (a split of the video, a copy of the captions) is left out: the new project has its own.
 */
export function editorAdditions(saved: SavedComposition, made: ReadonlySet<string>): Addition[] {
  const used = new Set<string>();
  const walkMade = (node: SavedNode) => {
    if (!made.has(node.source)) return;
    strings(node.props, []).forEach((value) => used.add(value));
    node.children.forEach(walkMade);
  };
  saved.children.forEach(walkMade);

  const additions: Addition[] = [];
  const walk = (children: SavedNode[], parents: string[]) => {
    let after: string | null = null;
    for (const node of children) {
      if (made.has(node.source)) {
        walk(node.children, [...parents, keyOf(node)]);
        after = keyOf(node);
      } else if (!propStrings(node).some((value) => used.has(value))) additions.push({ node, parents, after });
    }
  };
  walk(saved.children, []);
  return additions;
}

/** A node among `children` with `key`, or the only one of its tag: a new project's scene has a new name. */
function find(children: SavedNode[], key: string): SavedNode | undefined {
  const exact = children.find((child) => keyOf(child) === key);
  if (exact) return exact;
  const tag = key.slice(0, key.indexOf("|"));
  const same = children.filter((child) => child.tag === tag);
  return same.length === 1 ? same[0] : undefined;
}

/** `next` with the additions put back where they sat, as near as its layers allow; fresh sources, none active. */
export function withAdditions(next: SavedComposition, additions: Addition[]): SavedComposition {
  const out: SavedComposition = structuredClone(next);
  const taken = new Set<string>();
  const collect = (node: SavedNode) => {
    taken.add(node.source);
    node.children.forEach(collect);
  };
  out.children.forEach(collect);
  let stamp = 0;
  const restamp = (node: SavedNode): SavedNode => {
    let source: string;
    do source = `index.tsx:s${++stamp}`;
    while (taken.has(source));
    taken.add(source);
    const { active: _active, ...props } = node.props;
    return { ...node, props, source, children: node.children.map(restamp) };
  };

  // Several added in a row follow one another, in their order.
  const last = new Map<string, SavedNode>();
  for (const { node, parents, after } of additions) {
    let siblings = out.children;
    for (const key of parents) {
      const parent = find(siblings, key);
      if (!parent) break;
      siblings = parent.children;
    }
    const place = `${parents.join("\n")}\n\n${after}`;
    const previous = last.get(place);
    const anchor = previous ?? (after === null ? undefined : find(siblings, after));
    const at = anchor ? siblings.indexOf(anchor) + 1 : after === null ? 0 : siblings.length;
    const added = restamp(node);
    siblings.splice(at, 0, added);
    last.set(place, added);
  }
  return out;
}

/**
 * Carries the layers added in the editor to project `from` into project `to`, their files copied along.
 * `made`: the sources of the layers `from` was made with. Answers how many layers came along.
 */
export async function carryEditorAdditions(from: string, to: string, made: ReadonlySet<string>): Promise<number> {
  const [saved, next] = await Promise.all([readBrowserComposition(from), readBrowserComposition(to)]);
  if (!saved || !next) return 0;
  const additions = editorAdditions(saved, made);
  if (!additions.length) return 0;

  const source = new AssetLibrary(createBrowserProjectFS(from));
  const target = new AssetLibrary(createBrowserProjectFS(to));
  const moved = new Map<string, string>();
  try {
    await Promise.all([source.load(), target.load()]);
    for (const value of new Set(additions.flatMap(({ node }) => propStrings(node)))) {
      const asset = source.get(value);
      if (!asset || asset.path !== value) continue;
      const file = await source.file(asset);
      // One at a time, so each lands in its own folder under its own name.
      const [copied] = await importFiles(target, [file], asset.path.includes("/") ? asset.path.slice(0, asset.path.lastIndexOf("/")) : "");
      if (copied) moved.set(value, copied.path);
    }
  } finally {
    await Promise.all([source.dispose(), target.dispose()]);
  }

  const repoint = (value: unknown): unknown => {
    if (typeof value === "string") return moved.get(value) ?? value;
    if (Array.isArray(value)) return value.map(repoint);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, repoint(entry)]));
    return value;
  };
  const repointNode = (node: SavedNode): SavedNode => ({ ...node, props: repoint(node.props) as SavedNode["props"], children: node.children.map(repointNode) });
  await writeBrowserComposition(to, withAdditions(next, additions.map((addition) => ({ ...addition, node: repointNode(addition.node) }))));
  return additions.length;
}

/** The sources of every layer in the project, as Clip Studio wrote them. */
export async function compositionSources(dir: string): Promise<string[]> {
  const saved = await readBrowserComposition(dir);
  const sources: string[] = [];
  const walk = (node: SavedNode) => {
    sources.push(node.source);
    node.children.forEach(walk);
  };
  saved?.children.forEach(walk);
  return sources;
}
