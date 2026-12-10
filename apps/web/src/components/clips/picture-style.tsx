/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// One picture on a caption line or put anywhere: its look, size and animation, dragged into place in the preview.

import { For, Show, createResource, createSignal, onCleanup } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup, Segmented, SwitchRow } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { SliderRow } from "@/components/ui/slider-row";
import { PICTURE_ANIMATIONS, PICTURE_LOOKS, PICTURE_SIZE, bakePicture, pictureStyleOf, type PictureAnimation, type PictureLook, type PictureStyle } from "@/lib/clip-pictures";
import { FREE_PICTURE_SECONDS, FREE_PICTURE_SPOT, captionLines, clipPictures, clock, imageStyle, onLine, ownCaptionPlace, pictureLength, postHook, type ClipEdit, type ClipImage } from "@/lib/clip-studio";
import { captionImageBox, captionsPlace, postLayout } from "@/lib/post-builder";
import { t } from "@/lib/i18n";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH } from "@/lib/stream-layouts";

import { PicturePicker, Thumb, type Picked } from "./clip-images";
import { AutoValue, Section, Tile, useStill } from "./inspector-parts";

/** The picture being changed, by id: the preview outlines it and lets it be dragged. */
export const [editingPicture, setEditingPicture] = createSignal<string | null>(null);

type EditorProps = {
  clip: ClipEdit;
  image: ClipImage;
  source: HTMLVideoElement | null;
  game?: string | null;
  update(change: (clip: ClipEdit) => void): void;
};

const LOOKS = Object.keys(PICTURE_LOOKS) as PictureLook[];
const ANIMATIONS = (Object.keys(PICTURE_ANIMATIONS) as PictureAnimation[]).map((id) => ({ id, label: PICTURE_ANIMATIONS[id].label }));

/** The picture drawn in each look, small, for the tiles. */
async function lookTiles(blob: Blob): Promise<Map<PictureLook, string>> {
  const bitmap = await createImageBitmap(blob);
  const tiles = new Map<PictureLook, string>();
  try {
    for (const look of LOOKS) {
      const canvas = bakePicture(bitmap, { ...pictureStyleOf(undefined), size: 120, look });
      const png = canvas instanceof OffscreenCanvas ? await canvas.convertToBlob() : await new Promise<Blob | null>((done) => canvas.toBlob(done));
      if (png) tiles.set(look, URL.createObjectURL(png));
    }
  } finally {
    bitmap.close();
  }
  return tiles;
}

