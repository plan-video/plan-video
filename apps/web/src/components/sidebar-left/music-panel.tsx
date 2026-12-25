/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import LinkIcon from "lucide-solid/icons/link";
import MusicIcon from "lucide-solid/icons/sixteenth-notes";
import TrashIcon from "lucide-solid/icons/trash";
import UploadIcon from "lucide-solid/icons/upload";
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { useColorMode } from "@kobalte/core";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, FrameRate, store } from "@plan.video/runtime";

import { createMyMusic } from "@/components/clips/clip-music";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { decibels } from "@/engine/clip-sound";
import { keptAsset } from "@/engine/generated-asset";
import { useUsedAssets } from "@/engine/hooks";
import { insertAsset } from "@/engine/insert-asset";
import { useLibrary } from "@/engine/library";
import { insertTarget } from "@/engine/new-scene";
import { timelineColors } from "@/engine/theme";
import { liveThemeSpec } from "@/lib/app-theme";
import { MUSIC_FADES, MUSIC_VOLUME, clock } from "@/lib/clip-studio";
import { musicShape, uploadedFile, type SavedMusic } from "@/lib/clip-uploads";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { FIELD, FIELD_INPUT, MEDIA_GRID, MEDIA_GRID_CLASS, MediaNotice, TILE_NAME, TILE_PICTURE, TileAdd, TileCorner, TilePlay, TileUsed } from "./media-tile";

/** Less of the video than this left after the playhead, and the song starts with the video instead. */
const SHORTEST_SECONDS = 1;

const songKey = (id: string) => JSON.stringify({ type: "music", id });

/** A song under the video from the playhead, quiet enough to talk over, ending when the video does. */
export function MusicPanel() {
  const world = useWorld();
  const library = useLibrary();
  const inVideo = useUsedAssets();
  const [placing, setPlacing] = createSignal<string[]>([]);

  const target = () => {
    const into = insertTarget(world);
    return async (song: SavedMusic) => {
      const lib = library();
      if (!lib) return void toast(t("Open a project first."));
      if (placing().includes(song.id)) return;
      setPlacing((ids) => [...ids, song.id]);
      try {
        const asset = await keptAsset(lib, songKey(song.id), async () => {
          const file = await uploadedFile(song.id);
          const ending = file.name.match(/\.\w+$/)?.[0] ?? "";
          return new File([file], `${song.name.replace(/[/\\]/g, " ")}${ending}`, { type: file.type });
        });
        const scene = into.scene();
        if (!scene) return;
        const computed = store(world, Computed);
        const length = ((computed.end[scene.id()] ?? 0) - (computed.origin[scene.id()] ?? 0)) / (world.get(FrameRate)?.value ?? 30);
        const playhead = computed.localTimeInSeconds[scene.id()] ?? 0;
        const start = length - playhead < SHORTEST_SECONDS ? 0 : playhead;
        insertAsset(world, asset, {
          parent: scene,
          start,
          part: { from: 0, seconds: length > 0 ? Math.min(song.seconds, length - start) : song.seconds },
          sound: { volume: decibels(MUSIC_VOLUME), fadeOut: MUSIC_FADES.fadeOut },
        });
      } catch (error) {
        toast.error(t("The music couldn't be added"), { description: (error as Error).message });
      } finally {
        setPlacing((ids) => ids.filter((id) => id !== song.id));
      }
    };
  };
  const music = createMyMusic({ target });

  return (
    <div class="relative flex min-h-0 flex-1 flex-col text-xs text-foreground" {...music.drop}>
      <Show when={music.over()}>
        <div class="pointer-events-none absolute inset-2 top-0 z-50 rounded-lg bg-primary/5 inset-ring-1 inset-ring-primary" aria-hidden="true" />
      </Show>
      <div class="flex shrink-0 flex-col gap-1.5 px-2 pb-2">
        <div class="flex gap-1.5">
          <label class={cx(FIELD, "flex-1 gap-2 px-2")}>
            <Show when={music.fetching()} fallback={<LinkIcon class="size-3.5 shrink-0 text-muted-foreground" stroke-width={2} aria-hidden="true" />}>
              <Icon name="spinner-loader" class="-mx-0.5 size-4.5 shrink-0 animate-spin text-muted-foreground" />
            </Show>
            <input class={FIELD_INPUT} placeholder={t("Paste a YouTube or SoundCloud link")} aria-label={t("Paste a YouTube or SoundCloud link")} {...music.linkField} />
          </label>
          <Show when={music.linkReady() && !music.fetching()}>
            <Button class="px-3" onClick={music.addLink}>{t("Add")}</Button>
          </Show>
          <Show when={music.songs().length}>
            <Button variant="secondary" class="gap-1.5 px-2.5" disabled={music.adding()} title={t("Upload music, or drop it here")} onClick={music.upload}>
              <Show when={!music.adding()} fallback={<Icon name="spinner-loader" class="-mx-0.5 size-4.5 animate-spin" />}>
                <UploadIcon class="size-3.5" stroke-width={2} />
              </Show>
              {t("Upload")}
            </Button>
          </Show>
        </div>
        <Show when={music.fetching()}>
          <p class="px-1 text-xxs text-muted-foreground" aria-live="polite">{t("Getting the music… A long song takes a few seconds.")}</p>
        </Show>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <Show
          when={music.songs().length}
          fallback={
            <Show when={music.listed()}>
              <MediaNotice icon={MusicIcon} title={t("Put music under your video")} text={t("Drop a song here, or choose one from your computer.")}>
                <Button class="w-full max-w-60" disabled={music.adding()} onClick={music.upload}>
                  <Show when={!music.adding()} fallback={<Icon name="spinner-loader" class="size-4.5 animate-spin" />}>
                    {t("Upload music")}
                  </Show>
                </Button>
              </MediaNotice>
            </Show>
          }
        >
          <ul class={MEDIA_GRID_CLASS} style={MEDIA_GRID}>
            <For each={music.songs()}>
              {(song) => (
                <SongTile
                  song={song}
                  playing={music.tryOut.playing() === song.id}
                  adding={placing().includes(song.id)}
                  used={inVideo().has(library()?.generated(songKey(song.id))?.id ?? "")}
                  onPlay={() => void music.tryOut.toggle(song.id)}
                  onAdd={() => void target()(song)}
                  onRemove={() => void music.remove(song)}
                />
              )}
            </For>
          </ul>
        </Show>
      </div>
    </div>
  );
}

