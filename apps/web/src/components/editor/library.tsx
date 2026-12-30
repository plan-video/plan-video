/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import BookmarkIcon from "lucide-solid/icons/bookmark";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import ChevronLeftIcon from "lucide-solid/icons/chevron-left";
import GifIcon from "lucide-solid/icons/image-play";
import MemeIcon from "lucide-solid/icons/face-grinning";
import StickerIcon from "lucide-solid/icons/sticker";
import SocialIcon from "lucide-solid/icons/at-sign";
import GamepadIcon from "lucide-solid/icons/gamepad-2";
import MessagesIcon from "lucide-solid/icons/messages-square";
import LayoutTemplateIcon from "lucide-solid/icons/layout-template";
import SmileIcon from "lucide-solid/icons/face-slightly-smiling";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, onMount, type Component, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import type { Asset, AssetLibrary } from "@plan.video/assets";

import { setSidebarTab } from "@/agent-chat";
import { linkedFile } from "@/components/clips/clip-images";
import { Icon as DashboardIcon } from "@/components/dashboard/dashboard-icon";
import { MediaPicker } from "@/components/publish/media-picker";
import { TagBadge } from "@/components/sidebar-left/extension-card";
import { SceneTemplatePanel } from "@/components/sidebar-right/inspector/scene-template";
import { Button, buttonVariants } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PresetGrid } from "@/components/ui/preset-tile";
import { importFiles, insertAssetAtPlayhead, pickAndImport } from "@/engine/asset-actions";
import { keptAsset } from "@/engine/generated-asset";
import { insertAsset, stillTiming } from "@/engine/insert-asset";
import { LIBRARY_PICTURE_DRAG_TYPE, insertLibraryPicture, libraryPictureAsset } from "@/engine/library-picture";
import { useLibrary } from "@/engine/library";
import { keptSequence, loopedVideo } from "@/engine/moving-asset";
import { insertTarget } from "@/engine/new-scene";
import { CHATS, COMMENTS, EXTENSIONS, isChat, openExtension, setOpenExtension, type Extension } from "@/extensions";
import { cx } from "@/lib/cva";
import { gifLink, type GifLink } from "@/lib/gif-links";
import { msg, t } from "@/lib/i18n";
import { klipyFile, klipyOn, klipyUsed, type KlipyItem, type KlipyKind } from "@/lib/klipy";
import { playEnter, playTabEnter } from "@/lib/motion";
import { GAME_SHELVES, PICTURE_SHELVES, headShot, searchShelf, type LibraryPicture } from "@/lib/picture-library";
import { SOCIAL_STICKERS, STICKER_NETWORKS } from "@/lib/social-stickers";
import { twitchAvailable } from "@/lib/twitch-live";

import { libraryPlace, openLibrary, type LibraryPlace } from "./editor-view";
import { KlipyTiles } from "./klipy-tiles";
import { NearEnd } from "./near-end";
import { ProjectTemplates, TemplatesSoon, templatesOn } from "./project-templates";
import { FoundStickers, SocialStickers } from "./social-stickers";
import { EmoteShelf, EmoteTiles, TwitchIcon, useTwitchEmotes } from "./twitch-emotes";

const picturesOf = (id: (typeof PICTURE_SHELVES)[number]["id"]) => PICTURE_SHELVES.find((shelf) => shelf.id === id)!.pictures;
const LISTED = EXTENSIONS.filter((extension) => !extension.unlisted);
const KILLFEEDS = LISTED.filter((extension) => extension.id.endsWith("-killfeed"));
const EMOJI_GROUPS = [...new Set(picturesOf("reactions").map((picture) => picture.group!))];

type Place = { id: LibraryPlace; label: string; icon?: Component<{ class?: string }> };
type Branch = Place | { label: string; icon: Component<{ class?: string }>; places: Place[] };