export function PictureStyleEditor(props: EditorProps) {
  const style = () => pictureStyleOf(props.image.style);
  const [replacing, setReplacing] = createSignal(false);
  const [baked] = createResource(() => props.image.blob, (blob) => lookTiles(blob).catch(() => new Map<PictureLook, string>()));
  // Read only once drawn: reading it before suspends the whole page onto the loader.
  const tiles = () => (baked.state === "ready" || baked.state === "refreshing" ? baked.latest : undefined);
  onCleanup(() => baked.latest?.forEach((url) => URL.revokeObjectURL(url)));
  const set = (change: Partial<PictureStyle>) =>
    props.update((clip) => {
      const image = clip.images?.find((entry) => entry.id === props.image.id);
      if (image) image.style = { ...pictureStyleOf(image.style), ...change };
    });
  const free = () => props.image.on === "free";
  const shown = () => clipPictures(props.clip).find((entry) => entry.image.id === props.image.id);
  const line = () =>
    free()
      ? shown() && `${clock(shown()!.start, true)}–${clock(shown()!.end, true)}`
      : (captionLines(props.clip).find((entry) => onLine(props.clip, entry, props.image.at))?.text ?? "");
  const moved = () => (free() ? style().x !== FREE_PICTURE_SPOT.x || style().y !== FREE_PICTURE_SPOT.y : style().x !== null || style().y !== null);
  const still = useStill(() => props.source);
  const startSize = () => pictureStyleOf(props.clip.pictureStyle).size;
  /** Where the picture sits by itself, as a share of the frame's height: just above the captions, as the preview draws it. */
  const autoY = () => {
    const { clip, image } = props;
    const video = { width: props.source?.videoWidth || 1920, height: props.source?.videoHeight || 1080 };
    const own = shown() && ownCaptionPlace(clip, shown()!.start, shown()!.end);
    const middle = clip.captions.on ? (own ?? clip.captions.y ?? captionsPlace(postLayout(clip.layout, video, clip.crops, clip.picture, clip.camSpots).slots, postHook(clip))) * LAYOUT_HEIGHT : null;
    const size = style().size;
    const height = imageStyle(image).look === "circle" ? size : (image.height * size) / Math.max(image.width, image.height, 1);
    return (captionImageBox(middle, { width: size, height, x: null, y: null }).y + height / 2) / LAYOUT_HEIGHT;
  };
  const remove = () => {
    const id = props.image.id;
    setEditingPicture(null);
    props.update((clip) => {
      clip.images = clip.images?.filter((image) => image.id !== id);
    });
  };
  const useOnAll = () => {
    const chosen = { ...style() };
    props.update((clip) => {
      clip.pictureStyle = chosen;
      for (const image of clip.images ?? []) {
        if (image.on === "captions") image.style = { ...chosen };
        // One put anywhere stays where it was put.
        if (image.on === "free") image.style = { ...chosen, x: pictureStyleOf(image.style).x, y: pictureStyleOf(image.style).y };
      }
    });
    toast(t("All pictures look like this now"), { description: t("New ones will too.") });
  };
  const replace = (picked: Picked) =>
    props.update((clip) => {
      const image = clip.images?.find((entry) => entry.id === props.image.id);
      if (!image) return;
      Object.assign(image, picked);
      if (!picked.moving) delete image.moving;
      if (image.seconds !== undefined) image.seconds = Math.min(image.seconds, pictureLength(image).most);
    });
  const kind = () => (props.image.moving?.video ? t("Video") : props.image.moving ? t("GIF") : t("Picture"));
  return (
    <>
      <div class="-mt-1 flex items-center gap-2" ref={(element) => queueMicrotask(() => element.closest(".overflow-y-auto")?.scrollTo({ top: 0 }))}>
        <Button variant="ghost" size="icon-square" aria-label={free() ? t("Back to media") : t("Back to captions")} title={free() ? t("Back to media") : t("Back to captions")} onClick={() => setEditingPicture(null)}>
          <Icon name="chevron-left" class="size-4" />
        </Button>
        <Thumb image={props.image} class="size-8" />
        <div class="min-w-0 flex-1">
          <h3 class="text-xs font-medium text-foreground">{kind()}</h3>
          <p class="truncate text-xs text-muted-foreground">{line()}</p>
        </div>
        <Button variant="secondary" onClick={() => setReplacing(true)}>
          {t("Replace")}
        </Button>
        <Button variant="ghost" size="icon-square" aria-label={t("Remove picture")} title={t("Remove picture")} onClick={remove}>
          <Icon name="trash" class="size-4" />
        </Button>
      </div>
      <Show when={!props.image.moving}>
        <Section title={t("Look")}>
          <div role="radiogroup" aria-label={t("Look")} class="grid grid-cols-3 gap-x-2 gap-y-3">
            <For each={LOOKS}>
              {(look) => (
                <Tile label={t(PICTURE_LOOKS[look].label)} still={still()} active={style().look === look} onPick={() => set({ look })}>
                  <Show when={tiles()?.get(look)}>{(url) => <img src={url()} alt="" class="max-h-[85%] max-w-[85%] object-contain" />}</Show>
                </Tile>
              )}
            </For>
          </div>
        </Section>
      </Show>
      <Section>
        <div class="grid grid-cols-2 gap-x-6">
          <SliderRow
            label={t("Size")}
            value={style().size}
            min={PICTURE_SIZE.min}
            max={PICTURE_SIZE.max}
            step={10}
            values={<AutoValue moved={style().size !== startSize()} value={`${Math.round((style().size / LAYOUT_WIDTH) * 100)}%`} onReset={() => set({ size: startSize() })} />}
            onChange={(size) => set({ size: Math.round(size) })}
          />
          <SliderRow
            label={t("Position")}
            value={Math.round((style().y ?? autoY()) * 100)}
            min={5}
            max={95}
            values={<AutoValue moved={moved()} value={style().y === null ? t("Auto") : `${Math.round(style().y! * 100)}%`} onReset={() => set(free() ? { ...FREE_PICTURE_SPOT } : { x: null, y: null })} />}
            onChange={(value) => set({ y: value / 100 })}
          />
        </div>
        <Show when={free()}>
          <SliderRow
            label={t("Length")}
            value={props.image.seconds ?? FREE_PICTURE_SECONDS}
            min={pictureLength(props.image).least}
            max={pictureLength(props.image).most}
            step={0.1}
            values={<span class="text-xs tabular-nums text-foreground">{t("{seconds} s", { seconds: (props.image.seconds ?? FREE_PICTURE_SECONDS).toFixed(1) })}</span>}
            onChange={(seconds) =>
              props.update((clip) => {
                const image = clip.images?.find((entry) => entry.id === props.image.id);
                if (image) image.seconds = Math.round(seconds * 10) / 10;
              })
            }
          />
        </Show>
        <FieldGroup label={t("Animation")}>
          <Segmented options={ANIMATIONS} value={style().animation} label={t("Animation")} onChange={(animation) => set({ animation })} />
        </FieldGroup>
        <Show when={props.image.moving?.sound !== undefined}>
          <SwitchRow
            label={t("Sound")}
            checked={!!props.image.moving?.sound}
            onChange={(sound) =>
              props.update((clip) => {
                const image = clip.images?.find((entry) => entry.id === props.image.id);
                if (image?.moving) image.moving.sound = sound;
              })
            }
          />
        </Show>
      </Section>
      <Section>
        <Button variant="secondary" onClick={useOnAll}>
          {t("Use on all pictures")}
        </Button>
      </Section>
      <PicturePicker open={replacing()} game={props.game} onOpenChange={setReplacing} onPicked={replace} />
    </>
  );
}
