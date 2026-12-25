/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, createEffect, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { Segmented } from "@/components/publish/controls";
import { PresetGrid, PresetTile, usePreviewClock } from "@/components/ui/preset-tile";
import { useAuth } from "@/context/auth";
import { addSocialSticker, stickerFontsReady } from "@/engine/social-sticker";
import { ownerOf } from "@/lib/guest";
import { msg, t } from "@/lib/i18n";
import { connectionsFor, loadSocialConnections } from "@/lib/social-connections";
import { MOST_STICKER_LETTERS, PAD, SOCIAL_STICKERS, STICKER_NETWORKS, STICKER_REST, STICKER_SECONDS, drawnSticker, networkTile, stickerName, type SocialSticker, type StickerNetwork, type StickerWords } from "@/lib/social-stickers";
import { loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { workspaceKey } from "@/lib/workspaces";

type Kept = { name?: string; networks: StickerNetwork[]; still?: boolean };

const KINDS = [
  { id: "moving", label: msg("Animated") },
  { id: "still", label: msg({ message: "Still", context: "a sticker that doesn't move" }) },
] as const;

const FIRST: Kept = { networks: ["twitch"] };
const [kept, setKept] = createSignal<Kept>(FIRST);
let keptAs: string | undefined;

function read(key: string): Kept {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Kept> | null;
    const networks = STICKER_NETWORKS.map((network) => network.id).filter((id) => Array.isArray(saved?.networks) && saved.networks.includes(id));
    return { networks: networks.length ? networks : FIRST.networks, ...(typeof saved?.name === "string" ? { name: saved.name.slice(0, MOST_STICKER_LETTERS) } : {}), ...(saved?.still === true ? { still: true } : {}) };
  } catch {
    return FIRST;
  }
}

/** The name, the networks and the kind picked last in this workspace. The name starts as the one its accounts go by. */
function useStickerWords() {
  const auth = useAuth();
  const user = () => auth.user()?.id;
  createEffect(() => {
    loadSocialConnections(user());
    loadStreamChannels(user());
    const owner = ownerOf(user());
    const key = owner && workspaceKey("plan.video.social-stickers", owner);
    if (key === keptAs) return;
    keptAs = key;
    setKept(key ? read(key) : FIRST);
  });
  const change = (next: Partial<Kept>) => {
    setKept({ ...kept(), ...next });
    try {
      if (keptAs) localStorage.setItem(keptAs, JSON.stringify(kept()));
    } catch {
      // Storage full or blocked: it holds until the page reloads.
    }
  };
  const known = () => {
    const channels = streamChannels().filter((channel) => channel.own);
    const names = kept().networks.map((id) => channels.find((channel) => channel.source === id)?.login ?? connectionsFor(id)[0]?.handle);
    return stickerName(names.find(Boolean) ?? channels[0]?.login ?? "");
  };
  return { name: () => kept().name ?? known(), networks: () => kept().networks, still: () => kept().still === true, change };
}

/** The networks and the name, then every sticker drawn with them. */
export function SocialStickers() {
  const { name, networks, still, change } = useStickerWords();
  let field!: HTMLInputElement;
  const toggle = (id: StickerNetwork) => {
    const next = STICKER_NETWORKS.map((network) => network.id).filter((other) => (other === id ? !networks().includes(id) : networks().includes(other)));
    if (next.length) change({ networks: next });
  };

  return (
    <div class="flex flex-col gap-2.5">
      <label class="flex h-7 items-center rounded-md bg-input px-2 focus-within:ring-1 focus-within:ring-ring">
        <span class="text-muted-foreground" aria-hidden="true">@</span>
        <input
          ref={field}
          type="text"
          value={name()}
          maxLength={MOST_STICKER_LETTERS}
          placeholder={t("Your name")}
          aria-label={t("Your name")}
          autocomplete="off"
          spellcheck={false}
          class="min-w-0 flex-1 bg-transparent pl-0.5 text-xs text-foreground outline-none placeholder:text-muted-foreground"
          onInput={(event) => change({ name: event.currentTarget.value })}
          onKeyDown={(event) => event.stopPropagation()}
        />
      </label>
      <div role="group" aria-label={t("Networks")} class="grid grid-cols-6 gap-1 @min-[520px]:grid-cols-12">
        <For each={STICKER_NETWORKS}>
          {(network) => {
            const on = () => networks().includes(network.id);
            return (
              <button
                type="button"
                aria-pressed={on()}
                aria-label={network.label}
                title={network.label}
                class="grid h-7 place-items-center rounded-md outline-none transition-colors focus-ring"
                classList={{ "bg-secondary-hover inset-ring-1 inset-ring-primary": on(), "bg-accent hover:bg-secondary-hover": !on() }}
                onClick={() => toggle(network.id)}
              >
                <span class="grid size-4 place-items-center rounded-[4px] inset-ring-1 inset-ring-white/10" style={{ background: networkTile(network) }}>
                  <svg viewBox="0 0 24 24" class="size-[72%]" fill={network.on} aria-hidden="true">
                    <path d={network.path} />
                  </svg>
                </span>
              </button>
            );
          }}
        </For>
      </div>
      <Segmented options={KINDS} value={still() ? "still" : "moving"} label={t("Social stickers")} onChange={(kind) => change({ still: kind === "still" })} />
      <StickerTiles stickers={SOCIAL_STICKERS} name={name()} networks={networks()} still={still()} onNameless={() => field.focus()} />
    </div>
  );
}