const PLACES: Branch[] = [
  { id: "layouts", label: msg("Layouts"), icon: LayoutTemplateIcon },
  { id: "templates", label: msg("Templates"), icon: BookmarkIcon },
  {
    label: msg("Games"),
    icon: GamepadIcon,
    places: [
      ...GAME_SHELVES.map(({ id, label }) => ({ id, label })),
      { id: "killfeeds", label: msg("Killfeeds") },
    ],
  },
  { id: "social", label: msg("Social stickers"), icon: SocialIcon },
  { id: "emotes", label: msg("Twitch emotes"), icon: TwitchIcon },
  ...(klipyOn
    ? [
        { id: "gifs" as const, label: msg("GIFs"), icon: GifIcon },
        { id: "memes" as const, label: msg("Memes"), icon: MemeIcon },
        { id: "stickers" as const, label: msg("Stickers"), icon: StickerIcon },
      ]
    : []),
  { id: "emojis", label: msg("Emojis"), icon: SmileIcon },
];

/** Something in the library that goes on the timeline as it is. */
type Item = { picture: LibraryPicture };

/** The open place when its search asks KLIPY; everywhere else looks through what's built in. */
const klipyPlace = (): KlipyKind | null => {
  const place = libraryPlace();
  return place === "gifs" || place === "memes" || place === "stickers" ? place : null;
};

/** Places whose search looks through themselves alone. */
const searchesItself = () => !!klipyPlace() || libraryPlace() === "emotes";

// Kept while another tab is open.
const [query, setQuery] = createSignal("");
const [emojiGroup, setEmojiGroup] = createSignal<string | null>(null);

const matches = (words: string, text: string) => words.split(/\s+/).every((word) => text.toLowerCase().includes(word));

/** The social stickers a search is after, and the networks it named. */
function socialFound(wanted: string) {
  const typed = wanted.split(/\s+/);
  const named = STICKER_NETWORKS.filter((network) => typed.includes(network.label.toLowerCase()));
  const rest = typed.filter((word) => !named.some((network) => network.label.toLowerCase() === word)).join(" ");
  const stickers = rest ? SOCIAL_STICKERS.filter((sticker) => matches(rest, `${t(sticker.label)} ${t("Social stickers")} ${t("Follow")} ${t("Subscribe")}`)) : SOCIAL_STICKERS;
  return { stickers, networks: named.map((network) => network.id) };
}

/** Of the frame's shorter side. */
const KLIPY_SIZE = { gifs: 0.8, memes: 0.8, stickers: 0.4 } satisfies Record<KlipyKind, number>;
/** A sticker's frames are drawn no bigger than this, in px. */
const STICKER_SIDE = 480;

export async function klipyAsset(library: AssetLibrary, item: KlipyItem): Promise<Asset> {
  const key = JSON.stringify({ type: "klipy", kind: item.kind, slug: item.slug });
  const name = item.title.replace(/[/\\:]/g, " ").trim() || item.slug;
  if (item.kind === "gifs") return keptAsset(library, key, async () => loopedVideo(await klipyFile(item), name));
  let file: Promise<Blob> | undefined;
  const read = () => (file ??= klipyFile(item));
  if (item.kind === "stickers") {
    const fit = Math.min(1, STICKER_SIDE / Math.max(item.width, item.height));
    const moving = await keptSequence(library, key, { id: `sticker-${item.slug}`, name, width: Math.round(item.width * fit), height: Math.round(item.height * fit) }, read);
    if (moving) return moving;
  }
  return keptAsset(library, key, async () => {
    const blob = await read();
    return new File([blob], `${name}.${blob.type.split("/")[1] ?? "png"}`, { type: blob.type });
  });
}

