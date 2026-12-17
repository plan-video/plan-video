/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { uploadPicture } from "@/lib/vod-studio";
import {
  FRAMES,
  PIECES,
  PLACES,
  SWATCHES,
  THUMB_H,
  THUMB_W,
  charactersIn,
  cutOutPhoto,
  drawThumbnail,
  gameOf,
  keptOn,
  leftsOf,
  loadCharacters,
  photosOf,
  GAMES,
  type Box,
  type Character,
  type Game,
  type ThumbDesign,
  type ThumbInput,
  type ThumbPicture,
  type ThumbPiece,
} from "@/lib/vod-thumbnail";

const LABEL = "text-[13px] font-medium text-(--plane-text-primary)";
const FIELD = "h-9 w-full rounded-lg border border-(--border-input) bg-transparent px-3 text-[13px] text-foreground outline-none placeholder:text-(--plane-text-placeholder) focus-ring";
const TILE = "relative grid aspect-square place-items-center overflow-hidden rounded-lg bg-(--plane-layer-3) text-[12px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring";
const PICKED = "ring-2 ring-(--plane-accent-primary)";
const CHARACTER_NAMES: Record<Game, string> = { lol: msg("Champion"), valorant: msg({ message: "Agent", context: "A Valorant character" }), deadlock: msg({ message: "Hero", context: "A Deadlock character" }) };
const GAME_NAMES: Record<Game, string> = { lol: "League", valorant: "Valorant", deadlock: "Deadlock" };
const PIECE_NAMES: Record<Exclude<ThumbPiece, "character">, string> = { left: msg("Left side"), photo: msg("Your photo"), words: msg("Words") };
const FRAME_NAMES = [msg("Start"), msg("Middle"), msg("End")];

/** The design drawn for one video, redrawn when anything in it changes; `onPlaced` hears where each piece landed. */
export function ThumbnailPreview(props: { design: ThumbDesign; input: ThumbInput; class?: string; onPlaced?(placed: Partial<Record<ThumbPiece, Box>>, drew: string): void }) {
  let canvas!: HTMLCanvasElement;
  let drawn = 0;
  createEffect(
    on(
      () => [JSON.stringify(props.design), JSON.stringify(props.input.facts), props.input.photos.join(), props.input.turn, props.input.sources] as const,
      ([drew]) => {
        const turn = ++drawn;
        const scratch = document.createElement("canvas");
        void drawThumbnail(scratch, JSON.parse(drew) as ThumbDesign, props.input).then((placed) => {
          if (turn !== drawn) return;
          canvas.width = THUMB_W;
          canvas.height = THUMB_H;
          canvas.getContext("2d")?.drawImage(scratch, 0, 0);
          props.onPlaced?.(placed, drew);
        });
      },
    ),
  );
  return <canvas ref={canvas} width={THUMB_W} height={THUMB_H} class={cx("aspect-video w-full rounded-lg bg-(--plane-layer-3)", props.class)} />;
}

/**
 * The thumbnail: fill it in on the side, then drag your photo, the left side, the character or the words on the
 * picture, and pull a corner to resize. Words can hold {title}, {game}, {date}, {part} and {channel}.
 */