/** Some of the stickers among what a search found, in the networks it named. */
export function FoundStickers(props: { stickers: readonly SocialSticker[]; networks: StickerNetwork[]; onNameless(): void }) {
  const { name, networks, still } = useStickerWords();
  return <StickerTiles stickers={props.stickers} name={name()} networks={props.networks.length ? props.networks : networks()} still={still()} onNameless={props.onNameless} />;
}

function StickerTiles(props: { stickers: readonly SocialSticker[]; name: string; networks: StickerNetwork[]; still: boolean; onNameless(): void }) {
  const world = useWorld();
  const [adding, setAdding] = createSignal<string | null>(null);
  const words = createMemo<StickerWords>(() => ({ name: stickerName(props.name), networks: props.networks }));

  const add = async (sticker: SocialSticker) => {
    if (adding()) return;
    if (!words().name && !sticker.nameless) {
      toast(t("Type your name first"));
      return props.onNameless();
    }
    setAdding(sticker.id);
    try {
      if (!(await addSocialSticker(world, sticker, words(), { still: props.still }))) toast(t("Open a project first."));
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: t(sticker.label) }), { description: (error as Error).message });
    } finally {
      setAdding(null);
    }
  };

  return (
    <PresetGrid dense>
      <For each={props.stickers}>
        {(sticker) => (
          <PresetTile title={t(sticker.label)} class={adding() === sticker.id ? "opacity-50" : undefined} onClick={() => void add(sticker)}>
            {(playing) => <StickerPicture sticker={sticker} words={{ ...words(), name: words().name || t("yourname") }} playing={playing && !props.still} />}
          </PresetTile>
        )}
      </For>
    </PresetGrid>
  );
}

const TILE = { width: 480, height: 270 };
const ROOM = 0.9;

/** Stickers whose fonts have loaded: a tile is made again each time it starts or stops moving. */
const fontsIn = new Set<string>();

function StickerPicture(props: { sticker: SocialSticker; words: StickerWords; playing: boolean }) {
  // Not JSX: that clones it from a document without fonts, where words measure as nothing.
  const canvas = Object.assign(document.createElement("canvas"), { ...TILE, className: "absolute inset-0 size-full bg-[#3b3d43]" });
  const ctx = canvas.getContext("2d")!;
  const [ready, setReady] = createSignal(fontsIn.has(props.sticker.id));
  if (!ready()) {
    const { id } = props.sticker;
    void stickerFontsReady(props.sticker).then(() => {
      fontsIn.add(id);
      setReady(true);
    });
  }

  const drawn = createMemo(() => ready() && drawnSticker(props.sticker, props.words, ctx));
  const time = usePreviewClock(() => props.playing, { loop: STICKER_SECONDS + 0.4, still: STICKER_REST });
  createEffect(() => {
    const picture = drawn();
    if (!picture) return;
    // The room round it is for its shadow, and can go past the tile's edge.
    const scale = Math.min((TILE.width * ROOM) / (picture.width - PAD * 2), (TILE.height * ROOM) / (picture.height - PAD * 2), 0.9);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, TILE.width, TILE.height);
    ctx.setTransform(scale, 0, 0, scale, (TILE.width - picture.width * scale) / 2, (TILE.height - picture.height * scale) / 2);
    picture.draw(ctx, time());
  });
  return canvas;
}
