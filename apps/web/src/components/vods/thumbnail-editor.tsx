/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Ban from "lucide-solid/icons/ban";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import ChevronRight from "lucide-solid/icons/chevron-right";
import Plus from "lucide-solid/icons/plus";
import Search from "lucide-solid/icons/search";
import Shuffle from "lucide-solid/icons/shuffle";
import { For, Show, createEffect, createMemo, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import type { Storyboard } from "@/lib/stream-clips";
import { clockOf, uploadPicture } from "@/lib/vod-studio";
import {
  GAMES,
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
  peekOf,
  photosOf,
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
const CELL = "relative flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg bg-(--plane-layer-3) text-[10px] leading-none text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring";
const PICKED = "ring-2 ring-(--plane-accent-primary) ring-offset-2 ring-offset-(--plane-surface-1)";
const ADD = "cursor-pointer border border-(--plane-border-subtle) bg-transparent";
const SECTION = "flex flex-col gap-2.5 border-t border-(--plane-border-subtle) px-6 py-5 first:border-t-0 max-lg:px-4";
const CHARACTER_NAMES: Record<Game, string> = { lol: msg("Champion"), valorant: msg({ message: "Agent", context: "A Valorant character" }), deadlock: msg({ message: "Hero", context: "A Deadlock character" }) };
const GAME_NAMES: Record<Game, string> = { lol: "League", valorant: "Valorant", deadlock: "Deadlock" };
const PIECE_NAMES: Record<Exclude<ThumbPiece, "character">, string> = { left: msg("Left side"), photo: msg("Your photo"), words: msg("Words") };
/** How many of the stream's frames the background strip shows; fewer when each has to be fetched. */
const STRIP_FRAMES = 14;
const FETCHED_FRAMES = 6;

/** The design drawn for one video, redrawn when anything in it changes; `onPlaced` hears where each piece landed. */
export function ThumbnailPreview(props: {
  design: ThumbDesign;
  input: ThumbInput;
  class?: string;
  onPlaced?(placed: Partial<Record<ThumbPiece, Box>>, drew: string, color: string): void;
}) {
  let canvas!: HTMLCanvasElement;
  let drawn = 0;
  createEffect(
    on(
      () => [JSON.stringify(props.design), JSON.stringify(props.input.facts), props.input.photos.join(), props.input.turn, props.input.sources, props.input.peek] as const,
      ([drew]) => {
        const turn = ++drawn;
        const scratch = document.createElement("canvas");
        void drawThumbnail(scratch, JSON.parse(drew) as ThumbDesign, props.input).then(({ placed, color }) => {
          if (turn !== drawn) return;
          canvas.width = THUMB_W;
          canvas.height = THUMB_H;
          canvas.getContext("2d")?.drawImage(scratch, 0, 0);
          props.onPlaced?.(placed, drew, color);
        });
      },
    ),
  );
  return <canvas ref={canvas} width={THUMB_W} height={THUMB_H} class={cx("aspect-video w-full rounded-lg bg-(--plane-layer-3)", props.class)} />;
}

/**
 * The thumbnail across the page as Find clips lays out a scan: the picture with the stream's frames under it on
 * the left, everything to choose in the pane on the right, and `footer` at the pane's foot. Drag your photo, the
 * left side, the character or the words on the picture, and pull a corner to resize.
 */
export function ThumbnailEditor(props: {
  design: ThumbDesign;
  input: ThumbInput;
  pictures: ThumbPicture[];
  /** Text to look for characters' names in, such as the stream's title. */
  suggest?: string;
  onChange(design: ThumbDesign): void;
  onPictures(pictures: ThumbPicture[]): void;
  footer: JSX.Element;
}) {
  const [placed, setPlaced] = createSignal<Partial<Record<ThumbPiece, Box>>>({});
  const [picked, setPicked] = createSignal<ThumbPiece | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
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
  const [auto, setAuto] = createSignal<string | null>(null);
  const onPlaced = (next: Partial<Record<ThumbPiece, Box>>, drew: string, color: string) => {
    setPlaced(next);
    if (!peek()) setAuto(color);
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
  const characters = settled(game, (one) => loadCharacters(one).catch(() => null), true);
  const [query, setQuery] = createSignal("");
  const isPicked = (one: Character) => props.design.character?.game === one.game && props.design.character.id === one.id;
  const pick = (one: Character | null) => change({ character: one && { game: one.game, id: one.id, art: one.art } });
  // The one picked, then those named in the title, then everyone else.
  const listed = createMemo(() => {
    const list = characters() ?? [];
    const first = [...list.filter(isPicked), ...charactersIn(props.suggest ?? "", list)];
    const ordered = [...new Set([...first, ...list])];
    const words = query().trim().toLowerCase();
    return words ? ordered.filter((one) => one.name.toLowerCase().includes(words)) : ordered;
  });

  // The background: a moment of the stream, peeked at from its storyboard while the strip is dragged.
  const board = settled(
    () => props.input.sources,
    (sources) => sources.storyboard().catch(() => null),
  );
  const [peek, setPeek] = createSignal<number | null>(null);
  const span = () => props.input.sources.span;
  const length = () => Math.max(1, (span()?.end ?? 1) - (span()?.start ?? 0));
  const at = () => peek() ?? ("at" in props.design.background ? props.design.background.at : null);
  // Remembered so going back from your own picture to the stream lands where it was.
  let lastAt = "at" in props.design.background ? props.design.background.at : 0.5;
  const setAt = (next: number) => {
    lastAt = Math.min(1, Math.max(0, next));
    change({ background: { at: lastAt } });
  };
  const shown = createMemo((): ThumbInput => {
    const moment = peek();
    const sheets = board();
    const peeked = moment !== null && sheets ? peekOf(sheets, (span()?.start ?? 0) + moment * length()) : null;
    return peeked ? { ...props.input, peek: peeked, auto: auto() } : props.input;
  });

  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  // The bar sits over the piece's right end, clear of its name tag, or under it near the top.
  const bar = (box: Box) => ({
    left: percent(Math.min(THUMB_W, box.x + box.w), THUMB_W),
    top: box.y > 80 ? `calc(${percent(box.y, THUMB_H)} - 40px)` : `calc(${percent(Math.min(THUMB_H, box.y + box.h), THUMB_H)} + 8px)`,
    transform: "translateX(-100%)",
  });


  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col justify-center px-8 py-6 max-lg:px-4 max-lg:py-5">
        <div class="mx-auto flex w-full flex-col gap-4" style={{ "max-width": "calc((100dvh - 330px) * 16 / 9)" }}>
        <div ref={stage} tabindex="0" class="relative w-full touch-none select-none overflow-hidden rounded-xl outline-none focus-ring" onPointerDown={() => setPicked(null)} onKeyDown={onKey}>
          <ThumbnailPreview design={props.design} input={shown()} onPlaced={onPlaced} class="block rounded-none" />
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
          <Show when={span()}>
            {(stretch) => (
              <FrameStrip
                board={board() ?? null}
                start={stretch().start}
                length={length()}
                at={at()}
                frame={(share) => props.input.sources.frame(share)}
                onPeek={setPeek}
                onPick={(share) => (setAt(share), setPeek(null))}
              />
            )}
          </Show>
        </div>
      </section>

      <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
        <h2 class="px-6 pt-7 pb-2 text-[28px] leading-[1.15] font-normal tracking-[-0.02em] text-foreground max-lg:px-4 max-lg:pt-5 max-lg:text-[24px]">{t("Thumbnail")}</h2>
        <div class="flex min-h-0 flex-1 flex-col lg:overflow-y-auto">
          <div class={SECTION}>
            <span class={LABEL}>{t("Words")}</span>
            <WordsField label={t("Big word")} value={props.design.big} most={60} onInput={(big) => change({ big })} />
            <WordsField label={t("Line above")} value={props.design.line} most={80} onInput={(line) => change({ line })} />
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Colour")}</span>
            <div class="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                aria-pressed={!props.design.color}
                class={cx(CELL, "h-8 text-[12px]", !props.design.color && cx(PICKED, "text-foreground"))}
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
                    class={cx(CELL, "h-8", props.design.color === swatch && PICKED)}
                    style={{ background: swatch }}
                    onClick={() => change({ color: swatch })}
                  />
                )}
              </For>
              <label
                class={cx(CELL, "h-8 cursor-pointer", props.design.color && !SWATCHES.includes(props.design.color) && PICKED)}
                title={t("Pick a colour")}
                style={{ background: props.design.color && !SWATCHES.includes(props.design.color) ? props.design.color : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
              >
                <input type="color" class="absolute inset-0 cursor-pointer opacity-0" value={props.design.color ?? "#facc15"} aria-label={t("Pick a colour")} onInput={(event) => change({ color: event.currentTarget.value })} />
              </label>
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Your photo")}</span>
            <div class="grid grid-cols-6 gap-1.5">
              <button type="button" class={cx(CELL, "aspect-square", !props.design.photo && cx(PICKED, "text-foreground"))} aria-pressed={!props.design.photo} title={t("Auto takes them in turn")} onClick={() => change({ photo: null })}>
                <Shuffle class="size-4" />
                {t("Auto")}
              </button>
              <For each={photosOf(props.pictures)}>
                {(one) => <PictureTile picture={one} input={props.input} active={props.design.photo === one.id} onClick={() => change({ photo: one.id })} onForget={() => forget(one.id)} />}
              </For>
              <UploadTile accept={CUTOUT_ACCEPT} label={t("Add a few photos of yourself, one for each mood. Their background is removed for you.")} disabled={!!busy()} onFile={(file) => void keep(file, "photo")} />
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Left side")}</span>
            <div class="grid grid-cols-6 gap-1.5">
              <button type="button" class={cx(CELL, "aspect-square", !props.design.left && cx(PICKED, "text-foreground"))} aria-pressed={!props.design.left} onClick={() => change({ left: null })}>
                <Ban class="size-4" />
                {t("None")}
              </button>
              <For each={leftsOf(props.pictures)}>
                {(one) => <PictureTile picture={one} input={props.input} active={props.design.left === one.id} onClick={() => change({ left: one.id })} onForget={() => forget(one.id)} />}
              </For>
              <UploadTile accept={CUTOUT_ACCEPT} label={t("Add someone")} disabled={!!busy()} onFile={(file) => void keep(file, "left")} />
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t(CHARACTER_NAMES[game()])}</span>
            <div role="group" aria-label={t("Game")} class="grid h-8 grid-cols-3 gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px]">
              <For each={GAMES}>
                {(one) => (
                  <button
                    type="button"
                    aria-pressed={game() === one}
                    class={cx(
                      "rounded-sm text-[13px] font-medium outline-none focus-ring",
                      game() === one ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)" : "text-(--plane-text-secondary) hover:text-(--plane-text-primary)",
                    )}
                    onClick={() => (setGame(one), setQuery(""))}
                  >
                    {GAME_NAMES[one]}
                  </button>
                )}
              </For>
            </div>
            <label class="relative block">
              <Search class="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input class={cx(FIELD, "pl-8")} value={query()} placeholder={t("Search")} aria-label={t("Search")} onInput={(event) => setQuery(event.currentTarget.value)} />
            </label>
            <div class="-m-1 max-h-[14.5rem] overflow-y-auto p-1">
              <div class="grid grid-cols-6 gap-1.5">
                <Show when={!query()}>
                  <button type="button" class={cx(CELL, "aspect-square", !props.design.character && cx(PICKED, "text-foreground"))} aria-pressed={!props.design.character} title={t("None")} aria-label={t("None")} onClick={() => pick(null)}>
                    <Ban class="size-4" />
                  </button>
                </Show>
                <Show when={characters() !== undefined} fallback={<For each={Array.from({ length: 17 })}>{() => <span class={cx(CELL, "aspect-square animate-pulse")} />}</For>}>
                  <For each={listed()} fallback={<p class="col-span-6 py-3 text-center text-[12px] text-muted-foreground">{t("Nobody by that name.")}</p>}>
                    {(one) => (
                      <button type="button" title={one.name} aria-label={one.name} aria-pressed={isPicked(one)} class={cx(CELL, "aspect-square", isPicked(one) && PICKED)} onClick={() => pick(one)}>
                        <img src={one.icon} alt="" loading="lazy" class="size-full object-cover" draggable={false} />
                      </button>
                    )}
                  </For>
                </Show>
              </div>
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Background")}</span>
            <div class="grid grid-cols-2 gap-1.5">
              <Show when={span()}>
                <StreamTile
                  url={() => props.input.sources.frame("at" in props.design.background ? props.design.background.at : lastAt)}
                  label={t("Stream · {time}", { time: clockOf((span()?.start ?? 0) + ("at" in props.design.background ? props.design.background.at : lastAt) * length()) })}
                  active={"at" in props.design.background}
                  onClick={() => setAt(lastAt)}
                />
              </Show>
              <BackgroundTile
                url={"picture" in props.design.background ? () => props.input.sources.picture((props.design.background as { picture: string }).picture) : null}
                active={"picture" in props.design.background}
                disabled={!!busy()}
                onFile={(file) => void keepBackground(file)}
              />
            </div>
          </div>

          <Show when={busy()}>
            <p class="px-6 pb-5 text-[13px] text-muted-foreground max-lg:px-4" role="status">
              {busy()}
            </p>
          </Show>
        </div>
        <div class="flex items-center justify-end gap-2 border-t border-(--plane-border-subtle) px-6 py-4 max-lg:px-4">{props.footer}</div>
      </aside>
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

/**
 * What `fetch` gives for `source`, fetched again when it changes. A resource would suspend the page around the
 * editor on every fetch, blanking it. Until the first answer, and with `clear` while a new one loads, it's undefined.
 */
function settled<S, T>(source: () => S, fetch: (source: S) => Promise<T>, clear = false) {
  const [value, setValue] = createSignal<T>();
  let turn = 0;
  createEffect(
    on(source, (one) => {
      const mine = ++turn;
      if (clear) setValue(undefined);
      void fetch(one).then((next) => mine === turn && setValue(() => next));
    }),
  );
  return value;
}

/** A picture's address, loaded again whenever `load` asks for a different one. */
function useUrl(load: () => Promise<string | null>) {
  const url = settled(load, (loading) => loading.catch(() => null));
  return () => url() ?? null;
}

function PictureTile(props: { picture: ThumbPicture; input: ThumbInput; active: boolean; onClick(): void; onForget(): void }): JSX.Element {
  const url = useUrl(() => props.input.sources.picture(props.picture.id));
  return (
    <div class="group relative">
      <button type="button" title={props.picture.name} aria-label={props.picture.name} aria-pressed={props.active} class={cx(CELL, "aspect-square w-full", props.active && PICKED)} onClick={() => props.onClick()}>
        <Show when={url()}>{(src) => <img src={src()} alt="" class="size-full object-cover object-top" draggable={false} />}</Show>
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

function UploadTile(props: { accept: string; label: string; disabled?: boolean; onFile(file: File): void }): JSX.Element {
  return (
    <label class={cx(CELL, ADD, "aspect-square", props.disabled && "pointer-events-none opacity-50")} title={props.label}>
      <Plus class="size-4" />
      <span class="sr-only">{props.label}</span>
      <FileInput accept={props.accept} disabled={props.disabled} onFile={props.onFile} />
    </label>
  );
}

function FileInput(props: { accept: string; disabled?: boolean; onFile(file: File): void }): JSX.Element {
  return (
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
  );
}

const TILE_LABEL = "absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/75 to-transparent px-1.5 pt-3 pb-1 text-left text-[11px] leading-none text-white tabular-nums";

function StreamTile(props: { url: () => Promise<string | null>; label: string; active: boolean; onClick(): void }): JSX.Element {
  const url = useUrl(props.url);
  return (
    <button type="button" aria-pressed={props.active} class={cx(CELL, "aspect-video", props.active && PICKED)} onClick={() => props.onClick()}>
      <Show when={url()}>{(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-cover" draggable={false} />}</Show>
      <span class={TILE_LABEL}>{props.label}</span>
    </button>
  );
}

/** Your own picture as the background: the one chosen, or a place to add one. */
function BackgroundTile(props: { url: (() => Promise<string | null>) | null; active: boolean; disabled: boolean; onFile(file: File): void }): JSX.Element {
  const url = useUrl(() => props.url?.() ?? Promise.resolve(null));
  return (
    <label class={cx(CELL, "aspect-video cursor-pointer", !props.url && ADD, props.active && PICKED, props.disabled && "pointer-events-none opacity-50")} title={t("Your picture")}>
      <Show
        when={props.url && url()}
        fallback={
          <>
            <Plus class="size-4" />
            <span class="text-[11px]">{t("Your picture")}</span>
          </>
        }
      >
        {(src) => (
          <>
            <img src={src()} alt="" class="absolute inset-0 size-full object-cover" draggable={false} />
            <span class={TILE_LABEL}>{t("Your picture")}</span>
          </>
        )}
      </Show>
      <FileInput accept="image/jpeg,image/png,image/webp" disabled={props.disabled} onFile={props.onFile} />
    </label>
  );
}

/** One of the stream's seek-bar frames, cut from its sheet. */
function SheetFrame(props: { board: Storyboard; seconds: number }): JSX.Element {
  const style = () => {
    const found = peekOf(props.board, props.seconds);
    if (!found) return undefined;
    return {
      "background-image": `url("${found.sheet}")`,
      "background-size": `${found.cols * 100}% ${found.rows * 100}%`,
      "background-position": `${found.cols > 1 ? (found.col / (found.cols - 1)) * 100 : 0}% ${found.rows > 1 ? (found.row / (found.rows - 1)) * 100 : 0}%`,
    };
  };
  return <span class="block h-full min-w-0 flex-1 bg-(--plane-layer-3) bg-no-repeat" style={style()} />;
}

function FetchedFrame(props: { url: () => Promise<string | null> }): JSX.Element {
  const url = useUrl(props.url);
  return <span class="block h-full min-w-0 flex-1 bg-(--plane-layer-3) bg-cover bg-center" style={url() ? { "background-image": `url("${url()}")` } : undefined} />;
}

/**
 * The part's frames under the thumbnail: drag along them to pick the background's moment, which shows on the
 * thumbnail as you go when the stream has a storyboard; the arrows nudge it a second at a time.
 */
function FrameStrip(props: {
  board: Storyboard | null;
  start: number;
  length: number;
  /** Where the background is now, 0 to 1 through the part; null when it's your own picture. */
  at: number | null;
  frame(share: number): Promise<string | null>;
  onPeek(share: number | null): void;
  onPick(share: number): void;
}): JSX.Element {
  let strip!: HTMLDivElement;
  const shareAt = (x: number) => {
    const box = strip.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width));
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    strip.focus({ preventScroll: true });
    strip.setPointerCapture(event.pointerId);
    props.onPeek(shareAt(event.clientX));
    const onMove = (next: PointerEvent) => props.onPeek(shareAt(next.clientX));
    const onUp = (last: PointerEvent) => {
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onCancel);
      props.onPick(shareAt(last.clientX));
    };
    const onCancel = () => {
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onCancel);
      props.onPeek(null);
    };
    strip.addEventListener("pointermove", onMove);
    strip.addEventListener("pointerup", onUp);
    strip.addEventListener("pointercancel", onCancel);
  };
  const nudge = (seconds: number) => props.onPick((props.at ?? 0.5) + seconds / props.length);
  const onKey = (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    nudge(by * (event.shiftKey ? 10 : 1));
  };
  const count = () => (props.board ? STRIP_FRAMES : FETCHED_FRAMES);
  const middles = () => Array.from({ length: count() }, (_, index) => (index + 0.5) / count());
  const STEP = "grid size-7 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring";
  return (
    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-3">
        <span class={LABEL}>{t("Background from the stream")}</span>
        <div class="flex items-center gap-1">
          <button type="button" class={STEP} aria-label={t("A second earlier")} title={t("A second earlier")} onClick={() => nudge(-1)}>
            <ChevronLeft class="size-4" />
          </button>
          <span class="min-w-14 text-center text-[13px] text-foreground tabular-nums">{props.at === null ? "–" : clockOf(props.start + props.at * props.length)}</span>
          <button type="button" class={STEP} aria-label={t("A second later")} title={t("A second later")} onClick={() => nudge(1)}>
            <ChevronRight class="size-4" />
          </button>
        </div>
      </div>
      <div
        ref={strip}
        tabindex="0"
        role="slider"
        aria-label={t("Background from the stream")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((props.at ?? 0) * 100)}
        aria-valuetext={props.at === null ? undefined : clockOf(props.start + props.at * props.length)}
        class="relative flex h-14 cursor-pointer touch-none overflow-hidden rounded-lg outline-none select-none focus-ring"
        onPointerDown={onDown}
        onKeyDown={onKey}
      >
        <For each={middles()}>{(share) => (props.board ? <SheetFrame board={props.board} seconds={props.start + share * props.length} /> : <FetchedFrame url={() => props.frame(share)} />)}</For>
        <Show when={props.at !== null}>
          <span class="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35),0_0_8px_rgb(0_0_0/0.5)]" style={{ left: `${(props.at ?? 0) * 100}%` }} />
        </Show>
      </div>
    </div>
  );
}
