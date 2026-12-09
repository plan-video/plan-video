/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pictures put anywhere on a clip: each comes up at the playhead, is dragged into place on the preview,
// and stays as long as its block on the timeline.

import { For, Show, createMemo } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup } from "@/components/publish/controls";
import { addFreePicture, clipPictures, clock, type ClipEdit } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";

import { PictureLibrary, Thumb, type Picked } from "./clip-images";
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

export function PicturesTab(props: PicturesTabProps) {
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
  return (
    <Show
      when={editing()}
      fallback={
        <div class="flex min-w-0 flex-col gap-5">
          <Show when={pictures().length}>
            <FieldGroup label={t("On this clip")} class="gap-2">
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
            </FieldGroup>
          </Show>
          <FieldGroup label={t("Media")} class="gap-2">
            <PictureLibrary panel game={props.video.game} onPicked={add} />
          </FieldGroup>
        </div>
      }
    >
      {(image) => <PictureStyleEditor clip={props.clip} image={image()} source={props.source ?? null} game={props.video.game} update={props.update} />}
    </Show>
  );
}