export function useAddItem() {
  const world = useWorld();
  const library = useLibrary();
  const [adding, setAdding] = createSignal(false);

  const place = async (item: Item) => {
    const lib = library();
    if (!lib) return void toast(t("Open a project first."));
    const target = insertTarget(world);
    const asset = await libraryPictureAsset(lib, item.picture);
    const scene = target.scene();
    if (scene) insertLibraryPicture(world, item.picture, asset, { scene, start: target.start, size: target.size });
  };

  const add = async (item: Item) => {
    if (adding()) return;
    setAdding(true);
    try {
      await place(item);
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: item.picture.name }), { description: (error as Error).message });
    } finally {
      setAdding(false);
    }
  };

  const addKlipy = async (item: KlipyItem) => {
    const lib = library();
    if (!lib) return void toast(t("Open a project first."));
    const target = insertTarget(world);
    const { start } = target;
    const search = query();
    try {
      const asset = await klipyAsset(lib, item);
      if (!("width" in asset)) return;
      const scene = target.scene();
      if (!scene) return;
      const { width, height } = target.size;
      const scale = Math.min(...(item.kind === "stickers" ? [(Math.min(width, height) * KLIPY_SIZE.stickers) / Math.max(asset.width, asset.height)] : [(width * KLIPY_SIZE[item.kind]) / asset.width, (height * KLIPY_SIZE[item.kind]) / asset.height]));
      // Like a still, it stops where the video does rather than make it longer.
      const end = stillTiming(world, scene, start).end;
      const part = "duration" in asset && end !== undefined ? { from: 0, seconds: Math.min(asset.duration, end - start) } : undefined;
      insertAsset(world, asset, { parent: scene, start, width: asset.width * scale, height: asset.height * scale, ...(part ? { part } : {}) });
      klipyUsed(item, search);
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: item.title }), { description: (error as Error).message });
    }
  };
  return { add, addKlipy };
}

export function Library() {
  const { add, addKlipy } = useAddItem();
  const [scroller, setScroller] = createSignal<HTMLElement>();
  let page!: HTMLDivElement;

  createEffect(
    on([libraryPlace, emojiGroup], () => {
      const element = scroller();
      if (!element) return;
      element.scrollTop = 0;
      playEnter(element, 6, { ms: 180 });
    }, { defer: true }),
  );
  // What's made here opens one step in, and going back is a step out.
  createEffect(on(() => !!openExtension(), (making) => playTabEnter(page, making ? 1 : -1), { defer: true }));

  const words = () => query().trim().toLowerCase();
  const link = () => gifLink(query());
  const twitch = useTwitchEmotes(() => libraryPlace() === "emotes" || (!!words() && !searchesItself()));

  const found = createMemo(() => {
    const wanted = words();
    if (!wanted || searchesItself()) return null;
    const extensions = LISTED.filter((extension) => matches(wanted, `${t(extension.name)} ${extension.tag ?? ""} ${t(extension.summary)}`));
    return {
      killfeeds: extensions.filter((extension) => KILLFEEDS.includes(extension)),
      chats: extensions.filter(isChat),
      characters: searchShelf(GAME_SHELVES.flatMap((shelf) => shelf.pictures), wanted),
      emotes: twitch.emotes().filter((emote) => matches(wanted, emote.name)),
      emojis: searchShelf(picturesOf("reactions"), wanted),
      social: socialFound(wanted),
    };
  });
  const nothing = () => {
    const results = found();
    if (!results) return false;
    const { social, ...lists } = results;
    return [...Object.values(lists), social.stickers].every((list) => list.length === 0);
  };
  const toSocial = () => {
    setQuery("");
    openLibrary("social");
  };

  return (
    <div ref={page} class="flex min-h-0 flex-1 flex-col">
      <Show when={openExtension()} fallback={
        <div class="@container flex min-h-0 flex-1 flex-col text-xs text-foreground">
          <LibraryBar link={link()} />
          <div class="flex min-h-0 flex-1 border-t border-border">
            <div class="flex w-36 shrink-0 flex-col border-r border-border">
              <Tree />
              <ChatButton />
            </div>
            <div ref={setScroller} data-library-scroll class="min-h-0 min-w-0 flex-1 overflow-y-auto">
              <Show
                when={found()}
                fallback={
                  <Switch>
                    <Match when={libraryPlace() === "layouts"}>
                      <SceneTemplatePanel />
                    </Match>
                    <Match when={libraryPlace() === "templates"}>
                      <Shelf>{templatesOn ? <ProjectTemplates /> : <TemplatesSoon />}</Shelf>
                    </Match>
                    <Match when={GAME_SHELVES.find((shelf) => shelf.id === libraryPlace())}>
                      {(shelf) => <Shelf><PictureTiles character pictures={shelf().pictures} onAdd={add} /></Shelf>}
                    </Match>
                    <Match when={libraryPlace() === "killfeeds"}>
                      <Shelf><KillfeedRows extensions={KILLFEEDS} /></Shelf>
                    </Match>
                    <Match when={libraryPlace() === "social"}>
                      <Shelf><SocialStickers /></Shelf>
                    </Match>
                    <Match when={libraryPlace() === "emotes"}>
                      <Shelf><EmoteShelf from={twitch} search={link() ? "" : query()} /></Shelf>
                    </Match>
                    <Match when={klipyPlace()}>
                      {(kind) => <Shelf><KlipyTiles kind={kind()} search={link() ? "" : query()} onAdd={addKlipy} /></Shelf>}
                    </Match>
                    <Match when={libraryPlace() === "emojis"}>
                      <Shelf><PictureTiles pictures={picturesOf("reactions").filter((picture) => !emojiGroup() || picture.group === emojiGroup())} onAdd={add} /></Shelf>
                    </Match>
                  </Switch>
                }
              >
                {(results) => (
                  <div class="flex flex-col gap-4 px-2 pt-2.5 pb-3">
                    <Results title={t("Emojis")} when={results().emojis.length}><PictureTiles pictures={results().emojis} onAdd={add} /></Results>
                    <Results title={t("Characters")} when={results().characters.length}><PictureTiles character pictures={results().characters} onAdd={add} /></Results>
                    <Results title={t("Killfeeds")} when={results().killfeeds.length}><KillfeedRows extensions={results().killfeeds} /></Results>
                    <Results title={t("Chats")} when={results().chats.length}><ExtensionTiles extensions={results().chats} /></Results>
                    <Results title={t("Social stickers")} when={results().social.stickers.length}><FoundStickers {...results().social} onNameless={toSocial} /></Results>
                    <Results title={t("Twitch emotes")} when={results().emotes.length}><EmoteTiles emotes={results().emotes} /></Results>
                    <Show when={nothing()}>
                      <p class="py-8 text-center text-muted-foreground">{link() ? t("Press Enter to add it.") : t("Nothing matches that.")}</p>
                    </Show>
                  </div>
                )}
              </Show>
            </div>
          </div>
        </div>
      }>
        {(extension) => <Maker extension={extension()} />}
      </Show>
    </div>
  );
}

