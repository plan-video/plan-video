/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import UploadIcon from "lucide-solid/icons/upload";
import XIcon from "lucide-solid/icons/x";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onMount, type JSX } from "solid-js";
import { toast } from "somoto";
import { assetName, type Asset, type AssetLibrary } from "@plan.video/assets";

import { KlipyTiles } from "@/components/editor/klipy-tiles";
import { klipyAsset } from "@/components/editor/library";
import { NearEnd } from "@/components/editor/near-end";
import { useTwitchEmotes } from "@/components/editor/twitch-emotes";
import { AssetThumbnail } from "@/components/ui/asset-thumbnail";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { pickAndImport } from "@/engine/asset-actions";
import { keptAsset } from "@/engine/generated-asset";
import { useLibrary } from "@/engine/library";
import { isLibraryPicture, libraryPictureAsset, pictureShare } from "@/engine/library-picture";
import { EMOTE_SHARE, isEmoteAsset, twitchEmoteAsset } from "@/engine/twitch-emote";
import { isPictureAsset } from "@/engine/word-pictures";
import { msg, t } from "@/lib/i18n";
import { klipyOn, klipyUsed, type KlipyItem, type KlipyKind } from "@/lib/klipy";
import { loadMediaLibrary, markMediaUsed, mediaFile, mediaItems, type MediaItem } from "@/lib/media-library";
import { GAME_SHELVES, PICTURE_SHELVES, headShot, searchShelf, type GameId, type LibraryPicture } from "@/lib/picture-library";
import { emoteChannel, emoteCrossOrigin, emoteUrl } from "@/lib/twitch-emotes";

type Place = "reactions" | GameId | "emotes" | "stickers" | "memes" | "library";

/** Tiles made at a time: hundreds at once freeze the page for a moment. */
const STEP = 48;
/** Of the frame's shorter side. */
const KLIPY_SHARE = { gifs: 0.6, memes: 0.6, stickers: 0.4 } satisfies Record<KlipyKind, number>;

// Kept, so the next word's picture is picked from the same place.
const [place, setPlace] = createSignal<Place>("reactions");

/** Asked for on the click, since a picture can take a moment to load and other words may be picked by then. */
export type PictureTarget = () => (asset: Asset, share?: number) => void;

const mediaKey = (item: MediaItem) => JSON.stringify({ type: "media-library", id: item.id });
/** Files these shelves made in the project, which have their own tile already. */
const MADE_HERE = /"type":"(library-picture|media-library|klipy|twitch-emote)"/;

/**
 * A ready-made picture, one from the user's Library or one of the project's files, handed on as a file of the project.
 * `share` is how big it goes on. The words' `current` picture comes first, and a click on it takes it off.
 */