export function ThumbnailEditor(props: {
  design: ThumbDesign;
  input: ThumbInput;
  pictures: ThumbPicture[];
  /** Text to look for characters' names in, such as the stream's title. */
  suggest?: string;
  onChange(design: ThumbDesign): void;
  onPictures(pictures: ThumbPicture[]): void;
}) {
  const [placed, setPlaced] = createSignal<Partial<Record<ThumbPiece, Box>>>({});
  const [picked, setPicked] = createSignal<ThumbPiece | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [searching, setSearching] = createSignal(false);
  let stage!: HTMLDivElement;

  const change = (patch: Partial<ThumbDesign>) => props.onChange({ ...props.design, ...patch });
  const place = (piece: ThumbPiece, box: Box | null) => {
    const boxes = { ...props.design.boxes };
    if (box) boxes[piece] = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) };
    else delete boxes[piece];
    change({ boxes });
  };

  // A copy: in New post the design is a store, whose boxes change under a drag that started from them.
  const boxOf = (piece: ThumbPiece): Box => ({ ...(props.design.boxes[piece] ?? PLACES[piece]) });
  /**
   * The design's box for `piece` scaled by `by` so that what's drawn grows from `anchor` (a point of the drawn
   * rectangle, 0 to 1 across and down). Pieces are drawn inside their box, so the box scales with them.
   */
  const scaled = (drawn: Box, box: Box, by: number, anchor: [number, number]): Box => {
    const x = drawn.x + drawn.w * anchor[0] * (1 - by);
    const y = drawn.y + drawn.h * anchor[1] * (1 - by);
    return { x: x - (drawn.x - box.x) * by, y: y - (drawn.y - box.y) * by, w: box.w * by, h: box.h * by };
  };

  /** `drawn` grown by `by` from `anchor`, as `scaled` grows it. */
  const grown = (drawn: Box, by: number, anchor: [number, number]): Box => ({ x: drawn.x + drawn.w * anchor[0] * (1 - by), y: drawn.y + drawn.h * anchor[1] * (1 - by), w: drawn.w * by, h: drawn.h * by });
  const resize = (piece: ThumbPiece, drawn: Box, box: Box, by: number, anchor: [number, number]) => {
    const fits = Math.min(Math.max(by, 60 / drawn.w), (THUMB_W * 2) / drawn.w);
    place(piece, keptOn(scaled(drawn, box, fits, anchor), grown(drawn, fits, anchor)));
  };
  const move = (piece: ThumbPiece, drawn: Box, box: Box, dx: number, dy: number) =>
    place(piece, keptOn({ ...box, x: box.x + dx, y: box.y + dy }, { ...drawn, x: drawn.x + dx, y: drawn.y + dy }));

  const [dragging, setDragging] = createSignal(false);
  // A piece left off the thumbnail by an older version is brought back, so it can be grabbed.
  const onPlaced = (next: Partial<Record<ThumbPiece, Box>>, drew: string) => {
    setPlaced(next);
    if (dragging() || drew !== JSON.stringify(props.design)) return;
    for (const piece of PIECES) {
      const drawn = next[piece];
      if (!drawn) continue;
      const box = boxOf(piece);
      const kept = keptOn(box, drawn);
      if (Math.abs(kept.x - box.x) > 1 || Math.abs(kept.y - box.y) > 1) return place(piece, kept);
    }
  };

  /** Pointer moves on the stage, in template pixels; corners resize from the opposite one, keeping the shape. */
  const drag = (event: PointerEvent, piece: ThumbPiece, corner: "nw" | "ne" | "sw" | "se" | null) => {
    const drawn = placed()[piece];
    if (!drawn || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setPicked(piece);
    stage.focus({ preventScroll: true });
    const box = boxOf(piece);
    const scale = THUMB_W / stage.getBoundingClientRect().width;
    const from = { x: event.clientX, y: event.clientY };
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    setDragging(true);
    const onMove = (next: PointerEvent) => {
      const dx = (next.clientX - from.x) * scale;
      const dy = (next.clientY - from.y) * scale;
      if (!corner) return move(piece, drawn, box, dx, dy);
      const right = corner.endsWith("e");
      const bottom = corner.startsWith("s");
      resize(piece, drawn, box, (drawn.w + (right ? dx : -dx)) / drawn.w, [right ? 0 : 1, bottom ? 0 : 1]);
    };
    const onUp = () => {
      setDragging(false);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const zoom = (piece: ThumbPiece, by: number) => {
    const drawn = placed()[piece];
    if (drawn) resize(piece, drawn, boxOf(piece), by, [0.5, 0.5]);
  };

  const onKey = (event: KeyboardEvent) => {
    const piece = picked();
    const drawn = piece && placed()[piece];
    if (!piece || !drawn) return;
    const step = event.shiftKey ? 20 : 2;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const by = moves[event.key];
    if (by) {
      event.preventDefault();
      move(piece, drawn, boxOf(piece), by[0], by[1]);
    } else if (event.key === "Escape") setPicked(null);
  };

  const keep = async (file: File, role: "photo" | "left") => {
    setBusy(t("Getting your picture ready…"));
    try {
      const blob = await cutOutPhoto(file, async (image) => {
        setBusy(t("Removing the background…"));
        return (await removeImageBackground(image)).blob;
      });
      const id = await uploadPicture(blob);
      props.onPictures([...props.pictures, { id, name: file.name.replace(/\.[^.]+$/, "").slice(0, 40) || t("Picture"), role }]);
      change(role === "photo" ? { photo: id } : { left: id });
    } catch (error) {
      if (!isCancelled(error)) toast.error(t("That picture couldn't be added"), { description: cutoutError(error) });
    } finally {
      setBusy(null);
    }
  };

  const keepBackground = async (file: File) => {
    setBusy(t("Adding the picture…"));
    try {
      change({ background: { picture: await uploadPicture(file) } });
    } catch (error) {
      toast.error(t("That picture couldn't be added"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const forget = (id: string) => {
    props.onPictures(props.pictures.filter((one) => one.id !== id));
    if (props.design.photo === id) change({ photo: null });
    if (props.design.left === id) change({ left: null });
  };

  const [game, setGame] = createSignal<Game>(props.design.character?.game ?? gameOf(props.input.facts.game) ?? "lol");
  const [characters] = createResource(game, (one) => loadCharacters(one).catch(() => null));
  const isPicked = (one: Character) => props.design.character?.game === one.game && props.design.character.id === one.id;
  const pick = (one: Character | null) => change({ character: one && { game: one.game, id: one.id, art: one.art } });
  const suggested = createMemo(() => {
    const list = characters() ?? [];
    const found = charactersIn(props.suggest ?? "", list).slice(0, 2);
    const current = list.find(isPicked);
    return current && !found.includes(current) ? [current, ...found.slice(0, 1)] : found;
  });

  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  // The bar sits over the piece's right end, clear of its name tag, or under it near the top.
  const bar = (box: Box) => ({
    left: percent(Math.min(THUMB_W, box.x + box.w), THUMB_W),
    top: box.y > 80 ? `calc(${percent(box.y, THUMB_H)} - 40px)` : `calc(${percent(Math.min(THUMB_H, box.y + box.h), THUMB_H)} + 8px)`,
    transform: "translateX(-100%)",
  });

  return (
    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div class="flex min-w-0 flex-col gap-3">
        <div ref={stage} tabindex="0" class="relative w-full touch-none select-none overflow-hidden rounded-xl outline-none focus-ring" onPointerDown={() => setPicked(null)} onKeyDown={onKey}>
          <ThumbnailPreview design={props.design} input={props.input} onPlaced={onPlaced} class="block rounded-none" />
          <For each={PIECES}>
            {(piece) => (
              <Show when={placed()[piece]}>
                {(box) => (
                  <div
                    class={cx("absolute cursor-move", picked() === piece ? "outline-[1.5px] outline-white" : "hover:outline hover:outline-white/50")}
                    style={{ left: percent(box().x, THUMB_W), top: percent(box().y, THUMB_H), width: percent(box().w, THUMB_W), height: percent(box().h, THUMB_H) }}
                    onPointerDown={(event) => drag(event, piece, null)}
                  >
                    <Show when={picked() === piece}>
                      <span class="absolute -top-5 -left-px rounded bg-white px-1.5 text-[10px] leading-4 font-medium text-neutral-900">
                        {t(piece === "character" ? CHARACTER_NAMES[props.design.character?.game ?? game()] : PIECE_NAMES[piece])}
                      </span>
                      <For each={["nw", "ne", "sw", "se"] as const}>
                        {(corner) => (
                          <span
                            class={cx(
                              "absolute size-2.5 rounded-[2px] bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.3)]",
                              corner === "nw" && "-top-[5px] -left-[5px] cursor-nwse-resize",
                              corner === "ne" && "-top-[5px] -right-[5px] cursor-nesw-resize",
                              corner === "sw" && "-bottom-[5px] -left-[5px] cursor-nesw-resize",
                              corner === "se" && "-right-[5px] -bottom-[5px] cursor-nwse-resize",
                            )}
                            onPointerDown={(event) => drag(event, piece, corner)}
                          />
                        )}
                      </For>
                    </Show>
                  </div>
                )}
              </Show>
            )}
          </For>
          <Show when={picked() && placed()[picked()!] ? { piece: picked()!, box: placed()[picked()!]! } : null}>
            {(selected) => (
              <div class="absolute flex items-center gap-0.5 rounded-lg bg-neutral-950/85 p-[3px] text-[12px] text-neutral-200 backdrop-blur" style={bar(selected().box)} onPointerDown={(event) => event.stopPropagation()}>
                <button type="button" class="grid size-6 place-items-center rounded-md outline-none hover:bg-white/10 focus-ring" aria-label={t("Smaller")} title={t("Smaller")} onClick={() => zoom(selected().piece, 1 / 1.1)}>
                  −
                </button>
                <button type="button" class="grid size-6 place-items-center rounded-md outline-none hover:bg-white/10 focus-ring" aria-label={t("Bigger")} title={t("Bigger")} onClick={() => zoom(selected().piece, 1.1)}>
                  +
                </button>
                <button type="button" class="h-6 rounded-md px-2 outline-none hover:bg-white/10 focus-ring" onClick={() => place(selected().piece, null)}>
                  {t("Reset")}
                </button>
              </div>
            )}
          </Show>
        </div>
      </div>

      <div class="flex min-w-0 flex-col gap-5 rounded-xl bg-(--plane-surface-1) p-4 inset-ring inset-ring-(--plane-border-subtle)">
        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Words")}</span>
          <WordsField label={t("Big word")} value={props.design.big} most={60} onInput={(big) => change({ big })} />
          <WordsField label={t("Line above")} value={props.design.line} most={80} onInput={(line) => change({ line })} />
        </div>

        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Colour")}</span>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={!props.design.color}
              class={cx("h-6 rounded-full px-2.5 text-[12px] outline-none focus-ring", !props.design.color ? "bg-(--plane-layer-transparent-active) text-foreground" : "text-muted-foreground hover:text-foreground")}
              title={t("A colour that stands out from the background")}
              onClick={() => change({ color: null })}
            >
              {t("Auto")}
            </button>
            <For each={SWATCHES}>
              {(swatch) => (
                <button
                  type="button"
                  aria-label={swatch}
                  aria-pressed={props.design.color === swatch}
                  class={cx("size-6 rounded-full outline-none focus-ring", props.design.color === swatch && "ring-2 ring-(--plane-accent-primary) ring-offset-2 ring-offset-(--plane-surface-1)")}
                  style={{ background: swatch }}
                  onClick={() => change({ color: swatch })}
                />
              )}
            </For>
            <label
              class={cx("relative size-6 cursor-pointer overflow-hidden rounded-full", props.design.color && !SWATCHES.includes(props.design.color) && "ring-2 ring-(--plane-accent-primary) ring-offset-2 ring-offset-(--plane-surface-1)")}
              title={t("Pick a colour")}
              style={{ background: props.design.color && !SWATCHES.includes(props.design.color) ? props.design.color : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
            >
              <input type="color" class="absolute inset-0 cursor-pointer opacity-0" value={props.design.color ?? "#facc15"} aria-label={t("Pick a colour")} onInput={(event) => change({ color: event.currentTarget.value })} />
            </label>
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Your photo")}</span>
          <div class="grid grid-cols-4 gap-1.5">
            <button type="button" class={cx(TILE, !props.design.photo && PICKED)} aria-pressed={!props.design.photo} title={t("Auto takes them in turn")} onClick={() => change({ photo: null })}>
              {t("Auto")}
            </button>
            <For each={photosOf(props.pictures)}>
              {(one) => <PictureTile picture={one} input={props.input} active={props.design.photo === one.id} onClick={() => change({ photo: one.id })} onForget={() => forget(one.id)} />}
            </For>
            <UploadTile accept={CUTOUT_ACCEPT} label={t("Add a few photos of yourself, one for each mood. Their background is removed for you.")} disabled={!!busy()} onFile={(file) => void keep(file, "photo")} />
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Left side")}</span>
          <div class="grid grid-cols-4 gap-1.5">
            <button type="button" class={cx(TILE, !props.design.left && PICKED)} aria-pressed={!props.design.left} onClick={() => change({ left: null })}>
              {t("None")}
            </button>
            <For each={leftsOf(props.pictures)}>
              {(one) => <PictureTile picture={one} input={props.input} active={props.design.left === one.id} onClick={() => change({ left: one.id })} onForget={() => forget(one.id)} />}
            </For>
            <UploadTile accept={CUTOUT_ACCEPT} label={t("Add someone")} disabled={!!busy()} onFile={(file) => void keep(file, "left")} />
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <span class="flex items-center justify-between gap-2">
            <span class={LABEL}>{t(CHARACTER_NAMES[game()])}</span>
            <span role="group" aria-label={t("Game")} class="flex items-center gap-0.5">
              <For each={GAMES}>
                {(one) => (
                  <button
                    type="button"
                    aria-pressed={game() === one}
                    class={cx("h-6 rounded-full px-2 text-[12px] outline-none focus-ring", game() === one ? "bg-(--plane-layer-transparent-active) text-foreground" : "text-muted-foreground hover:text-foreground")}
                    onClick={() => setGame(one)}
                  >
                    {GAME_NAMES[one]}
                  </button>
                )}
              </For>
            </span>
          </span>
          <div class="grid grid-cols-4 gap-1.5">
            <button type="button" class={cx(TILE, !props.design.character && PICKED)} aria-pressed={!props.design.character} onClick={() => pick(null)}>
              {t("None")}
            </button>
            <For each={suggested()}>
              {(one) => (
                <button type="button" class={cx(TILE, isPicked(one) && PICKED)} aria-pressed={isPicked(one)} title={one.name} onClick={() => pick(one)}>
                  <img src={one.icon} alt="" class="size-full object-cover" draggable={false} />
                  <span class="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-1 pt-3 pb-0.5 text-center text-[10px] text-white">{one.name}</span>
                </button>
              )}
            </For>
            <button type="button" class={cx(TILE, searching() && "text-foreground")} aria-expanded={searching()} disabled={!characters()} onClick={() => setSearching(!searching())}>
              {t("All")}
            </button>
          </div>
          <Show when={searching() && characters()}>
            {(list) => <CharacterSearch list={list()} picked={isPicked} onPick={(one) => (pick(one), setSearching(false))} />}
          </Show>
        </div>

        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Background")}</span>
          <div class="grid grid-cols-4 gap-1.5">
            <For each={FRAMES}>
              {(at, index) => (
                <FrameTile
                  label={t(FRAME_NAMES[index()])}
                  url={() => props.input.sources.frame(at)}
                  active={"at" in props.design.background && Math.abs(props.design.background.at - at) < 0.01}
                  onClick={() => change({ background: { at } })}
                />
              )}
            </For>
            <Show
              when={"picture" in props.design.background && props.design.background.picture}
              fallback={<UploadTile accept="image/jpeg,image/png,image/webp" label={t("Upload")} wide disabled={!!busy()} onFile={(file) => void keepBackground(file)} />}
            >
              {(picture) => <FrameTile label={t("Yours")} url={() => props.input.sources.picture(picture())} active onClick={() => {}} />}
            </Show>
          </div>
        </div>

        <Show when={busy()}>
          <p class="text-[13px] text-muted-foreground" role="status">
            {busy()}
          </p>
        </Show>
      </div>
    </div>
  );
}

function WordsField(props: { label: string; value: string; most: number; onInput(value: string): void }): JSX.Element {
  return (
    <label class="relative block">
      <input class={cx(FIELD, "pr-24")} value={props.value} maxlength={props.most} aria-label={props.label} onInput={(event) => props.onInput(event.currentTarget.value)} />
      <span class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] text-(--plane-text-placeholder)">{props.label}</span>
    </label>
  );
}

function useUrl(load: () => Promise<string | null>) {
  const [url, setUrl] = createSignal<string | null>(null);
  let alive = true;
  onCleanup(() => (alive = false));
  void load()
    .then((found) => alive && setUrl(found))
    .catch(() => {});
  return url;
}

function PictureTile(props: { picture: ThumbPicture; input: ThumbInput; active: boolean; onClick(): void; onForget(): void }): JSX.Element {
  const url = useUrl(() => props.input.sources.picture(props.picture.id));
  return (
    <div class="group relative">
      <button type="button" title={props.picture.name} aria-label={props.picture.name} aria-pressed={props.active} class={cx(TILE, "w-full", props.active && PICKED)} onClick={() => props.onClick()}>
        <Show when={url()}>{(src) => <img src={src()} alt="" class="size-full object-cover object-top" draggable={false} />}</Show>
        <span class="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-1 pt-3 pb-0.5 text-center text-[10px] text-white">{props.picture.name}</span>
      </button>
      <button
        type="button"
        class="absolute -top-1.5 -right-1.5 hidden size-5 place-items-center rounded-full bg-(--plane-layer-1) text-muted-foreground shadow ring-1 ring-(--plane-border-subtle) outline-none group-hover:grid hover:text-foreground focus-visible:grid focus-ring"
        aria-label={t("Remove {name}", { name: props.picture.name })}
        title={t("Remove {name}", { name: props.picture.name })}
        onClick={() => props.onForget()}
      >
        <Icon name="close-remove-small" class="size-3" />
      </button>
    </div>
  );
}

function FrameTile(props: { label: string; url: () => Promise<string | null>; active: boolean; onClick(): void }): JSX.Element {
  const url = useUrl(props.url);
  return (
    <button type="button" aria-pressed={props.active} class={cx(TILE, "aspect-video", props.active && PICKED)} onClick={() => props.onClick()}>
      <Show when={url()}>{(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-cover" draggable={false} />}</Show>
      <span class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent pt-2.5 pb-0.5 text-center text-[10px] text-white">{props.label}</span>
    </button>
  );
}

function UploadTile(props: { accept: string; label: string; wide?: boolean; disabled?: boolean; onFile(file: File): void }): JSX.Element {
  return (
    <label class={cx(TILE, props.wide && "aspect-video", "cursor-pointer border border-dashed border-(--plane-border-subtle-1) bg-transparent", props.disabled && "pointer-events-none opacity-50")} title={props.label}>
      <Icon name="plus-add-small" class="size-4" />
      <span class="sr-only">{props.label}</span>
      <input
        type="file"
        accept={props.accept}
        class="sr-only"
        disabled={props.disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) props.onFile(file);
        }}
      />
    </label>
  );
}

function CharacterSearch(props: { list: Character[]; picked(one: Character): boolean; onPick(one: Character): void }): JSX.Element {
  const [query, setQuery] = createSignal("");
  const shown = () => {
    const words = query().trim().toLowerCase();
    return words ? props.list.filter((one) => one.name.toLowerCase().includes(words)) : props.list;
  };
  return (
    <div class="flex flex-col gap-2 rounded-lg bg-(--plane-layer-1) p-2">
      <input class={FIELD} value={query()} placeholder={t("Search")} aria-label={t("Search")} autofocus onInput={(event) => setQuery(event.currentTarget.value)} />
      <div class="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto">
        <For each={shown()} fallback={<p class="col-span-6 py-3 text-center text-[12px] text-muted-foreground">{t("Nobody by that name.")}</p>}>
          {(one) => (
            <button type="button" title={one.name} aria-label={one.name} aria-pressed={props.picked(one)} class={cx("aspect-square overflow-hidden rounded-md bg-(--plane-layer-3) outline-none focus-ring", props.picked(one) && PICKED)} onClick={() => props.onPick(one)}>
              <img src={one.icon} alt="" loading="lazy" class="size-full object-cover" draggable={false} />
            </button>
          )}
        </For>
      </div>
    </div>
  );
}