function LibraryBar(props: { link: GifLink | null }) {
  const world = useWorld();
  const library = useLibrary();
  const [fetching, setFetching] = createSignal(false);
  let abort: AbortController | undefined;
  onCleanup(() => abort?.abort());

  const bringIn = async (files: File[]) => {
    const lib = library();
    if (!lib || files.length === 0) return;
    const added = await importFiles(lib, files, "");
    if (added.length) setSidebarTab("assets");
  };
  const fromComputer = async () => {
    const lib = library();
    if (lib && (await pickAndImport(lib, "")).length) setSidebarTab("assets");
  };
  const addLink = async (link: GifLink) => {
    const lib = library();
    if (!lib || fetching()) return;
    abort = new AbortController();
    const { signal } = abort;
    setFetching(true);
    try {
      const file = await linkedFile(link, signal);
      if (signal.aborted) return;
      const [asset] = await importFiles(lib, [file], "");
      if (!asset || signal.aborted) return;
      insertAssetAtPlayhead(world, asset);
      setQuery("");
    } catch (error) {
      if (!signal.aborted) toast(t("That link can't be added"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setFetching(false);
    }
  };

  return (
    <div class="flex shrink-0 items-center gap-1.5 px-2 pb-2">
      <label class="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md bg-input pr-1 pl-1 focus-within:ring-1 focus-within:ring-ring">
        <Icon name={fetching() ? "spinner-loader" : "search"} class={cx("text-muted-foreground", fetching() && "animate-spin")} />
        <input
          type="text"
          value={query()}
          placeholder={klipyPlace() ? t("Search KLIPY") : libraryPlace() === "emotes" ? t("Search emotes") : t("Search or paste a GIF link")}
          aria-label={t("Search the library")}
          autocomplete="off"
          spellcheck={false}
          class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter" && props.link) void addLink(props.link);
            if (event.key === "Escape") setQuery("");
          }}
        />
        <Show when={query()}>
          <button type="button" aria-label={t("Clear search")} class="grid size-6 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => setQuery("")}>
            <Icon name="close-remove-small" />
          </button>
        </Show>
      </label>
      <MediaPicker label={t("From library")} kinds={["video", "image"]} max={20} manage={false} onPick={(files) => void bringIn(files)} class={cx(buttonVariants({ variant: "secondary" }), "size-7 shrink-0 p-0")}>
        <DashboardIcon name="all-media-types" class="size-4.5" />
      </MediaPicker>
      <Button variant="secondary" class="size-7 shrink-0 p-0" aria-label={t("From your computer")} title={t("From your computer")} onClick={() => void fromComputer()}>
        <DashboardIcon name="upload" class="size-4.5" />
      </Button>
    </div>
  );
}