/** In the colours sound has on the timeline. Press it to hear it, + to add it. */
function SongTile(props: { song: SavedMusic; playing: boolean; adding: boolean; used: boolean; onPlay(): void; onAdd(): void; onRemove(): void }) {
  const { colorMode } = useColorMode();
  const colors = createMemo(() => timelineColors(liveThemeSpec(), colorMode()).clip.audio);
  const [shape, setShape] = createSignal(props.song.shape);
  onMount(() => {
    if (!shape()) void musicShape(props.song.id).then(setShape, () => {});
  });

  return (
    <li class="group/song flex min-w-0 flex-col gap-1">
      <div class={cx(TILE_PICTURE, "aspect-[12/5]")} style={{ "background-color": colors().background, color: colors().primary }}>
        <Show when={shape()?.length ? shape() : undefined}>{(bars) => <Waveform bars={bars()} />}</Show>
        <button
          type="button"
          aria-label={props.playing ? `${t("Pause")}: ${props.song.name}` : t("Play {name}", { name: props.song.name })}
          class="absolute inset-0 z-10 rounded-lg outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
          onClick={() => props.onPlay()}
        >
          <Show when={props.used}>
            <TileUsed />
          </Show>
        </button>
        <TilePlay class="group-hover/song:opacity-100" playing={props.playing} />
        <TileCorner>{clock(props.song.seconds)}</TileCorner>
        <TileAdd name={props.song.name} adding={props.adding} class="group-hover/song:opacity-100" onAdd={() => props.onAdd()} />
      </div>
      <div class="flex h-6 min-w-0 items-center gap-1">
        <p class={cx(TILE_NAME, "min-w-0 flex-1 truncate")} title={props.song.name}>{props.song.name}</p>
        <button
          type="button"
          class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity group-hover/song:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-ring pointer-coarse:opacity-100"
          aria-label={`${t("Remove from your music")}: ${props.song.name}`}
          title={t("Remove from your music")}
          onClick={() => props.onRemove()}
        >
          <TrashIcon class="size-3.5" stroke-width={2} />
        </button>
      </div>
    </li>
  );
}

function Waveform(props: { bars: number[] }) {
  const path = () =>
    props.bars
      .map((loudness, bar) => {
        const half = 1 + loudness * 16;
        return `M${bar + 0.5} ${30 - half}V${30 + half}`;
      })
      .join("");
  return (
    <svg viewBox={`0 0 ${props.bars.length} 60`} preserveAspectRatio="none" class="absolute inset-y-0 inset-x-3 h-full w-[calc(100%-1.5rem)] animate-in fade-in-0 duration-200 motion-reduce:animate-none" aria-hidden="true">
      <path d={path()} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke" />
    </svg>
  );
}
