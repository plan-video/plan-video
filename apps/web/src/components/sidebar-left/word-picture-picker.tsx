/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import UploadIcon from "lucide-solid/icons/upload";
import { For, Show, createEffect, createMemo, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";
import { assetName, type Asset } from "@plan.video/assets";

import { NearEnd } from "@/components/editor/near-end";
import { AssetThumbnail } from "@/components/ui/asset-thumbnail";
import { Icon } from "@/components/ui/icon";
import { pickAndImport } from "@/engine/asset-actions";
import { useLibrary } from "@/engine/library";
import { libraryPictureAsset, pictureShare } from "@/engine/library-picture";
import { isPictureAsset } from "@/engine/word-pictures";
import { msg, t } from "@/lib/i18n";
import { PICTURE_SHELVES, searchShelf, type LibraryPicture } from "@/lib/picture-library";

const PLACES = [
  { id: "reactions", label: msg("Emojis") },
  { id: "valorant", label: "Valorant" },
  { id: "deadlock", label: "Deadlock" },
  { id: "files", label: msg("Your files") },
] as const;

/** Tiles made at a time: hundreds at once freeze the page for a moment. */
const STEP = 48;

// Kept, so the next word's picture is picked from the same place.
const [place, setPlace] = createSignal<(typeof PLACES)[number]["id"]>("reactions");

/** A library picture or one of the project's files, handed on as a file of the project. `share` is how big it goes on. */
export function WordPicturePicker(props: { onPick(asset: Asset, share?: number): void }) {
  const library = useLibrary();
  const [query, setQuery] = createSignal("");
  const [count, setCount] = createSignal(STEP);
  let scroller!: HTMLDivElement;

  const wanted = () => query().trim();
  const pictures = createMemo((): LibraryPicture[] => {
    if (wanted()) return searchShelf(PICTURE_SHELVES.flatMap((shelf) => shelf.pictures), wanted());
    return PICTURE_SHELVES.find((shelf) => shelf.id === place())?.pictures ?? [];
  });
  const files = createMemo(() => {
    const own = (library()?.list() ?? []).filter((asset) => isPictureAsset(asset) && !asset.generation?.key.includes('"library-picture"'));
    if (wanted()) return own.filter((asset) => assetName(asset).toLowerCase().includes(wanted().toLowerCase()));
    return place() === "files" ? own : [];
  });
  createEffect(on([place, query], () => {
    setCount(STEP);
    scroller.scrollTop = 0;
  }, { defer: true }));

  const pick = async (picture: LibraryPicture) => {
    const lib = library();
    if (!lib) return;
    try {
      props.onPick(await libraryPictureAsset(lib, picture), pictureShare(picture));
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: picture.name }), { description: (error as Error).message });
    }
  };
  const upload = async () => {
    const lib = library();
    const [asset] = lib ? await pickAndImport(lib, "") : [];
    if (!asset) return;
    if (isPictureAsset(asset)) props.onPick(asset);
    else toast(t("Only pictures can go on words"));
  };

  return (
    <div class="flex min-h-0 flex-col gap-1.5">
      <label class="flex h-7 shrink-0 items-center gap-1 rounded-md bg-input pr-2 pl-1 focus-within:ring-1 focus-within:ring-ring">
        <Icon name="search" class="text-muted-foreground" />
        <input
          type="text"
          value={query()}
          placeholder={t("Search pictures")}
          aria-label={t("Search pictures")}
          autocomplete="off"
          spellcheck={false}
          class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => event.key !== "Escape" && event.stopPropagation()}
        />
      </label>
      <div class="flex shrink-0 items-center gap-0.5">
        <For each={PLACES}>
          {(option) => (
            <button
              type="button"
              aria-pressed={!wanted() && place() === option.id}
              class="h-6 min-w-0 truncate rounded-md px-1.5 text-xs outline-none transition-colors focus-ring"
              classList={{
                "bg-secondary text-foreground": !wanted() && place() === option.id,
                "text-muted-foreground hover:text-foreground": !!wanted() || place() !== option.id,
              }}
              onClick={() => {
                setQuery("");
                setPlace(option.id);
              }}
            >
              {t(option.label)}
            </button>
          )}
        </For>
        <button
          type="button"
          class="ml-auto flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring"
          title={t("From your computer")}
          onClick={() => void upload()}
        >
          <UploadIcon class="size-3.5" />
          {t("Upload")}
        </button>
      </div>
      <div ref={scroller} data-library-scroll class="max-h-44 min-h-10 overflow-y-auto">
        <div class="grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-1">
          <For each={files().slice(0, count())}>
            {(asset) => (
              <Tile name={assetName(asset)} onClick={() => props.onPick(asset)}>
                <AssetThumbnail asset={asset} class="size-full" size={{ width: 40, height: 40 }} cache={library()?.cache} />
              </Tile>
            )}
          </For>
          <For each={pictures().slice(0, count())}>
            {(picture) => (
              <Tile name={picture.words ?? picture.name} onClick={() => void pick(picture)}>
                <img src={picture.thumb ?? picture.url} alt="" loading="lazy" decoding="async" draggable={false} class="size-full object-contain" classList={{ "p-1": !!picture.emoji }} />
              </Tile>
            )}
          </For>
        </div>
        <Show when={count() < pictures().length && count()} keyed>
          {(now) => <NearEnd onReach={() => setCount(now + STEP)} />}
        </Show>
        <Show when={!pictures().length && !files().length}>
          <p class="px-4 py-6 text-center text-xs text-balance text-muted-foreground">{wanted() ? t("Nothing matches.") : t("Pictures you upload show here.")}</p>
        </Show>
      </div>
    </div>
  );
}

function Tile(props: { name: string; onClick(): void; children: JSX.Element }) {
  return (
    <button type="button" aria-label={props.name} title={props.name} class="grid aspect-square w-full place-items-center overflow-hidden rounded-md bg-accent outline-none transition-colors hover:bg-secondary-hover focus-ring" onClick={props.onClick}>
      {props.children}
    </button>
  );
}