function Tree() {
  return (
    <nav class="min-h-0 flex-1 overflow-y-auto p-2" aria-label={t("Library")}>
      <For each={PLACES.filter((branch) => !("id" in branch) || branch.id !== "emotes" || twitchAvailable())}>{(branch) => <TreeBranch branch={branch} />}</For>
    </nav>
  );
}

/** The app whose messages were made last. */
let lastChat = CHATS[0]!.id;

function ChatButton() {
  return (
    <div class="shrink-0 p-2">
      <Button
        class="h-8.5 w-full gap-1.5 rounded-lg"
        title={t("Chat message")}
        onClick={() => setOpenExtension(lastChat)}
      >
        <MessagesIcon class="size-3.5" />
        <span class="min-w-0 truncate">{t("Chat message")}</span>
      </Button>
    </div>
  );
}

function TreeBranch(props: { branch: Branch }) {
  const [open, setOpen] = createSignal(true);
  const place = () => ("id" in props.branch ? props.branch : null);
  const go = (id: LibraryPlace) => {
    const fromKlipy = klipyPlace();
    setEmojiGroup(null);
    openLibrary(id);
    if (!fromKlipy || !klipyPlace()) setQuery("");
  };
  const here = (id: LibraryPlace) => libraryPlace() === id && (searchesItself() || !query().trim());
  const places = () => ("places" in props.branch ? props.branch.places : []);
  const emojisOpen = () => here("emojis") && open();
  const pressEmojis = () => {
    const next = !emojisOpen();
    go("emojis");
    setOpen(next);
  };

  return (
    <Show
      when={place()}
      fallback={
        <>
          <TreeRow label={t(props.branch.label)} icon={props.branch.icon} active={!open() && places().some((child) => here(child.id))} expanded={open()} onClick={() => setOpen(!open())} />
          <Fold open={open()}>
            <For each={places()}>
              {(child) => <TreeRow label={t(child.label)} active={here(child.id)} onClick={() => go(child.id)} />}
            </For>
          </Fold>
        </>
      }
    >
      {(entry) => (
        <Show when={entry().id === "emojis"} fallback={<TreeRow label={t(entry().label)} icon={entry().icon} active={here(entry().id)} onClick={() => go(entry().id)} />}>
          <TreeRow label={t(entry().label)} icon={entry().icon} active={here("emojis") && !emojiGroup()} expanded={emojisOpen()} onClick={pressEmojis} />
          <Fold open={emojisOpen()}>
            <For each={EMOJI_GROUPS}>
              {(group) => <TreeRow label={t(group)} active={emojiGroup() === group} onClick={() => setEmojiGroup(group)} />}
            </For>
          </Fold>
        </Show>
      )}
    </Show>
  );
}

/** What's inside a row above it, sliding open and shut. */
function Fold(props: { open: boolean; children: JSX.Element }) {
  return (
    <div
      class="grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.3,0.8,0.3,1)] motion-reduce:transition-none"
      style={{ "grid-template-rows": props.open ? "1fr" : "0fr", opacity: props.open ? 1 : 0 }}
      inert={!props.open}
    >
      <div class="min-h-0 overflow-hidden">{props.children}</div>
    </div>
  );
}