export function WordPicturePicker(props: { current?: Asset; target: PictureTarget; onRemove?(): void }) {
  const library = useLibrary();
  const [query, setQuery] = createSignal("");
  const [count, setCount] = createSignal(STEP);
  const [choosing, setChoosing] = createSignal(false);
  let scroller!: HTMLDivElement;
  onMount(() => void loadMediaLibrary());

  const klipy = (): "stickers" | "memes" | null => {
    const at = place();
    return at === "stickers" || at === "memes" ? at : null;
  };
  /** What's typed, when it looks through everything but KLIPY. */
  const wanted = () => (klipy() ? "" : query().trim());
  const game = () => GAME_SHELVES.find((shelf) => shelf.id === place());
  /** Photos need more room than an emoji to be told apart. */
  const roomy = () => !wanted() && place() === "library";
  const go = (next: Place) => {
    if (next !== "stickers" && next !== "memes") setQuery("");
    setPlace(next);
  };

  const isCurrent = (picture: LibraryPicture) => !!props.current && isLibraryPicture(props.current, picture);
  const isCurrentMedia = (item: MediaItem) => props.current?.generation?.key === mediaKey(item);
  const pictures = createMemo((): LibraryPicture[] => {
    if (wanted()) return searchShelf(PICTURE_SHELVES.flatMap((shelf) => shelf.pictures), wanted());
    return (PICTURE_SHELVES.find((shelf) => shelf.id === place())?.pictures ?? []).filter((picture) => !isCurrent(picture));
  });
  const named = (name: string) => name.toLowerCase().includes(wanted().toLowerCase());
  const own = createMemo(() => (library()?.list() ?? []).filter((asset) => isPictureAsset(asset) && !MADE_HERE.test(asset.generation?.key ?? "")));
  const files = createMemo(() => {
    if (wanted()) return own().filter((asset) => named(assetName(asset)));
    return place() === "library" ? own().filter((asset) => asset.id !== props.current?.id) : [];
  });
  const media = createMemo(() => {
    if (!wanted() && place() !== "library") return [];
    const inProject = new Set(own().map((asset) => asset.stat?.size));
    return mediaItems().filter((item) => item.kind === "image" && !inProject.has(item.size) && (wanted() ? named(item.name) : !isCurrentMedia(item)));
  });
  const twitch = useTwitchEmotes(() => place() === "emotes" || !!wanted());
  const emotes = createMemo(() => {
    if (wanted()) return twitch.emotes().filter((emote) => named(emote.name));
    return place() === "emotes" ? twitch.emotes().filter((emote) => !props.current || !isEmoteAsset(props.current, emote)) : [];
  });
  const emotesNote = () => {
    if (twitch.loading()) return t("Loading…");
    if (twitch.failed() || twitch.away().length) return t("These couldn't be loaded.");
    const channel = twitch.channel();
    return channel ? t("{name} has no emotes yet.", { name: channel.name }) : t("Twitch has no channel with that name.");
  };
  // Its button goes when the workspace has no channel to show.
  createEffect(() => place() === "emotes" && !emoteChannel() && setPlace("reactions"));
  createEffect(on([place, query], () => {
    setCount(STEP);
    scroller.scrollTop = 0;
  }, { defer: true }));

  const pick = async (name: string, asset: (library: AssetLibrary) => Promise<Asset | null>, share?: number) => {
    const lib = library();
    if (!lib) return;
    const put = props.target();
    try {
      const made = await asset(lib);
      if (made) put(made, share);
      return !!made;
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name }), { description: (error as Error).message });
    }
  };
  const pickMedia = async (item: MediaItem) => {
    const added = await pick(item.name, (lib) =>
      keptAsset(lib, mediaKey(item), async () => {
        const file = await mediaFile(item);
        if (!file) throw new Error(t("It is no longer in the library."));
        return file;
      }),
    );
    if (added) markMediaUsed([item.id]);
  };
  const pickKlipy = async (item: KlipyItem) => {
    const search = query();
    if (await pick(item.title, (lib) => klipyAsset(lib, item), KLIPY_SHARE[item.kind])) klipyUsed(item, search);
  };
  const upload = async () => {
    const lib = library();
    const put = props.target();
    const [asset] = lib ? await pickAndImport(lib, "") : [];
    if (!asset) return;
    if (isPictureAsset(asset)) put(asset);
    else toast(t("Only pictures can go on words"));
  };

  const Shelf = (shelf: { id: Place; label: string }) => (
    <button type="button" aria-pressed={!wanted() && place() === shelf.id} class={SHELF} onClick={() => go(shelf.id)}>
      {t(shelf.label)}
    </button>
  );

  return (
    <div class="flex min-h-0 flex-col gap-1">
      <div class="flex shrink-0 items-center gap-1">
        <label class="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md bg-input pr-2 pl-1 focus-within:ring-1 focus-within:ring-ring">
          <Icon name="search" class="text-muted-foreground" />
          <input
            type="text"
            value={query()}
            placeholder={klipy() ? t("Search KLIPY") : t("Search pictures")}
            aria-label={klipy() ? t("Search KLIPY") : t("Search pictures")}
            autocomplete="off"
            spellcheck={false}
            class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => event.key !== "Escape" && event.stopPropagation()}
          />
        </label>
        <button
          type="button"
          class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-ring"
          aria-label={t("Upload")}
          title={t("Upload")}
          onClick={() => void upload()}
        >
          <UploadIcon class="size-3.5" />
        </button>
      </div>
      <div class="flex shrink-0 flex-wrap items-center">
        <Shelf id="reactions" label={msg("Emojis")} />
        <DropdownMenu open={choosing()} onOpenChange={setChoosing} placement="bottom-start">
          <DropdownMenuTrigger as="button" type="button" aria-pressed={!wanted() && !!game()} class={`${SHELF} flex items-center gap-0.5`}>
            {game()?.label ?? t("Games")}
            <ChevronDownIcon class="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent
              class="w-36 gap-0 rounded-lg p-1"
              // Let through, Escape would also drop the picked words, and the popup with them.
              on:keydown={(event: KeyboardEvent) => {
                if (event.key !== "Escape") return;
                event.stopPropagation();
                setChoosing(false);
              }}
            >
              <For each={GAME_SHELVES}>
                {(shelf) => (
                  <DropdownMenuItem tone="neutral" onSelect={() => go(shelf.id)}>
                    {shelf.label}
                  </DropdownMenuItem>
                )}
              </For>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
        <Show when={emoteChannel()}>
          <Shelf id="emotes" label={msg("Emotes")} />
        </Show>
        <Show when={klipyOn}>
          <Shelf id="stickers" label={msg("Stickers")} />
          <Shelf id="memes" label={msg("Memes")} />
        </Show>
        <Shelf id="library" label={msg("Library")} />
      </div>
      <div ref={scroller} data-library-scroll class="-mb-2 max-h-48 min-h-10 overflow-y-auto pb-6 text-xs [mask-image:linear-gradient(to_top,transparent,black_1.75rem)]">
        <div class="grid" classList={{ "grid-cols-[repeat(auto-fill,minmax(36px,1fr))]": !roomy(), "grid-cols-[repeat(auto-fill,minmax(60px,1fr))]": roomy() }}>
          <Show when={!wanted() && props.current}>
            {(asset) => (
              <Tile name={assetName(asset())} current roomy={roomy()} onRemove={props.onRemove}>
                <AssetThumbnail asset={asset()} class={roomy() ? "size-13 rounded" : "size-7"} size={{ width: 56, height: 56 }} cache={library()?.cache} />
              </Tile>
            )}
          </Show>
          <For each={files().slice(0, count())}>
            {(asset) => (
              <Tile name={assetName(asset)} current={asset.id === props.current?.id} roomy={roomy()} onClick={() => props.target()(asset)} onRemove={props.onRemove}>
                <AssetThumbnail asset={asset} class={roomy() ? "size-13 rounded" : "size-8 rounded"} size={{ width: 56, height: 56 }} cache={library()?.cache} />
              </Tile>
            )}
          </For>
          <For each={media().slice(0, count())}>
            {(item) => (
              <Tile name={item.name} current={isCurrentMedia(item)} roomy={roomy()} onClick={() => pickMedia(item)} onRemove={props.onRemove}>
                <Show when={item.poster} fallback={<span class="size-8 rounded bg-accent" />}>
                  <img src={item.poster} alt="" loading="lazy" decoding="async" draggable={false} class="rounded object-contain" classList={{ "size-13": roomy(), "size-8": !roomy() }} />
                </Show>
              </Tile>
            )}
          </For>
          <For each={pictures().slice(0, count())}>
            {(picture) => (
              <Tile name={picture.words ?? picture.name} current={isCurrent(picture)} onClick={() => pick(picture.name, (lib) => libraryPictureAsset(lib, picture), pictureShare(picture))} onRemove={props.onRemove}>
                <img src={picture.thumb ?? picture.url} alt="" loading="lazy" decoding="async" draggable={false} class="object-contain" classList={{ "size-6.5": !!picture.emoji, "size-9": !picture.emoji }} style={picture.emoji ? undefined : headShot(picture)} />
              </Tile>
            )}
          </For>
          <For each={emotes().slice(0, count())}>
            {(emote) => (
              <Tile name={emote.name} current={!!props.current && isEmoteAsset(props.current, emote)} onClick={() => pick(emote.name, (lib) => twitchEmoteAsset(lib, emote), EMOTE_SHARE)} onRemove={props.onRemove}>
                <img crossOrigin={emoteCrossOrigin(emote)} src={emoteUrl(emote)} alt="" loading="lazy" decoding="async" draggable={false} class="size-8 object-contain" />
              </Tile>
            )}
          </For>
        </div>
        <Switch>
          <Match when={klipy()}>{(kind) => <KlipyTiles kind={kind()} search={query()} column={72} onAdd={pickKlipy} />}</Match>
          <Match when={count() < Math.max(pictures().length, emotes().length, media().length, files().length) && count()} keyed>
            {(now) => <NearEnd onReach={() => setCount(now + STEP)} />}
          </Match>
          <Match when={place() === "emotes" && !wanted() && !twitch.emotes().length}>
            <p class="px-4 py-6 text-center text-xs text-balance text-muted-foreground">{emotesNote()}</p>
          </Match>
          <Match when={!pictures().length && !emotes().length && !files().length && !media().length && (place() !== "emotes" || wanted())}>
            <p class="px-4 py-6 text-center text-xs text-balance text-muted-foreground">{wanted() ? t("Nothing matches.") : t("Pictures you upload show here.")}</p>
          </Match>
        </Switch>
      </div>
    </div>
  );
}

