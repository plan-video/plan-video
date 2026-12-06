/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pictures put anywhere on a clip: each comes up at the playhead, is dragged into place on the preview,
// and stays as long as its block on the timeline.

import { For, Show, createMemo, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup } from "@/components/publish/controls";
import { addFreePicture, clipPictures, clock, type ClipEdit } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";
import { PICTURE_SHELVES, type LibraryPicture } from "@/lib/picture-library";

import { PicturePicker, ReactionFace, Thumb, libraryPicture, type Picked } from "./clip-images";
import { PictureStyleEditor, editingPicture, setEditingPicture } from "./picture-style";

import type { StreamVideo } from "@/lib/stream-clips";

type PicturesTabProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at?: number;
  onSeek?(at: number): void;
  source?: HTMLVideoElement | null;
};

/** The reactions clips reach for most, one click each; the rest are a click further, in the picker. */
const QUICK = PICTURE_SHELVES.find((shelf) => shelf.id === "reactions")!.pictures.slice(0, 5);

export function PicturesTab(props: PicturesTabProps) {
  const [picking, setPicking] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const editing = createMemo(() => {
    const id = editingPicture();
    return id ? props.clip.images?.find((image) => image.id === id && image.on === "free") : undefined;
  });
  const pictures = createMemo(() => (props.clip.images ?? []).filter((image) => image.on === "free").sort((a, b) => a.at - b.at));
  const shownAt = (id: string) => clipPictures(props.clip).find((entry) => entry.image.id === id);
  const add = (picked: Picked) => {
    const at = Math.min(props.clip.end - 0.05, Math.max(props.clip.start, props.at ?? props.clip.start));
    let id = "";
    props.update((clip) => {
      id = addFreePicture(clip, picked, at).id;
    });
    setEditingPicture(id);
  };
  const quick = async (picture: LibraryPicture) => {
    setLoading(true);
    const picked = await libraryPicture(picture);
    setLoading(false);
    if (picked) add(picked);
  };
  const at = () => Math.max(0, (props.at ?? props.clip.start) - props.clip.start);
  const cell = "grid h-10 min-w-0 flex-1 place-items-center rounded-md outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring disabled:opacity-50";
  return (
    <Show
      when={editing()}
      fallback={
        <FieldGroup label={t("Pictures")} trailing={<span class="text-xxs tabular-nums">{t("Adds at {time}", { time: clock(at(), true) })}</span>} class="gap-2">
          <div class="flex items-center gap-0.5 rounded-lg bg-(--plane-layer-1) p-1">
            <For each={QUICK}>
              {(picture) => (
                <button type="button" class={cell} aria-label={picture.name} title={picture.words ?? picture.name} disabled={loading()} onClick={() => void quick(picture)}>
                  <ReactionFace picture={picture} class="size-6 text-[22px]" />
                </button>
              )}
            </For>
            <span class="mx-0.5 h-5 w-px shrink-0 bg-(--plane-border-subtle)" aria-hidden="true" />
            <button type="button" class={`${cell} text-muted-foreground hover:text-foreground`} aria-label={t("Add a picture")} title={t("Add a picture")} onClick={() => setPicking(true)}>
              <Icon name="plus-add" class="size-4" />
            </button>
          </div>
          <Show when={pictures().length}>
            <ul class="flex flex-col gap-1">
              <For each={pictures()}>
                {(image) => (
                  <li class="flex h-9 items-center gap-1 rounded-md bg-accent pr-1">
                    <button
                      type="button"
                      class="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-1 text-left text-xs outline-none focus-ring"
                      title={t("Edit picture")}
                      onClick={() => {
                        props.onSeek?.(image.at);
                        setEditingPicture(image.id);
                      }}
                    >
                      <Thumb image={image} class="size-7" />
                      <span class="min-w-0 truncate tabular-nums" classList={{ "text-foreground": !!shownAt(image.id), "text-muted-foreground": !shownAt(image.id) }}>
                        {shownAt(image.id) ? `${clock(shownAt(image.id)!.start, true)} – ${clock(shownAt(image.id)!.end, true)}` : t("Not in the clip: it's in a cut or outside the trim.")}
                      </span>
                    </button>
                    <button
                      type="button"
                      class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                      aria-label={t("Remove picture")}
                      title={t("Remove picture")}
                      onClick={() =>
                        props.update((clip) => {
                          clip.images = clip.images?.filter((entry) => entry.id !== image.id);
                        })
                      }
                    >
                      <Icon name="trash" class="size-3.5" />
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <PicturePicker open={picking()} game={props.video.game} onOpenChange={setPicking} onPicked={add} />
        </FieldGroup>
      }
    >
      {(image) => <PictureStyleEditor clip={props.clip} image={image()} source={props.source ?? null} game={props.video.game} update={props.update} />}
    </Show>
  );
}