/** With an icon, a place of its own; without one, a quieter row inside the place above. */
function TreeRow(props: { label: string; icon?: Component<{ class?: string }>; active?: boolean; expanded?: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      aria-current={props.active ? "true" : undefined}
      aria-expanded={props.expanded}
      title={props.label}
      class="flex h-6.5 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs outline-none transition-colors focus-ring"
      classList={{
        "font-medium text-foreground": !!props.icon,
        "pl-7.5": !props.icon,
        "text-muted-foreground hover:text-foreground": !props.icon && !props.active,
        "text-foreground": !props.icon && props.active,
        "bg-secondary": props.active,
      }}
      onClick={props.onClick}
    >
      <Show when={props.icon}>{(icon) => <Dynamic component={icon()} class="size-3.5 shrink-0 text-muted-foreground" />}</Show>
      <span class="min-w-0 flex-1 truncate">{props.label}</span>
      <Show when={props.expanded !== undefined}>
        <ChevronDownIcon class={cx("size-3 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", !props.expanded && "-rotate-90")} />
      </Show>
    </button>
  );
}

const Shelf = (props: { children: JSX.Element }) => <div class="px-2 pt-2.5 pb-3">{props.children}</div>;

function Results(props: { title: string; when: number; children: JSX.Element }) {
  return (
    <Show when={props.when > 0}>
      <section class="flex flex-col gap-2">
        <h3 class="text-[11px] text-muted-foreground">{props.title}</h3>
        {props.children}
      </section>
    </Show>
  );
}

type Add = (item: Item) => Promise<void>;

/** Tiles made at a time: hundreds at once freeze the page for a moment. */
const TILES_STEP = 48;