const SHELF = "h-7 shrink-0 rounded-md px-2 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground aria-pressed:text-foreground data-[expanded]:text-foreground focus-ring";

function Tile(props: { name: string; current?: boolean; roomy?: boolean; onClick?(): unknown; onRemove?(): void; children: JSX.Element }) {
  const [busy, setBusy] = createSignal(false);
  const press = async () => {
    if (props.current) return props.onRemove?.();
    if (busy()) return;
    setBusy(true);
    await props.onClick?.();
    setBusy(false);
  };
  return (
    <button
      type="button"
      aria-busy={busy()}
      aria-label={props.current ? `${t("Remove picture")} · ${props.name}` : props.name}
      title={props.current ? t("Remove picture") : props.name}
      class="group/tile relative grid w-full place-items-center overflow-hidden rounded-md outline-none transition-colors hover:bg-foreground/10 focus-ring"
      classList={{ "h-10": !props.roomy, "h-15": props.roomy, "inset-ring-[1.5px] inset-ring-primary": props.current, "opacity-50": busy() }}
      onClick={() => void press()}
    >
      {props.children}
      <Show when={props.current}>
        <span class="absolute inset-[1.5px] grid place-items-center rounded-[6.5px] bg-black/55 text-white opacity-0 group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100">
          <XIcon class="size-4" />
        </span>
      </Show>
    </button>
  );
}
