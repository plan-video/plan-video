/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pictures on a clip: one riding the hook, others up over the captions, one per caption line.
// Picked from the library (reactions, the game's characters) or from the computer.

import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup, Segmented, fieldControl } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { newImageId, readImage, type ClipEdit, type ClipImage } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";
import { PICTURE_SHELVES, searchShelf, shelfFor, type LibraryPicture, type PictureShelf } from "@/lib/picture-library";

/** Bigger ones are photos straight off a camera; the post never shows one larger than 420 px. */
const MOST_BYTES = 15 * 1024 * 1024;

export type Picked = Omit<ClipImage, "id" | "on" | "at">;
type ImagesProps = { clip: ClipEdit; update(change: (clip: ClipEdit) => void): void; game?: string | null };

/** Hands on a file once it's known to be a picture the post can show. */
async function checked(file: Blob, onPicked: (image: Picked) => void) {
  if (file.size > MOST_BYTES) return void toast(t("That picture is too big"), { description: t("Pick one under 15 MB.") });
  const size = await readImage(file);
  if (!size) return void toast(t("That file can't be used as a picture"));
  onPicked({ blob: file, ...size });
}

/** Apple's emoji can't be shipped, but Macs, iPhones and iPads have them: draw those there, the files elsewhere. */
const APPLE_EMOJI = typeof navigator !== "undefined" && /Macintosh|iPhone|iPad/.test(navigator.userAgent);
/** Apple's emoji font holds no bigger drawing; a larger size only blurs it. */
const EMOJI_PX = 160;

/** The emoji as the device draws it, cut to its edges. */
function drawnEmoji(emoji: string): Promise<Blob | null> {
  const room = EMOJI_PX * 1.5;
  const canvas = Object.assign(document.createElement("canvas"), { width: room, height: room });
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.font = `${EMOJI_PX}px "Apple Color Emoji"`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(emoji, room / 2, room / 2);
  const { data } = context.getImageData(0, 0, room, room);
  let [left, top, right, bottom] = [room, room, -1, -1];
  for (let y = 0; y < room; y++)
    for (let x = 0; x < room; x++)
      if (data[(y * room + x) * 4 + 3]) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  if (right < 0) return Promise.resolve(null);
  const cut = Object.assign(document.createElement("canvas"), { width: right - left + 1, height: bottom - top + 1 });
  cut.getContext("2d")!.drawImage(canvas, -left, -top);
  return new Promise((resolve) => cut.toBlob(resolve, "image/png"));
}

function openFile(onPicked: (image: Picked) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp,image/gif";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void checked(file, onPicked);
  };
  input.click();
}