function PictureTiles(props: { pictures: LibraryPicture[]; character?: boolean; onAdd: Add }) {
  const pictures = createMemo(() => props.pictures);
  const count = createMemo(() => {
    pictures();
    return createSignal(TILES_STEP);
  });
  const shown = () => count()[0]();

  return (
    <>
      <div class="grid gap-1.5" style={{ "grid-template-columns": `repeat(auto-fill, minmax(${props.character ? 64 : 44}px, 1fr))` }}>
        <For each={pictures().slice(0, shown())}>
          {(picture) => (
            <button
              type="button"
              aria-label={picture.words ?? picture.name}
              title={picture.words ?? picture.name}
              class="grid aspect-square w-full place-items-center overflow-hidden rounded-md outline-none transition-colors focus-ring"
              classList={{ "bg-accent hover:bg-secondary-pressing": props.character, "p-2 hover:bg-secondary": !props.character }}
              draggable="true"
              onDragStart={(event) => {
                event.dataTransfer?.setData(LIBRARY_PICTURE_DRAG_TYPE, picture.id);
                if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => void props.onAdd({ picture })}
            >
              <TilePicture src={picture.thumb ?? picture.url} style={props.character ? headShot(picture) : undefined} />
            </button>
          )}
        </For>
      </div>
      <Show when={shown() < pictures().length && shown()} keyed>
        {(now) => <NearEnd onReach={() => count()[1](now + TILES_STEP)} />}
      </Show>
    </>
  );
}

/** Fades in once loaded, unless the browser already has it. */
function TilePicture(props: { src: string; style?: JSX.CSSProperties }) {
  let image!: HTMLImageElement;
  const [ready, setReady] = createSignal(false);
  onMount(() => image.complete && setReady(true));
  return (
    <img
      ref={image}
      src={props.src}
      alt=""
      decoding="async"
      draggable={false}
      class="size-full object-contain transition-opacity duration-200 motion-reduce:transition-none"
      style={props.style}
      classList={{ "opacity-0": !ready() }}
      onLoad={() => setReady(true)}
      onError={() => setReady(true)}
    />
  );
}

function KillfeedRows(props: { extensions: Extension[] }) {
  return (
    <div class="flex flex-col gap-1.5">
      <For each={props.extensions}>
        {(extension) => (
          <button
            type="button"
            title={t(extension.summary)}
            class="flex h-15 w-full min-w-0 items-center gap-3 rounded-lg bg-secondary px-3.5 text-left outline-none transition-colors hover:bg-secondary-hover focus-ring @max-[420px]:h-auto @max-[420px]:flex-wrap @max-[420px]:gap-y-2 @max-[420px]:px-2.5 @max-[420px]:py-2.5"
            onClick={() => setOpenExtension(extension.id)}
          >
            <TagBadge tag={extension.tag!} size="sm" />
            <span class="-ml-1.5 min-w-0 flex-1 truncate text-xs text-foreground">{extension.tag}</span>
            <span class="w-[64%] shrink-0 @max-[420px]:w-full">
              <Dynamic component={extension.Cover} />
            </span>
          </button>
        )}
      </For>
    </div>
  );
}

function ExtensionTiles(props: { extensions: Extension[] }) {
  return (
    <PresetGrid dense>
      <For each={props.extensions}>
        {(extension) => (
          <button type="button" title={t(extension.summary)} class="group flex min-w-0 flex-col gap-1.5 rounded-md text-left outline-none focus-ring" onClick={() => setOpenExtension(extension.id)}>
            {/* The covers size themselves for a tall card; here they fill the tile. */}
            <span class="relative block aspect-video w-full overflow-hidden rounded-md bg-black [&>*:first-child]:h-full [&>*:first-child]:py-2">
              <Dynamic component={extension.Cover} />
            </span>
            <span class="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground group-hover:text-foreground">
              <Show when={extension.tag}>{(tag) => <TagBadge tag={tag()} size="sm" />}</Show>
              <span class="truncate">{t(extension.name)}</span>
            </span>
          </button>
        )}
      </For>
    </PresetGrid>
  );
}

/** A killfeed, chat or other thing made here before it goes on the video. */
function Maker(props: { extension: Extension }) {
  createEffect(() => {
    if (isChat(props.extension)) lastChat = props.extension.id;
  });
  return (
    <div class="flex min-h-0 flex-1 flex-col text-sm text-foreground">
      <div class="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <button type="button" aria-label={t("Back to the library")} title={t("Back to the library")} class="grid size-6 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring" onClick={() => setOpenExtension(null)}>
          <ChevronLeftIcon class="size-4" />
        </button>
        <span class="min-w-0 truncate text-xs font-medium">{t(props.extension.name)}</span>
        <Show when={props.extension.tag}>{(tag) => <TagBadge tag={tag()} />}</Show>
      </div>
      <Show when={isChat(props.extension)}>
        <ChatApps open={props.extension} />
      </Show>
      <Dynamic component={props.extension.Panel} />
    </div>
  );
}

/** The same words as another app's: live chats, then comments. */
function ChatApps(props: { open: Extension }) {
  const App = (app: { extension: Extension }) => (
    <button
      type="button"
      role="radio"
      aria-checked={props.open === app.extension}
      aria-label={t(app.extension.name)}
      title={t(app.extension.name)}
      class="grid h-7 place-items-center rounded-md outline-none transition-colors focus-ring"
      classList={{ "bg-secondary-hover inset-ring-1 inset-ring-primary": props.open === app.extension, "bg-accent hover:bg-secondary-hover": props.open !== app.extension }}
      onClick={() => setOpenExtension(app.extension.id)}
    >
      <span class="pointer-events-none grid" aria-hidden="true">
        <TagBadge tag={app.extension.tag!} />
      </span>
    </button>
  );
  return (
    <div role="radiogroup" aria-label={t("Chats")} class="grid shrink-0 gap-1 px-3 pt-3" style={{ "grid-template-columns": `repeat(${CHATS.length}, minmax(0, 1fr)) 1px repeat(${COMMENTS.length}, minmax(0, 1fr))` }}>
      <For each={CHATS}>{(extension) => <App extension={extension} />}</For>
      <span class="my-1 bg-border-strong" />
      <For each={COMMENTS}>{(extension) => <App extension={extension} />}</For>
    </div>
  );
}
