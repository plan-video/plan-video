/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Clips that aren't in the project yet, as tiles like the project's files: press one to watch it large, + to add it.

import { Show, createSignal, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { isPartialAsset } from "@plan.video/assets";
import { Computed, getActiveEntity, store } from "@plan.video/runtime";

import { ScoreBadge } from "@/components/clips/clip-card";
import { insertAsset } from "@/engine/insert-asset";
import { useUsedAssets } from "@/engine/hooks";
import { useLibrary } from "@/engine/library";
import { createScene, hasSize, sizeOf } from "@/engine/new-scene";
import { offerSplit } from "@/engine/stream-layout";
import { clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ClipsRefused } from "@/lib/stream-clips";

import { MEDIA_GRID, MEDIA_GRID_CLASS, TILE_NAME, TILE_PICTURE, TileAdd, TileCorner, TilePlay, TileUsed } from "./media-tile";

import type { Entity } from "koota";

/** Beside the clips of a Clip Studio project, so all of them are in one folder. */
const CLIPS_FOLDER = "clips";

export type AddableClip = {
  /** The same clip added again uses the file already in the project. */
  key: string;
  title: string;
  /** Goes in its file's name, so captions made of it know which game's words to listen for. */
  game?: string;
  /** Its video, and with `parts`, where in it a second of theirs falls. */
  load(signal: AbortSignal): Promise<{ file: File; at?(seconds: number): number }>;
  /** The stretches of it that play, one after another; the whole file when left out. */
  parts?: [from: number, to: number][];
};

export type ClipAdder = {
  add(clip: AddableClip): Promise<void>;
  adding(key: string): boolean;
  /** Whether it's in the video already. */
  used(key: string): boolean;
};

/** Lives with the panel, not a tab, so a clip still coming in arrives after the tab is switched. */
export function createClipAdder(): ClipAdder {
  const world = useWorld();
  const library = useLibrary();
  const inVideo = useUsedAssets();
  const [adding, setAdding] = createSignal<string[]>([]);
  const closed = new AbortController();
  onCleanup(() => closed.abort());

  const place = async (clip: AddableClip) => {
    const lib = library();
    if (!lib) return;
    // Where the playhead was when it was asked for: the download can take a while.
    const active = getActiveEntity(world);
    const start = active ? (store(world, Computed).localTimeInSeconds[active.id()] ?? 0) : 0;

    const known = lib.generated(clip.key);
    const had = known && !isPartialAsset(known) ? known : null;
    const loaded = had && !clip.parts ? null : await clip.load(closed.signal);
    closed.signal.throwIfAborted();
    const title = [clip.title, clip.game].filter(Boolean).join(" - ").replace(/[/\\]/g, " ").replace(/^\.+/, "").trim() || t("Clip");
    const name = `${title.charAt(0).toLocaleUpperCase()}${title.slice(1)}.mp4`;
    const asset = had ?? (await lib.store(loaded!.file, { name, folder: CLIPS_FOLDER, generation: { key: clip.key } }));
    closed.signal.throwIfAborted();
    if (asset.type !== "VIDEO" || !hasSize(asset)) throw new Error(t("This clip couldn't be played"));

    const alive = active?.isAlive() ? active : null;
    const scene = alive ?? createScene(world, sizeOf(asset));
    if (!scene) return void toast(t("Nothing to insert into"), { description: t("Open a project first.") });
    // A scene made just now has no measured size to centre in yet, and is the clip's own size.
    const spot = { parent: scene, ...(alive ? {} : { x: 0, y: 0 }) };
    if (!clip.parts) return void offerSplit(world, [insertAsset(world, asset, { ...spot, start })]);
    const added: (Entity | null)[] = [];
    let at = start;
    for (const [from, to] of clip.parts) {
      const begin = Math.max(0, loaded!.at?.(from) ?? from);
      const seconds = Math.min(to - from, asset.duration - begin);
      if (seconds <= 0) continue;
      added.push(insertAsset(world, asset, { ...spot, start: at, part: { from: begin, seconds } }));
      at += seconds;
    }
    void offerSplit(world, added);
  };

  return {
    adding: (key) => adding().includes(key),
    used: (key) => inVideo().has(library()?.generated(key)?.id ?? ""),
    async add(clip) {
      if (adding().includes(clip.key)) return;
      setAdding((keys) => [...keys, clip.key]);
      try {
        await place(clip);
      } catch (error) {
        // A plan limit has its own dialog.
        if (!closed.signal.aborted && !(error instanceof ClipsRefused && error.out)) toast.error(t("Couldn't add {name}", { name: clip.title }), { description: (error as Error).message });
      } finally {
        setAdding((keys) => keys.filter((key) => key !== clip.key));
      }
    },
  };
}

export function ClipTile(props: {
  title: string;
  /** Under the title. */
  detail?: string;
  /** More about it, on pointing at the title. */
  about?: string;
  seconds: number;
  /** Its Virality, when Clip Studio found it. */
  score?: number | null;
  picture: JSX.Element;
  adding: boolean;
  used: boolean;
  onWatch(): void;
  onAdd(): void;
}) {
  return (
    <li class="group/clip flex min-w-0 flex-col gap-2">
      <div class={TILE_PICTURE}>
        {props.picture}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={t("Play {name}", { name: props.title })}
          class="absolute inset-0 z-10 rounded-lg outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
          onClick={() => props.onWatch()}
        >
          <Show when={props.used}>
            <TileUsed />
          </Show>
        </button>
        <TilePlay class="group-hover/clip:opacity-100" />
        <Show when={typeof props.score === "number"}>
          <ScoreBadge score={props.score!} class="top-1.5 left-1.5 z-20" />
        </Show>
        <TileCorner>{clock(props.seconds)}</TileCorner>
        <TileAdd name={props.title} adding={props.adding} class="group-hover/clip:opacity-100" onAdd={() => props.onAdd()} />
      </div>
      <div class="flex min-w-0 flex-col gap-0.5" title={[props.title, props.about].filter(Boolean).join("\n")}>
        <p class={cx(TILE_NAME, "line-clamp-2 text-pretty first-letter:uppercase")}>{props.title}</p>
        <Show when={props.detail}>
          <p class="truncate text-xs text-muted-foreground">{props.detail}</p>
        </Show>
      </div>
    </li>
  );
}

export function ClipsLoading() {
  return (
    <div class={MEDIA_GRID_CLASS} style={MEDIA_GRID} aria-hidden="true">
      {Array.from({ length: 12 }, () => (
        <span class="flex flex-col gap-2">
          <span class="aspect-video rounded-lg bg-accent" />
          <span class="h-3 w-3/4 rounded bg-accent" />
        </span>
      ))}
    </div>
  );
}