/** The library: a shelf per kind, the stream's game first, and the computer's own files. */
export function PicturePicker(props: { open: boolean; game?: string | null; onOpenChange(open: boolean): void; onPicked(image: Picked): void }) {
  const [shelf, setShelf] = createSignal<PictureShelf["id"]>(shelfFor(props.game).id);
  const [search, setSearch] = createSignal("");
  const [loading, setLoading] = createSignal<string | null>(null);
  createEffect(() => {
    if (!props.open) return;
    setShelf(shelfFor(props.game).id);
    setSearch("");
  });
  const current = () => PICTURE_SHELVES.find((entry) => entry.id === shelf())!;
  /** Under group headings while browsing; one flat list while searching. */
  const sections = () => {
    const found = searchShelf(current().pictures, search());
    if (search().trim()) return found.length ? [{ label: "", pictures: found }] : [];
    const groups = new Map<string, LibraryPicture[]>();
    for (const picture of found) groups.set(picture.group ?? "", [...(groups.get(picture.group ?? "") ?? []), picture]);
    return [...groups].map(([label, pictures]) => ({ label, pictures }));
  };
  const done = (image: Picked) => {
    props.onPicked(image);
    props.onOpenChange(false);
  };
  const pick = async (picture: LibraryPicture) => {
    setLoading(picture.id);
    try {
      const drawn = APPLE_EMOJI && picture.emoji ? await drawnEmoji(picture.emoji) : null;
      if (drawn) return void (await checked(drawn, done));
      const response = await fetch(picture.url);
      if (!response.ok) throw new Error(String(response.status));
      await checked(await response.blob(), done);
    } catch {
      toast(t("That picture couldn't be loaded"));
    } finally {
      setLoading(null);
    }
  };
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPortal>
        <DialogContent class="flex h-[min(640px,calc(100dvh-2rem))] w-[min(720px,calc(100%-2rem))] flex-col gap-4 p-5 sm:max-w-none">
          <DialogTitle class="text-[15px] font-medium">{t("Add a picture")}</DialogTitle>
          <div class="flex flex-wrap items-center gap-2">
            <Segmented options={PICTURE_SHELVES.map((entry) => ({ id: entry.id, label: entry.id === "reactions" ? t(entry.label) : entry.label }))} value={shelf()}
              onChange={(id) => {
                setShelf(id);
                setSearch("");
              }}
            />
            <input
              class={`${fieldControl} w-44! max-w-full`}
              type="search"
              placeholder={t("Search")}
              aria-label={t("Search")}
              value={search()}
              onInput={(event) => setSearch(event.currentTarget.value)}
            />
            <span class="flex-1" />
            <Button variant="ghost" class="gap-1 pl-1" onClick={() => openFile(done)}>
              <Icon name="upload" class="size-5" />
              {t("From your computer")}
            </Button>
          </div>
          <div
            class="-mx-1 grid min-h-0 flex-1 auto-rows-max gap-1.5 overflow-y-auto px-1 pb-1"
            classList={{ "grid-cols-[repeat(auto-fill,minmax(88px,1fr))]": current().labelled, "grid-cols-[repeat(auto-fill,minmax(64px,1fr))]": !current().labelled }}
          >
            <For each={sections()} fallback={<p class="col-span-full py-8 text-center text-xs text-muted-foreground">{t("Nothing matches that.")}</p>}>
              {(section, index) => (
                <>
                  <Show when={section.label}>
                    <h3 class="col-span-full px-1 pb-0.5 text-xs font-medium text-muted-foreground" classList={{ "pt-3": index() > 0 }}>
                      {t(section.label)}
                    </h3>
                  </Show>
                  <For each={section.pictures}>
                    {(picture) => (
                      <button
                        type="button"
                        class="group flex flex-col items-center gap-1 rounded-lg p-1.5 text-xs text-muted-foreground outline-none hover:bg-(--plane-layer-1) hover:text-foreground focus-ring disabled:opacity-50"
                        aria-label={picture.name}
                        title={picture.words ?? picture.name}
                        disabled={!!loading()}
                        onClick={() => void pick(picture)}
                      >
                        <span class="grid aspect-square w-full place-items-center overflow-hidden">
                          <Show when={APPLE_EMOJI && picture.emoji} fallback={<img src={picture.url} alt="" loading="lazy" decoding="async" class="size-full object-contain" />}>
                            <span class="font-[Apple_Color_Emoji] text-[40px] leading-none" aria-hidden="true">
                              {picture.emoji}
                            </span>
                          </Show>
                        </span>
                        <Show when={current().labelled}>
                          <span class="w-full truncate text-center">{picture.name}</span>
                        </Show>
                      </button>
                    )}
                  </For>
                </>
              )}
            </For>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function Thumb(props: { image: ClipImage; class?: string }) {
  const [url, setUrl] = createSignal<string>();
  createEffect(() => {
    const made = URL.createObjectURL(props.image.blob);
    setUrl(made);
    onCleanup(() => URL.revokeObjectURL(made));
  });
  return (
    <span class={`grid shrink-0 place-items-center overflow-hidden rounded-md bg-(--plane-layer-1) ${props.class ?? "size-9"}`}>
      <img src={url()} alt="" class="max-h-full max-w-full object-contain" />
    </span>
  );
}

/** The hook's picture: added, replaced or taken off. */
export function HookImageField(props: ImagesProps) {
  const [picking, setPicking] = createSignal(false);
  const image = () => props.clip.images?.find((entry) => entry.on === "hook");
  const put = (picked: Picked) =>
    props.update((clip) => {
      clip.images = [...(clip.images ?? []).filter((entry) => entry.on !== "hook"), { ...picked, id: newImageId(), on: "hook", at: 0 }];
    });
  return (
    <FieldGroup label={t("Picture")}>
      <div class="flex h-9 items-center rounded-md border border-(--border-input) bg-input transition-colors focus-within:border-primary hover:border-(--plane-border-strong)">
        <button
          type="button"
          class="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-1.5 pr-2 text-left text-xs outline-none"
          onClick={() => setPicking(true)}
        >
          <Show
            when={image()}
            fallback={
              <span class="grid size-6 shrink-0 place-items-center text-muted-foreground">
                <Icon name="image" class="size-4" />
              </span>
            }
          >
            {(shown) => <Thumb image={shown()} class="size-6" />}
          </Show>
          <span class={image() ? "text-foreground" : "text-muted-foreground"}>{image() ? t("Replace") : t("Add a picture")}</span>
        </button>
        <Show when={image()}>
          <button
            type="button"
            class="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
            aria-label={t("Remove picture")}
            title={t("Remove picture")}
            onClick={() =>
              props.update((clip) => {
                clip.images = clip.images?.filter((entry) => entry.on !== "hook");
              })
            }
          >
            <Icon name="trash" class="size-4" />
          </button>
        </Show>
      </div>
      <PicturePicker open={picking()} game={props.game} onOpenChange={setPicking} onPicked={put} />
    </FieldGroup>
  );
}
